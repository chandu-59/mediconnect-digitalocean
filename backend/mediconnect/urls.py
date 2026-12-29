from django.contrib import admin
from django.urls import include, path, re_path
from django.views.decorators.cache import never_cache
from django.views.generic import TemplateView
from rest_framework_simplejwt.views import TokenBlacklistView, TokenRefreshView
from core.health import health_check
from core.urls import api_root_view

# Only the entry HTML needs a fresh copy. Vite assets have versioned URLs.
frontend = never_cache(TemplateView.as_view(template_name='index.html'))

urlpatterns = [
    path('health/', health_check, name='health'),
    path('admin/', admin.site.urls),
    path('api/token/refresh/', TokenRefreshView.as_view(), name='token-refresh'),
    path('api/token/blacklist/', TokenBlacklistView.as_view(), name='token-blacklist'),
    path('api/', api_root_view, name='api-root'),
    path('', include('core.urls')),
    path('patients/', include('patients.urls')),
    path('', frontend, name='frontend'),
    re_path(
        r'^(?:signup|reset-password|my-visits|doctor-login|doctor-signup|home|dashboard|doctors|my-medi-kit|patients(?:/new|/case-sheets/new|/timeline|/case-sheets/follow-ups|/case-sheets/prescriptions|/[^/]+/complaint)?|doctor/availability|unauthorized)/?$',
        frontend,
        name='frontend-route',
    ),
]
