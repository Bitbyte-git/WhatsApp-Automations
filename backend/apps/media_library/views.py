import requests
import logging
from django.conf import settings
from rest_framework import views, permissions, status
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser

from .models import MarketingImage
from .serializers import MarketingImageSerializer

logger = logging.getLogger(__name__)

MAX_IMAGES_PER_CLIENT = 3


def _get_client(user):
    """Returns the client for a user (superadmin uses own BitByte client)."""
    if user.is_superadmin:
        # Superadmin uploads are global/admin-level
        from apps.clients.models import Client
        return Client.objects.filter(id=1).first() or Client.objects.first()
    return user.client


def _upload_to_cloudinary(file_bytes, public_id_prefix, filename, resource_type='image', timeout=60):
    """
    Uploads image, video, or raw document bytes to Cloudinary.
    Images are auto-converted to WebP via eager transformation.
    """
    cloud_name = getattr(settings, 'CLOUDINARY_CLOUD_NAME', '')
    api_key = getattr(settings, 'CLOUDINARY_API_KEY', '')
    api_secret = getattr(settings, 'CLOUDINARY_API_SECRET', '')

    if not all([cloud_name, api_key, api_secret]):
        return {'success': False, 'error': 'Cloudinary credentials not configured.'}

    upload_url = f"https://api.cloudinary.com/v1_1/{cloud_name}/{resource_type}/upload"

    try:
        import hashlib, time, re
        timestamp = int(time.time())

        # Sanitize filename (letters, numbers, underscores only)
        clean_name = re.sub(r'[^a-zA-Z0-9_-]', '_', filename).strip('_')
        public_id = f"{public_id_prefix}_{clean_name}_{timestamp}"
        if resource_type == 'raw' and filename.lower().endswith('.pdf') and not public_id.lower().endswith('.pdf'):
            public_id = f"{public_id}.pdf"

        # Parameters to sign (sorted alphabetically)
        params_to_sign = {
            'folder': 'bitbyte_marketing',
            'public_id': public_id,
            'timestamp': timestamp,
        }
        if resource_type == 'image' and not filename.lower().endswith('.pdf'):
            params_to_sign['eager'] = 'f_webp,q_auto:good'

        sorted_str = '&'.join(f"{k}={params_to_sign[k]}" for k in sorted(params_to_sign.keys()))
        signature = hashlib.sha1((sorted_str + api_secret).encode('utf-8')).hexdigest()

        # Data to POST (exactly params_to_sign + api_key + signature)
        data = {
            **params_to_sign,
            'api_key': api_key,
            'signature': signature,
        }

        mime_type = 'application/pdf' if filename.lower().endswith('.pdf') else 'application/octet-stream'
        files = {'file': (filename, file_bytes, mime_type)}
        response = requests.post(upload_url, data=data, files=files, timeout=timeout)
        if response.status_code == 200:
            result = response.json()
            orig_url = result.get('secure_url', '')
            if image_file_is_pdf := (resource_type == 'image' and result.get('format') == 'pdf'):
                pass
            if orig_url.lower().endswith('.jpg') and result.get('format') == 'pdf':
                orig_url = orig_url[:-4] + '.pdf'
            webp_url = orig_url
            if resource_type == 'image' and not filename.lower().endswith('.pdf'):
                eager = result.get('eager', [])
                webp_url = eager[0].get('secure_url', '') if eager else ''
                if not webp_url and orig_url:
                    webp_url = orig_url.replace('/upload/', '/upload/f_webp,q_auto:good/')

            return {
                'success': True,
                'public_id': result.get('public_id', ''),
                'secure_url': orig_url,
                'webp_url': webp_url,
                'width': result.get('width', 0),
                'height': result.get('height', 0),
                'bytes': result.get('bytes', 0),
            }
        else:
            error = response.json().get('error', {}).get('message', 'Upload failed')
            return {'success': False, 'error': error}
    except Exception as e:
        logger.error(f"Cloudinary upload error: {e}")
        return {'success': False, 'error': str(e)}


def _delete_from_cloudinary(public_id):
    """Deletes an image from Cloudinary by public_id."""
    cloud_name = getattr(settings, 'CLOUDINARY_CLOUD_NAME', '')
    api_key = getattr(settings, 'CLOUDINARY_API_KEY', '')
    api_secret = getattr(settings, 'CLOUDINARY_API_SECRET', '')

    import hashlib, time
    timestamp = int(time.time())
    signature_str = f"public_id={public_id}&timestamp={timestamp}{api_secret}"
    signature = hashlib.sha1(signature_str.encode('utf-8')).hexdigest()

    delete_url = f"https://api.cloudinary.com/v1_1/{cloud_name}/image/destroy"
    data = {
        'public_id': public_id,
        'api_key': api_key,
        'timestamp': timestamp,
        'signature': signature,
    }
    try:
        response = requests.post(delete_url, data=data, timeout=15)
        result = response.json()
        return result.get('result') == 'ok'
    except Exception as e:
        logger.error(f"Cloudinary delete error: {e}")
        return False


