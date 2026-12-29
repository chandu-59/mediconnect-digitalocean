import logging
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.mail import send_mail
from .serializers import NewPasswordSerializer, RecoveryRequestSerializer, RecoveryTokenSerializer

from rest_framework_simplejwt.tokens import RefreshToken
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
from django.db.models import Q
from rest_framework.response import Response
from rest_framework import status, generics
from rest_framework.throttling import ScopedRateThrottle
from .models import User
from .serializers import (
    ProfileSerializer, PasswordChangeSerializer,
    UserSerializer, LoginSerializer, RegisterSerializer, PatientChoiceSerializer, PatientSearchSerializer,
)
from .tokens import AndroidRefreshToken
from rest_framework.permissions import AllowAny, IsAuthenticated
from core.permissions import IsDoctor
from core.pagination import page_response

logger = logging.getLogger(__name__)


class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]  # ✅ No auth required

    def create(self, request, *args, **kwargs):
        role = request.data.get("role")
        logger.info("Registration attempt role=%s", role)

        serializer = self.get_serializer(data=request.data)
        if not serializer.is_valid():
            logger.warning("Registration validation failed role=%s errors=%s", role, serializer.errors)
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = serializer.save()
        except IntegrityError:
            logger.warning("Registration conflict role=%s (duplicate phone or constraint)", role, exc_info=True)
            return Response(
                {"phone": ["A user with this phone already exists."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        logger.info("Registration succeeded user_id=%s role=%s", user.id, user.role)
        return Response(
            {"user": {
                **UserSerializer(user).data,
                "doctor_code": user.doctor.doctor_code if user.doctor_id else None,
            }},
            status=status.HTTP_201_CREATED,
        )



class LoginView(generics.GenericAPIView):
    serializer_class = LoginSerializer
    permission_classes = [AllowAny]  # ✅ No auth required
    throttle_scope = "login"
    throttle_classes = [ScopedRateThrottle]

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        if not serializer.is_valid():
            logger.warning("Login rejected reason=%s", serializer.errors)
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        user = serializer.validated_data["user"]
        logger.info("Login succeeded user_id=%s role=%s", user.id, user.role)
        # The APK uses Android's default WebView user agent. Regular Android
        # browsers keep the same refresh policy as other web clients.
        agent = request.headers.get("User-Agent", "")
        android_app = "Android" in agent and "; wv)" in agent
        refresh = (AndroidRefreshToken if android_app else RefreshToken).for_user(user)
        return Response(
            {
                "refresh": str(refresh),
                "access": str(refresh.access_token),
                "user": {
                    "id": user.id,
                    "phone": user.phone,
                    "name": user.name,
                    "role": user.role,  # 🔑 here you get 'patient', 'doctor', or 'admin'
                    "patient_code": user.patient_code,
                    "doctor_code": user.doctor.doctor_code if user.doctor_id else None,
                    "doctor_id": user.doctor_id
                },
            }
        )
    
class PatientSearchView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated, IsDoctor]
    serializer_class = PatientSearchSerializer

    def post(self, request):
        query = self.get_serializer(data=request.data)
        query.is_valid(raise_exception=True)
        params = query.validated_data
        patients = User.objects.filter(role="patient").order_by("pk")
        term = params["search"]
        if term:
            patients = patients.filter(
                Q(name__icontains=term) | Q(phone__icontains=term)
                | Q(email__icontains=term) | Q(pk__icontains=term) | Q(patient_code__icontains=term)
            )
        serializer = PatientChoiceSerializer if params["compact"] else UserSerializer
        logger.info("Patient search user_id=%s", request.user.id)
        return page_response(patients.only(*serializer.Meta.fields), params, serializer)


class PatientListView(generics.ListCreateAPIView):
    queryset = User.objects.filter(role='patient')
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated, IsDoctor]

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        logger.info("Patient list viewed user_id=%s count=%s", request.user.id, len(response.data))
        return response

    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        logger.info("Patient created id=%s by user_id=%s", response.data.get("id"), request.user.id)
        return response

class ProfileView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = ProfileSerializer
    throttle_scope = "login"
    throttle_classes = [ScopedRateThrottle]

    def get_throttles(self):
        return super().get_throttles() if self.request.method == "PATCH" else []

    def get(self, request):
        return Response(self.get_serializer(request.user).data, headers={"Cache-Control": "no-store"})

    @transaction.atomic
    def patch(self, request):
        user = User.objects.select_for_update().get(pk=request.user.pk)
        serializer = self.get_serializer(user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError:
            if User.objects.filter(phone=serializer.validated_data.get("phone")).exclude(pk=user.pk).exists():
                return Response({"phone": ["This phone number is already in use."]}, status=400)
            raise
        return Response(serializer.data, headers={"Cache-Control": "no-store"})


class ChangePasswordView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = PasswordChangeSerializer
    throttle_scope = "login"
    throttle_classes = [ScopedRateThrottle]

    @transaction.atomic
    def post(self, request):
        user = User.objects.select_for_update().get(pk=request.user.pk)
        serializer = self.get_serializer(user, data=request.data)
        serializer.is_valid(raise_exception=True)
        replace_password(user, serializer.validated_data["new_password"])
        return Response(status=status.HTTP_204_NO_CONTENT)


def replace_password(user, password):
    user.set_password(password)
    user.save(update_fields=["password"])
    outstanding = OutstandingToken.objects.filter(user=user, expires_at__gt=timezone.now())
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=token) for token in outstanding], ignore_conflicts=True
    )


