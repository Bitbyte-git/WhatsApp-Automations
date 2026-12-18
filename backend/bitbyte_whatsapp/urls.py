"""
Root URL Configuration for BitByte WhatsApp SaaS Platform.
"""

from django.contrib import admin
from django.urls import path, include, re_path
from django.http import JsonResponse
from django.conf import settings
from django.db import connection
from django.views.generic import TemplateView
import os

def health_check(request):
    db_ok = True
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
    except Exception:
        db_ok = False
    return JsonResponse({
        'status': 'healthy' if db_ok else 'degraded',
        'service': 'BitByte WhatsApp SaaS Platform API',
        'version': '1.0.0',
        'company': 'BitByte Technologies',
        'database': 'Neon PostgreSQL' if os.environ.get('DATABASE_URL') else 'SQLite Development',
    })

urlpatterns = [
    path('django-admin/', admin.site.urls),
    path('api/health/', health_check, name='health_check'),
    path('api/auth/', include('apps.authentication.urls')),
    path('api/clients/', include('apps.clients.urls')),
    path('api/whatsapp/', include('apps.whatsapp.urls')),
    path('api/inbox/', include('apps.inbox.urls')),
    path('api/templates/', include('apps.templates_manager.urls')),
    path('api/campaigns/', include('apps.campaigns.urls')),
    path('api/chatbot/', include('apps.chatbot.urls')),
    path('api/billing/', include('apps.billing.urls')),
    path('api/analytics/', include('apps.analytics.urls')),
    path('api/webhooks/', include('apps.webhooks.urls')),
    path('api/settings/', include('apps.settings_manager.urls')),
    path('api/media/', include('apps.media_library.urls')),
    path('api/otp/send/', include('apps.templates_manager.urls_otp')),
    path('api/v1/otp/send/', include('apps.templates_manager.urls_otp')),
    path('api/core/secure-data/', __import__('apps.core.secure_data', fromlist=['SecureDataListCreateView']).SecureDataListCreateView.as_view(), name='secure-data'),
    path('api/core/secure-data/<int:pk>/send-pdf/', __import__('apps.core.secure_data', fromlist=['SecureDataSendPdfView']).SecureDataSendPdfView.as_view(), name='secure-data-send-pdf'),
    path('api/core/secure-data/decrypt-pdf/', __import__('apps.core.secure_data', fromlist=['SecureDataDecryptPdfView']).SecureDataDecryptPdfView.as_view(), name='secure-data-decrypt-pdf'),
    path('api/core/secure-data/generate-keys/', __import__('apps.core.secure_data', fromlist=['SecureDataGenerateKeysView']).SecureDataGenerateKeysView.as_view(), name='secure-data-generate-keys'),
]

# Serve React SPA assets and index.html for frontend routes if built
frontend_assets_dir = settings.FRONTEND_DIST / 'assets'
if frontend_assets_dir.exists():
    from django.views.static import serve
    urlpatterns.append(
        re_path(r'^assets/(?P<path>.*)$', serve, {'document_root': str(frontend_assets_dir)}, name='frontend-assets')
    )

frontend_index = settings.BASE_DIR.parent / 'frontend' / 'dist' / 'index.html'
if frontend_index.exists():
    urlpatterns.append(
        re_path(r'^(?!api/|django-admin/|static/|media/|assets/).*$', TemplateView.as_view(template_name='index.html'), name='frontend-spa')
    )
