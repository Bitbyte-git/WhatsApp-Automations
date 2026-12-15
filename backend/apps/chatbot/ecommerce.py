import re
import uuid
import logging
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from rest_framework import mixins, permissions, serializers, status, viewsets, views
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.billing.models import Wallet
from apps.billing.serializers import WalletSerializer
from apps.campaigns.models import Campaign, CampaignRecipient
from apps.campaigns.serializers import CampaignSerializer
from apps.chatbot.models import EcommerceCampaignCard, EcommerceInquiry, EcommerceProduct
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

def product_description(name, description):
    return MetaCloudAPIClient._sanitize_template_param(f'{name} - {description}' if description else name)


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


class EcommerceProductSerializer(serializers.ModelSerializer):
    image = serializers.FileField(write_only=True, required=False)
    offer_price = serializers.SerializerMethodField()

    class Meta:
        model = EcommerceProduct
        fields = ['id', 'name', 'code', 'price', 'offer_percentage', 'offer_price', 'currency', 'description', 'image', 'image_url', 'is_active', 'created_at']
        read_only_fields = ['id', 'image_url', 'created_at']

    def get_offer_price(self, obj):
        return str(calculate_offer_price(obj.price, obj.offer_percentage))

    def validate_price(self, value):
        if value < Decimal('0'):
            raise serializers.ValidationError('Price cannot be negative.')
        return value

    def validate_currency(self, value):
        value = value.strip().upper()
        if not re.fullmatch(r'[A-Z]{3}', value):
            raise serializers.ValidationError('Use a three-letter currency code.')
        return value

    def validate_image(self, image):
        if image.size > 5 * 1024 * 1024:
            raise serializers.ValidationError('Image must be 5 MB or smaller.')
        header = image.read(8)
        image.seek(0)
        if not (header.startswith(b'\xff\xd8\xff') or header == b'\x89PNG\r\n\x1a\n'):
            raise serializers.ValidationError('Upload a JPEG or PNG image.')
        return image

    def validate(self, attrs):
        if not self.instance and not attrs.get('image'):
            raise serializers.ValidationError({'image': 'A product image is required.'})
        client = self.context['client']
        code = attrs.get('code', getattr(self.instance, 'code', '')).strip()
        if not code:
            raise serializers.ValidationError({'code': 'Product code is required.'})
        if EcommerceProduct.objects.filter(client=client, code=code).exclude(pk=getattr(self.instance, 'pk', None)).exists():
            raise serializers.ValidationError({'code': 'This product code already exists in your workspace.'})
        attrs['code'] = code
        return attrs

    def _save_image(self, validated_data):
        image = validated_data.pop('image', None)
        if image:
            client = self.context['client']
            result = _upload_to_cloudinary(image.read(), f'client_{client.id}_ecommerce', uuid.uuid4().hex)
            if not result.get('success') or not str(result.get('secure_url', '')).startswith('https://'):
                raise serializers.ValidationError({'image': result.get('error', 'Image upload failed.')})
            validated_data['image_url'] = result['secure_url']

    def create(self, validated_data):
        self._save_image(validated_data)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        self._save_image(validated_data)
        return super().update(instance, validated_data)


class EcommerceProductViewSet(viewsets.ModelViewSet):
    serializer_class = EcommerceProductSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    http_method_names = ['get', 'post', 'patch', 'head', 'options']

    def get_queryset(self):
        return EcommerceProduct.objects.filter(client=workspace_for(self.request))

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['client'] = workspace_for(self.request)
        return context

    def perform_create(self, serializer):
        serializer.save(client=workspace_for(self.request))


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
        accounts = WhatsAppAccount.objects.filter(client=client, connection_status='CONNECTED')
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


class EcommerceCampaignInput(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    account_id = serializers.IntegerField(min_value=1)
    template_id = serializers.IntegerField(min_value=1)
    product_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), min_length=2, max_length=10)
    contact_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), min_length=1)
    body_variables = serializers.ListField(child=serializers.CharField(max_length=1024), required=False, default=list)


class EcommerceCampaignCreateView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        client = workspace_for(request)
        serializer = EcommerceCampaignInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if len(set(data['product_ids'])) != len(data['product_ids']) or len(set(data['contact_ids'])) != len(data['contact_ids']):
            raise ValidationError('Products and contacts must not contain duplicates.')
        account = WhatsAppAccount.objects.filter(pk=data['account_id'], client=client, connection_status='CONNECTED').first()
        template = MessageTemplate.objects.filter(pk=data['template_id'], client=client, whatsapp_account=account, status='APPROVED').first() if account else None
        if not account or not template or not compatible_cards(template):
            raise ValidationError('Select a connected account and its approved compatible carousel template.')
        if len(data['product_ids']) != len(template.carousel_cards):
            raise ValidationError('Select the same number of products as the approved template cards.')
        products = EcommerceProduct.objects.filter(client=client, is_active=True, id__in=data['product_ids']).in_bulk()
        if len(products) != len(data['product_ids']):
            raise ValidationError('One or more products are unavailable in this workspace.')
        contacts = list(Contact.objects.filter(client=client, status='OPTED_IN', id__in=data['contact_ids']))
        if len(contacts) != len(data['contact_ids']):
            raise ValidationError('One or more contacts are unavailable or have opted out.')
        body_vars = sorted(set(re.findall(r'\{\{(\d+)\}\}', template.body_text)), key=int)
        if body_vars != [str(i + 1) for i in range(len(body_vars))] or len(body_vars) != len(data['body_variables']):
            raise ValidationError('Provide a value for every template message variable.')
        for index, product_id in enumerate(data['product_ids']):
            product = products[product_id]
            offer_price = calculate_offer_price(product.price, product.offer_percentage)
            body = card_body(template.carousel_cards[index]).replace('{{1}}', product_description(product.name, product.description)).replace(
                '{{2}}', price_text(product.currency, product.price, product.offer_percentage, offer_price),
            )
            if len(body) > 160:
                raise ValidationError(f'Product {product.code} exceeds the carousel card text limit.')
        campaign = Campaign.objects.create(
            client=client, whatsapp_account=account, template=template, name=data['name'],
            total_recipients=len(contacts), template_params={'template_variables': data['body_variables']},
        )
        EcommerceCampaignCard.objects.bulk_create([
            EcommerceCampaignCard(
                campaign=campaign, product=products[product_id], card_index=index,
                product_name=products[product_id].name, product_code=products[product_id].code,
                description=products[product_id].description,
                price=products[product_id].price, offer_percentage=products[product_id].offer_percentage,
                offer_price=calculate_offer_price(products[product_id].price, products[product_id].offer_percentage),
                currency=products[product_id].currency,
                image_url=products[product_id].image_url,
            )
            for index, product_id in enumerate(data['product_ids'])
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
                    {'type': 'text', 'text': product_description(card.product_name, card.description)},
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
