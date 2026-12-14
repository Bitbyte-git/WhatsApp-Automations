from rest_framework import views, permissions, status, viewsets
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied, ValidationError
from apps.settings_manager.models import PlatformSetting
from apps.settings_manager.serializers import PlatformSettingSerializer, NotificationSerializer
from apps.core.models import Notification
from apps.core.permissions import IsSuperAdminUser

class PlatformSettingsView(views.APIView):
    """
    Manages platform-wide configuration: BitByte company details,
    Meta App ID, App Secret, System User Token, and Webhook Verify Token.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        settings_qs = PlatformSetting.objects.all()

        # Seed defaults if not yet created
        defaults = [
            ('PLATFORM_NAME', 'BitByte WhatsApp SaaS Platform', 'Platform title', False),
            ('COMPANY_NAME', 'BitByte Technologies', 'Operating company name', False),
            ('SUPPORT_EMAIL', 'support@bitbytetech.org', 'Support email', False),
            ('META_APP_ID', '', 'Meta Developer App ID', False),
            ('META_APP_SECRET', '', 'Meta App Secret for webhook signature verification & OAuth exchange', True),
            ('META_EMBEDDED_CONFIG_ID', '', 'Meta Embedded Signup Configuration ID (Facebook Login for Business)', False),
            ('META_VERIFY_TOKEN', 'bitbyte_whatsapp_webhook_token_secure', 'Webhook handshake verification token', False),
            ('META_GRAPH_VERSION', 'v21.0', 'Meta Graph API Version', False),
            ('DEFAULT_MARKETING_RATE', '1.00', 'Default client rate per marketing message (INR)', False),
            ('DEFAULT_UTILITY_RATE', '0.25', 'Default client rate per utility message (INR)', False),
            ('DEFAULT_SERVICE_RATE', '0.50', 'Default client rate per service conversation (INR)', False),
            ('DEFAULT_AUTHENTICATION_RATE', '0.25', 'Default client rate per authentication message (INR)', False),
            ('META_COST_MARKETING', '0.86', 'Internal Meta base cost per marketing message (INR)', True),
            ('META_COST_UTILITY', '0.12', 'Internal Meta base cost per utility message (INR)', True),
            ('META_COST_SERVICE', '0.45', 'Internal Meta base cost per service conversation (INR)', True),
            ('META_COST_AUTHENTICATION', '0.12', 'Internal Meta base cost per authentication message (INR)', True),
        ]

        for k, v, desc, sec in defaults:
            PlatformSetting.objects.get_or_create(
                key=k,
                defaults={'value': v, 'description': desc, 'is_secret': sec}
            )

        qs = PlatformSetting.objects.all()
        if not getattr(user, 'is_superadmin', False):
            qs = qs.filter(is_secret=False)
        serialized = PlatformSettingSerializer(qs, many=True).data
        return Response(serialized)

    def post(self, request):
        if not (request.user.is_superadmin):
            return Response({'error': 'Superadmin privileges required to modify platform settings.'}, status=status.HTTP_403_FORBIDDEN)

        key = request.data.get('key')
        value = request.data.get('value', '')
        description = request.data.get('description', '')
        is_secret = request.data.get('is_secret', False)

        if not key:
            return Response({'error': 'Key is required'}, status=status.HTTP_400_BAD_REQUEST)

        obj = PlatformSetting.set_setting(key, value, description=description, is_secret=is_secret)
        return Response(PlatformSettingSerializer(obj).data)


class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def perform_create(self, serializer):
        user = self.request.user
        if user.is_superadmin:
            serializer.save()
            return
        if not user.client_id:
            raise PermissionDenied('A client workspace is required.')
        self._validate_owner(serializer, user.client_id, user.id)
        serializer.save(client=user.client, user=user)

    def perform_update(self, serializer):
        if not self.request.user.is_superadmin:
            self._validate_owner(serializer, serializer.instance.client_id, serializer.instance.user_id)
        serializer.save()

    def _validate_owner(self, serializer, client_id, user_id):
        client = serializer.validated_data.get('client')
        user = serializer.validated_data.get('user')
        if 'client' in serializer.validated_data and getattr(client, 'pk', None) != client_id:
            raise ValidationError({'client': 'Cannot change notification workspace.'})
        if 'user' in serializer.validated_data and getattr(user, 'pk', None) != user_id:
            raise ValidationError({'user': 'Cannot change notification user.'})

    def get_queryset(self):
        user = self.request.user
        if user.is_superadmin:
            qs = Notification.objects.all()
        elif user.client:
            qs = Notification.objects.filter(client=user.client)
        else:
            qs = Notification.objects.none()
        qs = qs.order_by('-created_at')
        return qs[:20] if self.action == 'list' else qs
