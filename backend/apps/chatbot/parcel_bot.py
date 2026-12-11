import re
from apps.chatbot.models import ParcelLoad


def handle_parcel_chatbot_message(client, message_text):
    """
    Live Parcel / Lorry Load Board responder for logistics clients (e.g. Infisq Innovations).
    Only activates if the client has ParcelLoad records.
    """
    if not client or not ParcelLoad.objects.filter(client=client).exists():
        return None

    cmd = (message_text or '').strip().lower()
    is_greet = bool(re.match(r'^(h+i+|h+e+l+o+|h+e+y+|menu|main menu)$', cmd))

    if is_greet:
        return {
            'text': (
                f"🚚 *Welcome to {client.name}!*\n\n"
                f"Tap below to view available loads & dispatch contact 👇"
            ),
            'buttons': [
                {'id': 'parcel_view_loads', 'title': '📦 View Loads'},
            ],
        }

    if cmd in ('parcel_view_loads', 'parcel_view', 'parcel_refresh', 'view loads', 'view available loads', 'view available loa', 'refresh loads') or 'available loa' in cmd or 'refresh loads' in cmd or 'view loads' in cmd:
        loads = list(ParcelLoad.objects.filter(client=client, status='AVAILABLE').order_by('-created_at')[:10])
        if not loads:
            return {
                'text': "📦 No available parcel loads right now. Please check back shortly!",
                'buttons': [{'id': 'parcel_view_loads', 'title': '🔄 Refresh Loads'}],
            }
        lines = [f"📦 *Available Parcel Loads — {client.name}*\n"]
        for idx, ld in enumerate(loads, 1):
            mat = f"\n• Material: {ld.material_details}" if ld.material_details else ""
            lines.append(
                f"{idx}️⃣ *{ld.load_code}: {ld.from_city} → {ld.to_city}*{mat}\n"
                f"• Call Dispatch: *{ld.contact_phone}*\n"
            )
        lines.append("📞 *Call the number above to book a load!*")
        return {
            'text': "\n".join(lines),
            'buttons': [{'id': 'parcel_view_loads', 'title': '🔄 Refresh Loads'}],
        }

    return None
