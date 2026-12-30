from datetime import timedelta

from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from django.utils import timezone

from .booking import busy_intervals, fits_window, slot_lengths
from .pagination import SearchQuerySerializer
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
)

from patients.models import User as Patient


MAX_SCRIBBLE_SIZE = 5 * 1024 * 1024


class MediKitSerializer(serializers.ModelSerializer):
    doctor_code = serializers.CharField(source="doctor.doctor_code", read_only=True)
    patient_code = serializers.CharField(source="patient.patient_code", read_only=True)
    patient_name = serializers.CharField(source="patient.name", read_only=True)
    patient_phone = serializers.CharField(source="patient.phone", read_only=True)
    doctor_name = serializers.CharField(source="doctor.__str__", read_only=True)

    class Meta:
        model = MediKit
        fields = [
            "id", "patient", "patient_code", "patient_name", "patient_phone", "doctor", "doctor_code", "doctor_name", "requested_at",
            "pending", "fulfilled_at", "medication_details",
        ]
        read_only_fields = fields


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ["id", "kind", "message", "is_read", "created_at"]
        read_only_fields = fields


class DeviceTokenSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=512)


class MediKitRequestSerializer(serializers.Serializer):
    doctor_id = serializers.IntegerField(min_value=1)


class MediKitFulfillmentSerializer(serializers.Serializer):
    medication_details = serializers.CharField(max_length=10000, trim_whitespace=True)


class MediKitProvisionSerializer(MediKitFulfillmentSerializer):
    patient_id = serializers.IntegerField(min_value=1)


# =========================
# Availability
# =========================
class AvailableSlotsQuerySerializer(serializers.Serializer):
    start = serializers.DateField(required=False)


class WindowSerializer(serializers.ModelSerializer):
    slot_minutes = serializers.IntegerField(min_value=1, max_value=1439, required=False)

    def validate(self, attrs):
        start = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        minutes = attrs.get("slot_minutes", getattr(self.instance, "slot_minutes", 15))
        if start and end:
            if start >= end:
                raise serializers.ValidationError({"end_time": "End time must be later than start time."})
            if attrs.get("is_active", getattr(self.instance, "is_active", True)) and not fits_window(start, end, minutes):
                raise serializers.ValidationError({"slot_minutes": "A full slot must fit within the available hours."})
        return attrs


class AvailabilitySerializer(WindowSerializer):
    doctor_name = serializers.CharField(
        source="doctor.__str__",
        read_only=True
    )

    class Meta:
        model = Availability
        fields = [
            "id",
            "doctor",
            "doctor_name",
            "weekday",
            "start_time",
            "end_time",
            "slot_minutes",
            "is_active",
        ]
        extra_kwargs = {
            "doctor": {"required": False},
        }


class DayAvailabilityOverrideSerializer(WindowSerializer):
    doctor_name = serializers.CharField(
        source="doctor.__str__",
        read_only=True
    )

    class Meta:
        model = DayAvailabilityOverride
        fields = [
            "id",
            "doctor",
            "doctor_name",
            "date",
            "start_time",
            "end_time",
            "slot_minutes",
            "is_active",
        ]
        extra_kwargs = {
            "doctor": {"required": False},
        }


# =========================
# Doctor
# =========================
class DoctorSerializer(serializers.ModelSerializer):
    availabilities = AvailabilitySerializer(
        many=True,
        read_only=True
    )
    day_availability_overrides = DayAvailabilityOverrideSerializer(
        many=True,
        read_only=True
    )
    whatsapp = serializers.SerializerMethodField()

    class Meta:
        model = Doctor
        fields = [
            "id",
            "doctor_code",
            "first_name",
            "last_name",
            "phone",
            "email",
            "speciality",
            "bio",
            "is_active",
            "availabilities",
            "day_availability_overrides",
            "whatsapp",
        ]

    def get_whatsapp(self, obj):
        return obj.whatsapp_link()


# =========================
# Appointment
# =========================
class AppointmentSearchSerializer(SearchQuerySerializer):
    period = serializers.ChoiceField(choices=["all", "today", "upcoming", "past"], default="all")
    status = serializers.ChoiceField(choices=Appointment.STATUS_CHOICES, allow_blank=True, default="")


class AppointmentAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = AppointmentAttachment
        fields = ["id", "name", "content_type", "size"]


