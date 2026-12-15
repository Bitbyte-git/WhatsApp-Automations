import os
import requests
import logging
from django.conf import settings

logger = logging.getLogger(__name__)

class MetaCloudAPIClient:
    """
    Official Meta WhatsApp Cloud API client.
    Interacts with Meta Graph API endpoints for messages, templates, and phone numbers.
    """
    def __init__(self, phone_number_id=None, access_token=None, waba_id=None):
        self.phone_number_id = phone_number_id or getattr(settings, 'META_PHONE_NUMBER_ID', '')
        self.access_token = access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
        self.waba_id = waba_id or getattr(settings, 'META_WABA_ID', '')
        self.graph_version = getattr(settings, 'META_GRAPH_API_VERSION', 'v21.0')
        self.base_url = f"https://graph.facebook.com/{self.graph_version}"

    @property
    def is_configured(self):
        return bool(self.access_token and (self.phone_number_id or self.waba_id))

    def _get_headers(self):
        return {
            'Authorization': f'Bearer {self.access_token}',
            'Content-Type': 'application/json',
        }

    def upload_carousel_image(self, image_url):
        if not self.is_configured or not self.phone_number_id:
            return {'success': False, 'error': 'WhatsApp account is not configured.'}
        try:
            with requests.get(image_url, stream=True, timeout=30) as response:
                response.raise_for_status()
                chunks = []
                size = 0
                for chunk in response.iter_content(chunk_size=65536):
                    size += len(chunk)
                    if size > 5 * 1024 * 1024:
                        return {'success': False, 'error': 'Product image exceeds 5 MB.'}
                    chunks.append(chunk)
            content = b''.join(chunks)
            if content.startswith(b'\xff\xd8\xff'):
                mime_type, filename = 'image/jpeg', 'product.jpg'
            elif content.startswith(b'\x89PNG\r\n\x1a\n'):
                mime_type, filename = 'image/png', 'product.png'
            else:
                return {'success': False, 'error': 'Product image must be JPEG or PNG.'}
            response = requests.post(
                f'{self.base_url}/{self.phone_number_id}/media',
                headers={'Authorization': f'Bearer {self.access_token}'},
                data={'messaging_product': 'whatsapp', 'type': mime_type},
                files={'file': (filename, content, mime_type)},
                timeout=30,
            )
            data = response.json()
            if response.status_code in (200, 201) and data.get('id'):
                return {'success': True, 'id': str(data['id'])}
            return {'success': False, 'error': data.get('error', {}).get('message', 'Meta image upload failed.')}
        except requests.exceptions.RequestException as exc:
            logger.warning('Carousel image upload failed: %s', exc)
            return {'success': False, 'error': 'Unable to upload product image to Meta.'}

    def send_text_message(self, to_phone_number, text_content):
        """
        Sends a standard text message to a WhatsApp user.
        """
        if not self.is_configured:
            return {
                'success': False,
                'error': 'WhatsApp integration is not configured. Missing Meta credentials or Phone Number ID.'
            }

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        payload = {
            'messaging_product': 'whatsapp',
            'recipient_type': 'individual',
            'to': to_phone_number.replace('+', '').replace(' ', ''),
            'type': 'text',
            'text': {'body': text_content}
        }

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201]:
                message_id = data.get('messages', [{}])[0].get('id')
                return {'success': True, 'wamid': message_id, 'data': data}
            else:
                error_msg = data.get('error', {}).get('message', 'Failed to send message via Meta Cloud API')
                error_code = data.get('error', {}).get('code', response.status_code)
                return {'success': False, 'error': error_msg, 'code': error_code, 'data': data}
        except requests.exceptions.RequestException as e:
            logger.error(f"Meta API send text error: {e}")
            return {'success': False, 'error': str(e)}

    @staticmethod
    def _sanitize_template_param(text, max_len=1024):
        """Meta template text parameters forbid newlines, tabs, and 4+ consecutive spaces."""
        import re
        safe = re.sub(r'[\r\n\t]+', ' | ', text or '')
        safe = re.sub(r' {2,}', ' ', safe).strip()
        return safe[:max_len] or '-'

    def send_marketing_offer_template(self, to_phone_number, body_text, image_url=None):
        """
        Sends the official pre-approved bitbyte_offer marketing template with dynamic image and dynamic body text.
        Works for cold leads who never sent 'Hi'!
        """
        components = []
        if image_url:
            # Meta template image headers require JPEG/PNG; convert Cloudinary WebP delivery URLs on the fly
            meta_img_url = image_url.replace('f_webp', 'f_jpg')
            if meta_img_url.lower().endswith('.webp'):
                meta_img_url = meta_img_url[:-5] + '.jpg'
            components.append({
                'type': 'header',
                'parameters': [{
                    'type': 'image',
                    'image': {'link': meta_img_url}
                }]
            })
        safe_body = self._sanitize_template_param(body_text)
        components.append({
            'type': 'body',
            'parameters': [{
                'type': 'text',
                'text': safe_body
            }]
        })
        return self.send_template_message(
            to_phone_number=to_phone_number,
            template_name='bitbyte_offer',
            language_code='en',
            components=components
        )

    def send_utility_update_template(self, to_phone_number, body_text, image_url=None):
        """
        Sends the bitbyte_utility_update template (Utility category, ~0.14 INR/msg).
        Created as text-only Utility template for instant Meta approval.
        """
        safe_body = self._sanitize_template_param(body_text)
        components = [{
            'type': 'body',
            'parameters': [{
                'type': 'text',
                'text': safe_body
            }]
        }]
        return self.send_template_message(
            to_phone_number=to_phone_number,
            template_name='bitbyte_utility_update',
            language_code='en',
            components=components
        )

    def send_authentication_otp_template(self, to_phone_number, otp_code, template_name='bitbyte_auth_otp', language_code='en'):
        """
        Sends an approved Meta AUTHENTICATION (OTP) template with Copy Code button.
        """
        code_str = str(otp_code).strip()[:15]
        components = [
            {
                'type': 'body',
                'parameters': [{'type': 'text', 'text': code_str}],
            },
            {
                'type': 'button',
                'sub_type': 'url',
                'index': '0',
                'parameters': [{'type': 'text', 'text': code_str}],
            },
        ]
        return self.send_template_message(
            to_phone_number=to_phone_number,
            template_name=template_name,
            language_code=language_code or 'en',
            components=components
        )

    def send_template_message(self, to_phone_number, template_name, language_code='en_US', components=None):
        """
        Sends a pre-approved Meta WhatsApp template message.
        """
        if not self.is_configured:
            return {
                'success': False,
                'error': 'WhatsApp integration is not configured. Missing Meta credentials or Phone Number ID.'
            }

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        payload = {
            'messaging_product': 'whatsapp',
            'recipient_type': 'individual',
            'to': to_phone_number.replace('+', '').replace(' ', ''),
            'type': 'template',
            'template': {
                'name': template_name,
                'language': {'code': language_code},
                'components': components or []
            }
        }

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201]:
                message_id = data.get('messages', [{}])[0].get('id')
                return {'success': True, 'wamid': message_id, 'data': data}
            else:
                error_msg = data.get('error', {}).get('message', 'Failed to send template message')
                error_code = data.get('error', {}).get('code', response.status_code)
                return {'success': False, 'error': error_msg, 'code': error_code, 'data': data}
        except requests.exceptions.RequestException as e:
            logger.error(f"Meta API send template error: {e}")
            return {'success': False, 'error': str(e)}

    def send_image_message(self, to_phone_number, image_url, caption=''):
        """
        Sends an image message via WhatsApp Cloud API using a public Cloudinary/CDN URL.
        image_url must be a publicly accessible HTTPS URL (WebP/JPEG/PNG all supported).
        """
        if not self.is_configured:
            return {
                'success': False,
                'error': 'WhatsApp integration is not configured. Missing Meta credentials or Phone Number ID.'
            }

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        payload = {
            'messaging_product': 'whatsapp',
            'recipient_type': 'individual',
            'to': to_phone_number.replace('+', '').replace(' ', ''),
            'type': 'image',
            'image': {
                'link': image_url,
                'caption': caption
            }
        }

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201]:
                message_id = data.get('messages', [{}])[0].get('id')
                return {'success': True, 'wamid': message_id, 'data': data}
            else:
                error_msg = data.get('error', {}).get('message', 'Failed to send image message')
                error_code = data.get('error', {}).get('code', response.status_code)
                return {'success': False, 'error': error_msg, 'code': error_code, 'data': data}
        except requests.exceptions.RequestException as e:
            logger.error(f"Meta API send image error: {e}")
            return {'success': False, 'error': str(e)}

    def send_interactive_buttons(self, to_phone_number, body_text, buttons, header_text=None, footer_text=None):
        """
        Sends up to 3 clickable Quick Reply buttons inside a 24h Service window (FREE).
        buttons: list of dicts [{'id': 'btn_1', 'title': 'Label'}] or list of strings.
        """
        if not self.is_configured:
            return {'success': False, 'error': 'WhatsApp integration is not configured.'}

        action_buttons = []
        for idx, b in enumerate((buttons or [])[:3]):
            if isinstance(b, dict):
                btn_id = str(b.get('id') or f'btn_{idx+1}')[:256]
                btn_title = str(b.get('title') or b.get('label') or f'Option {idx+1}')[:20]
            else:
                btn_id = f'btn_{idx+1}'
                btn_title = str(b)[:20]
            action_buttons.append({
                'type': 'reply',
                'reply': {'id': btn_id, 'title': btn_title}
            })

        interactive_obj = {
            'type': 'button',
            'body': {'text': (body_text or '')[:1024]},
            'action': {'buttons': action_buttons}
        }
        if header_text:
            interactive_obj['header'] = {'type': 'text', 'text': str(header_text)[:60]}
        if footer_text:
            interactive_obj['footer'] = {'text': str(footer_text)[:60]}

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        payload = {
            'messaging_product': 'whatsapp',
            'recipient_type': 'individual',
            'to': to_phone_number.replace('+', '').replace(' ', ''),
            'type': 'interactive',
            'interactive': interactive_obj
        }
        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201]:
                return {'success': True, 'wamid': data.get('messages', [{}])[0].get('id'), 'data': data}
            return {'success': False, 'error': data.get('error', {}).get('message', 'Interactive send failed'), 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def send_interactive_list(self, to_phone_number, body_text, button_label, sections, header_text=None, footer_text=None):
        """
        Sends an SBI-style expandable Interactive List Menu inside a 24h Service window (FREE).
        """
        if not self.is_configured:
            return {'success': False, 'error': 'WhatsApp integration is not configured.'}

        interactive_obj = {
            'type': 'list',
            'body': {'text': (body_text or '')[:1024]},
            'action': {
                'button': str(button_label or 'Explore Services')[:20],
                'sections': sections
            }
        }
        if header_text:
            interactive_obj['header'] = {'type': 'text', 'text': str(header_text)[:60]}
        if footer_text:
            interactive_obj['footer'] = {'text': str(footer_text)[:60]}

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        payload = {
            'messaging_product': 'whatsapp',
            'recipient_type': 'individual',
            'to': to_phone_number.replace('+', '').replace(' ', ''),
            'type': 'interactive',
            'interactive': interactive_obj
        }
        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201]:
                return {'success': True, 'wamid': data.get('messages', [{}])[0].get('id'), 'data': data}
            return {'success': False, 'error': data.get('error', {}).get('message', 'Interactive list failed'), 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def fetch_templates(self):
        """
        Retrieves all templates registered under the WABA.
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'error': 'WhatsApp integration is not configured. Missing WABA ID or Access Token.'}

        url = f"{self.base_url}/{self.waba_id}/message_templates"
        try:
            response = requests.get(url, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code == 200:
                return {'success': True, 'templates': data.get('data', [])}
            else:
                error_msg = data.get('error', {}).get('message', 'Failed to fetch templates from Meta')
                return {'success': False, 'error': error_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def _build_template_components(self, category, body_text, header_text='', footer_text='', buttons=None, header_type='NONE', carousel_cards=None):
        """
        Builds Meta-compliant template components payload shared by create and edit endpoints.
        """
        import re
        components = []

        if carousel_cards and isinstance(carousel_cards, list):
            sample_handle = self.upload_template_sample_handle('IMAGE')
            cards_payload = []
            for card in carousel_cards[:10]:
                hdr_comp = {'type': 'HEADER', 'format': 'IMAGE'}
                if sample_handle:
                    hdr_comp['example'] = {'header_handle': [sample_handle]}
                card_body_text = str(card.get('body') or 'Product {{1}}')[:160]
                card_body_comp = {'type': 'BODY', 'text': card_body_text}
                import re as _card_re
                card_vars = sorted(set(_card_re.findall(r'\{\{(\d+)\}\}', card_body_text)), key=lambda x: int(x))
                if card_vars:
                    card_body_comp['example'] = {'body_text': [[f'Sample {v}' for v in card_vars]]}
                card_comps = [
                    hdr_comp,
                    card_body_comp,
                    {
                        'type': 'BUTTONS',
                        'buttons': [
                            {'type': 'QUICK_REPLY', 'text': str(card.get('btn1') or 'Book Now')[:25]},
                            {'type': 'QUICK_REPLY', 'text': str(card.get('btn2') or 'Request Call Back')[:25]},
                        ],
                    },
                ]
                cards_payload.append({'components': card_comps})
            message_body = {'type': 'BODY', 'text': (body_text or 'Explore our products:').strip()[:1024]}
            body_vars = sorted(set(re.findall(r'\{\{(\d+)\}\}', message_body['text'])), key=int)
            if body_vars:
                message_body['example'] = {'body_text': [[f'Sample {v}' for v in body_vars]]}
            return [message_body, {'type': 'CAROUSEL', 'cards': cards_payload}]

        if category.upper() == 'AUTHENTICATION':
            return [
                {'type': 'BODY', 'add_security_recommendation': True},
                {'type': 'FOOTER', 'code_expiration_minutes': 10},
                {
                    'type': 'BUTTONS',
                    'buttons': [{
                        'type': 'OTP',
                        'otp_type': 'COPY_CODE',
                        'text': 'Copy Code',
                    }],
                },
            ]

        ht = (header_type or 'NONE').upper()
        if ht in ('IMAGE', 'VIDEO', 'DOCUMENT'):
            header_comp = {
                'type': 'HEADER',
                'format': ht,
            }
            sample_handle = self.upload_template_sample_handle(ht)
            if sample_handle:
                header_comp['example'] = {'header_handle': [sample_handle]}
            components.append(header_comp)
        elif header_text and header_text.strip():
            # Meta forbids emojis, asterisks, newlines, and markdown formatting in text headers
            clean_header = re.sub(r'[\r\n\t*~_`]+', ' ', header_text)
            clean_header = re.sub(r'[^\x00-\x7F]+', '', clean_header).strip()[:60]
            if clean_header:
                header_comp = {
                    'type': 'HEADER',
                    'format': 'TEXT',
                    'text': clean_header,
                }
                if re.search(r'\{\{\d+\}\}', clean_header):
                    header_comp['example'] = {'header_text': ['Sample Header']}
                components.append(header_comp)

        body_comp = {
            'type': 'BODY',
            'text': body_text.strip()[:1024],
        }
        body_vars = sorted(set(re.findall(r'\{\{(\d+)\}\}', body_text or '')), key=lambda x: int(x))
        if body_vars:
            body_comp['example'] = {
                'body_text': [[f'Sample_{v}' for v in body_vars]]
            }
        components.append(body_comp)

        if footer_text and footer_text.strip():
            components.append({
                'type': 'FOOTER',
                'text': footer_text.strip()[:60],
            })

        if buttons:
            meta_buttons = []
            for btn in buttons[:3]:
                btn_text = (btn.get('text') if isinstance(btn, dict) else str(btn)).strip()
                clean_btn = re.sub(r'[^\x00-\x7F]+', '', btn_text).strip()[:25]
                if clean_btn:
                    meta_buttons.append({
                        'type': 'QUICK_REPLY',
                        'text': clean_btn,
                    })
            if meta_buttons:
                components.append({
                    'type': 'BUTTONS',
                    'buttons': meta_buttons,
                })

        return components

    def create_template(self, name, category, language, body_text, header_text='', footer_text='', buttons=None, header_type='NONE', carousel_cards=None):
        """
        Submits a new WhatsApp message template directly to Meta Graph API for review & approval.
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'error': 'WhatsApp integration is not configured. Missing WABA ID or Access Token.'}

        import re
        components = self._build_template_components(
            category=category,
            body_text=body_text,
            header_text=header_text,
            footer_text=footer_text,
            buttons=buttons,
            header_type=header_type,
            carousel_cards=carousel_cards,
        )
        if carousel_cards and any(
            not card['components'][0].get('example')
            for card in components[1]['cards']
        ):
            return {'success': False, 'error': 'Could not upload the sample image required for carousel template review.'}

        # Sanitize template name: lowercase, letters/numbers/underscores only
        safe_name = re.sub(r'[^a-z0-9_]', '_', name.strip().lower())
        safe_name = re.sub(r'_+', '_', safe_name).strip('_')

        url = f"{self.base_url}/{self.waba_id}/message_templates"
        payload = {
            'name': safe_name,
            'category': category.upper(),
            'language': language.strip(),
            'components': components,
        }
        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201]:
                return {
                    'success': True,
                    'meta_template_id': data.get('id', ''),
                    'status': data.get('status', 'PENDING'),
                    'category': data.get('category', category.upper()),
                    'data': data,
                }
            err_obj = data.get('error', {})
            err_msg = err_obj.get('error_user_msg') or err_obj.get('message') or 'Meta rejected template submission.'
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def edit_template(self, meta_template_id, category, body_text, header_text='', footer_text='', buttons=None, header_type='NONE', carousel_cards=None):
        """
        Updates an existing WhatsApp template on Meta Graph API (resubmits for review).
        """
        if not self.access_token or not meta_template_id:
            return {'success': False, 'error': 'Missing Meta Template ID or Access Token for editing.'}

        components = self._build_template_components(
            category=category,
            body_text=body_text,
            header_text=header_text,
            footer_text=footer_text,
            buttons=buttons,
            header_type=header_type,
            carousel_cards=carousel_cards,
        )
        url = f"{self.base_url}/{meta_template_id}"
        try:
            response = requests.post(url, json={'components': components}, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201] and data.get('success', True):
                return {'success': True, 'status': 'PENDING', 'data': data}
            err_obj = data.get('error', {})
            err_msg = err_obj.get('error_user_msg') or err_obj.get('message') or 'Meta rejected template edit.'
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def delete_template(self, name, meta_template_id=''):
        """
        Deletes one exact WhatsApp template from Meta Graph API under the WABA.
        Never falls back to name-only deletion because that can remove other
        language variants with the same name.
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'error': 'WhatsApp integration is not configured. Missing WABA ID or Access Token.'}
        if not meta_template_id:
            return {'success': False, 'error': 'Meta template ID is required for a safe, exact deletion.'}

        url = f"{self.base_url}/{self.waba_id}/message_templates"
        try:
            response = requests.delete(
                url,
                params={'name': name, 'hsm_id': str(meta_template_id)},
                headers=self._get_headers(),
                timeout=15,
            )
            data = response.json()
            if response.status_code in [200, 201] and data.get('success', True):
                return {'success': True, 'data': data}
            err_obj = data.get('error', {})
            error = err_obj.get('error_user_msg') or err_obj.get('message') or 'Failed to delete the selected template from Meta.'
            if err_obj.get('code') == 100 and 'does not exist' in error.lower():
                return {'success': True, 'already_missing': True, 'data': data}
            return {'success': False, 'error': error, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def find_phone_number_in_waba(self, phone_number):
        """
        Queries Meta WABA phone numbers list and returns the phone_number_id matching the given phone.
        """
        if not self.waba_id or not self.access_token:
            return None
        url = f"{self.base_url}/{self.waba_id}/phone_numbers"
        try:
            res = requests.get(url, headers=self._get_headers(), timeout=15)
            if res.status_code == 200:
                clean_target = phone_number.replace('+', '').replace(' ', '').replace('-', '')
                for item in res.json().get('data', []):
                    item_phone = item.get('display_phone_number', '').replace('+', '').replace(' ', '').replace('-', '')
                    if clean_target in item_phone or item_phone in clean_target:
                        return str(item.get('id'))
        except Exception as e:
            logger.error(f"Error fetching WABA phone numbers: {e}")
        return None

    def add_phone_number_to_waba(self, phone_number, verified_name):
        """
        Attaches a client's new phone number to the Meta WhatsApp Business Account (WABA).
        Returns the newly created Meta phone_number_id.
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'error': 'Missing Meta WABA ID or System User Access Token.'}

        # First check if the number is already attached to this WABA
        existing_id = self.find_phone_number_in_waba(phone_number)
        if existing_id:
            return {'success': True, 'phone_number_id': existing_id, 'already_exists': True}

        clean = phone_number.replace('+', '').replace(' ', '').replace('-', '')
        cc = '91'
        national_number = clean
        if clean.startswith('91') and len(clean) > 10:
            cc = '91'
            national_number = clean[2:]
        elif len(clean) == 10:
            cc = '91'
            national_number = clean

        url = f"{self.base_url}/{self.waba_id}/phone_numbers"
        payload = {
            'cc': cc,
            'phone_number': national_number,
            'verified_name': verified_name or 'Business Partner'
        }

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201] and data.get('id'):
                return {'success': True, 'phone_number_id': str(data.get('id')), 'data': data}
            
            err_obj = data.get('error', {})
            error_code = err_obj.get('code')
            error_subcode = err_obj.get('error_subcode')
            err_msg_lower = str(err_obj).lower()

            if (
                error_code == 133010
                or error_subcode == 133010
                or 'already registered on a mobile' in err_msg_lower
            ):
                return {
                    'success': False,
                    'already_registered_on_mobile': True,
                    'error': 'This phone number is currently active on a mobile WhatsApp application. Please delete the account from your mobile WhatsApp app first, or use a fresh number.',
                    'code': 133010,
                    'data': data
                }

            # If Meta says ownership already verified or already exists on WABA, lookup its id
            if 'verified ownership' in err_msg_lower or 'already verified' in err_msg_lower or 'already registered' in err_msg_lower:
                found_id = self.find_phone_number_in_waba(phone_number)
                if found_id:
                    return {'success': True, 'phone_number_id': found_id, 'already_exists': True}

            error_msg = err_obj.get('error_user_msg') or err_obj.get('message') or 'Failed to add phone number to Meta WABA.'
            return {'success': False, 'error': error_msg, 'code': error_code, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def request_phone_code(self, code_method='SMS', language='en_US'):
        """
        Requests Meta to send a 6-digit SMS OTP to verify ownership of the phone number.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'Missing Phone Number ID or Meta System User Token.'}

        url = f"{self.base_url}/{self.phone_number_id}/request_code"
        payload = {
            'code_method': code_method.upper(),
            'language': language
        }
        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201] and data.get('success'):
                return {'success': True, 'data': data}
            err_obj = data.get('error', {})
            error_code = err_obj.get('code')
            error_subcode = err_obj.get('error_subcode')
            err_msg_lower = str(err_obj).lower()

            if (
                error_code == 133010
                or error_subcode == 133010
                or 'already registered' in err_msg_lower
                or 'already verified' in err_msg_lower
                or 'verified ownership' in err_msg_lower
                or 'already active' in err_msg_lower
                or 'already associated' in err_msg_lower
            ):
                return {
                    'success': False,
                    'already_registered_on_mobile': True,
                    'error': 'Sorry! This phone number is already active on WhatsApp. Please provide a new phone number that is not on WhatsApp, or delete your current mobile WhatsApp account to continue.',
                    'code': 133010,
                    'data': data
                }
            error_msg = err_obj.get('error_user_msg') or err_obj.get('message') or 'Failed to request OTP from Meta'
            return {'success': False, 'error': error_msg, 'code': error_code, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def verify_phone_code(self, code):
        """
        Submits the 6-digit SMS OTP to Meta's official /verify_code endpoint.
        Changes phone number status from UNVERIFIED to VERIFIED.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'Missing Phone Number ID or Meta System User Token.'}

        url = f"{self.base_url}/{self.phone_number_id}/verify_code"
        payload = {'code': str(code).strip()}

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201] and data.get('success'):
                return {'success': True, 'data': data}
            err_obj = data.get('error', {})
            error_msg = err_obj.get('error_user_msg') or err_obj.get('message') or 'Invalid OTP verification code.'
            return {'success': False, 'error': error_msg, 'code': err_obj.get('code'), 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def register_phone_number(self, pin='123456', code=None):
        """
        Registers phone number with Meta Cloud API.
        If code is provided, verifies code first via /verify_code, then registers with PIN.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'Missing Phone Number ID or Meta System User Token.'}

        if code:
            verify_res = self.verify_phone_code(code)
            if not verify_res.get('success'):
                err_text = verify_res.get('error', '').lower()
                if 'already verified' not in err_text:
                    return verify_res

        url = f"{self.base_url}/{self.phone_number_id}/register"
        payload = {
            'messaging_product': 'whatsapp',
            'pin': str(pin or '123456')
        }

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201] and data.get('success'):
                return {'success': True, 'data': data}
            err_obj = data.get('error', {})
            error_msg = err_obj.get('error_user_msg') or err_obj.get('message') or 'Failed to register phone number with Meta'
            return {'success': False, 'error': error_msg, 'code': err_obj.get('code'), 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def check_phone_number_status(self):
        """
        Inspects live phone number registration status, quality rating, and verified name from Meta.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'WhatsApp integration is not configured. Missing Phone Number ID or Access Token.'}

        url = f"{self.base_url}/{self.phone_number_id}"
        try:
            response = requests.get(
                url,
                params={'fields': 'verified_name,code_verification_status,display_phone_number,quality_rating,name_status,new_display_name,new_name_status'},
                headers=self._get_headers(),
                timeout=15
            )
            data = response.json()
            if response.status_code == 200:
                return {'success': True, 'details': data}
            else:
                error_msg = data.get('error', {}).get('message', 'Failed to fetch phone status from Meta')
                return {'success': False, 'error': error_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def fetch_pricing_analytics(self, days=30):
        """
        Fetches official Meta WhatsApp Business Account pricing_analytics (real volume & cost by category).
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'error': 'Missing WABA ID or Access Token.'}

        import time
        now_ts = int(time.time())
        start_ts = now_ts - (max(1, int(days)) * 86400)
        url = f"{self.base_url}/{self.waba_id}"
        params = {
            'fields': f'id,name,currency,pricing_analytics.start({start_ts}).end({now_ts}).granularity(DAILY).dimensions(PRICING_CATEGORY,PRICING_TYPE)'
        }
        try:
            response = requests.get(url, params=params, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code == 200:
                return {'success': True, 'data': data}
            err_msg = data.get('error', {}).get('message', 'Failed to fetch Meta pricing analytics')
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def get_business_profile(self):
        """
        Fetches the official WhatsApp Business Profile registered on Meta for this phone number.
        Returns: about, address, description, email, profile_picture_url, websites, vertical.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'Missing Phone Number ID or Meta Access Token.'}

        url = f"{self.base_url}/{self.phone_number_id}/whatsapp_business_profile"
        params = {
            'fields': 'about,address,description,email,profile_picture_url,websites,vertical'
        }
        try:
            response = requests.get(url, params=params, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code == 200:
                profile_data = (data.get('data') or [{}])[0] if isinstance(data.get('data'), list) else data
                return {'success': True, 'profile': profile_data}
            err_msg = data.get('error', {}).get('message', 'Failed to fetch WhatsApp Business Profile from Meta')
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def update_business_profile(self, about=None, address=None, description=None, email=None, vertical=None, websites=None, profile_picture_handle=None):
        """
        Updates the WhatsApp Business Profile on Meta servers.
        Directly affects what customers see when inspecting the business contact info card in WhatsApp.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'Missing Phone Number ID or Meta Access Token.'}

        url = f"{self.base_url}/{self.phone_number_id}/whatsapp_business_profile"
        payload = {
            'messaging_product': 'whatsapp'
        }
        if about is not None:
            payload['about'] = str(about).strip()[:139]
        if address is not None:
            payload['address'] = str(address).strip()[:256]
        if description is not None:
            payload['description'] = str(description).strip()[:512]
        if email is not None:
            payload['email'] = str(email).strip()[:128]
        if vertical is not None and str(vertical).strip():
            payload['vertical'] = str(vertical).strip()
        if websites is not None:
            clean_sites = []
            if isinstance(websites, list):
                clean_sites = [str(w).strip() for w in websites if str(w).strip()][:2]
            elif isinstance(websites, str) and websites.strip():
                clean_sites = [w.strip() for w in websites.split(',') if w.strip()][:2]
            if clean_sites:
                payload['websites'] = clean_sites
        if profile_picture_handle:
            payload['profile_picture_handle'] = str(profile_picture_handle).strip()

        try:
            response = requests.post(url, json=payload, headers=self._get_headers(), timeout=20)
            data = response.json()
            if response.status_code in [200, 201] and (data.get('success') is True or 'data' in data):
                return {'success': True, 'data': data}
            err_msg = data.get('error', {}).get('message', 'Meta rejected Business Profile update')
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def update_display_name(self, new_display_name, pin='123456'):
        """
        Submits new verified display name to Meta Cloud API for review.
        """
        if not self.phone_number_id or not self.access_token:
            return {'success': False, 'error': 'Missing credentials'}

        url = f"{self.base_url}/{self.phone_number_id}"
        params = {'new_display_name': str(new_display_name).strip()}
        try:
            r = requests.post(url, params=params, headers=self._get_headers(), timeout=15)
            data = r.json() if r.content else {}
            if r.status_code in [200, 201] and (data.get('success') is True or 'id' in data):
                return {
                    'success': True,
                    'name_status': 'PENDING_REVIEW',
                    'message': f"Display name '{new_display_name}' submitted to Meta for review.",
                    'data': data
                }
            error_msg = data.get('error', {}).get('message', 'Meta rejected display name change request.')
            return {'success': False, 'error': error_msg, 'data': data}
        except Exception as e:
            return {'success': False, 'error': str(e)}

    def upload_template_sample_handle(self, header_type):
        """
        Uploads a minimal valid sample file to Meta Resumable Upload API
        to obtain a header_handle required for IMAGE/VIDEO/DOCUMENT templates.
        """
        if not self.access_token:
            return None
        ht = (header_type or '').upper()
        if ht == 'IMAGE':
            try:
                import io
                from PIL import Image
                buf = io.BytesIO()
                Image.new('RGB', (640, 640), color=(7, 94, 84)).save(buf, format='JPEG', quality=85)
                file_bytes = buf.getvalue()
            except Exception:
                return None
            file_name, mime_type = 'sample.jpg', 'image/jpeg'
        elif ht == 'VIDEO':
            # Minimal valid MP4 (ftyp + moov)
            file_bytes = (
                b'\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom'
                b'\x00\x00\x00\x08free'
                b'\x00\x00\x00\x2cmoov\x00\x00\x00\x24mvhd\x00\x00\x00\x00'
                b'\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x03\xe8\x00\x00\x00\x00'
                b'\x00\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00'
            )
            file_name, mime_type = 'sample.mp4', 'video/mp4'
        elif ht == 'DOCUMENT':
            file_bytes = (
                b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj '
                b'2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj '
                b'3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\n'
                b'xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n'
                b'0000000056 00000 n \n0000000111 00000 n \n'
                b'trailer<</Size 4/Root 1 0 R>>\nstartxref\n181\n%%EOF'
            )
            file_name, mime_type = 'sample.pdf', 'application/pdf'
        else:
            return None

        target_app = getattr(settings, 'META_APP_ID', None) or '4629092147359556'
        session_url = f"{self.base_url}/{target_app}/uploads"
        try:
            init_res = requests.post(
                session_url,
                params={'file_name': file_name, 'file_length': len(file_bytes), 'file_type': mime_type},
                headers=self._get_headers(),
                timeout=15,
            )
            session_id = init_res.json().get('id')
            if not session_id:
                return None
            upload_url = f"{self.base_url}/{session_id}"
            headers = {'Authorization': f'OAuth {self.access_token}', 'file_offset': '0'}
            up_res = requests.post(upload_url, data=file_bytes, headers=headers, timeout=20)
            return up_res.json().get('h')
        except Exception:
            return None

    def upload_profile_picture_handle(self, file_bytes, mime_type='image/jpeg', app_id=None):
        """
        Uploads image binary to Meta Graph API Resumable Upload to generate a profile_picture_handle.
        Meta strictly requires a JPEG of at least 192x192 pixels.
        """
        if not self.access_token:
            return {'success': False, 'error': 'Missing Meta Access Token.'}

        # Auto-convert PNG/WebP to compliant JPEG of at least 640x640 using PIL
        clean_bytes = file_bytes
        try:
            import io
            from PIL import Image
            img = Image.open(io.BytesIO(file_bytes))
            if img.mode in ('RGBA', 'P', 'LA'):
                img = img.convert('RGB')
            # Ensure minimum 192x192
            w, h = img.size
            if w < 192 or h < 192:
                img = img.resize((max(w, 640), max(h, 640)), Image.Resampling.LANCZOS)
            out_buf = io.BytesIO()
            img.save(out_buf, format='JPEG', quality=95)
            clean_bytes = out_buf.getvalue()
        except Exception as img_err:
            pass  # fallback to raw bytes if PIL fails

        target_app = app_id or getattr(settings, 'META_APP_ID', None) or '4629092147359556'
        session_url = f"{self.base_url}/{target_app}/uploads"
        params = {
            'file_name': 'avatar.jpg',
            'file_length': len(clean_bytes),
            'file_type': 'image/jpeg'
        }
        try:
            init_res = requests.post(session_url, params=params, headers=self._get_headers(), timeout=15)
            init_data = init_res.json()
            session_id = init_data.get('id')
            if not session_id:
                return {'success': False, 'error': init_data.get('error', {}).get('message', 'Failed to create upload session')}

            upload_url = f"{self.base_url}/{session_id}"
            headers = {
                'Authorization': f'OAuth {self.access_token}',
                'file_offset': '0'
            }
            upload_res = requests.post(upload_url, data=clean_bytes, headers=headers, timeout=30)
            upload_data = upload_res.json()
            handle = upload_data.get('h')
            if handle:
                return {'success': True, 'handle': handle}
            return {'success': False, 'error': upload_data.get('error', {}).get('message', 'Failed to receive photo handle from Meta')}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    @staticmethod
    def exchange_oauth_code(code, app_id, app_secret, graph_version='v21.0'):
        """
        Exchanges a short-lived Meta Embedded Signup authorization code for a scoped access token.
        Note: Meta Embedded Signup JS popup codes must omit redirect_uri.
        """
        if not code or not app_id or not app_secret:
            return {'success': False, 'error': 'Missing OAuth code, Meta App ID, or Meta App Secret.'}

        url = f"https://graph.facebook.com/{graph_version}/oauth/access_token"
        try:
            response = requests.get(
                url,
                params={
                    'client_id': str(app_id).strip(),
                    'client_secret': str(app_secret).strip(),
                    'code': str(code).strip(),
                },
                timeout=20,
            )
            data = response.json()
            if response.status_code == 200 and data.get('access_token'):
                return {'success': True, 'access_token': data['access_token'], 'data': data}
            err_msg = data.get('error', {}).get('message', 'Failed to exchange Embedded Signup code with Meta.')
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    @staticmethod
    def inspect_debug_token(input_token, app_id, app_secret, graph_version='v21.0'):
        """
        Queries /debug_token to extract target WABA IDs granted during Embedded Signup if omitted by postMessage.
        """
        if not input_token or not app_id or not app_secret:
            return {'success': False, 'waba_ids': []}

        url = f"https://graph.facebook.com/{graph_version}/debug_token"
        try:
            response = requests.get(
                url,
                params={
                    'input_token': input_token,
                    'access_token': f"{str(app_id).strip()}|{str(app_secret).strip()}",
                },
                timeout=15,
            )
            data = response.json().get('data', {})
            waba_ids = []
            for scope in data.get('granular_scopes', []):
                if scope.get('scope') in ('whatsapp_business_management', 'whatsapp_business_messaging'):
                    waba_ids.extend([str(tid) for tid in scope.get('target_ids', []) if tid])
            return {'success': True, 'waba_ids': list(dict.fromkeys(waba_ids)), 'data': data}
        except requests.exceptions.RequestException:
            return {'success': False, 'waba_ids': []}

    def subscribe_app_to_waba(self):
        """
        Subscribes BitByte's Meta App webhook to receive messages & statuses for this WABA.
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'error': 'Missing WABA ID or Access Token.'}

        url = f"{self.base_url}/{self.waba_id}/subscribed_apps"
        try:
            response = requests.post(url, headers=self._get_headers(), timeout=15)
            data = response.json()
            if response.status_code in [200, 201] and data.get('success'):
                return {'success': True, 'data': data}
            err_msg = data.get('error', {}).get('message', 'Failed to subscribe app webhook to WABA.')
            return {'success': False, 'error': err_msg, 'data': data}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'error': str(e)}

    def get_waba_phone_numbers(self):
        """
        Fetches phone numbers registered inside self.waba_id from Meta Graph API.
        """
        if not self.waba_id or not self.access_token:
            return {'success': False, 'phone_numbers': [], 'error': 'Missing WABA ID or Access Token.'}

        url = f"{self.base_url}/{self.waba_id}/phone_numbers"
        try:
            response = requests.get(
                url,
                params={'fields': 'id,display_phone_number,verified_name,quality_rating,code_verification_status,status,name_status'},
                headers=self._get_headers(),
                timeout=15,
            )
            data = response.json()
            if response.status_code == 200 and isinstance(data.get('data'), list):
                return {'success': True, 'phone_numbers': data['data']}
            err_msg = data.get('error', {}).get('message', 'Failed to list phone numbers for WABA.')
            return {'success': False, 'phone_numbers': [], 'error': err_msg}
        except requests.exceptions.RequestException as e:
            return {'success': False, 'phone_numbers': [], 'error': str(e)}
