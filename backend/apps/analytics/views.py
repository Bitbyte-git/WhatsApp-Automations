from rest_framework import views, permissions
from rest_framework.response import Response
from django.db.models import Count, Sum, Q
from django.utils import timezone
from datetime import timedelta

from apps.clients.models import Client
from apps.whatsapp.models import WhatsAppAccount
from apps.inbox.models import Message
from apps.billing.models import Wallet, WalletTransaction, UsageRecord
from apps.inbox.serializers import MessageSerializer
from apps.clients.serializers import ClientSerializer
from apps.billing.serializers import WalletTransactionSerializer

class OverviewStatsView(views.APIView):
    """
    Returns authentic summary metrics computed directly from database tables.
    Never uses mock data or hardcoded numbers.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if not user.is_superadmin and not user.client_id:
            return Response({'error': 'No client workspace linked.'}, status=403)
        target_client = user.client if not user.is_superadmin else None

        client_filter = request.query_params.get('client_id')
        if user.is_superadmin and client_filter:
            target_client = Client.objects.filter(id=client_filter).first()
            if not target_client:
                return Response({'error': 'Client not found.'}, status=404)

        # Messages query
        msg_qs = Message.objects.all()
        acct_qs = WhatsAppAccount.objects.all()
        wallet_qs = Wallet.objects.all()
        client_count = Client.objects.filter(status='ACTIVE').count()

        if target_client:
            msg_qs = msg_qs.filter(client=target_client)
            acct_qs = acct_qs.filter(client=target_client)
            wallet_qs = wallet_qs.filter(client=target_client)
            client_count = 1

        total_sent = msg_qs.filter(direction='OUTBOUND', status__in=['SENT', 'DELIVERED', 'READ']).count()
        total_delivered = msg_qs.filter(status__in=['DELIVERED', 'READ']).count()
        total_failed = msg_qs.filter(status='FAILED').count()
        connected_accounts = acct_qs.filter(connection_status='CONNECTED').count()
        total_accounts = acct_qs.count()

        total_wallet_balance = wallet_qs.aggregate(total=Sum('balance'))['total'] or 0

        # Message category counts
        usage_qs = UsageRecord.objects.all()
        if target_client:
            usage_qs = usage_qs.filter(client=target_client)

        categories = {
            'marketing': usage_qs.filter(category='MARKETING').count(),
            'utility': usage_qs.filter(category='UTILITY').count(),
            'authentication': usage_qs.filter(category='AUTHENTICATION').count(),
            'service': usage_qs.filter(category='SERVICE').count(),
        }

        return Response({
            'total_clients': client_count,
            'connected_accounts': connected_accounts,
            'total_accounts': total_accounts,
            'total_messages_sent': total_sent,
            'total_messages_delivered': total_delivered,
            'total_messages_failed': total_failed,
            'total_wallet_balance': float(total_wallet_balance),
            'category_breakdown': categories,
            'has_data': bool(total_sent > 0 or total_accounts > 0 or client_count > 0)
        })


class UsageBreakdownView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        periods = {'all': None, '30d': 30, '90d': 90, '180d': 180, '365d': 365}
        period = request.query_params.get('range', 'all')
        if period not in periods:
            return Response({'error': 'Invalid usage range.'}, status=400)

        usage = UsageRecord.objects.all()
        user = request.user
        if user.is_superadmin:
            client_id = request.query_params.get('client_id')
            if client_id:
                if (
                    not client_id.isascii() or not client_id.isdecimal()
                    or len(client_id) > 19 or not 1 <= int(client_id) <= 9223372036854775807
                ):
                    return Response({'error': 'Invalid client ID.'}, status=400)
                usage = usage.filter(client_id=int(client_id))
        else:
            usage = usage.filter(client_id=user.client_id)

        days = periods[period]
        if days is not None:
            now = timezone.now()
            usage = usage.filter(created_at__gte=now - timedelta(days=days), created_at__lte=now)

        counts = usage.aggregate(
            marketing=Count('id', filter=Q(category='MARKETING')),
            utility=Count('id', filter=Q(category='UTILITY')),
            authentication=Count('id', filter=Q(category='AUTHENTICATION')),
            service=Count('id', filter=Q(category='SERVICE')),
        )
        return Response({'range': period, 'categories': counts})


class MessageUsageAnalyticsView(views.APIView):
    """
    Time-series message usage reports with filters:
    Today, Last 7 Days, Last 30 Days, Custom Range.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if not user.is_superadmin and not user.client_id:
            return Response({'error': 'No client workspace linked.'}, status=403)
        time_range = request.query_params.get('range', '7d')
        now = timezone.now()

        if time_range == 'today':
            start_date = now.replace(hour=0, minute=0, second=0, microsecond=0)
            buckets = [
                (start_date, start_date + timedelta(days=1), start_date.strftime('%b %d'))
            ]
        elif time_range == '30d':
            start_date = (now - timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0)
            buckets = [
                (
                    start_date + timedelta(days=i),
                    start_date + timedelta(days=i + 1),
                    (start_date + timedelta(days=i)).strftime('%b %d'),
                )
                for i in range(30)
            ]
        elif time_range == '90d':
            start_date = (now - timedelta(days=90)).replace(hour=0, minute=0, second=0, microsecond=0)
            buckets = [
                (
                    start_date + timedelta(days=i * 7),
                    start_date + timedelta(days=(i + 1) * 7),
                    (start_date + timedelta(days=i * 7)).strftime('%b %d'),
                )
                for i in range(13)
            ]
        elif time_range == '180d':
            start_date = (now - timedelta(days=180)).replace(hour=0, minute=0, second=0, microsecond=0)
            buckets = [
                (
                    start_date + timedelta(days=i * 30),
                    start_date + timedelta(days=(i + 1) * 30),
                    (start_date + timedelta(days=i * 30)).strftime('%b %Y'),
                )
                for i in range(6)
            ]
        else:  # default 7d
            start_date = (now - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
            buckets = [
                (
                    start_date + timedelta(days=i),
                    start_date + timedelta(days=i + 1),
                    (start_date + timedelta(days=i)).strftime('%b %d'),
                )
                for i in range(7)
            ]

        msg_qs = Message.objects.filter(created_at__gte=start_date)
        if not user.is_superadmin and user.client:
            msg_qs = msg_qs.filter(client=user.client)
        elif user.is_superadmin and request.query_params.get('client_id'):
            msg_qs = msg_qs.filter(client_id=request.query_params.get('client_id'))

        # Aggregate bucket counts
        daily_series = []
        for b_start, b_end, b_label in buckets:
            bucket_msgs = msg_qs.filter(created_at__gte=b_start, created_at__lt=b_end)
            sent = bucket_msgs.filter(direction='OUTBOUND', status__in=['SENT', 'DELIVERED', 'READ']).count()
            delivered = bucket_msgs.filter(status__in=['DELIVERED', 'READ']).count()
            failed = bucket_msgs.filter(status='FAILED').count()

            daily_series.append({
                'date': b_label,
                'sent': sent,
                'delivered': delivered,
                'failed': failed,
            })

        # Category usage
        usage_qs = UsageRecord.objects.filter(created_at__gte=start_date)
        if not user.is_superadmin and user.client:
            usage_qs = usage_qs.filter(client=user.client)
        elif user.is_superadmin and request.query_params.get('client_id'):
            usage_qs = usage_qs.filter(client_id=request.query_params.get('client_id'))

        categories = {
            'marketing': usage_qs.filter(category='MARKETING').count(),
            'utility': usage_qs.filter(category='UTILITY').count(),
            'authentication': usage_qs.filter(category='AUTHENTICATION').count(),
            'service': usage_qs.filter(category='SERVICE').count(),
        }

        total_in_period = msg_qs.count()

        return Response({
            'range': time_range,
            'total_messages': total_in_period,
            'time_series': daily_series,
            'categories': categories,
            'has_records': total_in_period > 0
        })


class RecentActivityView(views.APIView):
    """
    Returns actual recent client registrations, transactions, and message activities.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if not user.is_superadmin and not user.client_id:
            return Response({'error': 'No client workspace linked.'}, status=403)
        limit = int(request.query_params.get('limit', 5))

        client_id = request.query_params.get('client_id')
        target_client = user.client if not user.is_superadmin else None
        if user.is_superadmin and client_id:
            target_client = Client.objects.filter(id=client_id).first()
            if not target_client:
                return Response({'error': 'Client not found.'}, status=404)

        # Recent registrations (superadmin only or relevant client)
        recent_clients = []
        if user.is_superadmin:
            clients_qs = Client.objects.all().order_by('-created_at')[:limit]
            recent_clients = ClientSerializer(clients_qs, many=True).data

        # Recent transactions
        tx_qs = WalletTransaction.objects.all().order_by('-created_at')
        if target_client:
            tx_qs = tx_qs.filter(client=target_client)
        recent_txs = WalletTransactionSerializer(tx_qs[:limit], many=True).data

        # Recent messages
        msg_qs = Message.objects.all().select_related('contact', 'whatsapp_account').order_by('-created_at')
        if target_client:
            msg_qs = msg_qs.filter(client=target_client)
        recent_messages = MessageSerializer(msg_qs[:limit], many=True).data

        return Response({
            'recent_clients': recent_clients,
            'recent_transactions': recent_txs,
            'recent_messages': recent_messages,
        })
