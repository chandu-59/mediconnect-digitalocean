from rest_framework import serializers
from django.utils import timezone

from .booking import slot_starts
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
    patient_name = serializers.CharField(source="patient.name", read_only=True)
    patient_phone = serializers.CharField(source="patient.phone", read_only=True)
    doctor_name = serializers.CharField(source="doctor.__str__", read_only=True)

    class Meta:
        model = MediKit
        fields = [
            "id", "patient", "patient_name", "patient_phone", "doctor", "doctor_name", "requested_at",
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


class AvailabilitySerializer(serializers.ModelSerializer):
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
            "is_active",
        ]
        extra_kwargs = {
            "doctor": {"required": False},
        }

    def validate(self, attrs):
        attrs = super().validate(attrs)

        start_time = attrs.get("start_time") or getattr(self.instance, "start_time", None)
        end_time = attrs.get("end_time") or getattr(self.instance, "end_time", None)

        if start_time and end_time and start_time >= end_time:
            raise serializers.ValidationError(
                {"end_time": "End time must be later than start time."}
            )

        return attrs


class DayAvailabilityOverrideSerializer(serializers.ModelSerializer):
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
            "is_active",
        ]
        extra_kwargs = {
            "doctor": {"required": False},
        }

    def validate(self, attrs):
        attrs = super().validate(attrs)

        start_time = attrs.get("start_time") or getattr(self.instance, "start_time", None)
        end_time = attrs.get("end_time") or getattr(self.instance, "end_time", None)

        if start_time and end_time and start_time >= end_time:
            raise serializers.ValidationError(
                {"end_time": "End time must be later than start time."}
            )

        return attrs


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
            "patient",
            "patient_name",
            "doctor",
            "doctor_name",
            "doctor_phone",
            "scheduled_at",
            "reason",
            "status",
            "created_at",
        ]
        read_only_fields = [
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

            # Completing or cancelling an existing visit must still work after hours change.
            # Reopening a cancelled booking, however, needs a fresh slot check.
            if "scheduled_at" not in attrs and self.instance.status != "cancelled":
                return attrs

        doctor = attrs.get("doctor") or getattr(self.instance, "doctor", None)
        scheduled_at = attrs.get("scheduled_at") or getattr(self.instance, "scheduled_at", None)

        if not doctor or not scheduled_at:
            return attrs

        local_dt = timezone.localtime(scheduled_at)
        windows = list(doctor.day_availability_overrides.filter(date=local_dt.date()))
        if not windows:
            windows = doctor.availabilities.filter(weekday=local_dt.weekday())

        request = self.context.get("request")
        if not self.instance and request and request.user.role == "patient":
            is_available = doctor.is_active and scheduled_at in slot_starts(local_dt.date(), windows)
        else:
            # Doctors can still manage existing bookings and reschedule within working hours.
            slot_time = local_dt.time().replace(second=0, microsecond=0)
            is_available = any(
                window.is_active and window.start_time <= slot_time <= window.end_time
                for window in windows
            )

        if not is_available:
            raise serializers.ValidationError(
                {
                    "scheduled_at": (
                        "Doctor is unavailable at this time. "
                        "If there is a one-day override, only that day's slots are valid."
                    )
                }
            )

        if self.instance:
            self.check_conflict(doctor, scheduled_at)
        return attrs

    def create(self, validated_data):
        # perform_create is atomic. Serialize competing bookings before checking the start.
        doctor_id = validated_data.get("doctor_id") or validated_data["doctor"].pk
        doctor = Doctor.objects.select_for_update().get(pk=doctor_id)
        self.check_conflict(doctor, validated_data["scheduled_at"])
        return super().create(validated_data)

    def check_conflict(self, doctor, scheduled_at):
        overlapping = doctor.appointments.filter(scheduled_at=scheduled_at).exclude(status="cancelled")
        if self.instance:
            overlapping = overlapping.exclude(pk=self.instance.pk)
        if overlapping.exists():
            raise serializers.ValidationError(
                {
                    "scheduled_at": (
                        "This slot is already booked for the doctor. "
                        "Please choose another time."
                    )
                }
            )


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
            "note_mode",
            "scribble",
            "prescriptions",
        ]

        read_only_fields = ["visit_at", "case_sheet", "complaint"]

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

    class Meta:
        model = Patient
        fields = [
            "id",
            "name",
            "cases",
        ]
