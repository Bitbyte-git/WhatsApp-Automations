import base64
import hashlib
import json

from cryptography.fernet import Fernet
from django.conf import settings
from rest_framework import permissions, status, views
from rest_framework.response import Response

from apps.core.models import SecureDataRecord


def _get_fernet() -> Fernet:
    raw_key = getattr(settings, 'SECURE_DATA_ENCRYPTION_KEY', '') or settings.SECRET_KEY
    digest = hashlib.sha256(str(raw_key).encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_payload(data: dict) -> str:
    f = _get_fernet()
    raw = json.dumps(data, ensure_ascii=False).encode('utf-8')
    return f.encrypt(raw).decode('utf-8')


def decrypt_payload(token: str) -> dict:
    f = _get_fernet()
    raw = f.decrypt(token.encode('utf-8'))
    return json.loads(raw.decode('utf-8'))


class IsSuperAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and (u.is_superuser or getattr(u, 'role', '') in ('SUPER_ADMIN', 'MASTER_ADMIN', 'ADMIN')))


class SecureDataListCreateView(views.APIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request):
        records = SecureDataRecord.objects.all()[:100]
        results = []
        for rec in records:
            try:
                decrypted = decrypt_payload(rec.encrypted_payload)
            except Exception:
                decrypted = {}
            results.append({
                'id': rec.id,
                'encrypted_payload': rec.encrypted_payload,
                'decrypted': decrypted,
                'created_at': rec.created_at,
            })
        return Response({'results': results})

    def post(self, request):
        data = {
            'name': str(request.data.get('name', '')).strip(),
            'phone': str(request.data.get('phone', '')).strip(),
            'email': str(request.data.get('email', '')).strip(),
            'secret_note': str(request.data.get('secret_note', '')).strip(),
        }
        if not any(data.values()):
            return Response({'error': 'Enter at least one field.'}, status=status.HTTP_400_BAD_REQUEST)
        encrypted = encrypt_payload(data)
        rec = SecureDataRecord.objects.create(
            encrypted_payload=encrypted,
            created_by=request.user,
        )
        return Response({
            'id': rec.id,
            'encrypted_payload': rec.encrypted_payload,
            'decrypted': data,
            'created_at': rec.created_at,
        }, status=status.HTTP_201_CREATED)


class SecureDataSendPdfView(views.APIView):
    permission_classes = [IsSuperAdmin]

    def post(self, request, pk):
        import io
        import re
        import requests
        from reportlab.lib.pagesizes import A4
        from reportlab.pdfgen import canvas
        from apps.whatsapp.models import WhatsAppAccount

        rec = SecureDataRecord.objects.filter(pk=pk).first()
        if not rec:
            return Response({'error': 'Record not found.'}, status=status.HTTP_404_NOT_FOUND)

        data = decrypt_payload(rec.encrypted_payload)
        raw_phone = re.sub(r'\D', '', str(data.get('phone') or ''))
        if len(raw_phone) == 10:
            raw_phone = '91' + raw_phone
        if len(raw_phone) < 10:
            return Response({'error': 'Record has no valid phone number.'}, status=status.HTTP_400_BAD_REQUEST)

        # Generate PDF containing ONLY encrypted ciphertext (zero plain text)
        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=A4, pageCompression=0)
        c.setSubject(f"BITBYTE_ENC:{rec.encrypted_payload}")
        c.setFont('Helvetica-Bold', 14)
        c.drawString(50, 780, f"Bit Byte Technologies - Encrypted Record #{rec.id}")
        c.setFont('Helvetica', 9)
        c.drawString(50, 755, "This file is encrypted. Upload it in the BitByte Admin Dashboard to decrypt.")
        c.setFont('Courier', 8)
        y = 720
        token_str = rec.encrypted_payload
        for i in range(0, len(token_str), 80):
            c.drawString(50, y, token_str[i:i + 80])
            y -= 14
        c.showPage()
        c.save()
        pdf_bytes = buf.getvalue()

        account = (
            WhatsAppAccount.objects.filter(phone_number__contains='99444', connection_status='CONNECTED').first()
            or WhatsAppAccount.objects.filter(connection_status='CONNECTED').first()
        )
        if not account:
            return Response({'error': 'No connected WhatsApp account found.'}, status=status.HTTP_400_BAD_REQUEST)

        token = account.access_token or getattr(settings, 'META_SYSTEM_USER_TOKEN', '')
        graph_ver = getattr(settings, 'META_GRAPH_API_VERSION', 'v21.0')
        base_url = f"https://graph.facebook.com/{graph_ver}"

        up = requests.post(
            f"{base_url}/{account.phone_number_id}/media",
            headers={'Authorization': f'Bearer {token}'},
            data={'messaging_product': 'whatsapp', 'type': 'application/pdf'},
            files={'file': (f'Secure_Record_{rec.id}.pdf', pdf_bytes, 'application/pdf')},
            timeout=30,
        )
        if up.status_code not in (200, 201) or not up.json().get('id'):
            return Response({'error': f"Meta media upload failed: {up.text}"}, status=status.HTTP_400_BAD_REQUEST)

        media_id = up.json()['id']
        send_res = requests.post(
            f"{base_url}/{account.phone_number_id}/messages",
            headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'},
            json={
                'messaging_product': 'whatsapp',
                'to': raw_phone,
                'type': 'document',
                'document': {
                    'id': media_id,
                    'filename': f'Secure_Record_{rec.id}.pdf',
                    'caption': f'Secure Record #{rec.id} from Bit Byte Technologies',
                },
            },
            timeout=20,
        )
        if send_res.status_code not in (200, 201):
            return Response({'error': f"WhatsApp send failed: {send_res.text}"}, status=status.HTTP_400_BAD_REQUEST)

        return Response({'success': True, 'message': f'Encrypted PDF sent to +{raw_phone}!'})


class SecureDataDecryptPdfView(views.APIView):
    permission_classes = [IsSuperAdmin]

    def post(self, request):
        import re
        pdf_file = request.FILES.get('file')
        if not pdf_file:
            return Response({'error': 'Upload an encrypted PDF file.'}, status=status.HTTP_400_BAD_REQUEST)
        raw_bytes = pdf_file.read()
        # Extract Fernet token (starts with gAAAAA...) from PDF stream/text
        text = raw_bytes.decode('latin-1', errors='ignore')
        subj_match = re.search(r'BITBYTE_ENC:(gAAAAA[A-Za-z0-9_\-=]{40,})', text)
        if subj_match:
            token = subj_match.group(1)
        else:
            cleaned = re.sub(r'[^A-Za-z0-9_\-=]', '', text)
            match = re.search(r'gAAAAA[A-Za-z0-9_\-=]{40,}', cleaned)
            if not match:
                return Response({'error': 'No valid encrypted payload found in this PDF.'}, status=status.HTTP_400_BAD_REQUEST)
            token = match.group(0)
        try:
            decrypted = decrypt_payload(token)
        except Exception:
            return Response({'error': 'Could not decrypt this PDF (invalid key or corrupted file).'}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'success': True, 'decrypted': decrypted})
