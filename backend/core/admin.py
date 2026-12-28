from django.contrib import admin
from .models import *
from patients.models import User
@admin.register(Doctor)
class DoctorAdmin(admin.ModelAdmin):
    list_display = ("doctor_code", "first_name", "last_name", "speciality", "phone", "is_active")
    search_fields = ("doctor_code", "first_name", "last_name", "speciality")



@admin.register(Availability)
class AvailabilityAdmin(admin.ModelAdmin):
    list_display = ("doctor", "weekday", "start_time", "end_time", "is_active")
    list_filter = ("weekday", "is_active")

@admin.register(DayAvailabilityOverride)
class DayAvailabilityOverrideAdmin(admin.ModelAdmin):
    list_display = ("doctor", "date", "start_time", "end_time", "is_active")
    list_filter = ("date", "is_active")

@admin.register(Appointment)
class AppointmentAdmin(admin.ModelAdmin):
    list_display = ("appointment_code", "doctor", "scheduled_at", "status")
    search_fields = ("appointment_code", "legacy_code", "patient__patient_code")
    list_filter = ("status",)

@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ("patient_code", "name", "email", "phone", "role", "is_active")
    search_fields = ("patient_code", "name", "email")
    list_filter = ("role", "is_active")

@admin.register(MediKit)
class MediKitAdmin(admin.ModelAdmin):
    list_display = ("patient", "doctor", "pending", "fulfilled_at")
    list_filter = ("pending", "fulfilled_at")

@admin.register(AppointmentAttachment)
class AppointmentAttachmentAdmin(admin.ModelAdmin):
    list_display = ("appointment", "name" )
    list_filter = ("name",)
