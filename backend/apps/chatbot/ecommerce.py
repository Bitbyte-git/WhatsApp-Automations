from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
import json
import re
import uuid
import logging
from decimal import Decimal, ROUND_HALF_UP
from time import monotonic

from django.db import transaction
from rest_framework import mixins, permissions, serializers, status, viewsets, views
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.billing.models import Wallet
from apps.billing.serializers import WalletSerializer
from apps.campaigns.models import Campaign, CampaignRecipient
from apps.campaigns.serializers import CampaignSerializer
from apps.chatbot.models import EcommerceCampaignCard, EcommerceInquiry
from apps.clients.models import Client
from apps.inbox.models import Contact
from apps.inbox.views import inbox_client_id
from apps.media_library.views import _upload_to_cloudinary
from apps.templates_manager.models import MessageTemplate
from apps.templates_manager.serializers import MessageTemplateSerializer
from apps.whatsapp.models import WhatsAppAccount
from apps.whatsapp.meta_client import MetaCloudAPIClient
from apps.whatsapp.serializers import WhatsAppAccountSerializer

logger = logging.getLogger(__name__)


def workspace_for(request):
    if request.user.is_superadmin and request.headers.get('X-Tenant-ID'):
        client_id = request.headers['X-Tenant-ID']
        if not client_id.isascii() or not client_id.isdecimal() or len(client_id) > 18:
            raise ValidationError({'client': 'Invalid workspace ID.'})
        client = Client.objects.filter(pk=client_id).first()
        if not client:
            raise ValidationError({'client': 'Selected workspace not found.'})
        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            logger.info('Admin %s accessed e-commerce workspace %s using %s.', request.user.pk, client.pk, request.method)
        return client
    client = Client.objects.filter(pk=inbox_client_id(request.user)).first()
    if not client:
        raise PermissionDenied('A client workspace is required.')
    return client


def card_body(card):
    return str(card.get('body') or '')

def product_name_param(name):
    return MetaCloudAPIClient._sanitize_template_param(name)


def normalize_indian_phone_number(value):
    digits = re.sub(r'\D', '', str(value))
    if len(digits) == 10:
        return f'91{digits}'
    if len(digits) == 12 and digits.startswith('91'):
        return digits
    return ''


def calculate_offer_price(price, percentage):
    return (price * (Decimal('100') - percentage) / Decimal('100')).quantize(
        Decimal('0.01'), rounding=ROUND_HALF_UP,
    )


def price_text(currency, price, percentage, offer_price):
    if not percentage:
        return f'{currency} {price}'
    percent_text = format(percentage.normalize(), 'f')
    return f'~{currency} {price}~ {currency} {offer_price} ({percent_text}% OFF)'


def compatible_cards(template):
    cards = template.carousel_cards
    if template.category != 'MARKETING' or not isinstance(cards, list) or not 2 <= len(cards) <= 10:
        return False
    for card in cards:
        if not isinstance(card, dict) or set(re.findall(r'\{\{(\d+)\}\}', card_body(card))) != {'1', '2'}:
            return False
        buttons = card.get('buttons')
        if buttons is not None:
            if card.get('header_format') != 'IMAGE':
                return False
            if not isinstance(buttons, list) or len(buttons) != 2:
                return False
            if any(not isinstance(button, dict) or str(button.get('type', '')).upper() != 'QUICK_REPLY' for button in buttons):
                return False
        elif not card.get('btn1') or not card.get('btn2'):
            return False
    return True


class EcommerceInquirySerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='card.product_name', read_only=True)
    product_code = serializers.CharField(source='card.product_code', read_only=True)
    product_price = serializers.DecimalField(source='card.price', max_digits=12, decimal_places=2, read_only=True)
    offer_percentage = serializers.DecimalField(source='card.offer_percentage', max_digits=5, decimal_places=2, read_only=True)
    offer_price = serializers.DecimalField(source='card.offer_price', max_digits=12, decimal_places=2, read_only=True)
    currency = serializers.CharField(source='card.currency', read_only=True)
    campaign_name = serializers.CharField(source='card.campaign.name', read_only=True)

    class Meta:
        model = EcommerceInquiry
        fields = ['id', 'customer_name', 'phone_number', 'product_name', 'product_code', 'product_price', 'offer_percentage', 'offer_price',
                  'currency', 'campaign_name', 'action', 'status', 'notes', 'created_at']
        read_only_fields = [field for field in fields if field not in ('status', 'notes')]


class EcommerceInquiryViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    serializer_class = EcommerceInquirySerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'patch', 'head', 'options']

    def get_queryset(self):
        return EcommerceInquiry.objects.filter(client=workspace_for(self.request)).select_related('card__campaign')


class EcommerceOptionsView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        client = workspace_for(request)
        accounts = WhatsAppAccount.objects.filter(client=client)
        templates = MessageTemplate.objects.filter(client=client, status='APPROVED', category='MARKETING')
        templates = [template for template in templates if compatible_cards(template)]
        contacts = Contact.objects.filter(client=client, status='OPTED_IN').values('id', 'name', 'phone_number')
        wallet, _ = Wallet.objects.get_or_create(client=client, defaults={'balance': 0})
        return Response({
            'accounts': WhatsAppAccountSerializer(accounts, many=True).data,
            'templates': MessageTemplateSerializer(templates, many=True).data,
            'contacts': list(contacts),
            'wallet': WalletSerializer(wallet).data,
        })


class EcommerceCardInput(serializers.Serializer):
    product_name = serializers.CharField(max_length=120)
    product_code = serializers.CharField(max_length=64)
    price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0'))
    offer_percentage = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal('0'), max_value=Decimal('100'), default=Decimal('0'),
    )
    currency = serializers.CharField(max_length=3, default='INR')

    def validate_currency(self, value):
        value = value.strip().upper()
        if not re.fullmatch(r'[A-Z]{3}', value):
            raise serializers.ValidationError('Use a three-letter currency code.')
        return value

    def validate_product_code(self, value):
        return value.strip()


class EcommerceCampaignInput(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    account_id = serializers.IntegerField(min_value=1)
    template_id = serializers.IntegerField(min_value=1)
    cards = serializers.ListField(child=EcommerceCardInput(), min_length=2, max_length=10)
    contact_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), required=False, default=list)
    phone_numbers = serializers.ListField(child=serializers.CharField(max_length=32), required=False, default=list)
    consent_confirmed = serializers.BooleanField(required=False, default=False)
    body_variables = serializers.ListField(child=serializers.CharField(max_length=1024), required=False, default=list)