class MarketingImageUploadView(views.APIView):
    """
    Upload marketing images for WhatsApp broadcasts.
    Max 3 images per client. Stored as WebP via Cloudinary.
    """
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        """List all marketing images for this client."""
        client = _get_client(request.user)
        if not client:
            return Response({'error': 'No client found.'}, status=status.HTTP_400_BAD_REQUEST)
        images = MarketingImage.objects.filter(client=client)
        serializer = MarketingImageSerializer(images, many=True)
        return Response({
            'count': images.count(),
            'max_allowed': MAX_IMAGES_PER_CLIENT,
            'can_upload': images.count() < MAX_IMAGES_PER_CLIENT,
            'results': serializer.data
        })

    def post(self, request):
        """Upload a new marketing image (max 3 per client, stored as WebP)."""
        client = _get_client(request.user)
        if not client:
            return Response({'error': 'No client found.'}, status=status.HTTP_400_BAD_REQUEST)

        # Check limit
        existing_count = MarketingImage.objects.filter(client=client).count()
        if existing_count >= MAX_IMAGES_PER_CLIENT:
            return Response({
                'error': f'Maximum {MAX_IMAGES_PER_CLIENT} marketing images allowed. Please delete an existing image first.',
                'current_count': existing_count,
                'max_allowed': MAX_IMAGES_PER_CLIENT,
            }, status=status.HTTP_400_BAD_REQUEST)

        image_file = request.FILES.get('image')
        if not image_file:
            return Response({'error': 'No image file provided. Send as multipart/form-data with key "image".'}, status=status.HTTP_400_BAD_REQUEST)

        # Validate file type and size (Image: 5MB, Video: 16MB, Document: 100MB)
        ctype = (image_file.content_type or '').lower()
        fname_lower = (image_file.name or '').lower()
        if ctype.startswith('video/') or fname_lower.endswith(('.mp4', '.3gp')):
            resource_type = 'video'
            max_bytes = 16 * 1024 * 1024
            max_label = '16MB'
        elif ctype in [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ] or fname_lower.endswith(('.pdf', '.doc', '.docx', '.xls', '.xlsx')):
            resource_type = 'image' if image_file.name.lower().endswith('.pdf') else 'raw'
            max_bytes = 100 * 1024 * 1024
            max_label = '100MB'
        elif ctype in ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']:
            resource_type = 'image'
            max_bytes = 5 * 1024 * 1024
            max_label = '5MB'
        else:
            return Response({
                'error': f'Unsupported file type: {image_file.content_type}. Allowed: Images (JPG/PNG/WebP), Videos (MP4/3GP), Documents (PDF/DOCX/XLSX).'
            }, status=status.HTTP_400_BAD_REQUEST)

        if image_file.size > max_bytes:
            return Response({'error': f'File too large. Maximum {max_label} allowed.'}, status=status.HTTP_400_BAD_REQUEST)

        image_name = request.data.get('name', '').strip() or image_file.name.rsplit('.', 1)[0]
        file_bytes = image_file.read()
        safe_filename = image_file.name.replace(' ', '_').lower().rsplit('.', 1)[0]
        public_id_prefix = f"client_{client.id}"

        # Upload to Cloudinary
        result = _upload_to_cloudinary(file_bytes, public_id_prefix, safe_filename, resource_type=resource_type)
        if not result['success']:
            return Response({'error': f"Cloudinary upload failed: {result['error']}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        # Save to DB
        img = MarketingImage.objects.create(
            client=client,
            name=image_name,
            cloudinary_public_id=result['public_id'],
            cloudinary_url=result['secure_url'],
            webp_url=result['webp_url'],
            file_size_kb=round(result['bytes'] / 1024),
            width=result['width'],
            height=result['height'],
        )

        serializer = MarketingImageSerializer(img)
        return Response({
            'success': True,
            'message': f'Image "{image_name}" uploaded successfully as WebP!',
            'image': serializer.data,
            'remaining_slots': MAX_IMAGES_PER_CLIENT - (existing_count + 1),
        }, status=status.HTTP_201_CREATED)


class MarketingImageDetailView(views.APIView):
    """
    View or delete a single marketing image.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        """Get details of a single image."""
        client = _get_client(request.user)
        try:
            img = MarketingImage.objects.get(pk=pk, client=client)
        except MarketingImage.DoesNotExist:
            return Response({'error': 'Image not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(MarketingImageSerializer(img).data)

    def delete(self, request, pk):
        """Delete image from Cloudinary and DB."""
        client = _get_client(request.user)
        try:
            img = MarketingImage.objects.get(pk=pk, client=client)
        except MarketingImage.DoesNotExist:
            return Response({'error': 'Image not found.'}, status=status.HTTP_404_NOT_FOUND)

        image_name = img.name
        public_id = img.cloudinary_public_id

        # Delete from Cloudinary
        _delete_from_cloudinary(public_id)

        # Delete from DB
        img.delete()

        return Response({
            'success': True,
            'message': f'Image "{image_name}" deleted successfully.',
        })