class AppointmentSerializer(serializers.ModelSerializer):
    consultation_id = serializers.IntegerField(source="consultation.pk", read_only=True, default=None)
    patient_code = serializers.CharField(source="patient.patient_code", read_only=True, default=None)
    doctor_code = serializers.CharField(source="doctor.doctor_code", read_only=True)
    attachments = serializers.SerializerMethodField()

    def get_attachments(self, appointment):
        # Writes have no prefetch cache. Never read file bytes to render metadata.
        reports = getattr(appointment, "report_metadata", None)
        if reports is None:
            reports = appointment.attachments.defer("content").order_by("id")
        elif not reports:
            return []
        return AppointmentAttachmentSerializer(reports, many=True).data

    doctor_phone = serializers.CharField(source="doctor.phone", read_only=True)
    patient_name = serializers.CharField(
        source="patient.__str__",
        read_only=True
    )
    doctor_name = serializers.CharField(
        source="doctor.__str__",
        read_only=True
    )

    class Meta:
        model = Appointment
        fields = [
            "id",
            "appointment_code",
            "attachments",
            "consultation_id",
            "patient_code",
            "doctor_code",
            "patient",
            "patient_name",
            "doctor",
            "doctor_name",
            "doctor_phone",
            "scheduled_at",
            "duration_minutes",
            "reason",
            "status",
            "created_at",
        ]
        read_only_fields = [
            "duration_minutes",
            "appointment_code",
            "created_at",
        ]

    def validate_scheduled_at(self, value):
        if value < timezone.now():
            raise serializers.ValidationError(
                "You cannot schedule an appointment in the past."
            )
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)

        if self.instance:
            for field in ("doctor", "patient"):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: "Appointment participants cannot change."})

        return attrs

    def check_slot(self, doctor, scheduled_at, visit=None):
        local = timezone.localtime(scheduled_at)
        windows = list(doctor.day_availability_overrides.filter(date=local.date()))
        if not windows:
            windows = list(doctor.availabilities.filter(weekday=local.weekday()))

        request = self.context.get("request")
        if not visit and request and request.user.role == "patient":
            minutes = slot_lengths(local.date(), windows).get(local) if doctor.is_active else None
        else:
            # A doctor can start between grid times. Keep the visit's original duration.
            minutes = max((
                visit.duration_minutes if visit else window.slot_minutes
                for window in windows
                if window.is_active and window.start_time <= local.time()
                and fits_window(local.time(), window.end_time, visit.duration_minutes if visit else window.slot_minutes)
            ), default=None)

        if not minutes:
            raise serializers.ValidationError({
                "scheduled_at": "The full appointment must fit within the doctor's available hours."
            })

        end = scheduled_at + timedelta(minutes=minutes)
        if any(busy_intervals(doctor, scheduled_at, end, visit.pk if visit else None)):
            raise serializers.ValidationError({
                "scheduled_at": "This slot is already booked for the doctor. Please choose another time."
            })
        return minutes

    def create(self, validated_data):
        # perform_create holds the transaction through the conflict check and insert.
        doctor_id = validated_data.get("doctor_id") or validated_data["doctor"].pk
        doctor = Doctor.objects.select_for_update().get(pk=doctor_id)
        validated_data["duration_minutes"] = self.check_slot(doctor, validated_data["scheduled_at"])
        return super().create(validated_data)

    @transaction.atomic
    def update(self, instance, validated_data):
        doctor = Doctor.objects.select_for_update().get(pk=instance.doctor_id)
        instance = Appointment.objects.select_for_update().get(pk=instance.pk)
        request = self.context.get("request")
        if request and request.user.role == "patient":
            # Recheck under the lock in case the doctor just approved or cancelled it.
            if instance.patient_id != request.user.pk or instance.status not in ("scheduled", "rescheduled"):
                raise PermissionDenied("Only appointments awaiting approval can be rescheduled.")
            start = validated_data["scheduled_at"]
            if start <= timezone.now() or start == instance.scheduled_at:
                raise serializers.ValidationError({"scheduled_at": "Choose a different future time."})
            # A patient chooses a new published slot, including its configured duration.
            minutes = self.check_slot(doctor, start)
            return super().update(instance, {
                "scheduled_at": start, "duration_minutes": minutes, "status": "rescheduled",
            })
        if (instance.status == "done" and hasattr(instance, "consultation")
                and ("scheduled_at" in validated_data or validated_data.get("status", "done") != "done")):
            raise serializers.ValidationError({"detail": "This visit is already completed. Schedule a follow-up instead."})
        reopening = instance.status == "cancelled" and validated_data.get("status", "cancelled") != "cancelled"
        if "scheduled_at" in validated_data or reopening:
            self.check_slot(doctor, validated_data.get("scheduled_at", instance.scheduled_at), instance)
        # Doctor changes approve the new time, including older clients sending "rescheduled".
        active = ("scheduled", "approved", "rescheduled")
        if (validated_data.get("scheduled_at", instance.scheduled_at) != instance.scheduled_at
                and instance.status in active and validated_data.get("status", instance.status) in active):
            validated_data["status"] = "approved"
        return super().update(instance, validated_data)


