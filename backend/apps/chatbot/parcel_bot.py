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
                f"🚚 *{client.name} — லாரி லோடு விவரங்கள்!*\n\n"
                f"கிடைக்கும் லோடுகளைப் பார்க்க கீழே உள்ள பட்டனை அழுத்தவும் 👇"
            ),
            'buttons': [
                {'id': 'parcel_view_loads', 'title': '📦 லோடு பார்க்க'},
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
                f"✅ *{load_code} லோடுக்கான உங்கள் கோரிக்கை பெறப்பட்டது!*\n\n"
                "எங்கள் குழுவினர் உங்கள் எண்ணைப் பெற்றுள்ளனர். விரைவில் உங்களைத் தொடர்பு கொள்வார்கள்."
            ),
            'buttons': [{'id': 'parcel_view_loads', 'title': '📦 லோடு பார்க்க'}],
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
                "✅ *உங்கள் கோரிக்கை பெறப்பட்டது!*\n\n"
                "எங்கள் குழுவினர் உங்கள் எண்ணைப் பெற்றுள்ளனர். விரைவில் உங்களைத் தொடர்பு கொள்வார்கள்."
            ),
            'buttons': [{'id': 'parcel_view_loads', 'title': '📦 லோடு பார்க்க'}],
        }

    if cmd in ('parcel_view_loads', 'parcel_view', 'parcel_refresh', 'view loads', 'view available loads', 'view available loa', 'refresh loads', '📦 லோடு பார்க்க', '🔄 புதுப்பிக்க') or 'available loa' in cmd or 'refresh loads' in cmd or 'view loads' in cmd:
        loads = list(ParcelLoad.objects.filter(client=client, status='AVAILABLE').order_by('-created_at')[:10])
        if not loads:
            return {
                'text': "📦 தற்போது எந்த லோடும் இல்லை. சிறிது நேரம் கழித்து மீண்டும் பார்க்கவும்!",
                'buttons': [{'id': 'parcel_view_loads', 'title': '🔄 புதுப்பிக்க'}],
            }
        lines = [f"📦 *கிடைக்கும் லாரி லோடுகள் — {client.name}*\n"]
        list_rows = []
        for idx, ld in enumerate(loads, 1):
            mat = f"\n• விவரம்: {ld.material_details}" if ld.material_details else ""
            entry = (
                f"{idx}️⃣ *{ld.load_code}: {ld.from_city} → {ld.to_city}*{mat}\n"
                f"• அழைக்க: *{ld.contact_phone}*\n"
            )
            if len("\n".join(lines)) + len(entry) <= 900:
                lines.append(entry)
            list_rows.append({
                'id': f"parcel_book_{ld.load_code}",
                'title': f"{ld.load_code}"[:24],
                'description': f"{ld.from_city} → {ld.to_city} | {ld.contact_phone}"[:72],
            })
        lines.append("👇 *லோடு புக் செய்ய கீழே 'லோடு தேர்வு' அழுத்தவும்!*")
        return {
            'text': "\n".join(lines)[:1000],
            'list_button': 'லோடு தேர்வு',
            'list_rows': list_rows,
        }

    return None
