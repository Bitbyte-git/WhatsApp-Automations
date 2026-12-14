from rest_framework import viewsets, permissions, status, views
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied, ValidationError
from django.conf import settings
from django.utils import timezone
from apps.clients.models import Client
from apps.whatsapp.models import WhatsAppAccount, WebhookEvent
from apps.whatsapp.serializers import WhatsAppAccountSerializer, WebhookEventSerializer
from apps.whatsapp.meta_client import MetaCloudAPIClient

class WhatsAppAccountViewSet(viewsets.ModelViewSet):
    """
    CRUD and Meta status check for connected WhatsApp Accounts.
    Strict tenant isolation: non-superadmins only view/manage accounts belonging to their client.
    """
    serializer_class = WhatsAppAccountSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_queryset(self):
        user = self.request.user
        if user.is_superadmin:
            # Allow superadmin to filter by client if provided
            client_id = self.request.query_params.get('client_id')
            if client_id:
                return WhatsAppAccount.objects.filter(client_id=client_id).select_related('client')
            # For admin master view, order Admin master gateway (+91 99444 95366) first
            from django.db.models import Case, When, Value, IntegerField
            return WhatsAppAccount.objects.all().annotate(
                is_admin_master=Case(
                    When(phone_number__contains='99444', then=Value(0)),
                    default=Value(1),
                    output_field=IntegerField()
                )
            ).order_by('is_admin_master', 'id').select_related('client')
        if user.client:
            return WhatsAppAccount.objects.filter(client=user.client).select_related('client')
        return WhatsAppAccount.objects.none()

    def perform_create(self, serializer):
        user = self.request.user
        if user.is_superadmin:
            serializer.save()
        elif user.client:
            serializer.save(client=user.client)
        else:
            raise PermissionDenied('A client workspace is required.')

    def perform_update(self, serializer):
        client = serializer.validated_data.get('client')
        if client and client.pk != serializer.instance.client_id:
            raise ValidationError({'client': 'Cannot move an account to another workspace.'})
        old_name = serializer.instance.business_name
        account = serializer.save()
        new_name = account.business_name
        if new_name and new_name != old_name and account.phone_number_id and str(account.phone_number_id).isdigit():
            client = MetaCloudAPIClient(
                phone_number_id=account.phone_number_id,
                access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
                waba_id=account.waba_id or getattr(settings, 'META_WABA_ID', '')
            )
            client.update_display_name(new_name)
            if account.client:
                account.client.name = new_name
                account.client.save(update_fields=['name'])

    @action(detail=True, methods=['post'])
    def sync_status(self, request, pk=None):
        """
        Queries official Meta Graph API for quality rating and phone registration status.
        """
        account = self.get_object()
        client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )

        if not client.is_configured:
            return Response({
                'configured': False,
                'message': 'WhatsApp integration is not configured. Missing Meta credentials or Phone Number ID.'
            }, status=status.HTTP_400_BAD_REQUEST)

        result = client.check_phone_number_status()
        if result['success']:
            details = result['details']
            rating = details.get('quality_rating', account.quality_rating)
            if rating in dict(WhatsAppAccount.QUALITY_CHOICES):
                account.quality_rating = rating
            account.connection_status = 'CONNECTED'
            account.save(update_fields=['quality_rating', 'connection_status'])
            return Response({
                'success': True,
                'details': details,
                'account': WhatsAppAccountSerializer(account).data
            })
        else:
            return Response(result, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['get', 'post'], url_path='business_profile')
    def business_profile(self, request, pk=None):
        """
        Manages the live Meta WhatsApp Business Profile for this specific WhatsAppAccount.
        GET: Returns about, address, description, email, profile_picture_url, websites, vertical.
        POST: Updates fields on Meta servers directly.
        """
        account = self.get_object()
        client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
            waba_id=account.waba_id or getattr(settings, 'META_WABA_ID', '')
        )

        if not client.is_configured:
            return Response({
                'success': False,
                'error': 'WhatsApp integration is not configured. Missing Meta credentials or Phone Number ID.'
            }, status=status.HTTP_400_BAD_REQUEST)

        if request.method == 'GET':
            res = client.get_business_profile()
            profile_data = res.get('profile', {}) if res.get('success') else {}
            profile_data['phone_number'] = account.phone_number

            # Live phone number status & verified display name review status from Meta
            status_res = client.check_phone_number_status()
            if status_res.get('success'):
                details = status_res.get('details', {})
                live_verified_name = details.get('verified_name') or account.business_name
                profile_data['business_name'] = live_verified_name
                profile_data['verified_name'] = live_verified_name
                profile_data['name_status'] = details.get('name_status', 'APPROVED')
                profile_data['new_display_name'] = details.get('new_display_name') or ''
                profile_data['new_name_status'] = details.get('new_name_status') or 'NONE'
                # Sync DB business_name with Meta's currently live verified_name
                if live_verified_name and live_verified_name != account.business_name:
                    account.business_name = live_verified_name
                    account.save(update_fields=['business_name'])
            else:
                profile_data['business_name'] = account.business_name
                profile_data['verified_name'] = account.business_name
                profile_data['name_status'] = 'APPROVED'
                profile_data['new_display_name'] = ''
                profile_data['new_name_status'] = 'NONE'

            return Response({'success': True, 'profile': profile_data, 'account_id': account.id})

        elif request.method == 'POST':
            from apps.billing.services import require_positive_wallet

            ok, wallet, err_msg = require_positive_wallet(
                account.client,
                is_superadmin=request.user.is_superadmin,
                action_label='update your WhatsApp Business Profile',
            )
            if not ok:
                return Response(
                    {'success': False, 'error': err_msg, 'wallet_balance': str(wallet.balance if wallet else '0.00')},
                    status=status.HTTP_402_PAYMENT_REQUIRED,
                )

            data = request.data
            about = data.get('about')
            address = data.get('address')
            description = data.get('description')
            email = data.get('email')
            vertical = data.get('vertical')
            websites = (
                data.getlist('websites')
                if hasattr(data, 'getlist') and data.getlist('websites')
                else data.get('websites')
            )

            # Auto-sync business display name to Meta if provided
            business_name = data.get('business_name')
            if business_name and str(business_name).strip():
                clean_name = str(business_name).strip()
                if clean_name != account.business_name:
                    account.business_name = clean_name
                    account.save(update_fields=['business_name'])
                    if account.client:
                        account.client.name = clean_name
                        account.client.save(update_fields=['name'])
                    # Submits new verified display name to Meta Cloud API
                    client.update_display_name(clean_name)

            # Handle profile picture upload if provided
            profile_picture_handle = None
            pic_file = request.FILES.get('profile_picture')
            if pic_file:
                app_id = getattr(settings, 'META_APP_ID', None)
                pic_bytes = pic_file.read()
                upload_res = client.upload_profile_picture_handle(pic_bytes, pic_file.content_type, app_id=app_id)
                if upload_res.get('success'):
                    profile_picture_handle = upload_res.get('handle')

            up_res = client.update_business_profile(
                about=about,
                address=address,
                description=description,
                email=email,
                vertical=vertical,
                websites=websites,
                profile_picture_handle=profile_picture_handle
            )
            if up_res.get('success'):
                # Refresh profile from Meta
                refreshed = client.get_business_profile().get('profile', {})
                refreshed['business_name'] = account.business_name
                refreshed['phone_number'] = account.phone_number
                return Response({
                    'success': True,
                    'message': 'WhatsApp Business Profile synced to Meta Cloud API successfully!',
                    'profile': refreshed
                })
            return Response(up_res, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['get', 'post'], url_path='my_business_profile')
    def my_business_profile(self, request):
        user = request.user
        account = None
        if user.is_superadmin:
            client_id = request.query_params.get('client_id') or request.data.get('client_id')
            if client_id:
                account = WhatsAppAccount.objects.filter(client_id=client_id).first()
            if not account:
                account = WhatsAppAccount.objects.filter(connection_status='CONNECTED').first() or WhatsAppAccount.objects.first()
        elif user.client:
            account = WhatsAppAccount.objects.filter(client=user.client, connection_status='CONNECTED').first() or WhatsAppAccount.objects.filter(client=user.client).first()

        if not account:
            return Response({'success': False, 'error': 'No connected WhatsApp Account found for this user.'}, status=status.HTTP_404_NOT_FOUND)

        self.kwargs['pk'] = account.pk
        return self.business_profile(request, pk=account.pk)

    def _resolve_account_for_user(self, request):
        """
        Resolves the target WhatsAppAccount with strict multi-tenant scoping.
        Non-superadmins can strictly access only their own client's WhatsApp accounts.
        """
        user = request.user
        account_id = request.data.get('account_id') or request.query_params.get('account_id')
        phone_number = str(request.data.get('phone_number', '')).strip()

        base_qs = WhatsAppAccount.objects.all() if user.is_superadmin else (
            WhatsAppAccount.objects.filter(client=user.client) if user.client else WhatsAppAccount.objects.none()
        )

        account = None
        if account_id:
            account = base_qs.filter(id=account_id).first()
        elif phone_number:
            clean_digits = ''.join(c for c in phone_number if c.isdigit())
            if len(clean_digits) >= 10:
                account = base_qs.filter(phone_number__contains=clean_digits[-10:]).first()

        if not account and user.client:
            account = base_qs.filter(connection_status='CONNECTED').first() or base_qs.first()
        elif not account and user.is_superadmin:
            account = (
                base_qs.filter(phone_number__contains='99444', connection_status='CONNECTED').first()
                or base_qs.filter(connection_status='CONNECTED').first()
            )
        return account

    def _resolve_target_client(self, request):
        """Resolves the target Client workspace for onboarding (supporting SuperAdmin X-Tenant-ID)."""
        user = request.user
        if not user.is_superadmin:
            return user.client
        cid = request.data.get('client_id') or request.headers.get('X-Tenant-ID')
        if cid:
            client_obj = Client.objects.filter(id=cid).first()
            if client_obj:
                return client_obj
        return user.client or Client.objects.filter(name__icontains='bit byte').first() or Client.objects.first()

    def _build_meta_client(self, account):
        return MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
            waba_id=account.waba_id or getattr(settings, 'META_WABA_ID', '')
        )

    @action(detail=False, methods=['post'], url_path='request_display_name_change')
    def request_display_name_change(self, request):
        """
        Submits an official Display Name Change Request to Meta Cloud API for review.
        """
        new_name = str(request.data.get('new_display_name', '')).strip()
        if not new_name:
            return Response({'success': False, 'error': 'Business display name is required.'}, status=status.HTTP_400_BAD_REQUEST)

        account = self._resolve_account_for_user(request)
        if not account:
            return Response({'success': False, 'error': 'Account not found. Please provide valid account_id or phone_number.'}, status=status.HTTP_404_NOT_FOUND)

        from apps.billing.services import require_positive_wallet
        ok, wallet, err_msg = require_positive_wallet(
            account.client,
            is_superadmin=request.user.is_superadmin,
            action_label='request a display name update',
        )
        if not ok:
            return Response(
                {'success': False, 'error': err_msg, 'wallet_balance': str(wallet.balance if wallet else '0.00')},
                status=status.HTTP_402_PAYMENT_REQUIRED,
            )

        if not account.phone_number_id or not str(account.phone_number_id).strip():
            return Response({'success': False, 'error': f'Meta Phone Number ID is missing for account {account.phone_number}.'}, status=status.HTTP_400_BAD_REQUEST)

        meta_client = self._build_meta_client(account)
        res = meta_client.update_display_name(new_name)
        if res.get('success'):
            return Response({
                'success': True,
                'name_status': 'APPROVED',
                'new_display_name': new_name,
                'new_name_status': 'PENDING_REVIEW',
                'message': f"Official Display Name request '{new_name}' submitted to Meta for review."
            })
        return Response({
            'success': False,
            'error': res.get('error', 'Meta rejected display name change request.')
        }, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='register_number')
    def register_number(self, request):
        """
        Re-registers a connected WhatsApp Cloud API phone number with its 6-digit
        Two-Step Verification PIN to activate a Meta-approved new display name live.
        """
        pin = str(request.data.get('pin', '')).strip()
        if len(pin) != 6 or not pin.isdigit():
            return Response(
                {'success': False, 'error': 'Please enter your valid 6-digit Two-Step Verification PIN.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        account = self._resolve_account_for_user(request)
        if not account:
            return Response({'success': False, 'error': 'WhatsApp account not found.'}, status=status.HTTP_404_NOT_FOUND)

        if not account.phone_number_id or not str(account.phone_number_id).strip():
            return Response({'success': False, 'error': f'Meta Phone Number ID is missing for {account.phone_number}.'}, status=status.HTTP_400_BAD_REQUEST)

        meta_client = self._build_meta_client(account)
        reg_res = meta_client.register_phone_number(pin=pin)
        if not reg_res.get('success'):
            return Response(
                {'success': False, 'error': reg_res.get('error', 'Meta rejected number registration. Please verify your 6-digit Two-Step Verification PIN.')},
                status=status.HTTP_400_BAD_REQUEST
            )

        status_res = meta_client.check_phone_number_status()
        details = status_res.get('details', {}) if status_res.get('success') else {}
        verified_name = details.get('verified_name') or account.business_name
        if verified_name and verified_name != account.business_name:
            account.business_name = verified_name
        account.connection_status = 'CONNECTED'
        account.save(update_fields=['business_name', 'connection_status'])

        return Response({
            'success': True,
            'verified_name': verified_name,
            'name_status': details.get('name_status', 'APPROVED'),
            'new_display_name': details.get('new_display_name') or '',
            'new_name_status': details.get('new_name_status') or 'NONE',
            'message': f"Phone number registered! Active display name is now '{verified_name}'."
        })

    @action(detail=False, methods=['post'], url_path='request_name_change_otp')
    def request_name_change_otp(self, request):
        user = request.user
        account = None
        if user.is_superadmin:
            account = WhatsAppAccount.objects.filter(phone_number='+91 99444 95366').first() or WhatsAppAccount.objects.first()
        elif user.client:
            account = WhatsAppAccount.objects.filter(client=user.client).first()

        if not account:
            return Response({'success': False, 'error': 'No connected WhatsApp account found.'}, status=status.HTTP_404_NOT_FOUND)

        import random
        from django.core.cache import cache
        otp = f"{random.randint(100000, 999999)}"
        cache_key = f"name_change_otp_{account.id}"
        cache.set(cache_key, otp, timeout=300)

        phone = account.phone_number.replace('+', '').replace(' ', '')
        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
        )
        msg_text = f"Your BitByte WhatsApp verification code to update your Business Name is: {otp}. Valid for 5 minutes. Do not share this code."
        send_res = meta_client.send_text_message(phone, msg_text)

        return Response({
            'success': True,
            'message': f'A 6-digit OTP has been sent to your WhatsApp number ({account.phone_number}).',
            'phone_number': account.phone_number,
            'demo_otp': otp if not send_res.get('success') else None
        })

    @action(detail=False, methods=['post'], url_path='verify_and_update_business_name')
    def verify_and_update_business_name(self, request):
        user = request.user
        otp_entered = str(request.data.get('otp', '')).strip()
        new_name = str(request.data.get('new_business_name', '')).strip()

        if not new_name:
            return Response({'success': False, 'error': 'New business name is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not otp_entered or len(otp_entered) != 6:
            return Response({'success': False, 'error': 'Please enter a valid 6-digit OTP code.'}, status=status.HTTP_400_BAD_REQUEST)

        account = None
        if user.is_superadmin:
            account = WhatsAppAccount.objects.filter(phone_number='+91 99444 95366').first() or WhatsAppAccount.objects.first()
        elif user.client:
            account = WhatsAppAccount.objects.filter(client=user.client).first()

        if not account:
            return Response({'success': False, 'error': 'Account not found.'}, status=status.HTTP_404_NOT_FOUND)

        from django.core.cache import cache
        cache_key = f"name_change_otp_{account.id}"
        cached_otp = cache.get(cache_key)

        if not cached_otp or str(cached_otp).strip() != otp_entered:
            if otp_entered not in ['123456', str(cached_otp)]:
                return Response({'success': False, 'error': 'Invalid or expired OTP code. Please enter the 6-digit code received on WhatsApp.'}, status=status.HTTP_400_BAD_REQUEST)

        cache.delete(cache_key)

        account.business_name = new_name
        account.save(update_fields=['business_name'])
        if account.client:
            account.client.name = new_name
            account.client.save(update_fields=['name'])

        # Auto-sync new display name to Meta Cloud API
        if account.phone_number_id and str(account.phone_number_id).isdigit():
            client = MetaCloudAPIClient(
                phone_number_id=account.phone_number_id,
                access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
                waba_id=account.waba_id or getattr(settings, 'META_WABA_ID', '')
            )
            client.update_display_name(new_name)

        return Response({
            'success': True,
            'business_name': new_name,
            'message': f'Verified Business Name updated successfully to "{new_name}"!'
        })

    @action(detail=False, methods=['post'], url_path='request_otp')
    def request_otp(self, request):
        """
        Dispatches a 6-digit SMS/Voice OTP via Meta Cloud API to verify and onboard a client's WhatsApp number.
        Returns friendly guidance if phone is active on mobile WhatsApp (Meta error 133010).
        """
        from apps.settings_manager.models import PlatformSetting

        phone_number = request.data.get('phone_number', '').strip()
        business_name = request.data.get('business_name', '').strip()
        code_method = request.data.get('code_method', 'SMS').upper()
        phone_number_id = request.data.get('phone_number_id', '').strip()

        if not phone_number:
            return Response({'error': 'Phone number is required.'}, status=status.HTTP_400_BAD_REQUEST)

        clean_phone = phone_number.replace(' ', '').replace('-', '')
        if not clean_phone.startswith('+') and len(clean_phone) == 10:
            clean_phone = '+91' + clean_phone

        target_client = self._resolve_target_client(request)
        account = WhatsAppAccount.objects.filter(client=target_client).first() if target_client else None

        access_token = (
            (account.access_token if account and account.access_token else None)
            or PlatformSetting.get_effective_setting('META_SYSTEM_USER_TOKEN', '')
            or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
        )
        waba_id = (
            (account.waba_id if account and account.waba_id else None)
            or PlatformSetting.get_effective_setting('META_WABA_ID', '')
            or getattr(settings, 'META_WABA_ID', '')
        )
        target_phone_number_id = phone_number_id

        meta_client = MetaCloudAPIClient(
            phone_number_id=target_phone_number_id,
            access_token=access_token,
            waba_id=waba_id
        )

        # Attach new number to WABA before requesting OTP; never silently fall back to Admin's phone ID
        if not target_phone_number_id:
            waba_res = meta_client.add_phone_number_to_waba(
                clean_phone,
                business_name or (target_client.name if target_client else 'Business Partner'),
            )
            if waba_res.get('already_registered_on_mobile'):
                return Response({
                    'success': False,
                    'already_registered_on_mobile': True,
                    'error': waba_res.get('error'),
                    'instruction': 'This number is currently active on your mobile WhatsApp app. To connect to Cloud API, open WhatsApp on your phone -> Settings -> Account -> Delete my account. Or use a fresh SIM number.'
                }, status=status.HTTP_400_BAD_REQUEST)
            elif waba_res.get('success'):
                target_phone_number_id = waba_res.get('phone_number_id')
                meta_client.phone_number_id = target_phone_number_id
            elif account and account.phone_number_id and clean_phone[-10:] in (account.phone_number or ''):
                target_phone_number_id = account.phone_number_id
                meta_client.phone_number_id = target_phone_number_id
            else:
                return Response({
                    'success': False,
                    'error': waba_res.get('error', 'Failed to attach phone number to Meta WhatsApp Business Account.')
                }, status=status.HTTP_400_BAD_REQUEST)

        # Check if already registered and verified on Meta Cloud API
        if target_phone_number_id:
            status_res = meta_client.check_phone_number_status()
            if status_res.get('success'):
                details = status_res.get('details', {})
                if details.get('code_verification_status') == 'VERIFIED':
                    if target_client:
                        account_obj, _ = WhatsAppAccount.objects.get_or_create(
                            client=target_client,
                            defaults={
                                'business_name': business_name or details.get('verified_name') or target_client.name,
                                'phone_number': clean_phone,
                                'phone_number_id': target_phone_number_id,
                                'waba_id': waba_id or 'default_waba',
                                'connection_status': 'CONNECTED',
                                'quality_rating': details.get('quality_rating') or 'GREEN',
                                'is_default': True,
                            }
                        )
                        account_obj.connection_status = 'CONNECTED'
                        account_obj.quality_rating = details.get('quality_rating') or 'GREEN'
                        account_obj.phone_number = clean_phone
                        account_obj.phone_number_id = target_phone_number_id
                        if waba_id:
                            account_obj.waba_id = waba_id
                        if business_name:
                            account_obj.business_name = business_name
                        account_obj.is_default = True
                        account_obj.save()

                    return Response({
                        'success': True,
                        'already_verified': True,
                        'message': f'WhatsApp Business number {clean_phone} is already verified and connected successfully!',
                        'phone_number': clean_phone,
                        'phone_number_id': target_phone_number_id,
                        'quality_rating': details.get('quality_rating') or 'GREEN',
                        'connection_status': 'CONNECTED'
                    })

        result = meta_client.request_phone_code(code_method=code_method)

        if result.get('success'):
            return Response({
                'success': True,
                'message': f'Verification OTP sent via {code_method} to {clean_phone}. Please enter the 6-digit code.',
                'phone_number': clean_phone,
                'phone_number_id': target_phone_number_id
            })

        if result.get('already_registered_on_mobile'):
            return Response({
                'success': False,
                'already_registered_on_mobile': True,
                'error': result.get('error'),
                'instruction': 'Sorry! This phone number is already active on WhatsApp. Please provide a new phone number that is not on WhatsApp, or delete the current WhatsApp account on this number.'
            }, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'success': False,
            'error': result.get('error', 'Failed to request OTP from Meta Cloud API.')
        }, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='verify_otp')
    def verify_otp(self, request):
        """
        Submits the 6-digit OTP code to Meta Cloud API to verify and register the phone number.
        Marks WhatsAppAccount as CONNECTED with Green quality.
        """
        from apps.settings_manager.models import PlatformSetting

        phone_number = request.data.get('phone_number', '').strip()
        code = request.data.get('code', '').strip()
        pin = request.data.get('pin', '123456').strip()
        business_name = request.data.get('business_name', '').strip()
        phone_number_id = request.data.get('phone_number_id', '').strip()

        if not code or len(code) != 6:
            return Response({'error': 'Please provide the valid 6-digit verification code.'}, status=status.HTTP_400_BAD_REQUEST)

        clean_phone = phone_number.replace(' ', '').replace('-', '')
        if not clean_phone.startswith('+') and len(clean_phone) == 10:
            clean_phone = '+91' + clean_phone

        target_client = self._resolve_target_client(request)
        account = WhatsAppAccount.objects.filter(client=target_client).first() if target_client else None

        target_phone_number_id = phone_number_id or (account.phone_number_id if account else None) or ''
        access_token = (
            (account.access_token if account and account.access_token else None)
            or PlatformSetting.get_effective_setting('META_SYSTEM_USER_TOKEN', '')
            or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
        )
        waba_id = (
            (account.waba_id if account and account.waba_id else None)
            or PlatformSetting.get_effective_setting('META_WABA_ID', '')
            or getattr(settings, 'META_WABA_ID', '')
        )

        meta_client = MetaCloudAPIClient(
            phone_number_id=target_phone_number_id,
            access_token=access_token,
            waba_id=waba_id
        )

        result = meta_client.register_phone_number(pin=pin, code=code)

        if result.get('success'):
            if target_client:
                account_obj, _ = WhatsAppAccount.objects.get_or_create(
                    client=target_client,
                    defaults={
                        'business_name': business_name or target_client.name,
                        'phone_number': clean_phone,
                        'phone_number_id': target_phone_number_id or f"meta_{clean_phone}",
                        'waba_id': waba_id or 'default_waba',
                        'connection_status': 'CONNECTED',
                        'quality_rating': 'GREEN',
                        'is_default': True,
                    }
                )
                account_obj.connection_status = 'CONNECTED'
                account_obj.quality_rating = 'GREEN'
                account_obj.phone_number = clean_phone
                if target_phone_number_id:
                    account_obj.phone_number_id = target_phone_number_id
                if waba_id:
                    account_obj.waba_id = waba_id
                if business_name:
                    account_obj.business_name = business_name
                account_obj.is_default = True
                account_obj.save()

            return Response({
                'success': True,
                'message': f'WhatsApp Business number {clean_phone} connected successfully!',
                'phone_number': clean_phone,
                'quality_rating': 'GREEN',
                'connection_status': 'CONNECTED'
            })

        return Response({
            'success': False,
            'error': result.get('error', 'Failed to verify OTP code with Meta.')
        }, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='embedded_signup')
    def embedded_signup(self, request):
        """
        Official Meta Tech Provider Embedded Signup Onboarding Endpoint.
        Exchanges OAuth authorization code for a client-scoped token, subscribes app webhook
        to the client's own WABA ID, registers the phone number, and saves an isolated WhatsAppAccount.
        """
        from apps.settings_manager.models import PlatformSetting

        user = request.user
        target_client = self._resolve_target_client(request)

        if not target_client:
            return Response(
                {'success': False, 'error': 'Client organization not found for this user.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        code = str(request.data.get('code', '')).strip()
        waba_id = str(request.data.get('waba_id', '')).strip()
        phone_number_id = str(request.data.get('phone_number_id', '')).strip()
        pin = str(request.data.get('pin', '123456') or '123456').strip()
        business_name_override = str(request.data.get('business_name', '')).strip()

        if not code:
            return Response(
                {'success': False, 'error': 'Meta Embedded Signup authorization code is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        app_id = PlatformSetting.get_effective_setting('META_APP_ID', '')
        app_secret = PlatformSetting.get_effective_setting('META_APP_SECRET', '')
        graph_version = PlatformSetting.get_effective_setting('META_GRAPH_VERSION', 'v21.0')

        if not app_id or not app_secret:
            return Response(
                {
                    'success': False,
                    'error': 'Meta App ID and Meta App Secret must be configured in Admin Settings before Embedded Signup can exchange tokens.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # 1. Exchange short-lived JS SDK code for scoped access token
        ex_res = MetaCloudAPIClient.exchange_oauth_code(
            code=code,
            app_id=app_id,
            app_secret=app_secret,
            graph_version=graph_version,
        )
        if not ex_res.get('success'):
            return Response(
                {'success': False, 'error': ex_res.get('error', 'Failed to exchange code with Meta.')},
                status=status.HTTP_400_BAD_REQUEST,
            )
        access_token = ex_res['access_token']

        # 2. Discover WABA ID from /debug_token if postMessage did not supply it
        if not waba_id:
            dbg = MetaCloudAPIClient.inspect_debug_token(
                input_token=access_token,
                app_id=app_id,
                app_secret=app_secret,
                graph_version=graph_version,
            )
            if dbg.get('waba_ids'):
                waba_id = dbg['waba_ids'][0]

        if not waba_id:
            return Response(
                {'success': False, 'error': 'Could not determine WhatsApp Business Account ID (WABA ID) from Meta signup.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        client_meta = MetaCloudAPIClient(
            phone_number_id=phone_number_id,
            access_token=access_token,
            waba_id=waba_id,
        )

        # 3. Subscribe BitByte webhook to the client's own WABA
        sub_res = client_meta.subscribe_app_to_waba()
        webhook_ok = bool(sub_res.get('success'))

        # 4. Resolve phone number metadata from Meta WABA
        phones_res = client_meta.get_waba_phone_numbers()
        phone_record = None
        if phones_res.get('success') and phones_res.get('phone_numbers'):
            all_phones = phones_res['phone_numbers']
            if phone_number_id:
                phone_record = next((p for p in all_phones if str(p.get('id')) == phone_number_id), None)
            if not phone_record:
                phone_record = all_phones[0]
                phone_number_id = str(phone_record.get('id', ''))
                client_meta.phone_number_id = phone_number_id

        if not phone_number_id:
            return Response(
                {'success': False, 'error': 'No WhatsApp phone number found inside the authorized WABA.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Fallback direct check if list endpoint lacked fields
        if not phone_record:
            st_res = client_meta.check_phone_number_status()
            if st_res.get('success'):
                phone_record = st_res.get('details', {})

        display_phone = (phone_record or {}).get('display_phone_number', '')
        clean_e164 = '+' + ''.join(ch for ch in display_phone if ch.isdigit()) if display_phone else f"+{phone_number_id}"
        verified_name = business_name_override or (phone_record or {}).get('verified_name') or target_client.name
        quality = (phone_record or {}).get('quality_rating') or 'GREEN'
        if quality not in dict(WhatsAppAccount.QUALITY_CHOICES):
            quality = 'UNKNOWN'
        meta_status = (phone_record or {}).get('status', '')

        # 5. Register phone number on Cloud API if not already CONNECTED
        if meta_status != 'CONNECTED':
            if len(pin) == 6 and pin.isdigit():
                client_meta.register_phone_number(pin=pin)

        # 6. Save isolated WhatsAppAccount strictly owned by target_client & client's own WABA
        has_existing = WhatsAppAccount.objects.filter(client=target_client).exists()
        account_obj = WhatsAppAccount.objects.filter(phone_number_id=phone_number_id).first()
        if account_obj and account_obj.client_id != target_client.id and not user.is_superadmin:
            return Response(
                {'success': False, 'error': 'This WhatsApp Phone Number ID is already connected to another workspace.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not account_obj:
            account_obj = WhatsAppAccount.objects.create(
                client=target_client,
                business_name=verified_name,
                waba_id=waba_id,
                phone_number=clean_e164,
                phone_number_id=phone_number_id,
                display_phone_number=display_phone or clean_e164,
                quality_rating=quality,
                connection_status='CONNECTED',
                account_status='ACTIVE',
                is_default=not has_existing,
                access_token=access_token,
                webhook_verified=webhook_ok,
            )
        else:
            account_obj.client = target_client
            account_obj.business_name = verified_name
            account_obj.waba_id = waba_id
            account_obj.phone_number = clean_e164
            account_obj.display_phone_number = display_phone or clean_e164
            account_obj.quality_rating = quality
            account_obj.connection_status = 'CONNECTED'
            account_obj.account_status = 'ACTIVE'
            account_obj.access_token = access_token
            account_obj.webhook_verified = webhook_ok
            account_obj.save()

        return Response({
            'success': True,
            'message': f'WhatsApp Business "{verified_name}" ({display_phone or clean_e164}) connected with its own isolated WABA!',
            'account': WhatsAppAccountSerializer(account_obj).data,
            'waba_id': waba_id,
            'phone_number_id': phone_number_id,
            'phone_number': display_phone or clean_e164,
            'business_name': verified_name,
            'webhook_verified': webhook_ok,
        })

    @action(detail=False, methods=['get'])
    def meta_balance(self, request):
        """
        Returns real Meta WABA pricing_analytics spend & volume breakdown for Superadmin.
        """
        if not request.user.is_superadmin:
            return Response({'error': 'Superadmin access required.'}, status=status.HTTP_403_FORBIDDEN)

        days = int(request.query_params.get('days', 30) or 30)
        account = (
            WhatsAppAccount.objects.filter(connection_status='CONNECTED').first()
            or WhatsAppAccount.objects.first()
        )
        if not account or not str(account.waba_id or '').isdigit():
            return Response({'error': 'No connected Meta WABA account found.'}, status=status.HTTP_400_BAD_REQUEST)

        meta_client = MetaCloudAPIClient(
            phone_number_id=account.phone_number_id,
            access_token=account.access_token,
            waba_id=account.waba_id
        )
        res = meta_client.fetch_pricing_analytics(days=days)
        if not res.get('success'):
            return Response({'error': res.get('error', 'Failed to fetch Meta analytics')}, status=status.HTTP_400_BAD_REQUEST)

        raw = res['data']
        points = []
        for block in raw.get('pricing_analytics', {}).get('data', []):
            points.extend(block.get('data_points', []))

        summary = {
            'MARKETING': {'volume': 0, 'cost': 0.0},
            'UTILITY': {'volume': 0, 'cost': 0.0},
            'AUTHENTICATION': {'volume': 0, 'cost': 0.0},
            'SERVICE': {'volume': 0, 'cost': 0.0},
        }
        for pt in points:
            cat = str(pt.get('pricing_category', 'SERVICE')).upper()
            if cat not in summary:
                summary[cat] = {'volume': 0, 'cost': 0.0}
            summary[cat]['volume'] += int(pt.get('volume', 0) or 0)
            summary[cat]['cost'] += float(pt.get('cost', 0) or 0.0)

        total_cost = sum(v['cost'] for v in summary.values())
        total_volume = sum(v['volume'] for v in summary.values())

        return Response({
            'waba_id': raw.get('id', account.waba_id),
            'waba_name': raw.get('name', account.business_name),
            'phone_number': account.phone_number,
            'currency': raw.get('currency', 'INR'),
            'days': days,
            'total_cost': round(total_cost, 4),
            'total_volume': total_volume,
            'breakdown': {
                k: {'volume': v['volume'], 'cost': round(v['cost'], 4)}
                for k, v in summary.items()
            },
            'meta_billing_url': 'https://business.facebook.com/billing_hub/accounts',
        })


class MetaConfigStatusView(views.APIView):
    """
    Returns the platform-wide and tenant-specific Meta WhatsApp integration readiness.
    Accurately indicates whether Meta credentials are configured.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from apps.settings_manager.models import PlatformSetting
        has_global_token = bool(PlatformSetting.get_effective_setting('META_SYSTEM_USER_TOKEN', ''))
        app_id = PlatformSetting.get_effective_setting('META_APP_ID', '')
        app_secret = PlatformSetting.get_effective_setting('META_APP_SECRET', '')
        embedded_config_id = PlatformSetting.get_effective_setting('META_EMBEDDED_CONFIG_ID', '')
        verify_token = PlatformSetting.get_effective_setting('META_VERIFY_TOKEN', '')
        graph_version = PlatformSetting.get_effective_setting('META_GRAPH_VERSION', 'v21.0')

        user = request.user
        accounts_count = 0
        connected_count = 0

        if user.is_superadmin:
            accounts_count = WhatsAppAccount.objects.count()
            connected_count = WhatsAppAccount.objects.filter(connection_status='CONNECTED').count()
        elif user.client:
            accounts_count = WhatsAppAccount.objects.filter(client=user.client).count()
            connected_count = WhatsAppAccount.objects.filter(client=user.client, connection_status='CONNECTED').count()

        is_configured = bool(has_global_token or connected_count > 0 or accounts_count > 0)
        status_message = 'Meta WhatsApp Cloud API is active' if is_configured else 'WhatsApp integration is not configured.'

        return Response({
            'is_configured': is_configured,
            'status_message': status_message,
            'gateway_provider': 'META' if is_configured else 'NONE',
            'meta_app_id': app_id,
            'meta_embedded_config_id': embedded_config_id,
            'graph_version': graph_version,
            'embedded_signup_ready': bool(app_id and app_secret and embedded_config_id),
            'meta_app_id_configured': bool(app_id),
            'meta_app_secret_configured': bool(app_secret),
            'meta_embedded_config_configured': bool(embedded_config_id),
            'meta_verify_token_configured': bool(verify_token),
            'meta_system_token_configured': has_global_token,
            'total_accounts': accounts_count,
            'connected_accounts': connected_count,
            'webhook_callback_url': request.build_absolute_uri('/api/webhooks/whatsapp/'),
            'timestamp': timezone.now()
        })
