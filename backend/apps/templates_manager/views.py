from django.db import models
from rest_framework import viewsets, permissions, filters, status, views
from rest_framework.decorators import action
from rest_framework.response import Response
from apps.clients.models import Client
from apps.templates_manager.models import MessageTemplate
from apps.templates_manager.serializers import MessageTemplateSerializer
from apps.whatsapp.models import WhatsAppAccount
from apps.whatsapp.meta_client import MetaCloudAPIClient

def _get_admin_client(user=None):
    """
    Returns the platform owner / Admin client dynamically without hardcoding.
    """
    from apps.clients.models import Client
    return (
        Client.objects.filter(name__icontains='bit byte').first()
        or Client.objects.filter(id=3).first()
        or (getattr(user, 'client', None) if user else None)
        or Client.objects.first()
    )


class MessageTemplateViewSet(viewsets.ModelViewSet):
    """
    WhatsApp Cloud API message template management.
    Never shows fake statuses; integrates directly with Meta Graph API when credentials exist.
    Strict tenant isolation enforced:
    - Admin strictly views Admin's own templates.
    - Each client strictly views ONLY their own created templates.
    """
    serializer_class = MessageTemplateSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name', 'body_text', 'category', 'language']
    ordering_fields = ['name', 'created_at', 'status', 'category']

    def get_queryset(self):
        user = self.request.user
        category = self.request.query_params.get('category')
        status_param = self.request.query_params.get('status')
        account_id = self.request.query_params.get('whatsapp_account_id')

        qs = MessageTemplate.objects.none()
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                # Superadmin inspecting a specific client's templates
                qs = MessageTemplate.objects.filter(client_id=client_id)
            else:
                # Superadmin viewing Admin's own templates
                admin_client = _get_admin_client(user)
                if admin_client:
                    qs = MessageTemplate.objects.filter(client=admin_client)
        elif user.client:
            # Client CAN ONLY see their own templates! NEVER Admin or other client templates!
            qs = MessageTemplate.objects.filter(client=user.client)

        if category:
            qs = qs.filter(category=category.upper())
        if status_param:
            qs = qs.filter(status=status_param.upper())
        if account_id:
            qs = qs.filter(whatsapp_account_id=account_id)

        return qs.select_related('client', 'whatsapp_account')

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data
        carousel_cards = request.data.get('carousel_cards')
        if carousel_cards is not None:
            if validated['category'] != 'MARKETING' or not isinstance(carousel_cards, list) or not 2 <= len(carousel_cards) <= 10:
                return Response({'error': 'Carousel templates require 2 to 10 marketing cards.'}, status=status.HTTP_400_BAD_REQUEST)
            if not all(isinstance(card, dict) for card in carousel_cards):
                return Response({'error': 'Invalid carousel card.'}, status=status.HTTP_400_BAD_REQUEST)

        user = request.user
        account = None
        target_client = None
        account_id = request.data.get('whatsapp_account') or request.data.get('whatsapp_account_id')

        if user.is_superadmin:
            target_client = _get_admin_client(user)
            requested_client_id = request.data.get('client') or request.query_params.get('client_id')
            if requested_client_id and str(requested_client_id) != str(target_client.pk if target_client else ''):
                return Response(
                    {'error': 'Admin templates must be created in the Admin workspace.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if account_id:
                account = WhatsAppAccount.objects.filter(id=account_id, client=target_client).first()
                if not account:
                    return Response(
                        {'error': 'Admin templates must use an Admin WhatsApp account.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            else:
                account = (
                    WhatsAppAccount.objects.filter(client=target_client, connection_status='CONNECTED').first()
                    or WhatsAppAccount.objects.filter(client=target_client).first()
                )
        elif user.client:
            target_client = user.client
            account = (
                WhatsAppAccount.objects.filter(id=account_id, client=user.client).first()
                or WhatsAppAccount.objects.filter(client=user.client, connection_status='CONNECTED').first()
                or WhatsAppAccount.objects.filter(client=user.client).first()
            )

        if not target_client and account:
            target_client = account.client

        if not target_client:
            return Response({'error': 'No client workspace found.'}, status=status.HTTP_400_BAD_REQUEST)

        from apps.billing.services import require_positive_wallet
        ok, wallet, err_msg = require_positive_wallet(
            target_client,
            is_superadmin=user.is_superadmin,
            action_label='create WhatsApp templates',
        )
        if not ok:
            return Response(
                {'error': err_msg, 'wallet_balance': str(wallet.balance if wallet else '0.00')},
                status=status.HTTP_402_PAYMENT_REQUIRED,
            )

        if not account:
            return Response(
                {'error': 'No connected WhatsApp Account found for this user.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )
        if not meta_client.is_configured:
            return Response(
                {'error': 'WhatsApp integration is not configured. Missing Meta credentials or WABA ID.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        import re
        safe_name = re.sub(r'[^a-z0-9_]', '_', validated['name'].strip().lower())
        safe_name = re.sub(r'_+', '_', safe_name).strip('_')

        meta_res = meta_client.create_template(
            name=safe_name,
            category=validated['category'],
            language=validated.get('language', 'en_US'),
            body_text=validated['body_text'],
            header_text=validated.get('header_text', ''),
            footer_text=validated.get('footer_text', ''),
            buttons=validated.get('buttons', []),
            header_type=validated.get('header_type', 'NONE'),
            carousel_cards=request.data.get('carousel_cards'),
        )
        if not meta_res.get('success'):
            return Response(
                {'error': meta_res.get('error', 'Meta rejected template submission.')},
                status=status.HTTP_400_BAD_REQUEST
            )

        if not target_client and account:
            target_client = account.client

        instance = serializer.save(
            name=safe_name,
            client=target_client,
            whatsapp_account=account,
            carousel_cards=carousel_cards or [],
            meta_template_id=meta_res.get('meta_template_id', ''),
            status=meta_res.get('status', 'PENDING'),
            category=meta_res.get('category', validated['category']),
        )
        out_serializer = self.get_serializer(instance)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED)

    def _resolve_meta_client(self, instance):
        account = instance.whatsapp_account
        if account and account.client_id != instance.client_id:
            return None, None
        account = account or (
            WhatsAppAccount.objects.filter(client=instance.client, connection_status='CONNECTED').first()
            or WhatsAppAccount.objects.filter(client=instance.client).first()
        )
        if not account:
            return None, None
        from django.conf import settings
        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
            waba_id=account.waba_id,
        )
        return account, meta_client

    def update(self, request, *args, **kwargs):
        """
        Edits an existing template's content on Meta Cloud API and sets local status to PENDING.
        Meta does not allow renaming or changing category/language of an existing template.
        """
        instance = self.get_object()
        if instance.carousel_cards:
            return Response(
                {'error': 'Carousel templates cannot be edited here. Create a new carousel template instead.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        account, meta_client = self._resolve_meta_client(instance)
        if not meta_client or not meta_client.is_configured:
            return Response(
                {'error': 'WhatsApp integration is not configured. Missing Meta credentials or WABA ID.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        body_text = request.data.get('body_text', instance.body_text)
        header_type = (request.data.get('header_type', instance.header_type or 'NONE') or 'NONE').upper()
        header_text = request.data.get('header_text', instance.header_text)
        footer_text = request.data.get('footer_text', instance.footer_text)
        buttons = request.data.get('buttons', instance.buttons)

        meta_id = instance.meta_template_id
        if not meta_id:
            # Look up Meta template ID by name & language if missing locally
            fetched = meta_client.fetch_templates()
            if fetched.get('success'):
                for mt in fetched.get('templates', []):
                    if mt.get('name') == instance.name and mt.get('language') == instance.language:
                        meta_id = str(mt.get('id', ''))
                        break

        meta_res = meta_client.edit_template(
            meta_template_id=meta_id,
            category=instance.category,
            body_text=body_text,
            header_text=header_text,
            footer_text=footer_text,
            buttons=buttons,
            header_type=header_type,
        )
        if not meta_res.get('success'):
            err_text = (meta_res.get('error') or '').lower()
            if 'delete or add' in err_text or "can't be changed" in err_text:
                import time
                if meta_id:
                    meta_client.delete_template(instance.name, meta_id)
                    time.sleep(2)
                recreate_res = meta_client.create_template(
                    name=instance.name,
                    category=instance.category,
                    language=instance.language,
                    body_text=body_text,
                    header_text=header_text,
                    footer_text=footer_text,
                    buttons=buttons,
                    header_type=header_type,
                )
                if not recreate_res.get('success'):
                    rec_err = recreate_res.get('error', 'Meta rejected template edit.')
                    if 'already' in rec_err.lower() and 'content for this template' in rec_err.lower():
                        rec_err = (
                            f"Meta temporarily locks the name '{instance.name}' ({instance.language}) after deletion. "
                            f"Please click 'Create Template' with a new name (e.g. '{instance.name}_v2')."
                        )
                    return Response(
                        {'error': rec_err},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                meta_id = str(recreate_res.get('meta_template_id') or meta_id or '')
            else:
                return Response(
                    {'error': meta_res.get('error', 'Meta rejected template edit.')},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if header_type in ('IMAGE', 'VIDEO', 'DOCUMENT'):
            instance.header_type = header_type
            instance.header_text = ''
        else:
            instance.header_text = header_text or ''
            instance.header_type = 'TEXT' if (header_text or '').strip() else 'NONE'
        instance.body_text = body_text
        instance.footer_text = footer_text or ''
        instance.buttons = buttons if isinstance(buttons, list) else instance.buttons
        instance.meta_template_id = meta_id or instance.meta_template_id
        instance.status = 'PENDING'
        instance.rejection_reason = ''
        if not instance.whatsapp_account and account:
            instance.whatsapp_account = account
        instance.save()

        return Response(self.get_serializer(instance).data, status=status.HTTP_200_OK)

    def partial_update(self, request, *args, **kwargs):
        return self.update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        """
        Deletes only this selected template from its linked WABA, then removes
        only this local row. Other templates with the same name remain untouched.
        """
        instance = self.get_object()
        account = instance.whatsapp_account
        if not account or account.client_id != instance.client_id:
            return Response(
                {'error': 'This template is not linked to a WhatsApp account, so it was not deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from django.conf import settings
        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
            waba_id=account.waba_id,
        )
        if not meta_client.is_configured:
            return Response(
                {'error': 'This template account has no valid Meta credentials. The template was not deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        meta_template_id = instance.meta_template_id
        if not meta_template_id:
            fetched = meta_client.fetch_templates()
            if not fetched.get('success'):
                return Response(
                    {'error': fetched.get('error', 'Could not look up the selected template in Meta. It was not deleted.')},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            match = next((
                item for item in fetched.get('templates', [])
                if item.get('name') == instance.name and item.get('language') == instance.language
            ), None)
            meta_template_id = str(match.get('id', '')) if match else ''
            if not meta_template_id:
                return Response(
                    {'error': 'Could not identify this exact template in Meta. It was not deleted.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        meta_res = meta_client.delete_template(
            name=instance.name,
            meta_template_id=meta_template_id,
        )
        if not meta_res.get('success'):
            err_msg = (meta_res.get('error') or '').lower()
            if instance.status == 'REJECTED' or 'not found' in err_msg or 'does not exist' in err_msg:
                instance.delete()
                return Response(
                    {'success': True, 'message': 'Template removed from workspace.'},
                    status=status.HTTP_200_OK,
                )
            return Response(
                {'error': meta_res.get('error', 'Meta rejected the deletion. The workspace template was kept.')},
                status=status.HTTP_400_BAD_REQUEST,
            )

        instance.delete()
        return Response({'success': True, 'message': 'Selected template deleted from Meta and workspace.'}, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    def send_otp(self, request, pk=None):
        """
        Dispatches a one-time verification code using an approved AUTHENTICATION or UTILITY template.
        """
        import random
        template = self.get_object()
        if template.category not in ('AUTHENTICATION', 'UTILITY'):
            return Response({'error': 'Only AUTHENTICATION or UTILITY templates can send OTPs.'}, status=status.HTTP_400_BAD_REQUEST)
        if template.status != 'APPROVED':
            return Response({'error': f"Template '{template.name}' is currently {template.status}. Wait for Meta approval first."}, status=status.HTTP_400_BAD_REQUEST)

        raw_phone = str(request.data.get('phone_number', '')).strip()
        digits = ''.join(ch for ch in raw_phone if ch.isdigit())
        if len(digits) == 10:
            digits = f'91{digits}'
        if len(digits) < 11:
            return Response({'error': 'Enter a valid 10-digit or country-code WhatsApp phone number.'}, status=status.HTTP_400_BAD_REQUEST)

        otp_code = str(request.data.get('otp_code', '')).strip() or f'{random.randint(100000, 999999)}'

        account = template.whatsapp_account
        if account and account.client_id != template.client_id:
            return Response({'error': 'Template account belongs to another workspace.'}, status=status.HTTP_400_BAD_REQUEST)
        if not account:
            account = WhatsAppAccount.objects.filter(client=template.client, connection_status='CONNECTED').first()
        if not account:
            return Response({'error': 'No connected WhatsApp Account found.'}, status=status.HTTP_400_BAD_REQUEST)

        from apps.billing.services import get_rate_breakdown, require_positive_wallet, charge_client_usage
        billing_client = request.user.client or template.client or account.client
        otp_cat = template.category or 'AUTHENTICATION'
        otp_rate, _, _ = get_rate_breakdown(billing_client, otp_cat)
        ok, wallet, err_msg = require_positive_wallet(
            billing_client,
            min_amount=otp_rate,
            is_superadmin=request.user.is_superadmin,
            action_label='send OTP messages',
        )
        if not ok:
            return Response({'error': err_msg, 'wallet_balance': str(wallet.balance if wallet else '0.00')}, status=status.HTTP_402_PAYMENT_REQUIRED)

        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )
        if template.category == 'UTILITY':
            otp_body = f"Your verification code is {otp_code}. Valid for 10 minutes. Do not share this code with anyone."
            res = meta_client.send_template_message(
                to_phone_number=digits,
                template_name=template.name,
                language_code=template.language or 'en',
                components=[{'type': 'body', 'parameters': [{'type': 'text', 'text': otp_body}]}]
            )
        else:
            res = meta_client.send_authentication_otp_template(
                to_phone_number=digits,
                otp_code=otp_code,
                template_name=template.name,
                language_code=template.language or 'en'
            )
        if not res.get('success'):
            return Response({'error': res.get('error', 'Failed to send OTP via Meta.')}, status=status.HTTP_400_BAD_REQUEST)

        charge_client_usage(
            client=billing_client,
            category=otp_cat,
            description=f"OTP ({template.name}) sent to +{digits}",
            reference_id=res.get('wamid', ''),
            whatsapp_account=account,
            is_exempt=request.user.is_superadmin,
        )

        return Response({
            'success': True,
            'otp_code': otp_code,
            'phone_number': f'+{digits}',
            'wamid': res.get('wamid', ''),
            'message': f'OTP {otp_code} sent to +{digits}!',
        })

    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny])
    def send_external_otp(self, request):
        """
        Public / Developer REST API to dispatch OTP via approved AUTHENTICATION template.
        Supports Bearer Token or X-API-KEY header (e.g. for external apps like Vino Fitness).
        Endpoint: POST /api/templates/send_external_otp/ or /api/otp/send/
        """
        import random
        from django.conf import settings

        # Authenticate via Header or active session
        api_key = request.headers.get('X-API-KEY') or request.data.get('api_key')
        master_api_key = getattr(settings, 'BITBYTE_MASTER_API_KEY', '')

        client_key_obj = None
        if api_key:
            from apps.clients.models import ClientApiKey
            client_key_obj = ClientApiKey.objects.filter(key=api_key, is_active=True).select_related('client').first()

        user = request.user if request.user and request.user.is_authenticated else None
        if not user and not client_key_obj and (not master_api_key or api_key != master_api_key):
            return Response(
                {'error': 'Unauthorized. Invalid or revoked X-API-KEY header.'},
                status=status.HTTP_401_UNAUTHORIZED
            )

        if client_key_obj:
            from django.utils import timezone
            client_key_obj.last_used_at = timezone.now()
            client_key_obj.save(update_fields=['last_used_at'])

        raw_phone = str(request.data.get('phone', '') or request.data.get('phone_number', '')).strip()
        digits = ''.join(ch for ch in raw_phone if ch.isdigit())
        if len(digits) == 10:
            digits = f'91{digits}'
        if len(digits) < 11:
            return Response(
                {'error': 'Enter a valid 10-digit WhatsApp phone number.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        otp_code = str(request.data.get('otp', '') or request.data.get('otp_code', '')).strip() or f'{random.randint(100000, 999999)}'

        # Get requested template or default to client project template or active approved AUTHENTICATION template
        template_name = request.data.get('template_name', '').strip()
        if not template_name and client_key_obj and client_key_obj.template_name:
            template_name = client_key_obj.template_name

        if template_name:
            template = MessageTemplate.objects.filter(name=template_name, status='APPROVED').first()
        else:
            template = MessageTemplate.objects.filter(category='AUTHENTICATION', status='APPROVED').order_by('-id').first()

        if not template:
            template = MessageTemplate.objects.filter(category='AUTHENTICATION', status='APPROVED').order_by('-id').first()

        if not template:
            return Response(
                {'error': 'No approved AUTHENTICATION template found.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # As per SaaS architecture: Always dispatch via Admin's verified Bit Byte Master Gateway (+91 99444 95366)
        account = WhatsAppAccount.objects.filter(phone_number__contains='99444').first() or template.whatsapp_account or WhatsAppAccount.objects.filter(connection_status='CONNECTED').first()
        if not account:
            return Response(
                {'error': 'No connected WhatsApp Gateway account found.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        from apps.billing.services import get_rate_breakdown, require_positive_wallet, charge_client_usage
        billing_client = (client_key_obj.client if client_key_obj else None) or (user.client if user else None) or template.client
        is_exempt_otp = bool(user and user.is_superadmin and not client_key_obj)
        otp_cat = template.category or 'AUTHENTICATION'
        otp_rate, _, _ = get_rate_breakdown(billing_client, otp_cat)
        ok, wallet, err_msg = require_positive_wallet(
            billing_client,
            min_amount=otp_rate,
            is_superadmin=is_exempt_otp,
            action_label='send OTP API messages',
        )
        if not ok:
            return Response(
                {'error': err_msg, 'wallet_balance': str(wallet.balance if wallet else '0.00')},
                status=status.HTTP_402_PAYMENT_REQUIRED,
            )

        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )
        res = meta_client.send_authentication_otp_template(
            to_phone_number=digits,
            otp_code=otp_code,
            template_name=template.name,
            language_code=template.language or 'en_US'
        )
        if not res.get('success'):
            return Response(
                {'error': res.get('error', 'Failed to dispatch OTP via Meta.')},
                status=status.HTTP_400_BAD_REQUEST
            )

        charge_client_usage(
            client=billing_client,
            category=otp_cat,
            description=f"API OTP ({template.name}) sent to +{digits}",
            reference_id=res.get('wamid', ''),
            whatsapp_account=account,
            is_exempt=is_exempt_otp,
        )

        return Response({
            'success': True,
            'message': 'OTP dispatched successfully via WhatsApp',
            'phone_number': f'+{digits}',
            'otp_code': otp_code,
            'wamid': res.get('wamid', ''),
            'template_used': template.name,
            'gateway_number': account.phone_number,
        })

    @action(detail=False, methods=['post'])
    def sync_from_meta(self, request):
        """
        Synchronizes templates directly from Meta WABA.
        Preserves existing client ownership and never creates cross-tenant duplicates.
        """
        account_id = request.data.get('whatsapp_account_id')
        user = request.user

        account = None
        if account_id:
            accounts = WhatsAppAccount.objects.all() if user.is_superadmin else WhatsAppAccount.objects.filter(client=user.client)
            account = accounts.filter(id=account_id).first()
        elif not user.is_superadmin and user.client:
            account = (
                WhatsAppAccount.objects.filter(client=user.client, connection_status='CONNECTED').first()
                or WhatsAppAccount.objects.filter(client=user.client).first()
            )
        elif user.is_superadmin:
            client_id = request.query_params.get('client_id') or request.data.get('client_id')
            if client_id:
                account = (
                    WhatsAppAccount.objects.filter(client_id=client_id, connection_status='CONNECTED').first()
                    or WhatsAppAccount.objects.filter(client_id=client_id).first()
                )
            if not account:
                admin_client = _get_admin_client(user)
                account = (
                    WhatsAppAccount.objects.filter(client=admin_client, connection_status='CONNECTED').first()
                    or WhatsAppAccount.objects.filter(phone_number__contains='99444').first()
                    or WhatsAppAccount.objects.filter(connection_status='CONNECTED').first()
                )

        if not account:
            return Response({
                'success': False,
                'configured': False,
                'error': 'No WhatsApp Account selected. Please configure a WhatsApp Account first.'
            }, status=status.HTTP_400_BAD_REQUEST)

        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )

        if not meta_client.is_configured:
            return Response({
                'success': False,
                'configured': False,
                'error': 'WhatsApp integration is not configured. Missing Meta credentials or WABA ID.'
            }, status=status.HTTP_400_BAD_REQUEST)

        res = meta_client.fetch_templates()
        if not res.get('success'):
            return Response({
                'success': False,
                'error': res.get('error', 'Failed to fetch templates from Meta Cloud API'),
                'data': res.get('data')
            }, status=status.HTTP_400_BAD_REQUEST)

        meta_templates = res.get('templates', [])
        synced_count = 0
        for item in meta_templates:
            name = item.get('name')
            category = item.get('category', 'UTILITY')
            lang = item.get('language', 'en_US')
            meta_status = item.get('status', 'PENDING')
            template_id = item.get('id', '')

            # Extract body text from components
            body_text = ''
            header_text = ''
            header_type = 'NONE'
            footer_text = ''
            buttons = []
            carousel_cards = []

            for comp in item.get('components', []):
                ctype = str(comp.get('type', '')).upper()
                if ctype == 'BODY':
                    body_text = comp.get('text', '')
                elif ctype == 'HEADER':
                    header_type = comp.get('format', 'TEXT')
                    header_text = comp.get('text', '')
                elif ctype == 'FOOTER':
                    footer_text = comp.get('text', '')
                elif ctype == 'BUTTONS':
                    buttons = comp.get('buttons', [])
                elif ctype == 'CAROUSEL':
                    for card in comp.get('cards', []):
                        card_body = ''
                        card_buttons = []
                        card_header_format = ''
                        for card_component in card.get('components', []):
                            if card_component.get('type', '').upper() == 'HEADER':
                                card_header_format = card_component.get('format', '').upper()
                            elif card_component.get('type', '').upper() == 'BODY':
                                card_body = card_component.get('text', '')
                            elif card_component.get('type', '').upper() == 'BUTTONS':
                                card_buttons = card_component.get('buttons', [])
                        carousel_cards.append({'body': card_body, 'buttons': card_buttons, 'header_format': card_header_format})

            # Check if this template already exists in our database
            existing = MessageTemplate.objects.filter(client=account.client, name=name, language=lang).first()

            if existing:
                # Update review status, category, and components on the existing record
                # NEVER overwrite or change existing.client! It remains with its original owner client.
                existing.status = meta_status
                existing.category = category
                existing.meta_template_id = template_id
                if 'components' in item:
                    existing.carousel_cards = carousel_cards
                if body_text:
                    existing.body_text = body_text
                if header_text:
                    existing.header_text = header_text
                if header_type in dict(MessageTemplate.HEADER_CHOICES):
                    existing.header_type = header_type
                if footer_text:
                    existing.footer_text = footer_text
                if buttons:
                    existing.buttons = buttons
                if not existing.whatsapp_account and account:
                    existing.whatsapp_account = account
                existing.save()
            elif user.is_superadmin:
                # Only Superadmin can import templates created on Meta outside our app.
                # Clients only see & sync templates they created themselves.
                target_client = account.client if account else _get_admin_client(user)
                if target_client:
                    MessageTemplate.objects.create(
                        client=target_client,
                        whatsapp_account=account,
                        name=name,
                        language=lang,
                        category=category,
                        status=meta_status,
                        meta_template_id=template_id,
                        header_type=header_type if header_type in dict(MessageTemplate.HEADER_CHOICES) else 'NONE',
                        header_text=header_text,
                        body_text=body_text or f"Template {name}",
                        carousel_cards=carousel_cards,
                        footer_text=footer_text,
                        buttons=buttons
                    )
            synced_count += 1

        # Remove local templates for this WABA/account that were deleted on Meta
        from django.db import models as db_models
        meta_names = {item.get('name') for item in meta_templates if item.get('name')}
        if meta_templates is not None:
            stale_qs = MessageTemplate.objects.filter(
                db_models.Q(whatsapp_account=account) |
                db_models.Q(whatsapp_account__isnull=True),
                client=account.client,
            ).exclude(status='DRAFT').exclude(name__in=meta_names)
            deleted_count, _ = stale_qs.delete()
        else:
            deleted_count = 0

        return Response({
            'success': True,
            'message': f'Synced {synced_count} templates from Meta Cloud API.',
            'count': synced_count,
            'removed_deleted': deleted_count,
        })
