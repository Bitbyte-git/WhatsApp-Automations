from rest_framework import viewsets, permissions, filters, status, views
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied, ValidationError
from django.conf import settings
from apps.chatbot.models import ChatbotConfiguration, KnowledgeDocument
from apps.chatbot.serializers import (
    ChatbotConfigSerializer,
    KnowledgeDocumentSerializer,
    SimulateChatSerializer,
)
from apps.chatbot.ai_service import ChatbotAIService
from apps.clients.models import Client

class ChatbotConfigViewSet(viewsets.ModelViewSet):
    """
    CRUD for tenant Chatbot settings. Each client has an isolated configuration.
    """
    serializer_class = ChatbotConfigSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                return ChatbotConfiguration.objects.filter(client_id=client_id).select_related('client', 'whatsapp_account')
            return ChatbotConfiguration.objects.all().select_related('client', 'whatsapp_account')
        if user.client:
            return ChatbotConfiguration.objects.filter(client=user.client).select_related('client', 'whatsapp_account')
        return ChatbotConfiguration.objects.none()

    def perform_create(self, serializer):
        client = self._creation_client(self.request)
        self._validate_ownership(serializer, client)
        serializer.save(client=client)

    def _creation_client(self, request):
        user = request.user
        if not user.is_superadmin:
            if not user.client_id:
                raise PermissionDenied('A client workspace is required.')
            return user.client
        cid = request.data.get('client') or request.data.get('client_id') or request.headers.get('X-Tenant-ID')
        if cid:
            client = Client.objects.filter(id=cid).first()
            if not client:
                raise ValidationError({'client': 'Client not found.'})
            return client
        client = user.client or Client.objects.first()
        if not client:
            raise ValidationError({'client': 'A client workspace is required.'})
        return client

    def _validate_ownership(self, serializer, client):
        requested_client = serializer.validated_data.get('client')
        if requested_client and requested_client != client:
            raise ValidationError({'client': 'Cannot move a chatbot to another workspace.'})
        account = serializer.validated_data.get('whatsapp_account')
        if account and account.client_id != client.id:
            raise ValidationError({'whatsapp_account': 'Account must belong to the same workspace.'})

    def perform_update(self, serializer):
        client = serializer.instance.client
        self._validate_ownership(serializer, client)
        serializer.save(client=client)

    def create(self, request, *args, **kwargs):
        # Support seamless save/upsert since client -> ChatbotConfiguration is OneToOne
        client = self._creation_client(request)

        existing = ChatbotConfiguration.objects.filter(client=client).first() if client else None
        if existing:
            serializer = self.get_serializer(existing, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            self.perform_update(serializer)
            return Response(serializer.data, status=status.HTTP_200_OK)
        return super().create(request, *args, **kwargs)

    @action(detail=True, methods=['post'])
    def simulate(self, request, pk=None):
        """
        Interactive sandbox to test the AI chatbot using the client's actual knowledge documents.
        Never hallucinates fake business inventory or pricing.
        """
        config = self.get_object()
        serializer = SimulateChatSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        user_msg = serializer.validated_data['message']
        history = serializer.validated_data.get('history', [])

        service = ChatbotAIService(config)
        result = service.generate_response(user_msg, conversation_history=history)
        return Response(result)

    @action(detail=False, methods=['post'], url_path='test_auto_reply')
    def test_auto_reply(self, request):
        """
        Tests the client's real auto-reply configuration from the database.
        Never outputs hardcoded fake business or wedding data.
        """
        user = request.user
        client = user.client if hasattr(user, 'client') and user.client else None
        if not client and user.is_superadmin:
            client = Client.objects.first()
        if not client:
            raise PermissionDenied('A client workspace is required.')

        phone_number = request.data.get('phone_number', '')
        incoming_text = str(request.data.get('message', '')).strip().lower()
        dispatch_to_phone = request.data.get('dispatch_to_phone', False)

        config = ChatbotConfiguration.objects.filter(client=client).first()
        welcome = config.welcome_message if (config and config.welcome_message) else f"Hello! Welcome to {client.name}."
        fallback = config.fallback_message if (config and config.fallback_message) else "Thank you for your message. Our team will get back to you shortly."

        # If incoming is a greeting, use welcome message
        if incoming_text in ['hi', 'hello', 'hey', 'start', 'menu']:
            reply_text = welcome
        else:
            # Check AI service if config exists
            reply_text = fallback
            if config and config.is_enabled:
                ai_service = ChatbotAIService(config)
                ai_resp = ai_service.generate_response(incoming_text)
                if ai_resp.get('response'):
                    reply_text = ai_resp['response']

        from apps.whatsapp.meta_client import MetaCloudAPIClient
        from apps.whatsapp.models import WhatsAppAccount
        from apps.billing.services import get_rate_breakdown, require_positive_wallet, charge_client_usage

        gateway_res = None
        if dispatch_to_phone and phone_number:
            svc_rate, _, _ = get_rate_breakdown(client, 'SERVICE')
            ok, wallet, err_msg = require_positive_wallet(
                client,
                min_amount=svc_rate,
                is_superadmin=request.user.is_superadmin,
                action_label='send WhatsApp chatbot test messages',
            )
            if not ok:
                return Response(
                    {'success': False, 'error': err_msg, 'wallet_balance': str(wallet.balance if wallet else '0.00')},
                    status=status.HTTP_402_PAYMENT_REQUIRED,
                )

            account = (
                WhatsAppAccount.objects.filter(client=client, connection_status='CONNECTED').first()
            )
            if account and account.phone_number_id:
                meta = MetaCloudAPIClient(
                    phone_number_id=account.phone_number_id,
                    access_token=account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', ''),
                    waba_id=account.waba_id or getattr(settings, 'META_WABA_ID', '')
                )
                if meta.is_configured:
                    clean_phone = ''.join(c for c in str(phone_number) if c.isdigit())
                    target_phone = ('91' + clean_phone) if len(clean_phone) == 10 else clean_phone
                    gateway_res = meta.send_text_message(to_phone_number=target_phone, text_content=reply_text)
                    if gateway_res and gateway_res.get('success'):
                        charge_client_usage(
                            client=client,
                            category='SERVICE',
                            description=f"Chatbot reply sent to +{target_phone}",
                            reference_id=gateway_res.get('wamid', ''),
                            whatsapp_account=account,
                            is_exempt=request.user.is_superadmin,
                        )

        return Response({
            'success': True,
            'response': reply_text,
            'dispatched': bool(dispatch_to_phone),
            'gateway_result': gateway_res
        })


class KnowledgeDocumentViewSet(viewsets.ModelViewSet):
    """
    Knowledge base documents and FAQ items used for AI chatbot context.
    """
    serializer_class = KnowledgeDocumentSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['title', 'content']
    ordering_fields = ['title', 'created_at']

    def get_queryset(self):
        user = self.request.user
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                return KnowledgeDocument.objects.filter(client_id=client_id).select_related('client', 'chatbot')
            return KnowledgeDocument.objects.all().select_related('client', 'chatbot')
        if user.client:
            return KnowledgeDocument.objects.filter(client=user.client).select_related('client', 'chatbot')
        return KnowledgeDocument.objects.none()

    def perform_create(self, serializer):
        user = self.request.user
        client = user.client if not user.is_superadmin else serializer.validated_data.get('client')
        if not client:
            raise PermissionDenied('A client workspace is required.')
        self._validate_ownership(serializer, client)
        chatbot = serializer.validated_data.get('chatbot')
        if not chatbot:
            chatbot, _ = ChatbotConfiguration.objects.get_or_create(client=client)
        serializer.save(client=client, chatbot=chatbot)

    def _validate_ownership(self, serializer, client):
        requested_client = serializer.validated_data.get('client')
        if requested_client and requested_client != client:
            raise ValidationError({'client': 'Cannot move a document to another workspace.'})
        chatbot = serializer.validated_data.get('chatbot')
        if chatbot and chatbot.client_id != client.id:
            raise ValidationError({'chatbot': 'Chatbot must belong to the same workspace.'})

    def perform_update(self, serializer):
        client = serializer.instance.client
        self._validate_ownership(serializer, client)
        serializer.save(client=client)
