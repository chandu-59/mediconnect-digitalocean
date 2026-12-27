import tempfile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.conf import settings
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken
from django.utils import timezone
from datetime import datetime, time, timedelta
from pathlib import Path
from unittest.mock import Mock, patch

from patients.models import User
from .models import (
    Appointment, Availability, CaseSheet, ChiefComplaint, DayAvailabilityOverride,
    DeviceToken, Doctor, MediKit,
)
from .notifications import notify
from .push import send_to_user
from .serializers import (
    ChiefComplaintSerializer,
    CaseSheetSerializer,
    MAX_SCRIBBLE_SIZE,
)


class PublicRouteTests(SimpleTestCase):
    def test_api_root_is_public(self):
        response = self.client.get('/api/')

        self.assertEqual(response.status_code, 200)
        self.assertIn('doctors', response.json())

    def test_root_serves_frontend_shell(self):
        with tempfile.TemporaryDirectory() as frontend_dir:
            Path(frontend_dir, 'index.html').write_text(
                '<html><div id="root"></div></html>',
                encoding='utf-8',
            )
            templates = list(settings.TEMPLATES)
            templates[0] = {
                **templates[0],
                'DIRS': [frontend_dir],
            }

            with override_settings(TEMPLATES=templates):
                for path in ('/', '/doctor-login', '/doctors', '/dashboard', '/patients/1/complaint', '/my-medi-kit'):
                    with self.subTest(path=path):
                        response = self.client.get(path)
                        self.assertEqual(response.status_code, 200)
                        self.assertContains(response, '<div id="root"></div>')
                        self.assertIn('no-store', response['Cache-Control'])

    def test_health_check_is_public_and_returns_ok(self):
        response = self.client.get('/health/')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b'ok')

    def test_health_check_only_accepts_get(self):
        response = self.client.post('/health/')

        self.assertEqual(response.status_code, 405)

    def test_health_check_accepts_alb_private_ip_host(self):
        response = self.client.get('/health/', HTTP_HOST='10.0.1.216')

        self.assertEqual(response.status_code, 200)

    def test_private_ip_host_is_still_rejected_for_other_routes(self):
        response = self.client.get('/doctors/', HTTP_HOST='10.0.1.216')

        self.assertEqual(response.status_code, 400)


class SessionTests(TestCase):
    credentials = {"phone": "7000000001", "password": "session-test"}
    webview = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36"

    def setUp(self):
        User.objects.create_user(**self.credentials)
        self.client = APIClient()

    def login(self, agent):
        response = self.client.post(
            "/patients/login/", self.credentials, format="json", HTTP_USER_AGENT=agent
        )
        self.assertEqual(response.status_code, 200)
        return response.data

    def refresh(self, token):
        return self.client.post("/api/token/refresh/", {"refresh": token}, format="json")

    def test_android_rotation_preserves_deadline_and_caps_last_access(self):
        # Sign in 30 days ago, with two minutes remaining today.
        start = timezone.now() - timedelta(days=30) + timedelta(minutes=2)
        with patch("rest_framework_simplejwt.tokens.aware_utcnow", return_value=start):
            login = self.login(self.webview)
        original = RefreshToken(login["refresh"])
        self.assertEqual(original["exp"] - original["iat"], 30 * 86400)
        rotated = self.refresh(login["refresh"])
        self.assertEqual(rotated.status_code, 200)
        self.assertNotEqual(rotated.data["refresh"], login["refresh"])
        self.assertEqual(self.refresh(login["refresh"]).status_code, 401)
        self.assertEqual(RefreshToken(rotated.data["refresh"])["exp"], original["exp"])
        self.assertEqual(AccessToken(rotated.data["access"])["exp"], original["exp"])

        deadline = start + timedelta(days=30)
        with patch("rest_framework_simplejwt.tokens.aware_utcnow", return_value=deadline):
            self.assertEqual(self.refresh(rotated.data["refresh"]).status_code, 401)
            response = self.client.get(
                "/notifications/", HTTP_AUTHORIZATION="Bearer " + rotated.data["access"]
            )
            self.assertEqual(response.status_code, 401)

    def test_logout_revokes_refresh_token(self):
        login = self.login(self.webview)
        access = AccessToken(login["access"])
        self.assertEqual(access["exp"] - access["iat"], 15 * 60)
        response = self.client.post(
            "/api/token/blacklist/", {"refresh": login["refresh"]}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.refresh(login["refresh"]).status_code, 401)

    def test_android_browser_keeps_rolling_web_session(self):
        yesterday = timezone.now() - timedelta(days=1)
        with patch("rest_framework_simplejwt.tokens.aware_utcnow", return_value=yesterday):
            login = self.login("Mozilla/5.0 (Linux; Android 14) Chrome/130")
        original = RefreshToken(login["refresh"])
        self.assertEqual(original["exp"] - original["iat"], 7 * 86400)
        rotated = self.refresh(login["refresh"])
        self.assertGreater(RefreshToken(rotated.data["refresh"])["exp"], original["exp"])


