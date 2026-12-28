from django.db import models, transaction
from django.utils import timezone
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin


class IdentifierSequence(models.Model):
    """Allocate serials under a database lock in the record's save transaction."""
    prefix = models.CharField(max_length=64, primary_key=True)
    last_number = models.PositiveBigIntegerField(default=0)

    @classmethod
    def next_number(cls, prefix):
        sequence, _ = cls.objects.select_for_update().get_or_create(prefix=prefix)
        sequence.last_number += 1
        sequence.save(update_fields=["last_number"])
        return sequence.last_number


class UserManager(BaseUserManager):
    def create_user(self, phone, password=None, **extra_fields):
        if not phone:
            raise ValueError("Phone number is required")
        user = self.model(phone=phone, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, phone, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        return self.create_user(phone, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    ROLE_CHOICES = (
        ("patient", "Patient"),
        ("doctor", "Doctor"),
        ("admin", "Admin"),
    )

    patient_code = models.CharField(max_length=32, unique=True, editable=False, null=True)
    phone = models.CharField(max_length=15, unique=True)
    name = models.CharField(max_length=100, blank=True)
    date_of_birth = models.DateField(null=True, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(max_length=500, blank=True, null=True)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default="patient")
    # nullable doctor id from core models Doctor table
    doctor = models.ForeignKey("core.Doctor", on_delete=models.SET_NULL, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)

    USERNAME_FIELD = "phone"
    REQUIRED_FIELDS = []


    objects = UserManager()

    def save(self, *args, **kwargs):
        if self.role != "patient" or self.patient_code:
            return super().save(*args, **kwargs)
        with transaction.atomic():
            prefix = timezone.localdate().strftime("MHP_%y%m")
            self.patient_code = f"{prefix}{IdentifierSequence.next_number(prefix):02d}"
            return super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.phone})"


# ✅ Extra patient details go here
class PatientProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="patient_profile")
    insurance_number = models.CharField(max_length=100, blank=True, null=True)
    emergency_contact = models.CharField(max_length=15, blank=True, null=True)

    def __str__(self):
        return f"Patient Profile for {self.user.phone}"


# ✅ Extra doctor details go here
class DoctorProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="doctor_profile")
    specialization = models.CharField(max_length=100, blank=True, null=True)
    license_number = models.CharField(max_length=100, blank=True, null=True)

    def __str__(self):
        return f"Dr. {self.user.name} - {self.specialization}"