class EcommerceCampaignCreateView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        try:
            return self._post_impl(request)
        except ValidationError:
            raise
        except Exception:
            import traceback
            traceback.print_exc()
            raise

    @transaction.atomic
    def _post_impl(self, request):
        client = workspace_for(request)
        input_data = request.data
        if (request.content_type or '').startswith('multipart/form-data'):
            try:
                input_data = json.loads(request.data.get('campaign_data', ''))
            except (TypeError, ValueError) as exc:
                raise ValidationError({'campaign_data': 'Campaign details are missing or invalid.'}) from exc
        serializer = EcommerceCampaignInput(data=input_data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if bool(data['contact_ids']) == bool(data['phone_numbers']):
            raise ValidationError('Choose saved contacts or enter phone numbers, not both.')
        if data['phone_numbers'] and not data['consent_confirmed']:
            raise ValidationError('Confirm that the entered numbers opted in to WhatsApp marketing messages.')
        account = WhatsAppAccount.objects.filter(pk=data['account_id'], client=client, connection_status='CONNECTED').first()
        template = MessageTemplate.objects.filter(pk=data['template_id'], client=client, whatsapp_account=account, status='APPROVED').first() if account else None
        if not account or not template or not compatible_cards(template):
            raise ValidationError('Select a connected account and its approved compatible carousel template.')
        if len(data['cards']) != len(template.carousel_cards):
            raise ValidationError(f'Enter exactly {len(template.carousel_cards)} product cards to match the approved template.')
        if data['contact_ids']:
            if len(set(data['contact_ids'])) != len(data['contact_ids']):
                raise ValidationError('Contacts must not contain duplicates.')
            contacts = list(Contact.objects.filter(client=client, status='OPTED_IN', id__in=data['contact_ids']))
            if len(contacts) != len(data['contact_ids']):
                raise ValidationError('One or more contacts are unavailable or have opted out.')
        else:
            normalized_numbers = [normalize_indian_phone_number(number) for number in data['phone_numbers']]
            if not normalized_numbers or any(not number for number in normalized_numbers):
                raise ValidationError('Enter valid 10-digit Indian WhatsApp numbers.')
            if len(set(normalized_numbers)) != len(normalized_numbers):
                raise ValidationError('Phone numbers must not contain duplicates.')

            contacts_by_number = {}
            for existing_contact in Contact.objects.filter(client=client).only('id', 'phone_number', 'status', 'name'):
                normalized = normalize_indian_phone_number(existing_contact.phone_number)
                if normalized in normalized_numbers:
                    contacts_by_number.setdefault(normalized, []).append(existing_contact)

            contacts = []
            new_contacts = []
            for number in normalized_numbers:
                matching_contacts = contacts_by_number.get(number, [])
                if any(contact.status != 'OPTED_IN' for contact in matching_contacts):
                    raise ValidationError('A manually entered number is opted out or blocked and cannot receive marketing messages.')
                if matching_contacts:
                    contacts.append(matching_contacts[0])
                else:
                    new_contacts.append(Contact(
                        client=client,
                        phone_number=number,
                        name=number,
                        status='OPTED_IN',
                        notes='Added from a carousel campaign after sender confirmed WhatsApp marketing opt-in.',
                    ))
            contacts.extend(Contact.objects.bulk_create(new_contacts))
        body_vars = sorted(set(re.findall(r'\{\{(\d+)\}\}', template.body_text)), key=int)
        if body_vars != [str(i + 1) for i in range(len(body_vars))] or len(body_vars) != len(data['body_variables']):
            raise ValidationError('Provide a value for every template message variable.')
        uploaded_cards = []
        upload_jobs = []
        for index, card in enumerate(data['cards']):
            offer_price = calculate_offer_price(card['price'], card['offer_percentage'])
            body = card_body(template.carousel_cards[index]).replace(
                '{{1}}', product_name_param(card['product_name']),
            ).replace(
                '{{2}}', price_text(card['currency'], card['price'], card['offer_percentage'], offer_price),
            )
            if len(body) > 160:
                raise ValidationError(f'Product {card["product_code"]} exceeds the carousel card text limit.')
            image = request.FILES.get(f'image_{index}')
            if not image:
                raise ValidationError({f'image_{index}': f'Upload an image for card {index + 1}.'})
            if image.size > 5 * 1024 * 1024:
                raise ValidationError({f'image_{index}': 'Image must be 5 MB or smaller.'})
            header = image.read(8)
            image.seek(0)
            if not (header.startswith(b'\xff\xd8\xff') or header == b'\x89PNG\r\n\x1a\n'):
                raise ValidationError({f'image_{index}': 'Upload a JPEG or PNG image.'})
            upload_jobs.append((index, card, offer_price, image.read()))

        upload_deadline = monotonic() + 20
        executor = ThreadPoolExecutor(max_workers=min(5, max(1, len(upload_jobs))))
        futures = [
            (
                index,
                card,
                offer_price,
                executor.submit(
                    _upload_to_cloudinary,
                    image_bytes,
                    f'client_{client.id}_ecommerce',
                    uuid.uuid4().hex,
                    timeout=(5.0, 18.0),
                ),
            )
            for index, card, offer_price, image_bytes in upload_jobs
        ]
        try:
            for index, card, offer_price, future in futures:
                remaining_upload_time = upload_deadline - monotonic()
                if remaining_upload_time <= 0:
                    raise ValidationError('Product image uploads exceeded the campaign upload time limit. Please retry.')
                try:
                    upload = future.result(timeout=remaining_upload_time)
                except FuturesTimeoutError as exc:
                    raise ValidationError('Product image uploads exceeded the campaign upload time limit. Please retry.') from exc
                image_url = str(upload.get('secure_url', ''))
                if not upload.get('success') or not image_url.startswith('https://'):
                    raise ValidationError({f'image_{index}': upload.get('error', 'Product image upload failed.')})
                uploaded_cards.append({**card, 'offer_price': offer_price, 'image_url': image_url})
        finally:
            executor.shutdown(wait=False, cancel_futures=True)
        campaign = Campaign.objects.create(
            client=client, whatsapp_account=account, template=template, name=data['name'],
            total_recipients=len(contacts), template_params={'template_variables': data['body_variables']},
        )
        EcommerceCampaignCard.objects.bulk_create([
            EcommerceCampaignCard(
                campaign=campaign, card_index=index,
                product_name=card['product_name'], product_code=card['product_code'],
                price=card['price'],
                offer_percentage=card['offer_percentage'], offer_price=card['offer_price'],
                currency=card['currency'], image_url=card['image_url'],
            )
            for index, card in enumerate(uploaded_cards)
        ])
        CampaignRecipient.objects.bulk_create([CampaignRecipient(campaign=campaign, contact=contact) for contact in contacts])
        return Response(CampaignSerializer(campaign, context={'request': request}).data, status=status.HTTP_201_CREATED)


def carousel_components(campaign, media_ids):
    cards = list(campaign.ecommerce_cards.all())
    if not compatible_cards(campaign.template) or len(cards) != len(campaign.template.carousel_cards) or len(cards) != len(media_ids):
        raise ValidationError('The carousel template no longer matches this campaign.')
    rendered = []
    for index, card in enumerate(cards):
        if card.card_index != index:
            raise ValidationError('The carousel card order is invalid.')
        rendered.append({
            'card_index': index,
            'components': [
                {'type': 'header', 'parameters': [{'type': 'image', 'image': {'id': media_ids[index]}}]},
                {'type': 'body', 'parameters': [
                    {'type': 'text', 'text': product_name_param(card.product_name)},
                    {'type': 'text', 'text': price_text(card.currency, card.price, card.offer_percentage, card.offer_price)},
                ]},
                *[
                    {'type': 'button', 'sub_type': 'quick_reply', 'index': button_index,
                     'parameters': [{'type': 'payload', 'payload': f'EC:{campaign.id}:{index}:{action}'}]}
                    for button_index, action in enumerate(('BOOK', 'CALL'))
                ],
            ],
        })
    return {'type': 'carousel', 'cards': rendered}


def save_carousel_response(account, message, sender_name):
    payload = str(message.get('button', {}).get('payload') or '')
    if not payload.startswith('EC:'):
        return False
    match = re.fullmatch(r'EC:(\d+):(\d+):(BOOK|CALL)', payload)
    if not match or not message.get('id') or not message.get('context', {}).get('id'):
        raise ValidationError('Invalid e-commerce button response.')
    campaign_id, card_index, action = match.groups()
    recipient = CampaignRecipient.objects.filter(
        campaign_id=campaign_id,
        campaign__client=account.client,
        campaign__whatsapp_account=account,
        contact__client=account.client,
        wamid=message['context']['id'],
    ).select_related('contact').first()
    if not recipient:
        raise ValidationError('The e-commerce message could not be matched to this workspace.')
    sender = re.sub(r'\D', '', str(message.get('from') or ''))
    target = re.sub(r'\D', '', recipient.contact.phone_number)
    if len(target) == 10 and len(sender) == 12 and sender.startswith('91'):
        target = '91' + target
    if not sender or sender != target:
        raise ValidationError('The e-commerce response does not match the recipient.')
    card = EcommerceCampaignCard.objects.filter(campaign_id=campaign_id, card_index=int(card_index)).first()
    if not card:
        raise ValidationError('The e-commerce product card could not be matched.')
    EcommerceInquiry.objects.get_or_create(
        webhook_message_id=message['id'],
        defaults={
            'client': account.client, 'card': card, 'customer_name': sender_name,
            'phone_number': sender, 'action': action,
        },
    )
    return True
