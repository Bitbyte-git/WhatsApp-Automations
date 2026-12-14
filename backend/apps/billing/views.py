from rest_framework import viewsets, permissions, filters, status, views
from rest_framework.decorators import action
from rest_framework.response import Response
from django.utils import timezone
from decimal import Decimal
import uuid

from apps.billing.models import Wallet, WalletTransaction, UsageRecord, Invoice
from apps.billing.serializers import (
    WalletSerializer,
    WalletTransactionSerializer,
    UsageRecordSerializer,
    InvoiceSerializer,
    RechargeWalletSerializer,
)
from apps.clients.models import Client

class WalletView(views.APIView):
    """
    Returns the active wallet for the requesting client.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        target_client = user.client

        if not user.is_superadmin and not target_client:
            return Response({'error': 'No client workspace linked.'}, status=status.HTTP_403_FORBIDDEN)

        if user.is_superadmin:
            client_id = request.query_params.get('client_id') or request.headers.get('X-Tenant-ID')
            if client_id:
                target_client = Client.objects.filter(id=client_id).first()
                if not target_client:
                    return Response({'error': 'Client not found.'}, status=status.HTTP_404_NOT_FOUND)

        if not target_client:
            # Platform superadmin overview of all wallets + dual-cost profit summary
            from django.db.models import Sum
            from apps.billing.services import get_default_selling_rates, get_meta_cost_rates

            wallets = Wallet.objects.all().select_related('client')
            total_balance = sum(w.balance for w in wallets)
            agg = UsageRecord.objects.aggregate(
                total_client_billed=Sum('total_cost'),
                total_meta_cost=Sum('meta_cost'),
                total_profit=Sum('platform_fee'),
            )
            return Response({
                'overview': True,
                'total_platform_balance': str(total_balance),
                'wallets': WalletSerializer(wallets, many=True).data,
                'default_rates': {k: str(v) for k, v in get_default_selling_rates().items()},
                'meta_cost_rates': {k: str(v) for k, v in get_meta_cost_rates().items()},
                'profit_summary': {
                    'total_client_billed': str(agg['total_client_billed'] or Decimal('0.00')),
                    'total_meta_cost': str(agg['total_meta_cost'] or Decimal('0.00')),
                    'total_profit': str(agg['total_profit'] or Decimal('0.00')),
                },
            })

        wallet, _ = Wallet.objects.get_or_create(client=target_client, defaults={'balance': 0.0000})
        return Response(WalletSerializer(wallet).data)


class RechargeWalletView(views.APIView):
    """
    Admin-only endpoint to manually add credits to a client's prepaid wallet
    after offline / direct payment confirmation. Clients cannot self-recharge.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if not request.user.is_superadmin:
            return Response(
                {
                    'error': 'Only Bit Byte Technologies Admin can add wallet credits. Please contact Admin for top-up.',
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = RechargeWalletSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        data = serializer.validated_data
        if not request.user.check_password(data['admin_password']):
            return Response(
                {'error': 'Incorrect Admin password. Credit transfer cancelled.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        amount = Decimal(str(data['amount']))
        gst_pct = Decimal(str(data.get('gst_percentage') or '0.00'))
        gst_amt = (amount * gst_pct / Decimal('100')).quantize(Decimal('0.01'))
        total_paid = amount + gst_amt
        payment_method = data.get('payment_method', 'ADMIN_CREDIT')
        reference_id = data.get('reference_id') or f"ADMIN-{uuid.uuid4().hex[:10].upper()}"

        client_id = data.get('client_id') or request.headers.get('X-Tenant-ID')
        client = Client.objects.filter(id=client_id).first() if client_id else request.user.client

        if not client:
            return Response({'error': 'Client must be specified'}, status=status.HTTP_400_BAD_REQUEST)

        wallet, _ = Wallet.objects.get_or_create(client=client, defaults={'balance': Decimal('0.0000')})
        wallet.balance = Decimal(str(wallet.balance)) + amount
        wallet.save(update_fields=['balance'])

        gst_note = f" | GST {gst_pct}%: ₹{gst_amt} (Total ₹{total_paid})" if gst_pct > 0 else ""
        tx = WalletTransaction.objects.create(
            wallet=wallet,
            client=client,
            transaction_type='CREDIT',
            amount=amount,
            balance_after=wallet.balance,
            category='RECHARGE',
            description=f"Credits added by Bit Byte Admin ({payment_method}{gst_note})",
            reference_id=reference_id,
            payment_method=payment_method,
            status='SUCCESS'
        )

        return Response({
            'message': f"Added INR {amount} credits to {client.name}{gst_note}",
            'gst_percentage': str(gst_pct),
            'gst_amount': str(gst_amt),
            'total_paid': str(total_paid),
            'transaction': WalletTransactionSerializer(tx).data,
            'wallet': WalletSerializer(wallet).data
        })


class TransactionViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Full ledger of all transactions with filters by type, category, date, and reference.
    """
    serializer_class = WalletTransactionSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['reference_id', 'description', 'category']
    ordering_fields = ['created_at', 'amount', 'category']

    def get_queryset(self):
        user = self.request.user
        tx_type = self.request.query_params.get('type')
        category = self.request.query_params.get('category')

        qs = WalletTransaction.objects.none()
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                qs = WalletTransaction.objects.filter(client_id=client_id)
            else:
                qs = WalletTransaction.objects.all()
        elif user.client:
            qs = WalletTransaction.objects.filter(client=user.client)

        if tx_type:
            qs = qs.filter(transaction_type=tx_type.upper())
        if category:
            qs = qs.filter(category=category.upper())

        return qs.select_related('client', 'wallet').order_by('-created_at')


class UsageRecordViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Detailed audit of message costs: Meta charges, platform markup, and taxes.
    """
    serializer_class = UsageRecordSerializer
    permission_classes = [permissions.IsAuthenticated]
    ordering_fields = ['created_at', 'total_cost']

    def get_queryset(self):
        user = self.request.user
        qs = UsageRecord.objects.none()
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                qs = UsageRecord.objects.filter(client_id=client_id)
            else:
                qs = UsageRecord.objects.all()
        elif user.client:
            qs = UsageRecord.objects.filter(client=user.client)

        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(category=category.upper())

        return qs.select_related('client', 'whatsapp_account').order_by('-created_at')


class InvoiceViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Client billing invoices.
    """
    serializer_class = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if user.is_superadmin:
            client_id = self.request.query_params.get('client_id')
            if client_id:
                return Invoice.objects.filter(client_id=client_id).select_related('client')
            return Invoice.objects.all().select_related('client')
        if user.client:
            return Invoice.objects.filter(client=user.client).select_related('client')
        return Invoice.objects.none()
