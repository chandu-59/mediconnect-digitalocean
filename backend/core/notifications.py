from django.utils import timezone

from patients.models import User as Patient

from .models import Notification
from .push import push_notification


def display_name(user):
    return user.name or user.phone


def describe_time(value):
    return timezone.localtime(value).strftime("%d %b %Y, %H:%M")


def notify(recipient, kind, message):
    if recipient is None:
        return
    notification = Notification.objects.create(recipient=recipient, kind=kind, message=message[:500])
    push_notification(notification)


def notify_doctor(doctor_id, kind, message):
    doctor_users = Patient.objects.filter(role="doctor", doctor_id=doctor_id, is_active=True)
    for user in doctor_users:
        notify(user, kind, message)