class RequestPasswordResetView(generics.GenericAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"
    serializer_class = RecoveryRequestSerializer

    def post(self, request):
        form = self.get_serializer(data=request.data)
        form.is_valid(raise_exception=True)
        origin = settings.PASSWORD_RESET_ORIGIN
        if not (origin.startswith("https://") and settings.EMAIL_HOST and settings.DEFAULT_FROM_EMAIL):
            return Response({"detail": "Email recovery is unavailable. Contact your clinic for help."}, status=503)
        fields = form.validated_data
        user = User.objects.filter(
            phone=fields["phone"], email__iexact=fields["email"], role=fields["role"],
            is_active=True, is_staff=False, is_superuser=False,
        ).first()
        if user and user.has_usable_password() and cache.add(f"recovery:{user.pk}", True, 60):
            # Only the browser receives the fragment. Never put a reset token in the request path.
            token = default_token_generator.make_token(user)
            link = f"{origin}/reset-password#uid={user.pk}&token={token}&role={user.role}"
            try:
                send_mail(
                    "Reset your MediConnect password",
                    f"Open this link within 30 minutes to choose a new password.\n\n{link}\n\n"
                    "If you didn't request this, ignore this email.",
                    settings.DEFAULT_FROM_EMAIL, [user.email],
                )
            except Exception:
                logger.error("Password recovery mail delivery failed")
                cache.delete(f"recovery:{user.pk}")
        return Response(status=status.HTTP_204_NO_CONTENT)


class ConfirmPasswordResetView(generics.GenericAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"
    serializer_class = RecoveryTokenSerializer

    @transaction.atomic
    def post(self, request):
        form = self.get_serializer(data=request.data)
        form.is_valid(raise_exception=True)
        user = User.objects.select_for_update().filter(
            pk=form.validated_data["uid"], is_active=True, is_staff=False, is_superuser=False,
            role__in=["patient", "doctor"],
        ).first()
        if not user or not default_token_generator.check_token(user, form.validated_data["token"]):
            return Response({"detail": "This link is invalid or expired. Request a new link."}, status=400)
        password = NewPasswordSerializer(user, data=request.data)
        password.is_valid(raise_exception=True)
        replace_password(user, password.validated_data["new_password"])
        return Response(status=status.HTTP_204_NO_CONTENT)