class SmokeTest(TestCase):
    def test_doctors_list(self):
        Doctor.objects.create(first_name='A', last_name='Doc', phone='9999999999')
        client = APIClient()
        resp = client.get('/doctors/')
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(len(resp.json()) >= 1)


class BookingSlotTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.doctor = Doctor.objects.create(first_name="A", last_name="Doctor", phone="1")
        self.patient = User.objects.create_user(phone="101", role="patient")
        self.other = User.objects.create_user(phone="102", role="patient")
        self.client.force_authenticate(self.patient)
        self.url = f"/doctors/{self.doctor.pk}/available-slots/"
        # Monday morning in the clinic's time zone.
        self.now = timezone.make_aware(datetime(2036, 3, 3, 9, 7))
        self.today = self.now.date()
        clock = patch("django.utils.timezone.now", return_value=self.now)
        clock.start()
        self.addCleanup(clock.stop)

    def test_only_future_free_starts_and_no_patient_information(self):
        for start in (time(9), time(9, 15)):
            Availability.objects.create(
                doctor=self.doctor, weekday=0, start_time=start, end_time=time(10)
            )
        Availability.objects.create(
            doctor=self.doctor, weekday=0, start_time=time(17), end_time=time(18), is_active=False
        )
        for minute, status in [(15, "approved"), (30, "cancelled")]:
            Appointment.objects.create(
                doctor=self.doctor, patient=self.other, scheduled_at=self.now.replace(minute=minute),
                status=status, reason="Private",
            )
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(response.json()["days"][0], {
            "date": "2036-03-03",
            "slots": ["2036-03-03T09:30:00+05:30", "2036-03-03T09:45:00+05:30"],
        })

    def test_closed_overridden_and_fully_booked_days_are_skipped_when_paging(self):
        Availability.objects.create(
            doctor=self.doctor, weekday=0, start_time=time(10), end_time=time(10, 15)
        )
        for weeks in (0, 1):
            DayAvailabilityOverride.objects.create(
                doctor=self.doctor, date=self.today + timedelta(weeks=weeks),
                start_time=time(14, 5), end_time=time(14, 35), is_active=weeks == 1,
            )
        Appointment.objects.create(
            doctor=self.doctor, patient=self.other,
            scheduled_at=self.now.replace(hour=10, minute=0) + timedelta(weeks=2),
        )
        page = self.client.get(self.url).json()
        self.assertEqual([day["date"] for day in page["days"]],
                         ["2036-03-10", "2036-03-24", "2036-03-31"])
        self.assertEqual(page["days"][0]["slots"],
                         ["2036-03-10T14:05:00+05:30", "2036-03-10T14:20:00+05:30"])
        self.assertEqual(page["next"], "2036-04-07")
        following = self.client.get(self.url, {"start": page["next"]}).json()
        self.assertEqual(following["days"][0]["date"], page["next"])

    def test_one_off_opening_and_booking_conflict(self):
        self.assertEqual(self.client.get(self.url).json()["days"], [])
        day = self.today + timedelta(days=100)
        DayAvailabilityOverride.objects.create(
            doctor=self.doctor, date=day, start_time=time(11), end_time=time(11, 15)
        )
        page = self.client.get(self.url).json()
        self.assertIsNone(page["next"])
        slot = page["days"][0]["slots"][0]
        payload = {"doctor": self.doctor.pk, "scheduled_at": slot}
        self.assertEqual(self.client.post("/appointments/", payload).status_code, 201)
        self.client.force_authenticate(self.other)
        conflict = self.client.post("/appointments/", payload)
        self.assertEqual(conflict.status_code, 400)
        self.assertIn("scheduled_at", conflict.data)
        self.assertEqual(self.client.get(self.url).json()["days"], [])
        self.assertEqual(Appointment.objects.count(), 1)

    def test_booking_rechecks_slot_after_hours_change(self):
        Availability.objects.create(
            doctor=self.doctor, weekday=0, start_time=time(10), end_time=time(11)
        )
        slot = self.client.get(self.url).json()["days"][0]["slots"][0]
        DayAvailabilityOverride.objects.create(
            doctor=self.doctor, date=self.today, start_time=time(9), end_time=time(10)
        )
        for value in (slot, self.now.replace(minute=31).isoformat()):
            response = self.client.post("/appointments/", {"doctor": self.doctor.pk, "scheduled_at": value})
            self.assertEqual(response.status_code, 400)
            self.assertIn("scheduled_at", response.data)
        self.assertFalse(Appointment.objects.exists())

    def test_slots_require_patient_and_active_doctor_and_valid_start(self):
        self.assertEqual(APIClient().get(self.url).status_code, 401)
        self.assertEqual(self.client.get(self.url, {"start": "bad"}).status_code, 400)
        self.doctor.is_active = False
        self.doctor.save()
        self.assertEqual(self.client.get(self.url).status_code, 404)


