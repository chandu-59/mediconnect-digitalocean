import logging
from datetime import timedelta

from django.http import HttpResponse
from django.utils import timezone
from django.db import transaction
from django.db.models import Case, Count, F, Prefetch, Q, Value, When
from django.db.models.functions import Concat
from django.shortcuts import get_object_or_404

from rest_framework import viewsets, filters, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.views import APIView

from patients.models import User as Patient

from .booking import available_slots
from .pagination import page_response
from .models import (
    Doctor,
    Availability,
    DayAvailabilityOverride,
    Appointment,
    AppointmentAttachment,
    CaseSheet,
    ChiefComplaint,
    Prescription,
    FollowUp,
    MediKit,
    Notification,
    DeviceToken,
)

from .serializers import (
    DoctorSerializer,
    AvailableSlotsQuerySerializer,
    AvailabilitySerializer,
    DayAvailabilityOverrideSerializer,
    AppointmentSearchSerializer,
    AppointmentSerializer,
    CaseSheetSerializer,
    CaseSheetDetailSerializer,
    ChiefComplaintSerializer,
    PrescriptionSerializer,
    FollowUpSerializer,
    PatientTimelineSerializer,
    MediKitSerializer,
    MediKitRequestSerializer,
    MediKitFulfillmentSerializer,
    MediKitProvisionSerializer,
    NotificationSerializer,
    DeviceTokenSerializer,
)
from .notifications import describe_time, display_name, notify, notify_doctor
from .permissions import IsDoctor, IsPatient

logger = logging.getLogger(__name__)

NOTIFICATION_LIMIT = 50


