import os
import uuid

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import IntegrityError, models, transaction
from django.utils import timezone
from django.utils.text import slugify

from patients.models import IdentifierSequence

# -------------------------
# Helper function to generate unique filenames for uploaded files
# -------------------------
def scribble_upload_path(instance, filename):
    patient_id = instance.patient.id
    return os.path.join(
        "scribbles",
        str(patient_id),
        f"scribble_{uuid.uuid4().hex[:8]}.png",
    )


def complaint_scribble_upload_path(instance, filename):
    patient_id = instance.case_sheet.patient.id
    return os.path.join(
        "scribbles",
        str(patient_id),
        f"complaint_scribble_{uuid.uuid4().hex[:8]}.png",
    )


# -------------------------
# Doctor
# -------------------------
class Doctor(models.Model):
    doctor_code = models.CharField(max_length=32, unique=True, editable=False, null=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    phone = models.CharField(max_length=30)  # E.164 recommended
    speciality = models.CharField(max_length=120, blank=True)
    email = models.EmailField(blank=True)
    bio = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)

    def save(self, *args, **kwargs):
        if self.doctor_code:
            return super().save(*args, **kwargs)
        with transaction.atomic():
            self.doctor_code = f"MHD_{IdentifierSequence.next_number('MHD'):02d}"
            return super().save(*args, **kwargs)

    def whatsapp_link(self, text=""):
        digits = "".join(c for c in self.phone if c.isdigit())
        if not digits:
            return None

        base = f"https://wa.me/{digits}"
        if text:
            import urllib.parse
            return f"{base}?text={urllib.parse.quote(text)}"
        return base

    def __str__(self):
        return f"Dr. {self.first_name} {self.last_name}"


# -------------------------
# Doctor Availability
# -------------------------
def duration_field():
    return models.PositiveSmallIntegerField(
        default=15, validators=[MinValueValidator(1), MaxValueValidator(1439)]
    )


class Availability(models.Model):
    WEEKDAYS = [
        (0, "Mon"), (1, "Tue"), (2, "Wed"),
        (3, "Thu"), (4, "Fri"), (5, "Sat"), (6, "Sun")
    ]

    doctor = models.ForeignKey(
        Doctor,
        on_delete=models.CASCADE,
        related_name="availabilities"
    )
    weekday = models.IntegerField(choices=WEEKDAYS)
    start_time = models.TimeField()
    end_time = models.TimeField()
    slot_minutes = duration_field()
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["doctor", "weekday", "start_time"]

    def __str__(self):
        return f"{self.get_weekday_display()} {self.start_time}-{self.end_time} ({self.doctor})"


# -------------------------
# One-Day Availability Override
# -------------------------
class DayAvailabilityOverride(models.Model):
    doctor = models.ForeignKey(
        Doctor,
        on_delete=models.CASCADE,
        related_name="day_availability_overrides"
    )
    date = models.DateField()
    start_time = models.TimeField()
    end_time = models.TimeField()
    slot_minutes = duration_field()
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["doctor", "date", "start_time"]
        indexes = [
            models.Index(fields=["doctor", "date"]),
        ]

    def __str__(self):
        return f"{self.date} {self.start_time}-{self.end_time} ({self.doctor})"


# -------------------------
# Appointment
# -------------------------
class Appointment(models.Model):
    STATUS_CHOICES = [
        ("scheduled", "Scheduled"),
        ("approved", "Approved"),
        ("rescheduled", "Rescheduled"),
        ("cancelled", "Cancelled"),
        ("done", "Done"),
    ]

    legacy_code = models.CharField(max_length=32, unique=True, editable=False, null=True)
    appointment_code = models.CharField(
        max_length=64,
        unique=True,
        editable=False
    )

    patient = models.ForeignKey(
        "patients.User",
        on_delete=models.CASCADE,
        related_name="appointments",
        null=True,
        blank=True
    )

    doctor = models.ForeignKey(
        Doctor,
        on_delete=models.CASCADE,
        related_name="appointments"
    )

    scheduled_at = models.DateTimeField()
    # Preserve the booked length even if the doctor's hours later change.
    duration_minutes = duration_field()
    reason = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="scheduled"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        if self.appointment_code:
            return super().save(*args, **kwargs)

        with transaction.atomic():
            # The visit date and patient suffix are fixed at booking, even after rescheduling.
            date_part = timezone.localdate(self.scheduled_at).strftime("%y%m%d")
            patient_code = self.patient.patient_code if self.patient_id else None
            suffix = patient_code[6:] if patient_code else "0000"
            base = f"MHA_{date_part}{suffix}"
            # Wider patient serials can also match a repeat-booking suffix.
            while True:
                number = IdentifierSequence.next_number(base)
                self.appointment_code = base if number == 1 else f"{base}{number:02d}"
                try:
                    with transaction.atomic():
                        return super().save(*args, **kwargs)
                except IntegrityError:
                    if not Appointment.objects.filter(appointment_code=self.appointment_code).exists():
                        raise

    def __str__(self):
        return f"Appt → {self.doctor} @ {self.scheduled_at}"

    class Meta:
        indexes = [
            models.Index(fields=["scheduled_at"]),
            models.Index(fields=["doctor", "scheduled_at"]),
        ]


