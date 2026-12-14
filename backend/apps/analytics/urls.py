from django.urls import path
from apps.analytics.views import (
    OverviewStatsView,
    UsageBreakdownView,
    MessageUsageAnalyticsView,
    RecentActivityView,
)

urlpatterns = [
    path('overview/', OverviewStatsView.as_view(), name='analytics-overview'),
    path('usage/', UsageBreakdownView.as_view(), name='analytics-usage'),
    path('messages/', MessageUsageAnalyticsView.as_view(), name='analytics-messages'),
    path('activity/', RecentActivityView.as_view(), name='analytics-activity'),
]
