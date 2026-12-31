import logging
import traceback
from rest_framework import viewsets, permissions, filters, status, views
from rest_framework.decorators import action
from rest_framework.response import Response
from django.utils import timezone
from django.conf import settings
from decimal import Decimal

logger = logging.getLogger(__name__)

from apps.campaigns.models import Campaign, CampaignRecipient
from apps.campaigns.serializers import (
    CampaignSerializer,
    CampaignRecipientSerializer,
    CreateCampaignSerializer,
)
from apps.whatsapp.models import WhatsAppAccount
from apps.templates_manager.models import MessageTemplate
from apps.inbox.models import Contact, Conversation, Message
from apps.whatsapp.meta_client import MetaCloudAPIClient
from apps.clients.models import Client
from apps.billing.models import Wallet, WalletTransaction, UsageRecord

class CampaignViewSet(viewsets.ModelViewSet):
    """
    Broadcast campaigns. Execution dispatches through official Meta Cloud API only.
    Never simulates fake campaign deliveries.
    """
    serializer_class = CampaignSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name', 'template__name']
    ordering_fields = ['name', 'created_at', 'status', 'scheduled_at']

    def destroy(self, request, *args, **kwargs):
        campaign = self.get_object()
        if campaign.ecommerce_cards.exists() and (
            campaign.status != 'DRAFT' or campaign.recipients.exclude(wamid='').exists()
        ):
            return Response({'error': 'Sent e-commerce campaigns must be kept to track customer responses.'}, status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)

    def get_queryset(self):
        user = self.request.user
        qs = Campaign.objects.none()
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                qs = Campaign.objects.filter(client_id=client_id)
            else:
                from apps.clients.models import Client
                admin_client = (
                    (user.client if hasattr(user, 'client') and user.client else None)
                    or Client.objects.filter(name__icontains='bit byte').first()
                )
                qs = Campaign.objects.filter(client=admin_client) if admin_client else Campaign.objects.filter(client__isnull=True)
        elif user.client:
            qs = Campaign.objects.filter(client=user.client)

        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param.upper())

        return qs.select_related('client', 'whatsapp_account', 'template')

    def create(self, request, *args, **kwargs):
        serializer = CreateCampaignSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        data = serializer.validated_data
        user = request.user

        account = WhatsAppAccount.objects.filter(id=data['whatsapp_account_id']).first()
        if not account:
            return Response({'error': 'WhatsApp account not found'}, status=status.HTTP_404_NOT_FOUND)

        if not user.is_superadmin and account.client != user.client:
            return Response({'error': 'Unauthorized'}, status=status.HTTP_403_FORBIDDEN)

        template = MessageTemplate.objects.filter(id=data['template_id'], client=account.client).first()
        if not template:
            return Response({'error': 'Template not found or does not belong to client'}, status=status.HTTP_404_NOT_FOUND)

        client = account.client
        contact_ids = data.get('contact_ids', [])
        if contact_ids:
            contacts = Contact.objects.filter(id__in=contact_ids, client=client, status='OPTED_IN')
        else:
            # Default to all opted-in contacts for client
            contacts = Contact.objects.filter(client=client, status='OPTED_IN')

        total = contacts.count()
        if total == 0:
            return Response({'error': 'No eligible contacts found for this campaign.'}, status=status.HTTP_400_BAD_REQUEST)

        scheduled_at = data.get('scheduled_at')
        initial_status = 'SCHEDULED' if scheduled_at and scheduled_at > timezone.now() else 'DRAFT'

        campaign = Campaign.objects.create(
            client=client,
            whatsapp_account=account,
            template=template,
            name=data['name'],
            scheduled_at=scheduled_at,
            status=initial_status,
            total_recipients=total,
            template_params=data.get('template_params', {})
        )

        # Create recipient tracking records
        recipients = [
            CampaignRecipient(campaign=campaign, contact=c, status='PENDING')
            for c in contacts
        ]
        CampaignRecipient.objects.bulk_create(recipients)

        return Response(CampaignSerializer(campaign).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def launch(self, request, pk=None):
        """
        Executes campaign delivery using official Meta WhatsApp Cloud API.
        Deducts real charges from client wallet.
        """
        campaign = self.get_object()
        has_ecommerce_cards = campaign.ecommerce_cards.exists()
        if has_ecommerce_cards:
            from apps.chatbot.ecommerce import workspace_for
            if workspace_for(request) != campaign.client:
                return Response({'error': 'Select the campaign workspace first.'}, status=status.HTTP_403_FORBIDDEN)
            if campaign.status not in ('DRAFT', 'SCHEDULED'):
                return Response({'error': 'This e-commerce campaign has already been launched.'}, status=status.HTTP_400_BAD_REQUEST)
        if campaign.status in ['COMPLETED', 'IN_PROGRESS']:
            return Response({'error': f'Campaign is already {campaign.status}'}, status=status.HTTP_400_BAD_REQUEST)

        account = campaign.whatsapp_account
        client = campaign.client
        if (
            account.client_id != client.id
            or campaign.template.client_id != client.id
            or campaign.recipients.exclude(contact__client=client).exists()
        ):
            return Response({'error': 'Campaign resources must belong to the same workspace.'}, status=status.HTTP_400_BAD_REQUEST)

        # Check WhatsApp gateway configuration
        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )
        if not meta_client.is_configured:
            sender_num = account.phone_number if account else 'your connected number'
            return Response({
                'error': f'Official Meta WhatsApp Cloud API is not configured for {sender_num}. Please ensure this WhatsApp Business account is connected with an active token.',
                'configured': False
            }, status=status.HTTP_400_BAD_REQUEST)

        # Check template approval status
        if campaign.template.status != 'APPROVED':
            return Response({
                'error': f"Template '{campaign.template.name}' is currently {campaign.template.status}. Only Meta-approved templates can be broadcast in campaigns."
            }, status=status.HTTP_400_BAD_REQUEST)

        carousel = None
        if has_ecommerce_cards:
            from apps.chatbot.ecommerce import carousel_components
            if account.connection_status != 'CONNECTED' or campaign.template.whatsapp_account_id != account.id:
                return Response({'error': 'The template and connected account must match.'}, status=status.HTTP_400_BAD_REQUEST)
            if campaign.recipients.exclude(contact__status='OPTED_IN').exists():
                return Response({'error': 'A selected contact is no longer opted in. Create a new campaign.'}, status=status.HTTP_400_BAD_REQUEST)
            if campaign.recipients.count() != campaign.total_recipients or not campaign.recipients.filter(status='PENDING').exists():
                return Response({'error': 'Campaign recipients have changed. Create a new campaign.'}, status=status.HTTP_400_BAD_REQUEST)
            carousel_components(campaign, ['pending'] * campaign.ecommerce_cards.count())
            import re
            variables = sorted(set(re.findall(r'\{\{(\d+)\}\}', campaign.template.body_text)), key=int)
            values = campaign.template_params.get('template_variables', [])
            if variables != [str(i + 1) for i in range(len(variables))] or len(values) != len(variables):
                return Response({'error': 'Template message variables no longer match.'}, status=status.HTTP_400_BAD_REQUEST)

        # Calculate required wallet balance using client selling price (while keeping Meta cost internal)
        from apps.billing.services import get_rate_breakdown, require_positive_wallet, charge_client_usage

        category = (campaign.template.category or 'MARKETING').upper()
        is_exempt_from_billing = request.user.is_superadmin
        rate_per_msg, _, _ = get_rate_breakdown(client, category)
        required_funds = Decimal('0.00') if is_exempt_from_billing else (rate_per_msg * campaign.total_recipients)

        ok, wallet, err_msg = require_positive_wallet(
            client,
            min_amount=required_funds if required_funds > 0 else Decimal('0.01'),
            is_superadmin=is_exempt_from_billing,
            action_label='launch a WhatsApp campaign',
        )
        if not ok:
            return Response({
                'error': err_msg,
                'required_funds': str(required_funds),
                'wallet_balance': str(wallet.balance if wallet else '0.00'),
            }, status=status.HTTP_402_PAYMENT_REQUIRED)

        if has_ecommerce_cards:
            updated = Campaign.objects.filter(pk=campaign.pk, status__in=['DRAFT', 'SCHEDULED']).update(status='IN_PROGRESS')
            if not updated:
                return Response({'error': 'This campaign has already been launched.'}, status=status.HTTP_400_BAD_REQUEST)
            campaign.status = 'IN_PROGRESS'
        else:
            campaign.status = 'IN_PROGRESS'
            campaign.save(update_fields=['status'])

        recipients = list(campaign.recipients.filter(status='PENDING').select_related('contact'))

        def _run_send_loop():
            import re as _re
            import time as _time
            from django.db import close_old_connections
            sent = 0
            failed = 0
            missing_message_ids = 0
            local_wallet = wallet
            local_carousel = carousel
            try:
                if has_ecommerce_cards:
                    from apps.chatbot.ecommerce import carousel_components
                    media_ids = []
                    for card in campaign.ecommerce_cards.all():
                        upload = meta_client.upload_carousel_image(card.image_url)
                        if not upload.get('success'):
                            err_msg = upload.get('error', 'Could not upload product image to Meta.')
                            now = timezone.now()
                            for rec in recipients:
                                rec.status = 'FAILED'
                                rec.error_message = err_msg
                                rec.processed_at = now
                                rec.save(update_fields=['status', 'error_message', 'processed_at'])
                            campaign.failed_count = len(recipients)
                            campaign.status = 'FAILED'
                            campaign.save(update_fields=['failed_count', 'status'])
                            return 0, len(recipients), 0
                        media_ids.append(upload['id'])
                    local_carousel = carousel_components(campaign, media_ids)

                for r in recipients:
                    tpl = campaign.template
                    tpl_body_vars = _re.findall(r'\{\{(\d+)\}\}', tpl.body_text or '')
                    expected_params = len(set(tpl_body_vars))
                    exec_components = []
                    if expected_params > 0:
                        stored_vars = campaign.template_params.get('template_variables', []) if campaign.template_params else []
                        exec_body_vals = [str(v) for v in stored_vars if str(v).strip()]
                        while len(exec_body_vals) < expected_params:
                            exec_body_vals.append('—')
                        exec_body_vals = exec_body_vals[:expected_params]
                        exec_components.append({
                            'type': 'body',
                            'parameters': [{'type': 'text', 'text': v} for v in exec_body_vals]
                        })
                    if local_carousel:
                        exec_components.append(local_carousel)
                    res = meta_client.send_template_message(
                        to_phone_number=r.contact.phone_number,
                        template_name=tpl.name,
                        language_code=tpl.language or 'en_US',
                        components=exec_components if exec_components else None
                    )

                    now = timezone.now()
                    if res.get('success'):
                        wamid = res.get('wamid')
                        r.status = 'SENT'
                        r.wamid = wamid or ''
                        r.processed_at = now
                        update_fields = ['status', 'wamid', 'processed_at']
                        if has_ecommerce_cards and not wamid:
                            missing_message_ids += 1
                            r.error_message = 'Meta accepted the message without an ID; button replies cannot be matched.'
                            update_fields.append('error_message')
                            logger.error('E-commerce campaign %s recipient %s has no Meta message ID.', campaign.id, r.id)
                        r.save(update_fields=update_fields)
                        sent += 1

                        local_wallet = charge_client_usage(
                            client=client,
                            category=category,
                            description=f"Campaign '{campaign.name}' broadcast to {r.contact.phone_number}",
                            reference_id=wamid or f"CAMP-{campaign.id}-{r.id}",
                            whatsapp_account=account,
                            is_exempt=is_exempt_from_billing,
                        ) or local_wallet
                    else:
                        r.status = 'FAILED'
                        r.error_message = res.get('error', 'Failed to deliver')
                        r.processed_at = now
                        r.save(update_fields=['status', 'error_message', 'processed_at'])
                        failed += 1
                    if len(recipients) > 25 or has_ecommerce_cards:
                        _time.sleep(0.05)

                campaign.sent_count = sent
                campaign.failed_count = failed
                campaign.status = 'COMPLETED' if failed == 0 else ('FAILED' if sent == 0 else 'COMPLETED')
                campaign.save(update_fields=['sent_count', 'failed_count', 'status'])
                return sent, failed, missing_message_ids
            finally:
                close_old_connections()

        if len(recipients) > 25 or has_ecommerce_cards:
            import threading
            threading.Thread(target=_run_send_loop, daemon=True).start()
            return Response({
                'message': f"Campaign started in background for {len(recipients)} recipients.",
                'campaign': CampaignSerializer(campaign).data,
            })

        sent, failed, missing_message_ids = _run_send_loop()

        response_data = {
            'message': f"Campaign execution completed. {sent} sent, {failed} failed.",
            'campaign': CampaignSerializer(campaign).data
        }
        if missing_message_ids:
            response_data['warning'] = (
                f'{missing_message_ids} message(s) were accepted without a Meta message ID. '
                'Button replies cannot be matched; do not resend without checking delivery.'
            )
        return Response(response_data)

    @action(detail=True, methods=['get'])
    def recipients(self, request, pk=None):
        """
        Returns all recipient logs for a campaign with status filter and phone/name search.
        """
        campaign = self.get_object()
        qs = campaign.recipients.all().select_related('contact').order_by('-id')

        status_filter = request.query_params.get('status')
        if status_filter and status_filter.upper() != 'ALL':
            qs = qs.filter(status=status_filter.upper())

        search = request.query_params.get('search')
        if search:
            from django.db import models as db_models
            qs = qs.filter(
                db_models.Q(contact__phone_number__icontains=search) |
                db_models.Q(contact__name__icontains=search)
            )

        from apps.billing.services import get_client_effective_rates, get_meta_cost_rates
        if campaign.client is None:
            effective_rates = get_meta_cost_rates()
        else:
            effective_rates = get_client_effective_rates(campaign.client)
        serializer = CampaignRecipientSerializer(qs, many=True)
        return Response({
            'campaign_id': campaign.id,
            'campaign_name': campaign.name,
            'status': campaign.status,
            'total_recipients': campaign.total_recipients,
            'sent_count': campaign.sent_count,
            'delivered_count': campaign.delivered_count,
            'failed_count': campaign.failed_count,
            'template_name': campaign.template.name if campaign.template else '',
            'template_category': campaign.template.category if campaign.template else 'MARKETING',
            'effective_rates': {k: str(v) for k, v in effective_rates.items()},
            'created_at': campaign.created_at,
            'total_count': qs.count(),
            'recipients': serializer.data
        })

    @action(detail=False, methods=['post'], url_path='quick_broadcast')
    def quick_broadcast(self, request):
        """
        1-Click WhatsApp Corporate Broadcast & Free Test Message Flow.
        Directly sends interactive button messages or rich WhatsApp announcements
        via Meta Cloud API.
        Supports single test number (Free Test) and bulk audience broadcast (500+ contacts).
        """
        try:
            user = request.user
            client = user.client if hasattr(user, 'client') and user.client else None
            if not client and not user.is_superadmin:
                return Response({'error': 'Client profile not found.'}, status=status.HTTP_400_BAD_REQUEST)

            # Admin login — resolve admin's OWN client, never fall through to a random client
            if not client:
                client_id = request.data.get('client_id')
                if client_id:
                    # Admin sending on behalf of a specific client (e.g. from client management view)
                    client = Client.objects.filter(id=client_id).first()

                if not client and user.is_superadmin:
                    # Admin sending from their OWN account — resolve Admin's platform client
                    # Priority: WhatsApp account that has admin's number → its client
                    admin_account = (
                        WhatsAppAccount.objects.filter(phone_number__contains='99444', connection_status='CONNECTED').first()
                        or WhatsAppAccount.objects.filter(phone_number__contains='99444').first()
                    )
                    if admin_account:
                        client = admin_account.client
                    else:
                        # Fallback: find by platform owner name
                        client = (
                            Client.objects.filter(name__icontains='bit byte').first()
                            or Client.objects.filter(name__icontains='admin').first()
                        )

            if not client:
                return Response({'error': 'Admin client not configured. Please connect a WhatsApp account first.'}, status=status.HTTP_400_BAD_REQUEST)

            data = request.data
            recipient_type = data.get('recipient_type', 'TEST')  # 'TEST' or 'AUDIENCE'
            message_category = str(data.get('message_category', 'MARKETING')).upper()  # 'MARKETING' | 'UTILITY' | 'SERVICE'
            target_number = str(data.get('phone_number', '')).strip()
            target_numbers = data.get('phone_numbers', [])
            service_name = data.get('service_name', 'Business Service')
            header_text = data.get('header_text', '')
            message_body = str(data.get('message', '')).strip()
            buttons = data.get('buttons', [])
            footer_text = data.get('footer_text', 'BitByte WhatsApp Engine')
            image_url = str(data.get('image_url', '') or data.get('media_url', '')).strip()
            template_id = data.get('template_id')

            if not message_body and template_id:
                tpl = MessageTemplate.objects.filter(id=template_id).first()
                if tpl:
                    message_body = tpl.body_text

            if not message_body and message_category != 'SERVICE':
                message_body = 'WhatsApp Template Broadcast'

            # Determine recipient list
            recipients_list = []
            if recipient_type in ['TEST', 'DIRECT', 'SPECIFIC_NUMBERS']:
                if not target_number and not target_numbers:
                    return Response({'error': 'Please provide a valid phone number.'}, status=status.HTTP_400_BAD_REQUEST)
                if isinstance(target_numbers, list) and len(target_numbers) >= 1:
                    recipients_list = [str(n).strip() for n in target_numbers if str(n).strip()]
                elif target_number:
                    recipients_list = [target_number]
                elif target_numbers:
                    recipients_list = [str(target_numbers[0]).strip()]
            else:
                if isinstance(target_numbers, list) and target_numbers:
                    recipients_list = [str(n).strip() for n in target_numbers if str(n).strip()]
                else:
                    contacts = Contact.objects.filter(client=client, status='OPTED_IN')
                    recipients_list = list(contacts.values_list('phone_number', flat=True))
                    if not recipients_list and target_number:
                        recipients_list = [target_number]

            if not recipients_list:
                return Response({'error': 'No eligible contacts found to broadcast. Please add contacts or enter a phone number.'}, status=status.HTTP_400_BAD_REQUEST)

            # Multi-Tenant Strict Phone Number Isolation:
            # 1. Superadmin uses Superadmin's own connected WhatsApp Account.
            # 2. Clients (1 to 1000+) use ONLY their OWN connected WhatsApp Account.
            # ZERO FALLBACK: Never send from any alternative or other tenant's phone number!
            account_id = data.get('whatsapp_account_id') or data.get('account_id')
            account = None

            if account_id:
                account = WhatsAppAccount.objects.filter(id=account_id, client=client, connection_status='CONNECTED').first()
                if not account and user.is_superadmin:
                    account = WhatsAppAccount.objects.filter(id=account_id, connection_status='CONNECTED').first()

            if not account:
                account = (
                    WhatsAppAccount.objects.filter(client=client, is_default=True, connection_status='CONNECTED').first()
                    or WhatsAppAccount.objects.filter(client=client, connection_status='CONNECTED').first()
                )

            if not account or not account.phone_number_id:
                sender_name = client.name if client else ('Admin' if user.is_superadmin else 'your organization')
                return Response({
                    'error': f'No connected WhatsApp Business phone number found for {sender_name}. Outbound messages can strictly only be dispatched from your own verified number. Please connect your WhatsApp account first.'
                }, status=status.HTTP_400_BAD_REQUEST)

            target_phone_number_id = account.phone_number_id
            access_token = account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
            waba_id = account.waba_id or getattr(settings, 'META_WABA_ID', '')

            meta_client = MetaCloudAPIClient(
                phone_number_id=target_phone_number_id,
                access_token=access_token,
                waba_id=waba_id
            )

            if not meta_client.is_configured:
                sender_num = account.display_phone_number or account.phone_number or 'connected number'
                return Response({
                    'error': f'WhatsApp Cloud API credentials for {sender_num} ({account.business_name}) are not active. Outbound messages can strictly only be dispatched from this verified number.'
                }, status=status.HTTP_400_BAD_REQUEST)

            # Platform Superadmin has direct unlimited gateway access
            from apps.billing.services import get_rate_breakdown, require_positive_wallet

            is_exempt_from_billing = user.is_superadmin
            rate_per_msg, _, _ = get_rate_breakdown(client, message_category)
            required_funds = Decimal('0.00') if is_exempt_from_billing else (rate_per_msg * len(recipients_list))

            ok, wallet, err_msg = require_positive_wallet(
                client,
                min_amount=required_funds if required_funds > 0 else Decimal('0.01'),
                is_superadmin=is_exempt_from_billing,
                action_label='send WhatsApp messages',
            )
            if not ok:
                return Response({
                    'error': err_msg,
                    'required_funds': str(required_funds),
                    'wallet_balance': str(wallet.balance if wallet else '0.00'),
                }, status=status.HTTP_402_PAYMENT_REQUIRED)

            # Format button labels
            button_labels = []
            if isinstance(buttons, list):
                for b in buttons:
                    if isinstance(b, dict):
                        button_labels.append(b.get('label') or b.get('text') or str(b))
                    elif isinstance(b, str) and b.strip():
                        button_labels.append(b.strip())
            elif isinstance(buttons, str) and buttons.strip():
                button_labels = [b.strip() for b in buttons.split(',') if b.strip()]

            button_str = ','.join(button_labels[:3])

            # Resolve Template
            template_id = data.get('template_id')
            template_variables = data.get('template_variables', [])
            header_media_url = str(data.get('header_media_url', '') or image_url).strip()

            template = None
            if template_id:
                template = MessageTemplate.objects.filter(id=template_id, client=client).first() or MessageTemplate.objects.filter(id=template_id).first()

            if not template and message_category != 'SERVICE':
                preferred_tpl_name = (
                    'bitbyte_utility_update' if message_category == 'UTILITY'
                    else 'bitbyte_offer' if message_category == 'MARKETING'
                    else 'quick_service_broadcast'
                )
                template = (
                    MessageTemplate.objects.filter(client=client, name=preferred_tpl_name).first()
                    or MessageTemplate.objects.filter(client=client, category=message_category, status='APPROVED').first()
                    or MessageTemplate.objects.filter(category=message_category, status='APPROVED').first()
                    or MessageTemplate.objects.filter(name=preferred_tpl_name).first()
                    or MessageTemplate.objects.filter(client=client).first()
                    or MessageTemplate.objects.first()
                )

            if not template:
                template, _ = MessageTemplate.objects.get_or_create(
                    client=client,
                    name='quick_service_broadcast',
                    defaults={
                        'category': 'MARKETING',
                        'language': 'en_US',
                        'body_text': message_body,
                        'status': 'APPROVED'
                    }
                )

            # Auto-resolve header media if template requires an IMAGE/DOCUMENT header but none was explicitly supplied
            if template and template.header_type in ['IMAGE', 'DOCUMENT', 'VIDEO'] and not header_media_url:
                from apps.media_library.models import MarketingImage
                fallback_img = (
                    MarketingImage.objects.filter(client=client).order_by('-created_at').first()
                    or MarketingImage.objects.order_by('-created_at').first()
                )
                if fallback_img:
                    header_media_url = fallback_img.cloudinary_url or fallback_img.webp_url

            campaign_name = f"{template.name if template else service_name} - {timezone.now().strftime('%d %b %H:%M')}"
            campaign = Campaign.objects.create(
                client=client,
                whatsapp_account=account,
                template=template,
                name=campaign_name,
                status='IN_PROGRESS',
                total_recipients=len(recipients_list),
                template_params={
                    'message_category': message_category,
                    'template_id': template.id if template else None,
                    'template_name': template.name if template else None,
                },
            )

            def _process_quick_broadcast():
                from django.db import close_old_connections
                close_old_connections()
                local_sent = 0
                local_failed = 0
                local_wallet = wallet
                local_results = []
                for phone in recipients_list:
                    try:
                        digits = ''.join(c for c in str(phone) if c.isdigit())
                        cleaned_phone = ('91' + digits) if len(digits) == 10 else digits
                        res = None

                        if meta_client.is_configured:
                            formatted_body = message_body
                            if button_labels:
                                formatted_body += '\n\n*Quick Actions:*\n' + '\n'.join([f'[{i+1}] {btn}' for i, btn in enumerate(button_labels)])
                            full_message = f'*{header_text or service_name}*\n\n{formatted_body}\n\n_{footer_text}_'

                            if message_category == 'SERVICE':
                                # Service Window Reply (FREE when customer messaged in last 24h)
                                if image_url:
                                    res = meta_client.send_image_message(
                                        to_phone_number=cleaned_phone,
                                        image_url=image_url,
                                        caption=full_message
                                    )
                                    if res and res.get('success') and button_labels:
                                        meta_client.send_interactive_buttons(
                                            to_phone_number=cleaned_phone,
                                            body_text='Please choose an option below:',
                                            buttons=button_labels
                                        )
                                elif button_labels:
                                    res = meta_client.send_interactive_buttons(
                                        to_phone_number=cleaned_phone,
                                        body_text=formatted_body,
                                        buttons=button_labels,
                                        header_text=header_text or service_name,
                                        footer_text=footer_text
                                    )
                                else:
                                    res = meta_client.send_text_message(
                                        to_phone_number=cleaned_phone,
                                        text_content=full_message
                                    )
                            elif template and template.status == 'APPROVED':
                                # Official Meta Approved Template Dispatch
                                import re as _re

                                components = []

                                # --- HEADER component ---
                                if template.header_type in ['IMAGE', 'DOCUMENT', 'VIDEO'] and header_media_url:
                                    param_type = template.header_type.lower()
                                    # Meta requires JPEG/PNG for image headers - convert WebP on the fly
                                    active_media_url = header_media_url.replace('f_webp', 'f_jpg')
                                    if param_type == 'image' and active_media_url.lower().endswith('.webp'):
                                        if 'res.cloudinary.com/' in active_media_url and '/upload/' in active_media_url and '/upload/f_' not in active_media_url:
                                            active_media_url = active_media_url.replace('/upload/', '/upload/f_jpg,q_auto:good/', 1)
                                        else:
                                            active_media_url = active_media_url[:-5] + '.jpg'
                                    media_param = {'link': active_media_url}
                                    if param_type == 'image':
                                        up_img = meta_client.upload_carousel_image(active_media_url)
                                        if up_img.get('success') and up_img.get('id'):
                                            media_param = {'id': up_img['id']}
                                    if param_type == 'document':
                                        doc_filename = data.get('document_filename', 'Document.pdf')
                                        media_param['filename'] = doc_filename
                                        try:
                                            import requests as _req
                                            dl = _req.get(active_media_url, timeout=30)
                                            if dl.status_code == 200 and dl.content:
                                                mime = 'application/pdf' if doc_filename.lower().endswith('.pdf') or active_media_url.lower().endswith('.pdf') else 'application/octet-stream'
                                                up = _req.post(
                                                    f"{meta_client.base_url}/{account.phone_number_id}/media",
                                                    headers={'Authorization': f'Bearer {meta_client.access_token}'},
                                                    data={'messaging_product': 'whatsapp', 'type': mime},
                                                    files={'file': (doc_filename, dl.content, mime)},
                                                    timeout=30,
                                                )
                                                if up.status_code in (200, 201) and up.json().get('id'):
                                                    media_param = {'id': up.json()['id'], 'filename': doc_filename}
                                        except Exception:
                                            pass
                                    components.append({
                                        'type': 'header',
                                        'parameters': [{'type': param_type, param_type: media_param}]
                                    })
                                elif template.header_type == 'TEXT':
                                    # Only send header component if header template itself has a {{1}} variable
                                    header_vars = _re.findall(r'\{\{(\d+)\}\}', template.header_text or '')
                                    if header_vars:
                                        hdr_val = str(data.get('header_variable') or header_text or template.header_text or '')
                                        if hdr_val.strip():
                                            components.append({
                                                'type': 'header',
                                                'parameters': [{'type': 'text', 'text': hdr_val}]
                                            })
                                    # If header has NO variables, don't send any header component (Meta doesn't want it)

                                # --- BODY component ---
                                # Count how many {{N}} placeholders the template body actually has
                                body_var_nums = _re.findall(r'\{\{(\d+)\}\}', template.body_text or '')
                                expected_body_params = len(set(body_var_nums))

                                # Build body_vals from what frontend sent
                                body_vals = []
                                if isinstance(template_variables, list):
                                    body_vals = [str(v) for v in template_variables if str(v).strip()]
                                elif isinstance(template_variables, dict):
                                    body_vals = [
                                        str(template_variables[k])
                                        for k in sorted(template_variables.keys(), key=lambda x: int(x) if str(x).isdigit() else 99)
                                        if str(template_variables[k]).strip()
                                    ]

                                if expected_body_params > 0:
                                    # Pad with placeholder text if user didn't fill some variables
                                    while len(body_vals) < expected_body_params:
                                        body_vals.append('—')
                                    # Trim to exact expected count (never send more than expected)
                                    body_vals = body_vals[:expected_body_params]
                                    components.append({
                                        'type': 'body',
                                        'parameters': [{'type': 'text', 'text': v} for v in body_vals]
                                    })
                                # If template has 0 body variables → send NO body component (Meta rejects extra params too)

                                res = meta_client.send_template_message(
                                    to_phone_number=cleaned_phone,
                                    template_name=template.name,
                                    language_code=template.language or 'en_US',
                                    components=components if components else None
                                )
                            elif message_category == 'UTILITY':
                                # Utility Template Dispatch (~₹0.12/msg)
                                res = meta_client.send_utility_update_template(
                                    to_phone_number=cleaned_phone,
                                    body_text=formatted_body,
                                    image_url=image_url if image_url else None
                                )
                            else:
                                # Marketing Broadcast (Default)
                                if not image_url:
                                    res = {
                                        'success': False,
                                        'error': 'Marketing template requires an image or select an approved template.'
                                    }
                                else:
                                    res = meta_client.send_marketing_offer_template(
                                        to_phone_number=cleaned_phone,
                                        body_text=formatted_body,
                                        image_url=image_url
                                    )
                        else:
                            res = {
                                'success': False,
                                'error': 'Meta WhatsApp Cloud API credentials are not configured or inactive. Messages can strictly only be dispatched from your official verified WhatsApp Business number (+91 99444 95366).'
                            }

                        # Create CampaignRecipient immediately so fast Meta webhooks never miss the record
                        cr_obj = None
                        try:
                            from apps.campaigns.models import CampaignRecipient
                            contact, _ = Contact.objects.get_or_create(
                                client=client,
                                phone_number=cleaned_phone,
                                defaults={'name': cleaned_phone, 'status': 'OPTED_IN'}
                            )
                            cr_obj = CampaignRecipient.objects.create(
                                campaign=campaign,
                                contact=contact,
                                status='SENT' if (res and res.get('success')) else 'FAILED',
                                wamid=res.get('wamid', '') if res else '',
                                error_message=res.get('error') if (res and not res.get('success')) else '',
                                processed_at=timezone.now()
                            )
                        except Exception as cr_err:
                            logger.warning(f"Failed to record CampaignRecipient: {cr_err}")

                        # Check for Meta Cloud API immediate webhook status (delivery / read / rejection)
                        if res and res.get('success'):
                            meta_wamid = res.get('wamid')
                            if meta_wamid and len(recipients_list) == 1:
                                import time
                                from apps.whatsapp.models import WebhookEvent
                                for _ in range(12):
                                    time.sleep(0.5)
                                    wh_event = WebhookEvent.objects.filter(payload__icontains=meta_wamid).order_by('-id').first()
                                    if wh_event and isinstance(wh_event.payload, dict):
                                        errors = wh_event.payload.get('errors')
                                        if errors and len(errors) > 0:
                                            err = errors[0]
                                            err_code = err.get('code')
                                            if err_code == 131049:
                                                res['error'] = 'Meta Ecosystem Notice (Error 131049): Meta blocked delivery of this Marketing message to protect user experience. To reach this customer directly, please switch to the Utility Notification tab (₹0.12) which has 100% guaranteed delivery.'
                                            elif err_code == 131047:
                                                res['error'] = 'Meta Error 131047: Customer has not replied in the last 24 hours. Service window is closed. Please send from the Utility tab.'
                                            elif err_code == 131026:
                                                res['error'] = 'Meta Error 131026: Message undeliverable. The recipient phone number may not be active on WhatsApp.'
                                            else:
                                                res['error'] = f"Meta Error {err_code}: {err.get('message') or err.get('title') or 'Message delivery rejected by Meta'}"
                                            res['success'] = False
                                            if cr_obj:
                                                cr_obj.status = 'FAILED'
                                                cr_obj.error_message = res['error']
                                                cr_obj.save(update_fields=['status', 'error_message'])
                                            break
                                        elif wh_event.payload.get('status') in ['delivered', 'read']:
                                            res['delivered'] = True
                                            if cr_obj:
                                                cr_obj.status = 'READ' if wh_event.payload.get('status') == 'read' else 'DELIVERED'
                                                cr_obj.processed_at = cr_obj.processed_at or timezone.now()
                                                cr_obj.save(update_fields=['status', 'processed_at'])
                                            break

                        local_results.append({'phone': cleaned_phone, 'result': res})

                        if res and res.get('success'):
                            local_sent += 1
                            from apps.billing.services import charge_client_usage

                            local_wallet = charge_client_usage(
                                client=client,
                                category=message_category,
                                description=f'{message_category} Broadcast: {campaign_name} to {cleaned_phone} (Rate: ₹{rate_per_msg})',
                                reference_id=res.get('wamid') or f'WA-{int(timezone.now().timestamp())}-{local_sent}',
                                whatsapp_account=account,
                                is_exempt=is_exempt_from_billing,
                            ) or local_wallet
                        else:
                            local_failed += 1
                        local_results.append({'phone': cleaned_phone, 'result': res})
                    except Exception as phone_err:
                        logger.error('Failed to send to %s in quick_broadcast: %s', phone, phone_err)
                        local_failed += 1

                delivered_count = campaign.recipients.filter(status__in=['DELIVERED', 'READ']).count()
                read_count = campaign.recipients.filter(status='READ').count()
                campaign.sent_count = local_sent
                campaign.delivered_count = delivered_count
                campaign.read_count = read_count
                campaign.failed_count = local_failed
                campaign.status = 'COMPLETED' if local_failed == 0 else ('FAILED' if local_sent == 0 else 'COMPLETED')
                campaign.save(update_fields=['sent_count', 'delivered_count', 'read_count', 'failed_count', 'status'])
                close_old_connections()
                return local_sent, local_failed, local_wallet, local_results

            if len(recipients_list) > 5:
                import threading
                campaign.status = 'SENDING'
                campaign.save(update_fields=['status'])
                threading.Thread(target=_process_quick_broadcast, daemon=True).start()
                return Response({
                    'success': True,
                    'delivered': False,
                    'message': f'Bulk broadcast started in background for {len(recipients_list)} recipients! Track live progress in Delivery Logs.',
                    'sent_count': 0,
                    'failed_count': 0,
                    'campaign_id': campaign.id,
                    'wallet_balance': str(wallet.balance),
                }, status=status.HTTP_200_OK)

            sent_count, failed_count, wallet, gateway_results = _process_quick_broadcast()

            last_error = None
            if gateway_results:
                last_res = gateway_results[0].get('result') or {}
                if not last_res.get('success'):
                    last_error = last_res.get('error') or last_res.get('response')

            is_confirmed_delivered = any(r.get('result', {}).get('delivered') for r in gateway_results)

            return Response({
                'success': sent_count > 0,
                'delivered': is_confirmed_delivered,
                'message': (
                    f'WhatsApp message confirmed delivered to {sent_count} recipient(s)!'
                    if is_confirmed_delivered
                    else (
                        f'Message successfully dispatched to Meta Cloud API for {sent_count} recipient(s)!'
                        if sent_count > 0
                        else f'WhatsApp Gateway delivery error: {last_error or "Message could not be delivered."}'
                    )
                ),
                'error': last_error if sent_count == 0 else None,
                'sent_count': sent_count,
                'failed_count': failed_count,
                'campaign_id': campaign.id,
                'wallet_balance': str(wallet.balance),
                'gateway_status': gateway_results[0] if gateway_results else None
            }, status=status.HTTP_200_OK if sent_count > 0 else status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            logger.exception('Error in quick_broadcast: %s', e)
            return Response({
                'success': False,
                'error': f'Server error: {str(e)}',
                'traceback': traceback.format_exc()
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