# =========================
# Prescription
# =========================
class PrescriptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Prescription
        fields = ["id", "chief_complaint", "prescription_text"]
        read_only_fields = ["chief_complaint"]


# =========================
# Chief Complaint
# =========================
class ChiefComplaintSerializer(serializers.ModelSerializer):
    doctor_name = serializers.CharField(source="appointment.doctor", read_only=True, default=None)
    scheduled_at = serializers.DateTimeField(source="appointment.scheduled_at", read_only=True, default=None)
    prescriptions = PrescriptionSerializer(
        many=True,
        read_only=True
    )

    class Meta:
        model = ChiefComplaint
        fields = [
            "id",
            "case_sheet",
            "complaint",
            "visit_summary",
            "visit_at",
            "appointment_id",
            "doctor_name",
            "scheduled_at",
            "is_followup",
            "note_mode",
            "scribble",
            "prescriptions",
        ]

        read_only_fields = ["visit_at", "case_sheet", "complaint", "appointment_id"]

    def validate_scribble(self, file):
        if file.size > MAX_SCRIBBLE_SIZE:
            raise serializers.ValidationError("Scribbles must be 5 MB or smaller.")
        if getattr(file, "content_type", None) != "image/png":
            raise serializers.ValidationError("Scribble must be a PNG image.")
        return file

    def validate(self, attrs):
        mode = attrs.get("note_mode", getattr(self.instance, "note_mode", "typed"))
        scribble = attrs.get("scribble", getattr(self.instance, "scribble", None))

        if mode == "scribble" and not scribble:
            raise serializers.ValidationError({"scribble": "A scribble image is required in scribble mode."})
        return attrs



# =========================
# Case Sheet (Basic)
# =========================
class CaseSheetSerializer(serializers.ModelSerializer):
    class Meta:
        model = CaseSheet
        fields = "__all__"
        read_only_fields = ["visit_date", "patient"]

    def validate_scribble(self, file):
        if file and getattr(file, "content_type", None) != "image/png":
            raise serializers.ValidationError("Scribble must be a PNG image.")
        return file

    def validate(self, attrs):
        mode = attrs.get("note_mode", getattr(self.instance, "note_mode", "typed"))
        notes = attrs.get("clinical_notes", getattr(self.instance, "clinical_notes", ""))
        scribble = attrs.get("scribble", getattr(self.instance, "scribble", None))

        if mode == "scribble" and not scribble:
            raise serializers.ValidationError({"scribble": "A scribble image is required in scribble mode."})
        if mode == "typed" and not (notes or "").strip():
            raise serializers.ValidationError({"clinical_notes": "Clinical notes are required in free-style mode."})
        return attrs


# =========================
# Follow Up
# =========================
class FollowUpSerializer(serializers.ModelSerializer):
    class Meta:
        model = FollowUp
        fields = "__all__"
        read_only_fields = ["created_at", "case_sheet"]


# =========================
# Case Sheet (Detail View)
# =========================
class CaseSheetDetailSerializer(serializers.ModelSerializer):
    complaints = ChiefComplaintSerializer(
        many=True,
        read_only=True
    )
    followups = FollowUpSerializer(
        many=True,
        read_only=True
    )

    class Meta:
        model = CaseSheet
        fields = "__all__"


# =========================
# Case Timeline (UI Optimized)
# =========================
class PatientVisitSerializer(ChiefComplaintSerializer):
    """Limit the patient history response to visit details and prescriptions."""
    class Meta(ChiefComplaintSerializer.Meta):
        fields = ["id", "complaint", "doctor_name", "scheduled_at", "visit_at", "is_followup", "prescriptions"]
        read_only_fields = fields


class PatientVisitListSerializer(serializers.ModelSerializer):
    complaints = PatientVisitSerializer(many=True, read_only=True)

    class Meta:
        model = CaseSheet
        fields = ["id", "visit_date", "complaints"]


class CaseSheetTimelineSerializer(serializers.ModelSerializer):
    complaints = ChiefComplaintSerializer(
        many=True,
        read_only=True
    )

    class Meta:
        model = CaseSheet
        fields = [
            "id",
            "visit_date",
            "clinical_notes",
            "complaints",
        ]


# =========================
# Patient Timeline (Top Level)
# =========================
class PatientTimelineSerializer(serializers.ModelSerializer):
    cases = CaseSheetTimelineSerializer(source="case_sheets", many=True, read_only=True)

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get("request")
        if request and request.user.role == "patient":
            fields["cases"] = PatientVisitListSerializer(source="case_sheets", many=True, read_only=True)
        return fields

    class Meta:
        model = Patient
        fields = [
            "id",
            "name",
            "patient_code",
            "cases",
        ]
