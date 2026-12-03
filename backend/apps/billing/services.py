from decimal import Decimal, InvalidOperation
from django.db import transaction

from apps.billing.models import Wallet, WalletTransaction, UsageRecord
from apps.settings_manager.models import PlatformSetting


DEFAULT_CLIENT_RATES = {
    'MARKETING': Decimal('1.00'),
    'UTILITY': Decimal('0.25'),
    'SERVICE': Decimal('0.50'),
    'AUTHENTICATION': Decimal('0.25'),
}

DEFAULT_META_COSTS = {
    'MARKETING': Decimal('0.86'),
    'UTILITY': Decimal('0.12'),
    'SERVICE': Decimal('0.45'),
    'AUTHENTICATION': Decimal('0.12'),
}


def _to_decimal(raw_val, fallback):
    try:
        if raw_val is None or str(raw_val).strip() == '':
            return fallback
        return Decimal(str(raw_val)).quantize(Decimal('0.01'))
    except (InvalidOperation, ValueError, TypeError):
        return fallback


def normalize_category(category):
    cat = (category or 'MARKETING').strip().upper()
    if cat in DEFAULT_CLIENT_RATES:
        return cat
    return 'MARKETING'


def get_default_selling_rates():
    """Returns global Admin default selling prices charged to clients."""
    return {
        'MARKETING': _to_decimal(PlatformSetting.get_effective_setting('DEFAULT_MARKETING_RATE', '1.00'), DEFAULT_CLIENT_RATES['MARKETING']),
        'UTILITY': _to_decimal(PlatformSetting.get_effective_setting('DEFAULT_UTILITY_RATE', '0.25'), DEFAULT_CLIENT_RATES['UTILITY']),
        'SERVICE': _to_decimal(PlatformSetting.get_effective_setting('DEFAULT_SERVICE_RATE', '0.50'), DEFAULT_CLIENT_RATES['SERVICE']),
        'AUTHENTICATION': _to_decimal(PlatformSetting.get_effective_setting('DEFAULT_AUTHENTICATION_RATE', '0.25'), DEFAULT_CLIENT_RATES['AUTHENTICATION']),
    }


def get_meta_cost_rates():
    """Returns internal Meta Cloud API base costs paid by Bit Byte Technologies."""
    return {
        'MARKETING': _to_decimal(PlatformSetting.get_effective_setting('META_COST_MARKETING', '0.86'), DEFAULT_META_COSTS['MARKETING']),
        'UTILITY': _to_decimal(PlatformSetting.get_effective_setting('META_COST_UTILITY', '0.12'), DEFAULT_META_COSTS['UTILITY']),
        'SERVICE': _to_decimal(PlatformSetting.get_effective_setting('META_COST_SERVICE', '0.45'), DEFAULT_META_COSTS['SERVICE']),
        'AUTHENTICATION': _to_decimal(PlatformSetting.get_effective_setting('META_COST_AUTHENTICATION', '0.12'), DEFAULT_META_COSTS['AUTHENTICATION']),
    }


def get_client_effective_rates(client):
    """Returns effective selling rates for a client (custom override or platform default)."""
    defaults = get_default_selling_rates()
    if not client:
        return {k: str(v) for k, v in defaults.items()}

    return {
        'MARKETING': str(client.marketing_rate if client.marketing_rate is not None else defaults['MARKETING']),
        'UTILITY': str(client.utility_rate if client.utility_rate is not None else defaults['UTILITY']),
        'SERVICE': str(client.service_rate if client.service_rate is not None else defaults['SERVICE']),
        'AUTHENTICATION': str(client.authentication_rate if client.authentication_rate is not None else defaults['AUTHENTICATION']),
    }


def get_rate_breakdown(client, category):
    """Returns (client_rate, meta_cost, platform_fee) for dual-cost accounting."""
    cat = normalize_category(category)
    defaults = get_default_selling_rates()
    meta_costs = get_meta_cost_rates()

    custom_map = {
        'MARKETING': getattr(client, 'marketing_rate', None) if client else None,
        'UTILITY': getattr(client, 'utility_rate', None) if client else None,
        'SERVICE': getattr(client, 'service_rate', None) if client else None,
        'AUTHENTICATION': getattr(client, 'authentication_rate', None) if client else None,
    }
    client_rate = custom_map[cat] if custom_map[cat] is not None else defaults[cat]
    meta_cost = meta_costs[cat]
    platform_fee = max(Decimal('0.00'), Decimal(client_rate) - Decimal(meta_cost))
    return Decimal(client_rate), Decimal(meta_cost), Decimal(platform_fee)


def is_admin_platform_client(client):
    """True when the workspace belongs to Bit Byte Technologies master Admin."""
    return bool(client and 'bit byte' in (client.name or '').lower())


def require_positive_wallet(client, min_amount=Decimal('0.01'), is_superadmin=False, action_label='send messages'):
    """
    Checks that a client has usable prepaid wallet credits.
    Returns (allowed: bool, wallet: Wallet | None, error_message: str | None).
    """
    if not client:
        return (is_superadmin, None, None if is_superadmin else 'Client workspace not found.')

    wallet, _ = Wallet.objects.get_or_create(client=client, defaults={'balance': Decimal('0.0000')})
    if is_superadmin or is_admin_platform_client(client):
        return True, wallet, None

    if wallet.is_locked or wallet.balance <= Decimal('0.0000') or wallet.balance < Decimal(min_amount):
        return (
            False,
            wallet,
            f"Insufficient wallet credits (Available: ₹{wallet.balance:.2f}). Please contact Bit Byte Technologies Admin to add credits before trying to {action_label}.",
        )
    return True, wallet, None


def charge_client_usage(
    client,
    category,
    description,
    reference_id='',
    whatsapp_account=None,
    message=None,
    is_exempt=False,
):
    """
    Atomically deducts the client's selling rate from their wallet (e.g. ₹1.00) while
    recording internal Meta base cost (e.g. ₹0.86) and Admin profit margin (₹0.14) in UsageRecord.
    """
    if not client:
        return None

    cat = normalize_category(category)
    client_rate, meta_cost, platform_fee = get_rate_breakdown(client, cat)

    with transaction.atomic():
        wallet, _ = Wallet.objects.select_for_update().get_or_create(
            client=client,
            defaults={'balance': Decimal('0.0000')},
        )
        current_bal = Decimal(str(wallet.balance or '0.0000'))
        if not is_exempt and client_rate > Decimal('0.00'):
            wallet.balance = current_bal - client_rate
            wallet.save(update_fields=['balance'])

            WalletTransaction.objects.create(
                wallet=wallet,
                client=client,
                transaction_type='DEBIT',
                amount=client_rate,
                balance_after=wallet.balance,
                category=cat,
                description=description,
                reference_id=reference_id,
                status='SUCCESS',
            )

        UsageRecord.objects.create(
            client=client,
            whatsapp_account=whatsapp_account,
            message=message,
            category=cat,
            meta_cost=meta_cost,
            platform_fee=Decimal('0.0000') if is_exempt else platform_fee,
            tax_amount=Decimal('0.0000'),
            total_cost=meta_cost if is_exempt else client_rate,
        )
    return wallet
