import hmac
import hashlib
import json
import logging
import threading
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import views, permissions, viewsets

from apps.whatsapp.models import WhatsAppAccount, WebhookEvent
from apps.inbox.models import Contact, Conversation, Message
from apps.chatbot.models import ChatbotConfiguration
from apps.chatbot.ai_service import ChatbotAIService
from apps.whatsapp.meta_client import MetaCloudAPIClient
from apps.whatsapp.serializers import WebhookEventSerializer
from apps.settings_manager.models import PlatformSetting

logger = logging.getLogger(__name__)

_INACTIVITY_TIMERS = {}
_TIMER_LOCK = threading.Lock()


def _cancel_inactivity_timer(conv_id):
    with _TIMER_LOCK:
        old = _INACTIVITY_TIMERS.pop(conv_id, None)
        if old:
            old.cancel()


def _send_inactivity_notice(conv_id, client_id, account_id, contact_id, to_phone, phone_number_id, access_token, waba_id, trigger_ts):
    try:
        conv = Conversation.objects.filter(id=conv_id).first()
        if not conv:
            return
        # Skip if customer sent a newer message after this timer was scheduled
        if conv.last_message_at and conv.last_message_at.timestamp() > trigger_ts + 2:
            return

        if phone_number_id and str(phone_number_id).isdigit():
            mc = MetaCloudAPIClient(phone_number_id=phone_number_id, access_token=access_token, waba_id=waba_id)
        else:
            mc = MetaCloudAPIClient()

        if not mc.is_configured:
            return

        notice_text = (
            "It seems you've been inactive. Please clear this chat for safety.\n\n"
            'To continue, please type "Hi" to access the main menu.'
        )
        res = mc.send_text_message(to_phone_number=to_phone, text_content=notice_text)
        if res and res.get('success'):
            now = timezone.now()
            Message.objects.create(
                conversation_id=conv_id,
                client_id=client_id,
                whatsapp_account_id=account_id,
                contact_id=contact_id,
                wamid=res.get('wamid') or f"IDLE-{int(now.timestamp())}",
                direction='OUTBOUND',
                message_type='TEXT',
                content=notice_text,
                status='SENT',
                sent_at=now
            )
    except Exception as e:
        logger.warning(f"Inactivity timer notice failed for conv {conv_id}: {e}")
    finally:
        with _TIMER_LOCK:
            _INACTIVITY_TIMERS.pop(conv_id, None)


def _schedule_inactivity_timer(conv, client, account, contact, to_phone, meta_client, trigger_ts, delay_seconds=60.0):
    _cancel_inactivity_timer(conv.id)
    t = threading.Timer(
        delay_seconds,
        _send_inactivity_notice,
        args=(
            conv.id,
            client.id,
            account.id,
            contact.id,
            to_phone,
            meta_client.phone_number_id,
            meta_client.access_token,
            meta_client.waba_id,
            trigger_ts,
        ),
    )
    t.daemon = True
    with _TIMER_LOCK:
        _INACTIVITY_TIMERS[conv.id] = t
    t.start()