class AppointmentCodeTests(TestCase):
    def test_generated_code_skips_collisions(self):
        from unittest.mock import patch

        doctor = Doctor.objects.create(first_name="A", last_name="Doctor", phone="9000000001")
        patient = User.objects.create_user(phone="9000000002", password="x", name="P", role="patient")
        Appointment.objects.create(
            appointment_code="COLLIDE00000001", patient=patient, doctor=doctor, scheduled_at=timezone.now(),
        )
        with patch.object(Appointment, "_generate_code", side_effect=["COLLIDE00000001", "COLLIDE00000002"]):
            appointment = Appointment.objects.create(patient=patient, doctor=doctor, scheduled_at=timezone.now())
        self.assertEqual(appointment.appointment_code, "COLLIDE00000002")


class MediKitTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.doctor = Doctor.objects.create(first_name="A", last_name="Doctor", phone="1")
        self.other_doctor = Doctor.objects.create(first_name="B", last_name="Doctor", phone="2")
        self.doctor_user = User.objects.create_user(phone="100", role="doctor", doctor=self.doctor)
        self.other_doctor_user = User.objects.create_user(
            phone="101", role="doctor", doctor=self.other_doctor
        )
        self.patient = User.objects.create_user(phone="102", role="patient", name="Patient")
        self.other_patient = User.objects.create_user(phone="103", role="patient")
        Appointment.objects.create(
            patient=self.patient, doctor=self.doctor, scheduled_at=timezone.now(), status="done"
        )

    def test_request_fulfillment_and_renewal(self):
        self.client.force_authenticate(self.patient)
        self.assertEqual(self.client.post("/medi-kit/", {}, format="json").status_code, 400)
        response = self.client.post("/medi-kit/", {"doctor_id": self.doctor.pk}, format="json")
        self.assertEqual(response.status_code, 201)
        kit_id = response.data["id"]
        self.assertTrue(response.data["pending"])
        self.assertEqual(
            self.client.post("/medi-kit/", {"doctor_id": self.doctor.pk}, format="json").status_code, 400
        )

        self.client.force_authenticate(self.doctor_user)
        response = self.client.get("/medi-kits/")
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["patient_name"], "Patient")
        url = f"/medi-kits/{kit_id}/fulfill/"
        self.assertEqual(
            self.client.post(url, {"medication_details": "  "}, format="json").status_code, 400
        )
        response = self.client.post(url, {"medication_details": "Medicine A, 2 packs"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data["pending"])
        self.assertIsNotNone(response.data["fulfilled_at"])
        self.assertEqual(self.client.post(url, {"medication_details": "A"}, format="json").status_code, 400)

        self.client.force_authenticate(self.patient)
        self.assertEqual(
            self.client.post("/medi-kit/", {"doctor_id": self.other_doctor.pk}, format="json").status_code,
            400,
        )
        response = self.client.post("/medi-kit/", {"doctor_id": self.doctor.pk}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["pending"])
        self.assertEqual(response.data["medication_details"], "Medicine A, 2 packs")
        self.assertEqual(MediKit.objects.get(pk=kit_id).doctor_id, self.doctor.pk)

        self.client.force_authenticate(self.doctor_user)
        response = self.client.post(url, {"medication_details": "Medicine B"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["medication_details"], "Medicine B")

    def test_eligible_doctors_are_based_on_own_non_cancelled_appointments(self):
        Appointment.objects.create(
            appointment_code="TESTCODE000001", patient=self.patient, doctor=self.other_doctor,
            scheduled_at=timezone.now(), status="cancelled",
        )
        Appointment.objects.create(
            appointment_code="TESTCODE000002", patient=self.other_patient, doctor=self.doctor,
            scheduled_at=timezone.now(), status="cancelled",
        )
        self.client.force_authenticate(self.patient)
        response = self.client.get("/medi-kit/")
        self.assertEqual([doctor["id"] for doctor in response.data["doctors"]], [self.doctor.pk])
        self.assertEqual(response.data["kits"], [])
        self.assertEqual(
            self.client.post("/medi-kit/", {"doctor_id": self.other_doctor.pk}, format="json").status_code,
            400,
        )
        self.assertEqual(self.client.post("/medi-kit/", {}, format="json").status_code, 400)

    def test_kit_access_is_restricted_to_patient_and_chosen_doctor(self):
        kit = MediKit.objects.create(patient=self.patient, doctor=self.doctor, requested_at=timezone.now())
        url = f"/medi-kits/{kit.pk}/fulfill/"
        self.assertEqual(self.client.get("/medi-kit/").status_code, 401)
        self.client.force_authenticate(self.other_patient)
        self.assertEqual(self.client.get("/medi-kit/").data["kits"], [])
        self.assertEqual(
            self.client.post(url, {"medication_details": "A"}, format="json").status_code, 403
        )
        self.client.force_authenticate(self.other_doctor_user)
        self.assertEqual(self.client.get("/medi-kits/").data, [])
        self.assertEqual(
            self.client.post(url, {"medication_details": "A"}, format="json").status_code, 404
        )
        self.assertEqual(self.client.get("/medi-kit/").status_code, 403)


    def test_doctor_can_provide_kit_to_any_patient_and_track_it(self):
        self.client.force_authenticate(self.doctor_user)
        response = self.client.post(
            "/medi-kits/",
            {"patient_id": self.other_patient.pk, "medication_details": "Medicine C"},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.data["pending"])
        self.assertEqual(response.data["medication_details"], "Medicine C")
        self.assertEqual(
            [kit["id"] for kit in self.client.get("/medi-kits/").data], [response.data["id"]]
        )
        self.assertEqual(
            self.client.post(
                "/medi-kits/", {"patient_id": self.doctor_user.pk, "medication_details": "X"}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                "/medi-kits/", {"patient_id": self.other_patient.pk, "medication_details": "  "}, format="json"
            ).status_code,
            400,
        )

    def test_provide_fulfils_pending_request_and_patient_can_hold_one_kit_per_doctor(self):
        kit = MediKit.objects.create(patient=self.patient, doctor=self.doctor, requested_at=timezone.now())
        self.client.force_authenticate(self.doctor_user)
        response = self.client.post(
            "/medi-kits/", {"patient_id": self.patient.pk, "medication_details": "Medicine D"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["id"], kit.pk)
        self.assertFalse(response.data["pending"])

        self.client.force_authenticate(self.other_doctor_user)
        response = self.client.post(
            "/medi-kits/", {"patient_id": self.patient.pk, "medication_details": "Medicine E"}, format="json"
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(MediKit.objects.filter(patient=self.patient).count(), 2)

        self.client.force_authenticate(self.patient)
        self.assertEqual(len(self.client.get("/medi-kit/").data["kits"]), 2)


class NotificationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.doctor = Doctor.objects.create(first_name="A", last_name="Doctor", phone="1")
        self.doctor_user = User.objects.create_user(phone="100", role="doctor", doctor=self.doctor)
        self.patient = User.objects.create_user(phone="102", role="patient", name="Patient")
        self.other_patient = User.objects.create_user(phone="103", role="patient", name="Other")
        for weekday in range(7):
            Availability.objects.create(
                doctor=self.doctor, weekday=weekday,
                start_time=time(0, 0), end_time=time(23, 59),
            )
        self.slot = timezone.localtime(timezone.now() + timedelta(days=2)).replace(
            hour=10, minute=0, second=0, microsecond=0
        )

    def _messages(self, user):
        return list(user.notifications.values_list("kind", flat=True))

    def _book_with_reports(self, files):
        self.client.force_authenticate(self.patient)
        return self.client.post("/appointments/", {
            "doctor": self.doctor.pk, "scheduled_at": self.slot.isoformat(),
            "attachments": files,
        }, format="multipart")

    def test_reports_are_private_and_participants_cannot_change(self):
        data = b"%PDF-1.4\nsynthetic\n%%EOF"
        response = self._book_with_reports([SimpleUploadedFile("test.pdf", data)])
        self.assertEqual(response.status_code, 201, response.data)
        report = response.data["attachments"][0]
        self.assertEqual(set(report), {"id", "name", "content_type", "size"})
        path = f"/appointments/{response.data['id']}/"
        url = f"{path}attachments/{report['id']}/"
        self.assertEqual(APIClient().get(url).status_code, 401)
        other = Doctor.objects.create(first_name="Another", last_name="Doctor", phone="555")
        for user in (self.other_patient, User.objects.create_user(phone="556", role="doctor", doctor=other),
                     User.objects.create_user(phone="557", role="doctor")):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(url).status_code, 404)
        for user in (self.patient, self.doctor_user):
            self.client.force_authenticate(user)
            result = self.client.get(url)
            self.assertEqual(result.content, data)
            self.assertEqual(result["Content-Type"], "application/pdf")
            self.assertIn("no-store", result["Cache-Control"])
        for change in ({"doctor": other.id}, {"patient": self.other_patient.id}):
            self.assertEqual(self.client.patch(path, change, format="json").status_code, 400)

    def test_invalid_reports_do_not_create_appointments(self):
        for files in (
            [SimpleUploadedFile("bad.png", b"not an image", "image/png")],
            [SimpleUploadedFile("large.pdf", b"x" * (5 * 1024 * 1024 + 1))],
            [SimpleUploadedFile("report.pdf", b"%PDF-1.4\n%%EOF") for _ in range(4)],
        ):
            response = self._book_with_reports(files)
            self.assertEqual(response.status_code, 400)
            self.assertIn("attachments", response.data)
        self.assertFalse(Appointment.objects.exists())
        self.assertEqual(self._messages(self.doctor_user), [])

    def test_patient_booking_notifies_doctor_user(self):
        self.client.force_authenticate(self.patient)
        response = self.client.post(
            "/appointments/",
            {"doctor": self.doctor.pk, "scheduled_at": self.slot.isoformat()},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self._messages(self.doctor_user), ["appointment_booked"])
        self.assertEqual(self._messages(self.patient), [])

    def test_status_change_notifies_patient_only_when_status_actually_changes(self):
        appointment = Appointment.objects.create(
            patient=self.patient, doctor=self.doctor, scheduled_at=self.slot
        )
        self.client.force_authenticate(self.doctor_user)
        self.client.patch(f"/appointments/{appointment.pk}/", {"status": "scheduled"}, format="json")
        self.assertEqual(self._messages(self.patient), [])

        self.client.patch(f"/appointments/{appointment.pk}/", {"status": "approved"}, format="json")
        self.assertEqual(self._messages(self.patient), ["appointment_status"])
        self.assertIn("approved", self.patient.notifications.get().message.lower())

    def test_medikit_request_and_provision_notify_the_right_side(self):
        Appointment.objects.create(patient=self.patient, doctor=self.doctor, scheduled_at=timezone.now())
        self.client.force_authenticate(self.patient)
        self.client.post("/medi-kit/", {"doctor_id": self.doctor.pk}, format="json")
        self.assertEqual(self._messages(self.doctor_user), ["medikit_requested"])

        self.client.force_authenticate(self.doctor_user)
        self.client.post(
            "/medi-kits/",
            {"patient_id": self.patient.pk, "medication_details": "Medicine"},
            format="json",
        )
        self.assertEqual(self._messages(self.patient), ["medikit_provided"])

    def test_notifications_are_listed_and_read_per_user(self):
        notify_patient = self.patient.notifications.create(kind="medikit_provided", message="Hi")
        self.client.force_authenticate(self.other_patient)
        self.assertEqual(self.client.get("/notifications/").data["unread_count"], 0)
        self.assertEqual(
            self.client.post(f"/notifications/{notify_patient.pk}/read/").status_code, 404
        )

        self.client.force_authenticate(self.patient)
        response = self.client.get("/notifications/")
        self.assertEqual(response.data["unread_count"], 1)
        self.assertEqual(response.data["notifications"][0]["message"], "Hi")
        self.assertEqual(
            self.client.post(f"/notifications/{notify_patient.pk}/read/").status_code, 204
        )
        self.assertEqual(self.client.get("/notifications/").data["unread_count"], 0)

        self.patient.notifications.create(kind="medikit_provided", message="Again")
        self.assertEqual(self.client.post("/notifications/read-all/").status_code, 204)
        self.assertEqual(self.client.get("/notifications/").data["unread_count"], 0)

    def test_device_token_moves_to_the_latest_user_and_can_be_removed_without_auth(self):
        for user in (self.patient, self.other_patient):
            self.client.force_authenticate(user)
            response = self.client.post("/notifications/devices/", {"token": "phone"}, format="json")
            self.assertEqual(response.status_code, 204)
        self.assertEqual(DeviceToken.objects.get().user, self.other_patient)

        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION="Bearer expired")
        response = client.post("/notifications/devices/unregister/", {"token": "phone"}, format="json")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(DeviceToken.objects.exists())
        self.assertEqual(APIClient().post("/notifications/devices/", {"token": "x"}).status_code, 401)


@override_settings(FIREBASE_CREDENTIALS_BASE64="key")
class PushTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(phone="200", role="patient")

    def test_ios_push_uses_fcm_token_and_generic_alert(self):
        DeviceToken.objects.create(user=self.user, token="ios:sample-token")
        session = Mock()
        session.post.return_value = Mock(status_code=200, ok=True)
        with patch("core.push._firebase", return_value=(session, "url")):
            send_to_user(self.user.pk, {"message": "private details", "user": "123"})
        message = session.post.call_args.kwargs["json"]["message"]
        self.assertEqual(message["token"], "sample-token")
        self.assertNotIn("data", message)
        self.assertNotIn("private details", str(message))
        self.assertEqual(message["apns"]["headers"]["apns-push-type"], "alert")

    def test_notify_pushes_only_after_commit(self):
        with patch("core.push.threading.Thread") as thread:
            with self.captureOnCommitCallbacks(execute=True):
                notify(self.user, "medikit_provided", "Ready")
                thread.assert_not_called()
        user_id, data = thread.call_args.kwargs["args"]
        self.assertEqual(user_id, self.user.pk)
        self.assertEqual((data["message"], data["user"]), ("Ready", str(self.user.pk)))

    def test_sends_to_each_phone_and_forgets_dead_tokens(self):
        for token in ("live", "dead"):
            DeviceToken.objects.create(user=self.user, token=token)
        session = Mock()
        session.post.side_effect = lambda url, json, timeout: Mock(
            status_code=404 if json["message"]["fid"] == "dead" else 200, ok=True
        )
        with patch("core.push._firebase", return_value=(session, "url")):
            send_to_user(self.user.pk, {"message": "Ready"})
        self.assertEqual(session.post.call_count, 2)
        self.assertEqual(list(DeviceToken.objects.values_list("token", flat=True)), ["live"])


class CaseSheetNoteModeTests(TestCase):
    def test_scribble_mode_requires_png_scribble(self):
        serializer = CaseSheetSerializer(data={
            "note_mode": "scribble",
            "scribble": SimpleUploadedFile("n.jpg", b"x", content_type="image/jpeg"),
        })

        self.assertFalse(serializer.is_valid())
        self.assertIn("scribble", serializer.errors)

    def test_scribble_mode_rejects_missing_scribble(self):
        serializer = CaseSheetSerializer(data={"note_mode": "scribble"})

        self.assertFalse(serializer.is_valid())
        self.assertIn("scribble", serializer.errors)

    def test_typed_mode_requires_clinical_notes(self):
        serializer = CaseSheetSerializer(data={"note_mode": "typed", "clinical_notes": "  "})

        self.assertFalse(serializer.is_valid())
        self.assertIn("clinical_notes", serializer.errors)

    def test_scribble_mode_accepts_png(self):
        serializer = CaseSheetSerializer(data={
            "note_mode": "scribble",
            "scribble": SimpleUploadedFile("n.png", b"\x89PNG", content_type="image/png"),
        })

        self.assertTrue(serializer.is_valid(), serializer.errors)


class ChiefComplaintScribbleTests(TestCase):
    def test_scribble_mode_requires_scribble(self):
        serializer = ChiefComplaintSerializer(data={"note_mode": "scribble"})

        self.assertFalse(serializer.is_valid())
        self.assertIn("scribble", serializer.errors)

    def test_scribble_must_be_png(self):
        serializer = ChiefComplaintSerializer(data={
            "note_mode": "scribble",
            "scribble": SimpleUploadedFile("n.jpg", b"x", content_type="image/jpeg"),
        })

        self.assertFalse(serializer.is_valid())
        self.assertIn("scribble", serializer.errors)

    def test_scribble_over_size_limit_is_rejected(self):
        oversized = SimpleUploadedFile(
            "n.png",
            b"\x89PNG" + b"0" * MAX_SCRIBBLE_SIZE,
            content_type="image/png",
        )
        serializer = ChiefComplaintSerializer(data={"note_mode": "scribble", "scribble": oversized})

        self.assertFalse(serializer.is_valid())
        self.assertIn("scribble", serializer.errors)

    def test_scribble_mode_accepts_png(self):
        serializer = ChiefComplaintSerializer(data={
            "note_mode": "scribble",
            "scribble": SimpleUploadedFile("n.png", b"\x89PNG", content_type="image/png"),
        })

        self.assertTrue(serializer.is_valid(), serializer.errors)


class RegistrationAndPermissionTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_patient_registration(self):
        response = self.client.post("/patients/register/", {
            "phone": "9876543210",
            "password": "StrongPass123!",
            "first_name": "Test",
            "last_name": "Patient",
            "email": "patient@example.com",
            "role": "patient",
        }, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["user"]["role"], "patient")

    def test_privileged_role_cannot_be_registered(self):
        response = self.client.post("/patients/register/", {
            "phone": "9876543211",
            "password": "StrongPass123!",
            "role": "admin",
        }, format="json")
        self.assertEqual(response.status_code, 400)

    def test_patient_cannot_view_another_patients_appointments(self):
        patient = User.objects.create_user(
            phone="9876543212",
            password="StrongPass123!",
            role="patient",
        )
        other = User.objects.create_user(
            phone="9876543213",
            password="StrongPass123!",
            role="patient",
        )
        doctor = Doctor.objects.create(
            first_name="Test",
            last_name="Doctor",
            phone="9876543214",
        )
        Appointment.objects.create(
            patient=other,
            doctor=doctor,
            scheduled_at=timezone.now() + timedelta(days=1),
            status="approved",
        )

        self.client.force_authenticate(patient)
        response = self.client.get("/appointments/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 0)

    def test_doctor_can_manage_availability_only_for_self(self):
        doctor = Doctor.objects.create(
            first_name="Test",
            last_name="Doctor",
            phone="9876543215",
        )
        user = User.objects.create_user(
            phone="9876543216",
            password="StrongPass123!",
            role="doctor",
            doctor=doctor,
        )
        self.client.force_authenticate(user)
        response = self.client.post("/availabilities/", {
            "weekday": 0,
            "start_time": "09:00:00",
            "end_time": "17:00:00",
            "is_active": True,
        }, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["doctor"], doctor.id)
