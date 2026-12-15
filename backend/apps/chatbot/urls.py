from django.urls import path, include
from rest_framework.routers import SimpleRouter
from apps.chatbot.views import ChatbotConfigViewSet, KnowledgeDocumentViewSet
from apps.chatbot.ecommerce import (
    EcommerceCampaignCreateView,
    EcommerceInquiryViewSet,
    EcommerceOptionsView,
    EcommerceProductViewSet,
)
from apps.chatbot.hr_views import (
    HRDataSummaryView,
    HRDataUploadView,
    HRRecordDetailView,
    HRRecordListCreateView,
    LeaveRequestActionView,
    LeaveRequestListView,
    ParcelLoadDetailView,
    ParcelLoadListCreateView,
    ProductInquiryDetailView,
    ProductInquiryListView,
)

router = SimpleRouter()
router.register(r'documents', KnowledgeDocumentViewSet, basename='chatbot-document')
router.register(r'config', ChatbotConfigViewSet, basename='chatbot-config')
router.register(r'ecommerce/products', EcommerceProductViewSet, basename='ecommerce-product')
router.register(r'ecommerce/inquiries', EcommerceInquiryViewSet, basename='ecommerce-inquiry')

urlpatterns = [
    path('ecommerce/options/', EcommerceOptionsView.as_view(), name='ecommerce-options'),
    path('ecommerce/campaigns/', EcommerceCampaignCreateView.as_view(), name='ecommerce-campaign-create'),
    path('hr-upload/', HRDataUploadView.as_view(), name='chatbot-hr-upload'),
    path('hr-summary/', HRDataSummaryView.as_view(), name='chatbot-hr-summary'),
    path('hr-records/', HRRecordListCreateView.as_view(), name='chatbot-hr-records'),
    path('hr-records/<int:pk>/', HRRecordDetailView.as_view(), name='chatbot-hr-record-detail'),
    path('leave-requests/', LeaveRequestListView.as_view(), name='chatbot-leave-requests'),
    path('leave-requests/<int:pk>/action/', LeaveRequestActionView.as_view(), name='chatbot-leave-action'),
    path('product-inquiries/', ProductInquiryListView.as_view(), name='chatbot-product-inquiries'),
    path('product-inquiries/<int:pk>/', ProductInquiryDetailView.as_view(), name='chatbot-product-inquiry-detail'),
    path('parcel-loads/', ParcelLoadListCreateView.as_view(), name='chatbot-parcel-loads'),
    path('parcel-loads/<int:pk>/', ParcelLoadDetailView.as_view(), name='chatbot-parcel-load-detail'),
    path('', include(router.urls)),
]
