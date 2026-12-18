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
