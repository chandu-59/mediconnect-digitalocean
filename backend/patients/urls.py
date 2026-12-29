from django.urls import path
from .views import *

urlpatterns = [
    path('password-reset/', RequestPasswordResetView.as_view()),
    path('password-reset/confirm/', ConfirmPasswordResetView.as_view()),
    path('profile/', ProfileView.as_view(), name='profile'),
    path('profile/password/', ChangePasswordView.as_view(), name='change-password'),
    path('register/', RegisterView.as_view(), name='patient-register'),
    path('login/', LoginView.as_view(), name='patient-login'),
    path('patients/', PatientListView.as_view(), name='patient-list'),
    path('search/', PatientSearchView.as_view(), name='patient-search'),
]