class MediKit(models.Model):
    patient = models.ForeignKey(
        "patients.User", on_delete=models.CASCADE, related_name="medi_kits"
    )
    doctor = models.ForeignKey(
        Doctor, on_delete=models.PROTECT, related_name="medi_kits"
    )
    requested_at = models.DateTimeField(null=True, blank=True)
    pending = models.BooleanField(default=True)
    fulfilled_at = models.DateTimeField(null=True, blank=True)
    medication_details = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["patient", "doctor"], name="unique_medi_kit_per_patient_doctor"
            ),
        ]


class Notification(models.Model):
    KIND_CHOICES = [
        ("appointment_booked", "Appointment booked"),
        ("appointment_status", "Appointment status changed"),
        ("medikit_requested", "Medi-Kit requested"),
        ("medikit_provided", "Medi-Kit provided"),
    ]

    recipient = models.ForeignKey(
        "patients.User", on_delete=models.CASCADE, related_name="notifications"
    )
    kind = models.CharField(max_length=30, choices=KIND_CHOICES)
    message = models.CharField(max_length=500)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["recipient", "is_read"]),
        ]

    def __str__(self):
        return f"{self.kind} → {self.recipient_id}: {self.message}"


class DeviceToken(models.Model):
    """An Android installation ID or an ios: prefixed FCM registration token."""

    user = models.ForeignKey(
        "patients.User", on_delete=models.CASCADE, related_name="device_tokens"
    )
    token = models.CharField(max_length=512, unique=True)
    updated_at = models.DateTimeField(auto_now=True)


# -------------------------
# Case Sheet
# -------------------------
class CaseSheet(models.Model):
    patient = models.ForeignKey(
        "patients.User",
        on_delete=models.CASCADE,
        related_name="case_sheets"
    )

    visit_date = models.DateTimeField(auto_now_add=True)
    is_followup = models.BooleanField(default=False)

    clinical_notes = models.TextField(blank=True)

    note_mode = models.CharField(
        max_length=10,
        choices=[("typed", "Free-style typing"), ("scribble", "Scribble")],
        default="typed",
    )

    scribble = models.FileField(
        upload_to=scribble_upload_path,
        blank=True,
        null=True,
        help_text="PNG image of handwritten/scribbled clinical notes",
    )

    structured_data = models.JSONField(
        blank=True,
        null=True,
        help_text="Optional structured clinical data (diagnosis, symptoms, etc.)"
    )

    case_status = models.CharField(
        max_length=20,
        choices=[("active", "Active"), ("closed", "Closed")],
        default="active"
    )

    def __str__(self):
        return f"CaseSheet #{self.id} – {self.patient}"


# -------------------------
# Chief Complaint
# -------------------------
class ChiefComplaint(models.Model):
    # Older notes were stored only against the case sheet.
    appointment = models.OneToOneField(
        Appointment, related_name="consultation", on_delete=models.SET_NULL,
        null=True, blank=True,
    )
    is_followup = models.BooleanField(default=False)
    case_sheet = models.ForeignKey(
        CaseSheet,
        on_delete=models.CASCADE,
        related_name="complaints"
    )

    complaint = models.TextField()
    visit_summary = models.TextField(blank=True)
    visit_at = models.DateTimeField(auto_now_add=True)
    note_mode = models.CharField(
        max_length=10,
        choices=[("typed", "Free-style typing"), ("scribble", "Scribble")],
        default="typed",
    )
    scribble = models.FileField(
        upload_to=complaint_scribble_upload_path,
        blank=True,
        null=True,
    )


    def __str__(self):
        return f"Complaint #{self.id} – CaseSheet {self.case_sheet_id}"


# -------------------------
# Prescription
# -------------------------
class Prescription(models.Model):
    chief_complaint = models.ForeignKey(
        ChiefComplaint,
        on_delete=models.CASCADE,
        related_name="prescriptions",
        null=True,
        blank=True
    )

    prescription_text = models.TextField(blank=True)

    def __str__(self):
        return self.prescription_text or f"Prescription #{self.pk}"


# -------------------------
# Follow-Up
# -------------------------
class FollowUp(models.Model):
    case_sheet = models.ForeignKey(
        CaseSheet,
        on_delete=models.CASCADE,
        related_name="followups"
    )

    created_at = models.DateTimeField(auto_now_add=True)
    date = models.DateField(auto_now_add=False, null = False)
    patient_response = models.TextField()
    doctor_observation = models.TextField(blank=True)
    next_plan = models.TextField(blank=True)

    prescription = models.ForeignKey(
        Prescription,
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )

    def __str__(self):
        return f"FollowUp #{self.id} – CaseSheet {self.case_sheet_id}"


class AppointmentAttachment(models.Model):
    """Small private reports. Bytes are fetched only on an authorized detail request."""
    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="attachments")
    name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=32)
    size = models.PositiveIntegerField()
    content = models.BinaryField()