class MetaWhatsAppWebhookView(views.APIView):
    """
    Official webhook receiver for Meta WhatsApp Cloud API.
    Handles verification challenge (GET) and incoming event payloads (POST).
    Implements HMAC-SHA256 signature verification and event deduplication.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        mode = request.query_params.get('hub.mode')
        token = request.query_params.get('hub.verify_token')
        challenge = request.query_params.get('hub.challenge')

        verify_token = PlatformSetting.get_effective_setting(
            'META_VERIFY_TOKEN',
            'bitbyte_whatsapp_webhook_token_secure',
        )

        if mode == 'subscribe' and token == verify_token:
            logger.info("Meta webhook verification challenge succeeded.")
            return HttpResponse(challenge, content_type='text/plain', status=200)

        logger.warning(f"Meta webhook verification failed: token={token}")
        return HttpResponse('Verification failed', status=403)

    def post(self, request):
        try:
            return self._post_impl(request)
        except Exception:
            import traceback
            traceback.print_exc()
            raise

    def _post_impl(self, request):
        signature = request.headers.get('X-Hub-Signature-256', '')
        body_bytes = request.body
        app_secret = PlatformSetting.get_effective_setting('META_APP_SECRET', '')

        # 1. Signature Verification (when META_APP_SECRET is configured)
        if app_secret:
            expected_hash = hmac.new(app_secret.encode('utf-8'), body_bytes, hashlib.sha256).hexdigest()
            expected_sig = f"sha256={expected_hash}"
            if not hmac.compare_digest(signature, expected_sig):
                logger.error("Invalid Meta webhook HMAC signature.")
                return HttpResponse('Invalid signature', status=401)

        try:
            payload = json.loads(body_bytes.decode('utf-8'))
        except Exception as e:
            logger.error(f"Failed to parse webhook JSON: {e}")
            return HttpResponse('Bad JSON', status=400)

        # 2. Extract entries
        entries = payload.get('entry', [])
        for entry in entries:
            entry_id = entry.get('id', '')
            changes = entry.get('changes', [])
            for change in changes:
                field = change.get('field')
                value = change.get('value', {})
                metadata = value.get('metadata', {})
                phone_number_id = metadata.get('phone_number_id')

                # Identify WhatsApp Account
                account = None
                if phone_number_id:
                    account = WhatsAppAccount.objects.filter(phone_number_id=phone_number_id).select_related('client').first()

                # Coexistence: Handle smb_message_echoes, smb_app_state_sync, and history
                if field == 'smb_message_echoes' and account:
                    for echo in value.get('message_echoes', []):
                        msg_id = echo.get('id')
                        to_phone = echo.get('to')
                        if not msg_id or not to_phone:
                            continue
                        event_id = f"echo_{msg_id}"
                        if WebhookEvent.objects.filter(event_id=event_id).exists():
                            continue
                        WebhookEvent.objects.create(
                            event_id=event_id,
                            event_type='smb_message_echoes',
                            whatsapp_account=account,
                            payload=echo,
                            status='PROCESSED',
                            processed_at=timezone.now(),
                        )
                        contact, _ = Contact.objects.get_or_create(
                            client=account.client,
                            phone_number=to_phone,
                            defaults={'name': to_phone},
                        )
                        conv, _ = Conversation.objects.get_or_create(
                            client=account.client,
                            contact=contact,
                            whatsapp_account=account,
                        )
                        msg_type = echo.get('type', 'text')
                        body_text = (echo.get('text') or {}).get('body', '') if msg_type == 'text' else f"[{msg_type.upper()}]"
                        Message.objects.get_or_create(
                            wamid=msg_id,
                            defaults={
                                'conversation': conv,
                                'direction': 'OUTBOUND',
                                'message_type': msg_type,
                                'content': body_text,
                                'status': 'SENT',
                            },
                        )
                        conv.last_message_at = timezone.now()
                        conv.save(update_fields=['last_message_at'])
                    continue

                if field == 'smb_app_state_sync' and account:
                    for item in value.get('state_sync', []):
                        c_info = item.get('contact') or {}
                        c_phone = c_info.get('phone_number')
                        c_name = c_info.get('full_name') or c_info.get('first_name') or c_phone
                        if c_phone and item.get('action') in ('add', 'edit'):
                            Contact.objects.update_or_create(
                                client=account.client,
                                phone_number=c_phone,
                                defaults={'name': c_name},
                            )
                    WebhookEvent.objects.create(
                        event_id=f"state_sync_{phone_number_id}_{int(timezone.now().timestamp() * 1000)}",
                        event_type='smb_app_state_sync',
                        whatsapp_account=account,
                        payload=value,
                        status='PROCESSED',
                        processed_at=timezone.now(),
                    )
                    continue

                if field == 'history' and account:
                    for hist_block in value.get('history', []):
                        for thread in hist_block.get('threads', []):
                            t_phone = thread.get('id')
                            if not t_phone:
                                continue
                            contact, _ = Contact.objects.get_or_create(
                                client=account.client,
                                phone_number=t_phone,
                                defaults={'name': t_phone},
                            )
                            conv, _ = Conversation.objects.get_or_create(
                                client=account.client,
                                contact=contact,
                                whatsapp_account=account,
                            )
                            for h_msg in thread.get('messages', []):
                                h_id = h_msg.get('id')
                                if not h_id:
                                    continue
                                h_type = h_msg.get('type', 'text')
                                h_text = (h_msg.get('text') or {}).get('body', '') if h_type == 'text' else f"[{h_type.upper()}]"
                                h_dir = 'OUTBOUND' if h_msg.get('from') == account.phone_number else 'INBOUND'
                                Message.objects.get_or_create(
                                    wamid=h_id,
                                    defaults={
                                        'conversation': conv,
                                        'direction': h_dir,
                                        'message_type': h_type,
                                        'content': h_text,
                                        'status': 'DELIVERED',
                                    },
                                )
                    WebhookEvent.objects.create(
                        event_id=f"history_{phone_number_id}_{int(timezone.now().timestamp() * 1000)}",
                        event_type='history',
                        whatsapp_account=account,
                        payload={'threads_count': len(value.get('history', []))},
                        status='PROCESSED',
                        processed_at=timezone.now(),
                    )
                    continue

                # Process Status Updates (delivered, read, failed)
                statuses = value.get('statuses', [])
                for st in statuses:
                    wamid = st.get('id')
                    status_name = st.get('status', '').upper()
                    timestamp = st.get('timestamp')
                    event_id = f"status_{wamid}_{status_name}"

                    # Deduplication check
                    if WebhookEvent.objects.filter(event_id=event_id).exists():
                        continue

                    WebhookEvent.objects.create(
                        event_id=event_id,
                        event_type=f"message_status_{status_name.lower()}",
                        whatsapp_account=account,
                        payload=st,
                        status='PROCESSED',
                        processed_at=timezone.now()
                    )

                    # Update Message record
                    msg = Message.objects.filter(wamid=wamid).first()
                    if msg:
                        now = timezone.now()
                        if status_name == 'DELIVERED':
                            msg.status = 'DELIVERED'
                            msg.delivered_at = now
                        elif status_name == 'READ':
                            msg.status = 'READ'
                            msg.read_at = now
                        elif status_name == 'FAILED':
                            msg.status = 'FAILED'
                            errors = st.get('errors', [{}])
                            msg.error_code = str(errors[0].get('code', '')) if errors else ''
                            msg.error_message = errors[0].get('message', 'Delivery failed') if errors else ''
                        msg.save()

                    # Update Campaign & CampaignRecipient records
                    try:
                        from apps.campaigns.models import Campaign, CampaignRecipient
                        cr = CampaignRecipient.objects.filter(wamid=wamid).first()
                        if cr:
                            camp = cr.campaign
                            if status_name in ['DELIVERED', 'READ']:
                                target_status = 'READ' if status_name == 'READ' else 'DELIVERED'
                                if cr.status != target_status and not (cr.status == 'READ' and target_status == 'DELIVERED'):
                                    cr.status = target_status
                                    cr.processed_at = timezone.now()
                                    cr.save(update_fields=['status', 'processed_at'])
                                camp.delivered_count = camp.recipients.filter(status__in=['DELIVERED', 'READ']).count()
                                camp.read_count = camp.recipients.filter(status='READ').count()
                                camp.status = 'COMPLETED'
                                camp.save(update_fields=['delivered_count', 'read_count', 'status'])
                            elif status_name == 'FAILED':
                                cr.status = 'FAILED'
                                errors = st.get('errors', [{}])
                                err_item = errors[0] if errors else {}
                                err_code = err_item.get('code')
                                err_msg = err_item.get('message', 'Delivery failed')
                                if err_code == 131049:
                                    cr.error_message = 'Meta Error 131049: Meta blocked delivery to maintain ecosystem health. To reach new customers directly, send via Utility Notification.'
                                elif err_code == 131047:
                                    cr.error_message = 'Meta Error 131047: 24h customer window closed. Please send via Utility or Marketing template.'
                                elif err_code == 131026:
                                    cr.error_message = 'Meta Error 131026: Phone number not registered or inactive on WhatsApp.'
                                else:
                                    cr.error_message = f"Meta Error {err_code}: {err_msg}"
                                cr.save(update_fields=['status', 'error_message'])

                                # Auto-refund client wallet if this wamid was debited at dispatch time
                                if camp.client and wamid:
                                    from apps.billing.models import Wallet, WalletTransaction
                                    from django.db import transaction as db_tx
                                    debit_tx = WalletTransaction.objects.filter(
                                        client=camp.client,
                                        reference_id=wamid,
                                        transaction_type='DEBIT',
                                    ).first()
                                    refund_ref = f"REFUND_{wamid}"
                                    if debit_tx and not WalletTransaction.objects.filter(reference_id=refund_ref).exists():
                                        with db_tx.atomic():
                                            w_obj, _ = Wallet.objects.select_for_update().get_or_create(client=camp.client)
                                            w_obj.balance = w_obj.balance + debit_tx.amount
                                            w_obj.save(update_fields=['balance'])
                                            WalletTransaction.objects.create(
                                                wallet=w_obj,
                                                client=camp.client,
                                                transaction_type='CREDIT',
                                                amount=debit_tx.amount,
                                                balance_after=w_obj.balance,
                                                category=debit_tx.category,
                                                description=f"Auto-refund for failed message ({err_code or 'FAILED'})",
                                                reference_id=refund_ref,
                                                status='SUCCESS',
                                            )
                                camp.failed_count = (camp.failed_count or 0) + 1
                                if camp.sent_count > 0:
                                    camp.sent_count -= 1
                                if (camp.delivered_count or 0) == 0:
                                    camp.status = 'FAILED'
                                camp.save(update_fields=['failed_count', 'sent_count', 'status'])
                    except Exception as e:
                        logger.warning(f"Error updating campaign from webhook status: {e}")

                # Process Inbound Messages
                messages = value.get('messages', [])
                contacts_info = value.get('contacts', [])
                for msg_data in messages:
                    msg_id = msg_data.get('id')
                    from_phone = msg_data.get('from', '')
                    msg_type = msg_data.get('type', 'text').upper()
                    event_id = f"msg_{msg_id}"

                    # Deduplication check
                    if WebhookEvent.objects.filter(event_id=event_id).exists():
                        continue

                    # Extract sender name from Meta contact profile
                    sender_name = ''
                    for c_info in contacts_info:
                        if c_info.get('wa_id') == from_phone:
                            sender_name = c_info.get('profile', {}).get('name', '')
                            break

                    # Resolve client from account or default
                    if not account:
                        if str(msg_data.get('button', {}).get('payload') or '').startswith('EC:'):
                            WebhookEvent.objects.create(
                                event_id=event_id, event_type='ecommerce_button', payload=msg_data,
                                status='FAILED', error_message='Incoming WhatsApp account not found.',
                            )
                            logger.warning('E-commerce response received for unknown WhatsApp account.')
                            continue
                        account = WhatsAppAccount.objects.first()

                    if not account:
                        # Log unassigned webhook
                        WebhookEvent.objects.create(
                            event_id=event_id,
                            event_type='unassigned_message',
                            payload=msg_data,
                            status='FAILED',
                            error_message='No WhatsApp Account found for incoming message'
                        )
                        continue

                    client = account.client

                    ecommerce_handled = False
                    if msg_type == 'BUTTON' and str(msg_data.get('button', {}).get('payload') or '').startswith('EC:'):
                        if not app_secret:
                            logger.error('Cannot process e-commerce responses without META_APP_SECRET.')
                            return HttpResponse('Webhook signature verification is not configured', status=503)
                        from rest_framework.exceptions import ValidationError
                        from apps.chatbot.ecommerce import save_carousel_response
                        try:
                            ecommerce_handled = save_carousel_response(account, msg_data, sender_name)
                            if ecommerce_handled:
                                payload_str = str(msg_data.get('button', {}).get('payload') or '')
                                is_call = payload_str.endswith(':CALL')
                                reply_text = (
                                    "Thank you for your callback request! Our team will call you within 24 hours."
                                    if is_call
                                    else "Thank you! Your booking request has been received. Our team will contact you shortly."
                                )
                                try:
                                    token = account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
                                    if token and account.phone_number_id:
                                        MetaCloudAPIClient(account.phone_number_id, token).send_text_message(from_phone, reply_text)
                                except Exception as reply_exc:
                                    logger.warning('E-commerce auto-reply failed: %s', reply_exc)
                        except ValidationError as exc:
                            WebhookEvent.objects.create(
                                event_id=event_id, event_type='ecommerce_button', whatsapp_account=account,
                                payload=msg_data, status='FAILED', error_message=str(exc.detail),
                            )
                            logger.warning('E-commerce response could not be matched: %s', exc.detail)
                            continue

                    # Create or update Contact
                    contact, _ = Contact.objects.get_or_create(
                        client=client,
                        phone_number=from_phone,
                        defaults={'name': sender_name}
                    )
                    if sender_name and not contact.name:
                        contact.name = sender_name
                        contact.save(update_fields=['name'])

                    # Create or get Conversation
                    conv, _ = Conversation.objects.get_or_create(
                        client=client,
                        whatsapp_account=account,
                        contact=contact
                    )

                    # Extract content based on type
                    content = ''
                    media_url = ''
                    interactive_id = ''
                    if msg_type == 'TEXT':
                        content = msg_data.get('text', {}).get('body', '')
                    elif msg_type in ['IMAGE', 'VIDEO', 'DOCUMENT', 'AUDIO']:
                        media_obj = msg_data.get(msg_type.lower(), {})
                        media_url = media_obj.get('id', '') # Media ID to fetch
                        content = media_obj.get('caption', f"[{msg_type} Attachment]")
                    elif msg_type == 'INTERACTIVE':
                        interactive = msg_data.get('interactive', {})
                        btn_reply = interactive.get('button_reply', {})
                        list_reply = interactive.get('list_reply', {})
                        interactive_id = btn_reply.get('id', '') or list_reply.get('id', '')
                        content = btn_reply.get('title', '') or list_reply.get('title', '')
                    elif msg_type == 'BUTTON':
                        content = msg_data.get('button', {}).get('text', '')
                        interactive_id = msg_data.get('button', {}).get('payload', '')
                    else:
                        content = f"[{msg_type} message]"

                    now = timezone.now()
                    message_data = {
                        'conversation': conv, 'client': client, 'whatsapp_account': account, 'contact': contact,
                        'direction': 'INBOUND',
                        'message_type': msg_type if msg_type in dict(Message.TYPE_CHOICES) else 'TEXT',
                        'content': content, 'media_url': media_url, 'status': 'DELIVERED',
                        'delivered_at': now, 'raw_metadata': msg_data,
                    }
                    if ecommerce_handled:
                        message, message_created = Message.objects.get_or_create(wamid=msg_id, defaults=message_data)
                        if not message_created and (message.client_id != client.id or message.contact_id != contact.id):
                            logger.error('E-commerce response message ID belongs to another workspace.')
                            return HttpResponse('Conflicting message ID', status=400)
                    else:
                        message = Message.objects.create(wamid=msg_id, **message_data)
                        message_created = True

                    if message_created:
                        conv.unread_count += 1
                        conv.last_message_at = now
                        conv.last_message_preview = content[:200]
                        conv.save(update_fields=['unread_count', 'last_message_at', 'last_message_preview'])
                    _cancel_inactivity_timer(conv.id)

                    WebhookEvent.objects.create(
                        event_id=event_id,
                        event_type='incoming_message',
                        whatsapp_account=account,
                        payload=msg_data,
                        status='PROCESSED',
                        processed_at=now
                    )

                    if ecommerce_handled:
                        continue

                    # ── Dynamic Database-Driven Interactive Menu & Chatbot Flow ──
                    if content:
                        cleaned_content = content.strip().lower()
                        import re as _greet_re
                        if _greet_re.match(r'^(h+i+|h+e+l+o+|h+e+y+)$', cleaned_content) or 'main menu' in cleaned_content:
                            cleaned_content = 'hi'
                        if account.phone_number_id and str(account.phone_number_id).isdigit():
                            meta_client = MetaCloudAPIClient(
                                phone_number_id=account.phone_number_id,
                                access_token=account.access_token,
                                waba_id=account.waba_id
                            )
                        else:
                            meta_client = MetaCloudAPIClient()

                        bot_sent_text = ''
                        bot_res = None
                        chatbot_config = ChatbotConfiguration.objects.filter(client=client).first()
                        flow = (chatbot_config.interactive_flow or {}) if chatbot_config else {}
                        flow_enabled = bool(flow.get('enabled'))
                        menu_items = flow.get('menu_items') or []
                        action_buttons = flow.get('action_buttons') or []

                        from apps.billing.services import (
                            get_rate_breakdown,
                            is_admin_platform_client,
                            require_positive_wallet,
                            charge_client_usage,
                        )
                        bot_exempt = is_admin_platform_client(client)
                        bot_rate, _, _ = get_rate_breakdown(client, 'SERVICE')
                        bot_allowed, _, _ = require_positive_wallet(
                            client,
                            min_amount=bot_rate,
                            is_superadmin=bot_exempt,
                            action_label='send automated chatbot replies',
                        )

                        if meta_client.is_configured and bot_allowed:
                            greeting_name = sender_name or 'there'
                            _payload_str = (interactive_id or content or '').strip()
                            if _payload_str.upper().startswith('BOOK:') or _payload_str.upper().startswith('CALL:'):
                                from apps.chatbot.models import ProductInquiry
                                _act = 'BOOKED' if _payload_str.upper().startswith('BOOK:') else 'CALLBACK'
                                _pcode = _payload_str.split(':', 1)[1].strip()
                                ProductInquiry.objects.create(
                                    client=client,
                                    customer_name=sender_name or '',
                                    phone_number=from_phone,
                                    product_code=_pcode,
                                    action=_act,
                                )
                                _reply_msg = (
                                    "🎉 Thank you! Your booking is confirmed. Our team will contact you shortly!"
                                    if _act == 'BOOKED'
                                    else "📞 Thank you! Our team will call you back within 24 hours!"
                                )
                                bot_res = meta_client.send_text_message(from_phone, _reply_msg)
                                bot_sent_text = _reply_msg
                                continue

                            hr_reply = None
                            try:
                                from apps.chatbot.hr_bot import handle_hr_chatbot_message
                                hr_reply = handle_hr_chatbot_message(client, from_phone, content)
                            except Exception as _hr_err:
                                import traceback
                                print("HR BOT ERROR:", _hr_err, traceback.format_exc())

                            if not hr_reply:
                                try:
                                    from apps.chatbot.parcel_bot import handle_parcel_chatbot_message
                                    hr_reply = handle_parcel_chatbot_message(client, interactive_id or cleaned_content, sender_phone=from_phone, sender_name=sender_name)
                                except Exception as _p_err:
                                    print("PARCEL BOT ERROR:", _p_err)

                            if hr_reply:
                                if hr_reply.get('pdf_bytes'):
                                    import requests as _req
                                    _media_res = _req.post(
                                        f"{meta_client.base_url}/{meta_client.phone_number_id}/media",
                                        headers={'Authorization': f"Bearer {meta_client.access_token}"},
                                        data={'messaging_product': 'whatsapp'},
                                        files={'file': (hr_reply.get('filename', 'Statement.pdf'), hr_reply['pdf_bytes'], 'application/pdf')},
                                        timeout=20,
                                    )
                                    _media_id = _media_res.json().get('id')
                                    if _media_id:
                                        _doc_res = _req.post(
                                            f"{meta_client.base_url}/{meta_client.phone_number_id}/messages",
                                            json={
                                                'messaging_product': 'whatsapp',
                                                'to': from_phone,
                                                'type': 'document',
                                                'document': {
                                                    'id': _media_id,
                                                    'filename': hr_reply.get('filename', 'Statement.pdf'),
                                                    'caption': hr_reply.get('caption', ''),
                                                },
                                            },
                                            headers=meta_client._get_headers(),
                                            timeout=15,
                                        )
                                        bot_res = {'success': _doc_res.status_code in (200, 201)}
                                    else:
                                        bot_res = meta_client.send_text_message(from_phone, "⚠️ Could not upload PDF to WhatsApp.")
                                elif hr_reply.get('document_url'):
                                    import requests as _req
                                    _doc_res = _req.post(
                                        f"{meta_client.base_url}/{meta_client.phone_number_id}/messages",
                                        json={
                                            'messaging_product': 'whatsapp',
                                            'to': from_phone,
                                            'type': 'document',
                                            'document': {
                                                'link': hr_reply['document_url'],
                                                'filename': hr_reply.get('filename', 'Statement.pdf'),
                                                'caption': hr_reply.get('caption', ''),
                                            },
                                        },
                                        headers=meta_client._get_headers(),
                                        timeout=15,
                                    )
                                    bot_res = {'success': _doc_res.status_code in (200, 201)}
                                elif hr_reply.get('list_rows'):
                                    bot_res = meta_client.send_interactive_list(
                                        from_phone,
                                        hr_reply['text'],
                                        hr_reply.get('list_button', 'Select Option'),
                                        [{'title': 'Select Duration', 'rows': hr_reply['list_rows']}],
                                    )
                                elif hr_reply.get('buttons'):
                                    bot_res = meta_client.send_interactive_buttons(
                                        from_phone,
                                        hr_reply['text'],
                                        hr_reply['buttons'],
                                    )
                                else:
                                    bot_res = meta_client.send_text_message(
                                        from_phone,
                                        hr_reply['text'],
                                    )
                                bot_sent_text = hr_reply['text']
                            # 1. Interactive Menu Flow (Configured by Admin/Client in Dashboard)
                            if not hr_reply and flow_enabled and menu_items:
                                matched_item = next((m for m in menu_items if str(m.get('id')) == interactive_id), None)
                                matched_sub = None
                                if not matched_item:
                                    for m in menu_items:
                                        for sub in (m.get('sub_items') or []):
                                            if str(sub.get('id')) == interactive_id:
                                                matched_sub = (m, sub)
                                                break
                                        if matched_sub:
                                            break
                                matched_btn = next((b for b in action_buttons if str(b.get('id')) == interactive_id), None)

                                if cleaned_content in ['hi', 'hello', 'hey', 'start', 'menu', 'main menu'] or interactive_id == 'btn_main_menu':
                                    header_txt = str(flow.get('header_text') or client.name)[:60]
                                    welcome_txt = str(flow.get('welcome_text') or f"Hello {greeting_name}! Welcome to {client.name}.\n\nTap below to explore:")
                                    btn_label = str(flow.get('menu_button_label') or 'Explore Menu')[:20]
                                    footer_txt = str(flow.get('footer_text') or client.name)[:60]

                                    rows = []
                                    for idx, item in enumerate(menu_items[:10]):
                                        rows.append({
                                            'id': str(item.get('id') or f'item_{idx+1}'),
                                            'title': str(item.get('title') or f'Option {idx+1}')[:24],
                                            'description': str(item.get('description') or '')[:72]
                                        })

                                    bot_sent_text = welcome_txt
                                    bot_res = meta_client.send_interactive_list(
                                        to_phone_number=from_phone,
                                        header_text=header_txt,
                                        body_text=welcome_txt,
                                        button_label=btn_label,
                                        sections=[{'title': header_txt[:24], 'rows': rows}],
                                        footer_text=footer_txt
                                    )
                                elif matched_item:
                                    sub_items = [s for s in (matched_item.get('sub_items') or []) if s.get('title')]
                                    if sub_items:
                                        sub_rows = [
                                            {
                                                'id': str(s.get('id') or f'sub_{i+1}'),
                                                'title': str(s.get('title') or f'Item {i+1}')[:24],
                                                'description': str(s.get('description') or '')[:72]
                                            }
                                            for i, s in enumerate(sub_items[:9])
                                        ]
                                        sub_rows.append({'id': 'btn_main_menu', 'title': 'Main Menu', 'description': 'Go back to main categories'})
                                        sub_body = str(matched_item.get('reply_text') or f"Please select an option under {matched_item.get('title')}:")
                                        sub_btn_label = str(matched_item.get('sub_button_label') or 'Select Option')[:20]
                                        bot_sent_text = sub_body
                                        bot_res = meta_client.send_interactive_list(
                                            to_phone_number=from_phone,
                                            header_text=str(matched_item.get('title') or client.name)[:60],
                                            body_text=sub_body,
                                            button_label=sub_btn_label,
                                            sections=[{'title': str(matched_item.get('title') or 'Options')[:24], 'rows': sub_rows}],
                                            footer_text=str(flow.get('footer_text') or client.name)[:60]
                                        )
                                    else:
                                        bot_sent_text = str(matched_item.get('reply_text') or matched_item.get('title') or '')
                                        follow_btns = [
                                            {'id': str(b.get('id')), 'title': str(b.get('title'))[:20]}
                                            for b in action_buttons[:2] if b.get('title')
                                        ]
                                        follow_btns.append({'id': 'btn_main_menu', 'title': 'Main Menu'})
                                        bot_res = meta_client.send_interactive_buttons(
                                            to_phone_number=from_phone,
                                            header_text=str(matched_item.get('title') or client.name)[:60],
                                            body_text=bot_sent_text,
                                            buttons=follow_btns[:3],
                                            footer_text=str(flow.get('footer_text') or client.name)[:60]
                                        )
                                elif matched_sub:
                                    parent_item, sub_item = matched_sub
                                    bot_sent_text = str(sub_item.get('reply_text') or sub_item.get('title') or '')
                                    follow_btns = [
                                        {'id': str(b.get('id')), 'title': str(b.get('title'))[:20]}
                                        for b in action_buttons[:2] if b.get('title')
                                    ]
                                    follow_btns.append({'id': 'btn_main_menu', 'title': 'Main Menu'})
                                    bot_res = meta_client.send_interactive_buttons(
                                        to_phone_number=from_phone,
                                        header_text=str(sub_item.get('title') or parent_item.get('title') or client.name)[:60],
                                        body_text=bot_sent_text,
                                        buttons=follow_btns[:3],
                                        footer_text=str(flow.get('footer_text') or client.name)[:60]
                                    )
                                elif matched_btn:
                                    bot_sent_text = str(matched_btn.get('reply_text') or 'Thank you! Our team will contact you shortly.')
                                    bot_res = meta_client.send_interactive_buttons(
                                        to_phone_number=from_phone,
                                        body_text=bot_sent_text,
                                        buttons=[{'id': 'btn_main_menu', 'title': 'Main Menu'}],
                                        footer_text=str(flow.get('footer_text') or client.name)[:60]
                                    )

                            # 2. AI Chatbot fallback if not handled by Interactive Menu and AI is enabled
                            if not bot_res and chatbot_config and chatbot_config.is_enabled:
                                handover_keys = [k.strip().lower() for k in (chatbot_config.handover_keywords or '').split(',') if k.strip()]
                                if any(hk in cleaned_content for hk in handover_keys):
                                    bot_sent_text = chatbot_config.handover_message or "Connecting you to an agent. Please hold on."
                                elif cleaned_content in ['hi', 'hello', 'hey', 'start', 'menu'] and not flow_enabled:
                                    bot_sent_text = chatbot_config.welcome_message or f"Hello! Welcome to {client.name}."
                                else:
                                    ai_service = ChatbotAIService(chatbot_config)
                                    ai_resp = ai_service.generate_response(content)
                                    bot_sent_text = ai_resp.get('response') or (
                                        "Sorry! We are unable to understand your query😔\n\n"
                                        "Type *Hi / Hi BitByte* to see how I can assist you or visit our website www.bitbytetech.org for more details"
                                    )
                                if bot_sent_text:
                                    bot_res = meta_client.send_text_message(to_phone_number=from_phone, text_content=bot_sent_text)

                            if not bot_res and flow_enabled:
                                bot_sent_text = (
                                    "Sorry! We are unable to understand your query😔\n\n"
                                    "Type *Hi / Hi BitByte* to see how I can assist you or visit our website www.bitbytetech.org for more details"
                                )
                                bot_res = meta_client.send_text_message(to_phone_number=from_phone, text_content=bot_sent_text)

                        if bot_res and bot_res.get('success') and bot_sent_text:
                            bot_msg = Message.objects.create(
                                conversation=conv,
                                client=client,
                                whatsapp_account=account,
                                contact=contact,
                                wamid=bot_res.get('wamid') or f"BOT-{int(timezone.now().timestamp())}",
                                direction='OUTBOUND',
                                message_type='INTERACTIVE',
                                content=bot_sent_text,
                                status='SENT',
                                sent_at=now
                            )
                            charge_client_usage(
                                client=client,
                                category='SERVICE',
                                description=f"Automated chatbot reply to {from_phone}",
                                reference_id=bot_res.get('wamid') or f"BOT-{bot_msg.id}",
                                whatsapp_account=account,
                                message=bot_msg,
                                is_exempt=bot_exempt,
                            )
                            if flow_enabled:
                                _schedule_inactivity_timer(
                                    conv=conv,
                                    client=client,
                                    account=account,
                                    contact=contact,
                                    to_phone=from_phone,
                                    meta_client=meta_client,
                                    trigger_ts=now.timestamp(),
                                    delay_seconds=60.0,
                                )

        return HttpResponse('EVENT_RECEIVED', status=200)


class WebhookLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Audit log of recent Meta webhook events for debugging.
    """
    serializer_class = WebhookEventSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if user.is_superadmin:
            return WebhookEvent.objects.all().order_by('-received_at')[:50]
        if user.client:
            return WebhookEvent.objects.filter(whatsapp_account__client=user.client).order_by('-received_at')[:50]
        return WebhookEvent.objects.none()
