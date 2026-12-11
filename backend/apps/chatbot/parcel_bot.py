import re
from apps.chatbot.models import ParcelLoad


def handle_parcel_chatbot_message(client, message_text, sender_phone='', sender_name=''):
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

    if cmd.startswith('parcel_book_'):
        load_code = cmd.replace('parcel_book_', '').upper()
        if sender_phone:
            try:
                from apps.chatbot.models import ProductInquiry
                ProductInquiry.objects.create(
                    client=client,
                    phone_number=sender_phone,
                    customer_name=sender_name or 'Lorry Owner',
                    product_code=load_code,
                    action='BOOK',
                )
            except Exception as e:
                print("PARCEL BOOKING SAVE ERROR:", e)
        return {
            'text': (
                f"✅ *Booking Request Received for {load_code}!*\n\n"
                "Our dispatch team has received your contact details and will call you shortly."
            ),
            'buttons': [{'id': 'parcel_view_loads', 'title': '📦 View Loads'}],
        }

    if cmd in ('parcel_confirm_order', 'confirm order', '✅ confirm order'):
        if sender_phone:
            try:
                from apps.chatbot.models import ProductInquiry
                ProductInquiry.objects.create(
                    client=client,
                    phone_number=sender_phone,
                    customer_name=sender_name or 'Lorry Owner',
                    product_code='LORRY-LOAD',
                    action='BOOK',
                )
            except Exception as e:
                print("PARCEL BOOKING SAVE ERROR:", e)
        return {
            'text': (
                "✅ *Order Request Received!*\n\n"
                "Our dispatch team has received your contact details and will call you shortly."
            ),
            'buttons': [{'id': 'parcel_view_loads', 'title': '📦 View Loads'}],
        }

    if cmd in ('parcel_view_loads', 'parcel_view', 'parcel_refresh', 'view loads', 'view available loads', 'view available loa', 'refresh loads') or 'available loa' in cmd or 'refresh loads' in cmd or 'view loads' in cmd:
        loads = list(ParcelLoad.objects.filter(client=client, status='AVAILABLE').order_by('-created_at')[:10])
        if not loads:
            return {
                'text': "📦 No available lorry loads right now. Please check back shortly!",
                'buttons': [{'id': 'parcel_view_loads', 'title': '🔄 Refresh Loads'}],
            }
        lines = [f"📦 *Available Lorry Loads — {client.name}*\n"]
        list_rows = []
        for idx, ld in enumerate(loads, 1):
            mat = f"\n• Details: {ld.material_details}" if ld.material_details else ""
            entry = (
                f"{idx}️⃣ *{ld.load_code}: {ld.from_city} → {ld.to_city}*{mat}\n"
                f"• Call: *{ld.contact_phone}*\n"
            )
            if len("\n".join(lines)) + len(entry) <= 900:
                lines.append(entry)
            list_rows.append({
                'id': f"parcel_book_{ld.load_code}",
                'title': f"{ld.load_code}"[:24],
                'description': f"{ld.from_city} → {ld.to_city} | {ld.contact_phone}"[:72],
            })
        lines.append("👇 *Tap 'Select Load' below to book a specific Load ID!*")
        return {
            'text': "\n".join(lines)[:1000],
            'list_button': 'Select Load',
            'list_rows': list_rows,
        }

    return None