class PatientMediKitView(APIView):
    permission_classes = [IsAuthenticated, IsPatient]

    def get(self, request):
        kits = MediKit.objects.select_related("patient", "doctor").filter(
            patient=request.user
        ).order_by("-pending", "-id")
        eligible_doctors = Appointment.objects.filter(
            patient=request.user
        ).exclude(status="cancelled").values("doctor_id")
        doctors = Doctor.objects.filter(
            is_active=True, pk__in=eligible_doctors
        ).order_by("first_name", "last_name", "id").values("id", "doctor_code", "first_name", "last_name")
        return Response({
            "kits": MediKitSerializer(kits, many=True).data,
            "doctors": list(doctors),
        })

    def post(self, request):
        serializer = MediKitRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        doctor_id = serializer.validated_data["doctor_id"]
        with transaction.atomic():
            patient = Patient.objects.select_for_update().get(pk=request.user.pk)
            kit = MediKit.objects.select_for_update().select_related("patient", "doctor").filter(
                patient=patient, doctor_id=doctor_id
            ).first()
            if kit:
                if kit.pending:
                    return Response(
                        {"detail": "A Medi-Kit request is already pending with this doctor."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                kit.pending = True
                kit.requested_at = timezone.now()
                kit.save(update_fields=["pending", "requested_at"])
            else:
                if not Appointment.objects.filter(
                    patient=patient, doctor_id=doctor_id, doctor__is_active=True
                ).exclude(status="cancelled").exists():
                    return Response(
                        {"detail": "Select a doctor from your non-cancelled appointments."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                kit = MediKit.objects.create(
                    patient=patient, doctor_id=doctor_id, requested_at=timezone.now()
                )
        logger.info("Medi-Kit requested kit_id=%s patient_id=%s", kit.pk, request.user.pk)
        notify_doctor(
            kit.doctor_id, "medikit_requested",
            f"{display_name(patient)} requested a Medi-Kit.",
        )
        return Response(MediKitSerializer(kit).data, status=status.HTTP_201_CREATED)


class DoctorMediKitView(APIView):
    permission_classes = [IsAuthenticated, IsDoctor]

    def get(self, request):
        kits = MediKit.objects.select_related("patient", "doctor").filter(
            doctor_id=request.user.doctor_id
        ).order_by("-pending", "-requested_at", "-id")
        return Response(MediKitSerializer(kits, many=True).data)

    def post(self, request):
        serializer = MediKitProvisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        patient = get_object_or_404(
            Patient, pk=serializer.validated_data["patient_id"], role="patient"
        )
        with transaction.atomic():
            kit = MediKit.objects.select_for_update().select_related("patient", "doctor").filter(
                patient=patient, doctor_id=request.user.doctor_id
            ).first()
            created = kit is None
            if created:
                kit = MediKit(patient=patient, doctor_id=request.user.doctor_id)
            kit.medication_details = serializer.validated_data["medication_details"]
            kit.fulfilled_at = timezone.now()
            kit.pending = False
            kit.save()
        logger.info(
            "Medi-Kit provided kit_id=%s patient_id=%s doctor_user_id=%s",
            kit.pk, patient.pk, request.user.pk,
        )
        notify(patient, "medikit_provided", f"{kit.doctor} provided you a Medi-Kit.")
        return Response(
            MediKitSerializer(kit).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class FulfillMediKitView(APIView):
    permission_classes = [IsAuthenticated, IsDoctor]

    def post(self, request, pk):
        serializer = MediKitFulfillmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            kit = get_object_or_404(
                MediKit.objects.select_for_update().select_related("patient", "doctor"),
                pk=pk, doctor_id=request.user.doctor_id,
            )
            if not kit.pending:
                return Response(
                    {"detail": "There is no pending request for this kit."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            kit.medication_details = serializer.validated_data["medication_details"]
            kit.fulfilled_at = timezone.now()
            kit.pending = False
            kit.save(update_fields=["medication_details", "fulfilled_at", "pending"])
        logger.info("Medi-Kit fulfilled kit_id=%s doctor_user_id=%s", kit.pk, request.user.pk)
        notify(kit.patient, "medikit_provided", f"{kit.doctor} provided you a Medi-Kit.")
        return Response(MediKitSerializer(kit).data)


class NotificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        inbox = Notification.objects.filter(recipient=request.user)
        # Apply the limit after prioritizing unread items, even when older than recent history.
        notifications = inbox.order_by("is_read", "-created_at", "-id")[:NOTIFICATION_LIMIT]
        unread_count = inbox.filter(is_read=False).count()
        return Response({
            "notifications": NotificationSerializer(notifications, many=True).data,
            "unread_count": unread_count,
        })


class NotificationReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        notification = get_object_or_404(Notification, pk=pk, recipient=request.user)
        if not notification.is_read:
            notification.is_read = True
            notification.save(update_fields=["is_read"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class NotificationReadAllView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        Notification.objects.filter(recipient=request.user, is_read=False).update(is_read=True)
        return Response(status=status.HTTP_204_NO_CONTENT)


class DeviceRegisterView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = DeviceTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # A phone belongs to whoever signed in on it last.
        DeviceToken.objects.update_or_create(
            token=serializer.validated_data["token"], defaults={"user": request.user}
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class DeviceUnregisterView(APIView):
    # Used at sign-out, when the access token may already have expired.
    # Knowing the device's secret push token is the authorization.
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = DeviceTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        DeviceToken.objects.filter(token=serializer.validated_data["token"]).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AuditLogMixin:
    """Logs successful writes. Rejected requests are logged by api_exception_handler."""

    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        logger.info(
            "%s created id=%s user_id=%s",
            self.__class__.__name__, response.data.get("id"), getattr(request.user, "id", None),
        )
        return response

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        logger.info(
            "%s updated id=%s user_id=%s",
            self.__class__.__name__, kwargs.get("pk"), getattr(request.user, "id", None),
        )
        return response

    def destroy(self, request, *args, **kwargs):
        response = super().destroy(request, *args, **kwargs)
        logger.info(
            "%s deleted id=%s user_id=%s",
            self.__class__.__name__, kwargs.get("pk"), getattr(request.user, "id", None),
        )
        return response


# =========================
# Doctor
# =========================

class DoctorViewSet(AuditLogMixin, viewsets.ModelViewSet):
    queryset = Doctor.objects.filter(is_active=True)
    serializer_class = DoctorSerializer
    filter_backends = [filters.SearchFilter]
    search_fields = ["doctor_code", "first_name", "last_name", "speciality"]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action in ("list", "retrieve"):
            return qs.prefetch_related("availabilities", "day_availability_overrides")
        return qs

    def get_permissions(self):
        if self.action in ("list", "retrieve", "choices"):
            return [AllowAny()]
        if self.action == "available_slots":
            if getattr(self.request.user, "role", "") == "doctor":
                return [IsAuthenticated(), IsDoctor()]
            return [IsAuthenticated(), IsPatient()]
        return [IsAuthenticated(), IsDoctor()]

    @action(detail=False, methods=["get"])
    def choices(self, request):
        doctors = self.get_queryset().order_by("first_name", "last_name", "pk")
        return Response(list(doctors.values("id", "doctor_code", "first_name", "last_name", "speciality")))

    @action(detail=True, methods=["get"], url_path="available-slots")
    def available_slots(self, request, pk=None):
        if request.user.role == "doctor" and str(request.user.doctor_id) != str(pk):
            raise PermissionDenied("Choose slots from your own schedule.")
        query = AvailableSlotsQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        return Response(
            available_slots(self.get_object(), **query.validated_data),
            headers={"Cache-Control": "private, no-store"},
        )

# =========================
# Availability
# =========================

class AvailabilityViewSet(AuditLogMixin, viewsets.ModelViewSet):
    serializer_class = AvailabilitySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = Availability.objects.select_related("doctor").all()
        user = self.request.user

        if getattr(user, "role", None) == "doctor" and user.doctor_id:
            return qs.filter(doctor_id=user.doctor_id)

        return qs.none()

    def perform_create(self, serializer):
        user = self.request.user
        if getattr(user, "role", None) == "doctor" and user.doctor_id:
            serializer.save(doctor_id=user.doctor_id)
            return

        raise PermissionDenied("Only logged-in doctors can manage availability.")


class DayAvailabilityOverrideViewSet(AuditLogMixin, viewsets.ModelViewSet):
    serializer_class = DayAvailabilityOverrideSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = DayAvailabilityOverride.objects.select_related("doctor").all()
        user = self.request.user

        if getattr(user, "role", None) == "doctor" and user.doctor_id:
            return qs.filter(doctor_id=user.doctor_id)

        return qs.none()

    def perform_create(self, serializer):
        user = self.request.user
        if getattr(user, "role", None) == "doctor" and user.doctor_id:
            serializer.save(doctor_id=user.doctor_id)
            return

        raise PermissionDenied("Only logged-in doctors can manage one-day overrides.")


# =========================
# Appointment
# =========================

def validate_reports(uploads):
    if len(uploads) > 3:
        raise ValidationError({"attachments": ["Choose up to 3 files."]})
    reports = []
    for upload in uploads:
        if upload.size > 5 * 1024 * 1024:
            raise ValidationError({"attachments": ["Each file must be 5 MB or smaller."]})
        data = upload.read()
        suffix = upload.name.rsplit(".", 1)[-1].lower()
        if suffix == "pdf" and data.startswith(b"%PDF-") and b"%%EOF" in data[-1024:]:
            mime = "application/pdf"
        elif suffix == "png" and data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xae\x42\x60\x82"):
            mime = "image/png"
        elif suffix in ("jpg", "jpeg") and data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
            mime = "image/jpeg"
        else:
            raise ValidationError({"attachments": ["Choose a PDF, PNG or JPEG file."]})
        reports.append(AppointmentAttachment(
            name=upload.name, size=len(data), content_type=mime, content=data
        ))
    return reports


def patient_lookup(value, prefix=""):
    # Numeric links from older clients remain valid.
    text = str(value).strip()
    if text.isdecimal() and len(text) <= 18:
        return {prefix + "pk": int(text)}
    return {prefix + "patient_code": text.upper()}


def status_label(appointment):
    return {"done": "completed", "scheduled": "awaiting approval",
            "rescheduled": "rescheduled and awaiting approval"}.get(appointment.status, appointment.status)


class AppointmentViewSet(AuditLogMixin, viewsets.ModelViewSet):
    serializer_class = AppointmentSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.action == "partial_update" and getattr(self.request.user, "role", None) == "patient":
            return [IsAuthenticated(), IsPatient()]
        if self.action in ("update", "partial_update", "destroy"):
            return [IsAuthenticated(), IsDoctor()]
        return super().get_permissions()

    def partial_update(self, request, *args, **kwargs):
        if request.user.role == "patient" and (
            not isinstance(request.data, dict) or set(request.data) != {"scheduled_at"}
        ):
            raise PermissionDenied("Patients can only change the appointment date and time.")
        return super().partial_update(request, *args, **kwargs)

    def get_queryset(self):
        qs = Appointment.objects.order_by("-scheduled_at", "-pk")
        if self.action != "attachment":
            qs = qs.select_related("doctor", "patient", "consultation")
        if self.action in ("list", "retrieve", "search"):
            qs = qs.prefetch_related(
                Prefetch(
                    "attachments", to_attr="report_metadata",
                    queryset=AppointmentAttachment.objects.defer("content").order_by("id"),
                )
            )

        user = self.request.user
        if getattr(user, "role", None) == "doctor" and user.doctor_id:
            qs = qs.filter(doctor_id=user.doctor_id)
        elif getattr(user, "role", None) == "patient":
            qs = qs.filter(patient=user)
        else:
            return qs.none()

        doctor_id = self.request.query_params.get("doctor_id")
        patient_id = self.request.query_params.get("patient_id")

        if doctor_id:
            if doctor_id.upper().startswith("MHD_"):
                qs = qs.filter(doctor__doctor_code=doctor_id.upper())
            else:
                qs = qs.filter(doctor_id=doctor_id)

        if patient_id:
            qs = qs.filter(**patient_lookup(patient_id, "patient__"))

        if self.action == "list" and self.request.query_params.get("for_consultation"):
            return qs.filter(status__in=["approved", "done"], consultation__isnull=True)

        if self.action == "list" and self.request.query_params.get("status"):
            qs = qs.filter(status=self.request.query_params["status"])

        return qs

    @action(detail=False, methods=["get"])
    def overview(self, request):
        user = request.user
        visits = self.get_queryset()
        result = {"has_appointments": visits.exists(), "profile_ready": bool(user.name and user.email)}
        if user.role == "doctor":
            result["has_hours"] = bool(user.doctor_id) and (
                Availability.objects.filter(doctor_id=user.doctor_id, is_active=True).exists()
                or DayAvailabilityOverride.objects.filter(
                    doctor_id=user.doctor_id, date__gte=timezone.localdate(), is_active=True
                ).exists()
            )
            result["has_completed"] = visits.filter(status="done").exists()
        elif user.role == "patient":
            upcoming = visits.filter(
                scheduled_at__gte=timezone.now(), status__in=["scheduled", "approved", "rescheduled"]
            ).order_by("scheduled_at", "pk").first()
            result["next"] = self.get_serializer(upcoming).data if upcoming else None
        return Response(result, headers={"Cache-Control": "no-store"})

    @action(detail=False, methods=["post"])
    def search(self, request):
        # Keep names and phone numbers out of request URLs and access logs.
        query = AppointmentSearchSerializer(data=request.data)
        query.is_valid(raise_exception=True)
        params = query.validated_data
        qs = self.get_queryset()
        is_doctor = request.user.role == "doctor"
        now = timezone.localtime()
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        today = Q(scheduled_at__gte=midnight, scheduled_at__lt=midnight + timedelta(days=1))
        period = params["period"]
        criteria = {
            "all": Q(), "today": today, "upcoming": Q(scheduled_at__gte=now),
            "past": Q(scheduled_at__lt=now),
        }[period]
        if params["status"]:
            criteria &= Q(status=params["status"])
        term = params["search"]
        if term:
            matching = Q(appointment_code__icontains=term) | Q(legacy_code__icontains=term)
            if is_doctor:
                matching |= Q(patient__patient_code__icontains=term) | Q(patient__name__icontains=term) | Q(patient__phone__icontains=term)
            else:
                qs = qs.alias(full_name=Concat("doctor__first_name", Value(" "), "doctor__last_name"))
                matching |= Q(full_name__icontains=term) | Q(doctor__doctor_code__icontains=term)
            criteria &= matching

        # Keep the doctor's totals independent of filters, using a single aggregate.
        extra = {}
        count = None
        if is_doctor:
            stats = qs.aggregate(
                total=Count("pk"), today=Count("pk", filter=today),
                completed=Count("pk", filter=Q(status="done")),
                cancelled=Count("pk", filter=Q(status="cancelled")),
                **({"matches": Count("pk", filter=criteria)} if criteria else {}),
            )
            count = stats.pop("matches", stats["total"])
            extra["stats"] = stats

        results = qs.filter(criteria)
        if period == "all":
            # Today's schedule and future visits first, then history newest first.
            agenda = Case(When(scheduled_at__gte=midnight, then=F("scheduled_at")))
            results = results.order_by(agenda.asc(nulls_last=True), "-scheduled_at", "-pk")
        elif period != "past":
            results = results.order_by("scheduled_at", "pk")
        return page_response(results, params, self.get_serializer, count=count, **extra)

    @action(detail=True, methods=["get"], url_path=r"attachments/(?P<attachment_id>[0-9]+)")
    def attachment(self, request, attachment_id, pk=None):
        appointment = self.get_object()
        report = get_object_or_404(AppointmentAttachment, appointment=appointment, pk=attachment_id)
        response = HttpResponse(bytes(report.content), content_type=report.content_type)
        response["Cache-Control"] = "private, no-store"
        response["Content-Disposition"] = "attachment"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    @transaction.atomic
    def perform_create(self, serializer):
        user = self.request.user
        uploads = self.request.FILES.getlist("attachments")
        if "attachments" in self.request.data and not uploads:
            raise ValidationError({"attachments": ["Choose files using the attachment picker."]})
        if uploads and user.role != "patient":
            raise PermissionDenied("Only the booking patient can attach files.")
        if getattr(user, "role", None) == "patient":
            reports = validate_reports(uploads)
            appointment = serializer.save(patient=user, status="scheduled")
            for report in reports:
                report.appointment = appointment
            if reports:
                AppointmentAttachment.objects.bulk_create(reports)
            appointment.report_metadata = reports
            notify_doctor(
                appointment.doctor_id, "appointment_booked",
                f"{display_name(user)} booked an appointment for {describe_time(appointment.scheduled_at)}.",
            )
            return
        if getattr(user, "role", None) == "doctor":
            patient_id = self.request.data.get("patient")
            if patient_id:
                appointment = serializer.save(doctor_id=user.doctor_id)
                if appointment.status == "approved":
                    notify(appointment.patient, "appointment_status",
                           f"{appointment.doctor} scheduled an approved appointment for {describe_time(appointment.scheduled_at)} IST.")
                return
        serializer.save()

    @transaction.atomic
    def perform_update(self, serializer):
        if self.request.FILES:
            raise ValidationError({"attachments": ["Attach files when booking an appointment."]})
        old_status = serializer.instance.status
        old_time = serializer.instance.scheduled_at
        appointment = serializer.save()
        if self.request.user.role == "patient":
            notify_doctor(
                appointment.doctor_id, "appointment_status",
                f"{display_name(self.request.user)} rescheduled their appointment to "
                f"{describe_time(appointment.scheduled_at)} IST. Awaiting your approval.",
            )
            return
        if not appointment.patient_id:
            return
        if appointment.scheduled_at != old_time and appointment.status == "approved":
            notify(
                appointment.patient, "appointment_status",
                f"Your appointment with {appointment.doctor} was rescheduled to "
                f"{describe_time(appointment.scheduled_at)} IST. The new time is approved.",
            )
        elif appointment.status != old_status:
            notify(
                appointment.patient, "appointment_status",
                f"Your appointment with {appointment.doctor} on {describe_time(appointment.scheduled_at)} "
                f"is now {status_label(appointment)}.",
            )

# =========================
# Case Sheet
# =========================

class CaseSheetViewSet(AuditLogMixin, viewsets.ModelViewSet):
    """
    Handles:
    - List case sheets for a patient
    - Create case sheet (1 per patient)
    - Retrieve full case sheet detail
    """

    serializer_class = CaseSheetSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.action in ("create", "update", "partial_update", "destroy"):
            return [IsAuthenticated(), IsDoctor()]
        return super().get_permissions()

    def get_queryset(self):
        user = self.request.user
        patient_id = self.kwargs.get("patient_id")
        qs = CaseSheet.objects.all().order_by("-visit_date")
        if getattr(user, "role", None) == "patient":
            qs = qs.filter(patient=user)
        if patient_id:
            qs = qs.filter(**patient_lookup(patient_id, "patient__"))
        if self.action == "retrieve":
            qs = qs.prefetch_related(
                Prefetch(
                    "complaints",
                    queryset=ChiefComplaint.objects.select_related("appointment__doctor").prefetch_related("prescriptions")
                ),
                Prefetch("followups", queryset=FollowUp.objects.order_by("created_at", "pk")),
            )
        return qs

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        patient_id = self.kwargs.get("patient_id")

        if not patient_id:
            return Response(
                {"error": "patient_id missing in URL"},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            patient = Patient.objects.select_for_update().get(role="patient", **patient_lookup(patient_id))
        except Patient.DoesNotExist:
            return Response(
                {"error": "Patient not found"},
                status=status.HTTP_404_NOT_FOUND
            )

        if CaseSheet.objects.filter(patient=patient).exists():
            logger.warning("Case sheet create rejected: already exists patient_id=%s", patient_id)
            return Response(
                {"error": "Case sheet already exists for this patient"},
                status=status.HTTP_400_BAD_REQUEST
            )
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(patient=patient)
        logger.info("Case sheet created patient_id=%s", patient_id)

        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def retrieve(self, request, *args, **kwargs):
        """
        Full case sheet detail:
        CaseSheet → Complaints → Prescriptions → FollowUps
        """
        case_sheet = self.get_object()
        logger.info("Case sheet viewed id=%s user_id=%s", case_sheet.id, getattr(request.user, "id", None))
        serializer = CaseSheetDetailSerializer(case_sheet)
        return Response(serializer.data)


# =========================
# Chief Complaint
# =========================

class ChiefComplaintViewSet(AuditLogMixin, viewsets.ModelViewSet):
    serializer_class = ChiefComplaintSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.action in ("create", "update", "partial_update", "destroy"):
            return [IsAuthenticated(), IsDoctor()]
        return super().get_permissions()

    def get_queryset(self):
        user = self.request.user
        patient_id = self.kwargs.get("patient_id")
        case_sheet_id = self.kwargs.get("case_sheet_id")

        qs = ChiefComplaint.objects.select_related("appointment__doctor").prefetch_related("prescriptions").order_by("visit_at")
        if getattr(user, "role", None) == "patient":
            qs = qs.filter(case_sheet__patient=user)
        if patient_id:
            qs = qs.filter(**patient_lookup(patient_id, "case_sheet__patient__"))
        if case_sheet_id:
            qs = qs.filter(case_sheet_id=case_sheet_id)
        return qs

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        patient_id = self.kwargs.get("patient_id")

        if not patient_id:
            return Response(
                {"error": "patient_id missing in URL"},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            patient = Patient.objects.select_for_update().get(role="patient", **patient_lookup(patient_id))
        except Patient.DoesNotExist:
            return Response(
                {"error": "Patient not found"},
                status=status.HTTP_404_NOT_FOUND
            )
        appointment_id = request.data.get("appointment_id")
        if not str(appointment_id).isdigit() or not request.user.doctor_id:
            raise ValidationError({"error": "Select an appointment for this patient."})
        visit = get_object_or_404(
            Appointment.objects.select_for_update(), pk=appointment_id, patient=patient,
            doctor_id=request.user.doctor_id,
        )
        if visit.status not in ("approved", "done"):
            raise ValidationError({"error": "Approve this appointment before recording the consultation."})
        if ChiefComplaint.objects.filter(appointment=visit).exists():
            raise ValidationError({"error": "This appointment already has a consultation. Open patient history to view it."})

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.get("note_mode", "typed") == "typed" and not serializer.validated_data.get("visit_summary"):
            raise ValidationError({"error": "Enter your clinical notes."})
        texts = (request.data.getlist("prescription_text") if hasattr(request.data, "getlist")
                 else request.data.get("prescription_text", []))
        if not isinstance(texts, list):
            raise ValidationError({"error": "Provide a list of prescriptions."})
        prescriptions = PrescriptionSerializer(data=[{"prescription_text": t} for t in texts], many=True)
        prescriptions.is_valid(raise_exception=True)

        # The patient row lock serializes first visits with manual case sheet creation.
        cs = CaseSheet.objects.filter(patient=patient).order_by("-visit_date").first()
        if not cs:
            cs = CaseSheet.objects.create(patient=patient)
        complaint = serializer.save(
            case_sheet=cs, appointment=visit, complaint=visit.reason or "Consultation",
        )
        prescriptions.save(chief_complaint=complaint)
        if str(request.data.get("complete")).lower() == "true" and visit.status != "done":
            visit.status = "done"
            visit.save(update_fields=["status"])
            notify(patient, "appointment_status",
                   f"Your appointment with {visit.doctor} on {describe_time(visit.scheduled_at)} is now completed.")
        logger.info("Consultation recorded appointment_id=%s doctor_id=%s", visit.pk, visit.doctor_id)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


# =========================
# Prescription
# =========================

class PrescriptionViewSet(AuditLogMixin, viewsets.ModelViewSet):
    serializer_class = PrescriptionSerializer
    permission_classes = [IsAuthenticated, IsDoctor]

    def get_queryset(self):
        return Prescription.objects.filter(
            chief_complaint_id=self.kwargs.get("complaint_id")
        )

    def perform_create(self, serializer):
        serializer.save(
            chief_complaint_id=self.kwargs.get("complaint_id")
        )


# =========================
# Follow-Up
# =========================

class FollowUpViewSet(AuditLogMixin, viewsets.ModelViewSet):
    serializer_class = FollowUpSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.action in ("create", "update", "partial_update", "destroy"):
            return [IsAuthenticated(), IsDoctor()]
        return super().get_permissions()

    def get_queryset(self):
        qs = FollowUp.objects.filter(case_sheet_id=self.kwargs.get("case_sheet_id"))
        if getattr(self.request.user, "role", None) == "patient":
            qs = qs.filter(case_sheet__patient=self.request.user)
        return qs.order_by("created_at")

    def perform_create(self, serializer):
        serializer.save(
            case_sheet_id=self.kwargs.get("case_sheet_id")
        )


# =========================
# Patient Timeline (Read-Only)
# =========================

def timeline_prefetch():
    """Loads case sheets (newest first), complaints and prescriptions in a fixed number of queries."""
    return Prefetch(
        "case_sheets",
        queryset=CaseSheet.objects.order_by("-visit_date").prefetch_related(
            Prefetch(
                "complaints",
                queryset=ChiefComplaint.objects.select_related("appointment__doctor").prefetch_related("prescriptions")
            )
        )
    )


class PatientTimelineViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Patient → CaseSheets → Complaints → Prescriptions
    Optimized for timeline UI
    """

    serializer_class = PatientTimelineSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        patient_id = self.kwargs.get("patient_id")
        user = self.request.user
        if getattr(user, "role", None) == "patient" and str(user.id) != str(patient_id):
            logger.warning("Timeline access denied patient_id=%s user_id=%s", patient_id, user.id)
            return Patient.objects.none()
        return Patient.objects.filter(
            role="patient",
            id=patient_id
        ).prefetch_related(timeline_prefetch())

    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        logger.info("Timeline viewed patient_id=%s user_id=%s", self.kwargs.get("patient_id"), request.user.id)
        return response


class AllPatientsTimelineViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Timeline API:
    Patient -> Case Sheets -> Chief Complaint summary
    """
    serializer_class = PatientTimelineSerializer
    permission_classes = [IsAuthenticated, IsDoctor]
    queryset = Patient.objects.filter(role="patient").prefetch_related(timeline_prefetch())

    def list(self, request, *args, **kwargs):
        logger.info("All patients timeline viewed user_id=%s", request.user.id)
        return super().list(request, *args, **kwargs)
    

# =========================
# Prescription History (Patient-Level)
# =========================

class PrescriptionHistoryViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = PrescriptionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        patient_id = self.kwargs.get("patient_id")
        user = self.request.user
        if getattr(user, "role", None) == "patient" and str(user.id) != str(patient_id):
            logger.warning("Prescription history access denied patient_id=%s user_id=%s", patient_id, user.id)
            return Prescription.objects.none()

        return Prescription.objects.filter(
            chief_complaint__case_sheet__patient_id=patient_id
        ).select_related(
            "chief_complaint"
        ).order_by(
            "-chief_complaint__visit_at"
        )
