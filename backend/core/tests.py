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
    Appointment, AppointmentAttachment, Availability, CaseSheet, ChiefComplaint, DayAvailabilityOverride,
    DeviceToken, Doctor, MediKit, Prescription,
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


class SearchTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.doctor = Doctor.objects.create(first_name="Sky", last_name="Blue", phone="111")
        cls.other_doctor = Doctor.objects.create(first_name="River", last_name="Gray", phone="222")
        cls.staff = User.objects.create_user(phone="111", role="doctor", doctor=cls.doctor)
        cls.patient = User.objects.create_user(phone="87654321", name="Ravi Test", email="ravi@example.test")
        cls.other = User.objects.create_user(phone="76543210", name="Meera Test")
        cls.now = timezone.make_aware(datetime(2036, 3, 3, 9, 0))
        cls.visits = [
            Appointment.objects.create(
                doctor=cls.doctor, patient=patient, status=status,
                scheduled_at=cls.now + timedelta(hours=hours), appointment_code=f"appt-{index}",
            )
            for index, (patient, status, hours) in enumerate([
                (cls.patient, "done", -10), (cls.other, "cancelled", -9),
                (cls.patient, "approved", 1), (cls.other, "scheduled", 15),
            ])
        ]
        cls.foreign = Appointment.objects.create(
            doctor=cls.other_doctor, patient=cls.other, scheduled_at=cls.now,
        )
        AppointmentAttachment.objects.create(
            appointment=cls.visits[2], name="test.pdf", size=3, content_type="application/pdf", content=b"abc"
        )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.staff)
        clock = patch("django.utils.timezone.now", return_value=self.now)
        clock.start()
        self.addCleanup(clock.stop)

    def appointments(self, **params):
        response = self.client.post("/appointments/search/", params, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIn("no-store", response["Cache-Control"])
        return response.json()

    def test_dashboard_is_bounded_and_stats_are_scoped_before_filtering(self):
        for size in (1, 4):
            with self.assertNumQueries(3) as queries:
                data = self.appointments(page_size=size)
            self.assertEqual(len(data["results"]), size)
            self.assertEqual(data["count"], 4)
            self.assertEqual(data["stats"], {"today": 2, "total": 4, "completed": 1, "cancelled": 1})
            self.assertNotIn('"content"', queries.captured_queries[-1]["sql"])
        self.assertEqual([row["id"] for row in data["results"]], [v.pk for v in self.visits[1:] + self.visits[:1]])
        self.assertEqual(data["results"][1]["attachments"][0]["name"], "test.pdf")
        last = self.appointments(page_size=3, page=99)
        self.assertEqual((last["page"], last["pages"], last["count"]), (2, 2, 4))
        self.assertEqual(last["results"][0]["id"], self.visits[0].pk)
        for term in ("RAVI", "87654", "Appt-2", self.patient.patient_code):
            result = self.appointments(search=term, status="approved", period="today")
            self.assertEqual(result["count"], 1)
            self.assertEqual(result["results"][0]["id"], self.visits[2].pk)
            self.assertEqual(result["stats"], data["stats"])

    def test_time_filters_respect_clinic_midnight(self):
        for period, indices in [("today", [1, 2]), ("past", [1, 0]), ("upcoming", [2, 3])]:
            with self.subTest(period=period):
                data = self.appointments(period=period)
                self.assertEqual([row["id"] for row in data["results"]], [self.visits[i].pk for i in indices])

    def test_patient_search_and_legacy_list_remain_scoped(self):
        self.client.force_authenticate(self.patient)
        data = self.appointments(search=" sky blue ")
        self.assertNotIn("stats", data)
        self.assertEqual(data["count"], 2)
        self.assertTrue(all(row["patient"] == self.patient.id for row in data["results"]))
        self.assertEqual(self.appointments(search=self.foreign.appointment_code)["count"], 0)
        self.assertEqual(self.appointments(search=self.other.phone)["results"], [])
        self.assertEqual(len(self.client.get("/appointments/").json()), 2)
        self.client.force_authenticate(self.staff)
        approved = self.client.get("/appointments/", {"patient_id": self.patient.pk, "status": "approved"})
        self.assertEqual([a["id"] for a in approved.json()], [self.visits[2].pk])
        self.assertEqual(self.client.get("/appointments/", {"patient_id": self.other.pk, "status": "approved"}).json(), [])

    def test_patient_directory_and_compact_search(self):
        for term in ("ravi", "87654", "@example", str(self.patient.pk), self.patient.patient_code.lower()):
            with self.assertNumQueries(2):
                result = self.client.post("/patients/search/", {"search": term}, format="json")
            self.assertIn(self.patient.pk, [p["id"] for p in result.json()["results"]])
            self.assertIn("email", result.json()["results"][0])
        page = self.client.post("/patients/search/", {"page_size": 1, "page": 2, "compact": True}, format="json")
        self.assertEqual(page.json()["count"], 2)
        self.assertEqual(page.json()["results"], [{"id": self.other.pk, "name": self.other.name, "phone": self.other.phone, "patient_code": self.other.patient_code}])
        self.assertEqual(self.client.post("/patients/search/", {"search": "nobody"}).json()["count"], 0)

    def test_invalid_queries_and_permissions(self):
        for params in [{"page": 0}, {"page_size": 51}, {"period": "never"}, {"status": "bogus"}]:
            self.assertEqual(self.client.post("/appointments/search/", params).status_code, 400)
        self.assertEqual(self.client.post("/patients/search/", {"page_size": 0}).status_code, 400)
        self.client.force_authenticate(self.patient)
        self.assertEqual(self.client.post("/patients/search/", {}).status_code, 403)
        self.assertEqual(APIClient().post("/appointments/search/", {}).status_code, 401)
        unlinked = User.objects.create_user(phone="333", role="doctor")
        self.client.force_authenticate(unlinked)
        self.assertEqual(self.appointments()["stats"]["total"], 0)

    def test_doctor_choices_and_full_profiles_have_constant_query_counts(self):
        Doctor.objects.create(first_name="Inactive", last_name="Doctor", phone="333", is_active=False)
        for doctor in (self.doctor, self.other_doctor):
            Availability.objects.create(doctor=doctor, weekday=0, start_time=time(9), end_time=time(10))
            DayAvailabilityOverride.objects.create(
                doctor=doctor, date=self.now.date(), start_time=time(11), end_time=time(12)
            )
        with self.assertNumQueries(1):
            choices = self.client.get("/doctors/choices/").json()
        self.assertEqual(len(choices), 2)
        self.assertEqual(set(choices[0]), {"id", "doctor_code", "first_name", "last_name", "speciality"})
        with self.assertNumQueries(3):
            profiles = self.client.get("/doctors/").json()
        self.assertTrue(all(d["availabilities"] and d["day_availability_overrides"] for d in profiles))

    def test_timeline_keeps_nested_history_and_isolation(self):
        sheet = CaseSheet.objects.create(patient=self.patient)
        for i in range(3):
            visit = ChiefComplaint.objects.create(case_sheet=sheet, complaint=f"Visit {i}")
            Prescription.objects.create(chief_complaint=visit, prescription_text="Test entry")
        path = f"/patients/{self.patient.id}/timeline/"
        with self.assertNumQueries(4):
            history = self.client.get(path).json()
        complaints = history[0]["cases"][0]["complaints"]
        self.assertEqual(len(complaints), 3)
        self.assertEqual(complaints[0]["prescriptions"][0]["prescription_text"], "Test entry")
        with self.assertNumQueries(2):
            self.client.get(f"/patients/{self.patient.id}/chiefcomplaints/")
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(path).json(), [])

    def test_patch_can_finish_visit_after_hours_change_but_cannot_reopen_taken_slot(self):
        visit = self.visits[2]
        path = f"/appointments/{visit.id}/"
        response = self.client.patch(path, {"status": "done"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["attachments"][0]["name"], "test.pdf")
        self.assertEqual(self.client.patch(path, {"status": "cancelled"}).status_code, 200)
        Availability.objects.create(doctor=self.doctor, weekday=0, start_time=time(8), end_time=time(12))
        Appointment.objects.create(doctor=self.doctor, patient=self.other, scheduled_at=visit.scheduled_at)
        self.assertEqual(self.client.patch(path, {"status": "approved"}).status_code, 400)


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

    def test_patient_can_move_pending_visit_again_and_release_old_slot(self):
        doctor_user = User.objects.create_user(phone="103", role="doctor", doctor=self.doctor)
        Availability.objects.create(doctor=self.doctor, weekday=0, start_time=time(10), end_time=time(11))
        Availability.objects.create(doctor=self.doctor, weekday=1, start_time=time(12), end_time=time(13), slot_minutes=30)
        original = self.now.replace(hour=10, minute=0)
        visit = Appointment.objects.create(
            doctor=self.doctor, patient=self.patient, scheduled_at=original, reason="Follow-up",
        )
        report = AppointmentAttachment.objects.create(
            appointment=visit, name="report.pdf", size=3, content_type="application/pdf", content=b"abc",
        )
        for minute in (0, 30):
            new_time = (original + timedelta(days=1)).replace(hour=12, minute=minute)
            moved = self.client.patch(f"/appointments/{visit.pk}/", {"scheduled_at": new_time.isoformat()}, format="json")
            self.assertEqual(moved.status_code, 200, moved.data)
            self.assertEqual(moved.data["status"], "rescheduled")
            self.assertEqual(moved.data["scheduled_at"], new_time.isoformat())
            self.assertEqual(moved.data["duration_minutes"], 30)
            self.assertEqual(moved.data["appointment_code"], visit.appointment_code)
            self.assertEqual(moved.data["attachments"][0]["id"], report.pk)
            self.assertEqual(moved.data["reason"], visit.reason)
            days = self.client.get(self.url).json()["days"]
            self.assertIn(original.isoformat(), days[0]["slots"])
            self.assertNotIn(new_time.isoformat(), days[1]["slots"])
        self.assertEqual(doctor_user.notifications.filter(kind="appointment_status").count(), 2)
        self.assertFalse(self.patient.notifications.exists())
        self.client.force_authenticate(doctor_user)
        approved = self.client.patch(f"/appointments/{visit.pk}/", {"status": "approved"})
        self.assertEqual(approved.data["status"], "approved")

    def test_patient_reschedule_requires_own_pending_visit_and_free_future_slot(self):
        Availability.objects.create(doctor=self.doctor, weekday=0, start_time=time(9), end_time=time(11))
        original = self.now.replace(hour=10, minute=0)
        visit = Appointment.objects.create(doctor=self.doctor, patient=self.patient, scheduled_at=original)
        path = f"/appointments/{visit.pk}/"
        payload = {"scheduled_at": original.replace(minute=30).isoformat()}
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.patch(path, payload).status_code, 404)
        self.client.force_authenticate(self.patient)
        self.assertEqual(self.client.put(path, payload).status_code, 403)
        self.assertEqual(self.client.delete(path).status_code, 403)
        for extra in ({"status": "approved"}, {"reason": "changed"}, {"patient": self.other.pk},
                      {"doctor": self.doctor.pk}, {"duration_minutes": 1}, {"attachments": []}):
            self.assertEqual(self.client.patch(path, {**payload, **extra}, format="json").status_code, 403)
        Appointment.objects.create(
            doctor=self.doctor, patient=self.other, scheduled_at=original.replace(minute=15),
        )
        for hour, minute in ((9, 0), (10, 0), (10, 15), (10, 35), (11, 0)):
            response = self.client.patch(path, {"scheduled_at": original.replace(hour=hour, minute=minute).isoformat()})
            self.assertEqual(response.status_code, 400)
            self.assertIn("scheduled_at", response.data)
        for status in ("approved", "done", "cancelled"):
            Appointment.objects.filter(pk=visit.pk).update(status=status)
            self.assertEqual(self.client.patch(path, payload).status_code, 403)
            visit.refresh_from_db()
            self.assertEqual(visit.status, status)
            self.assertEqual(visit.scheduled_at, original)

    def test_off_grid_reschedule_blocks_both_overlapping_starts(self):
        Availability.objects.create(doctor=self.doctor, weekday=0, start_time=time(12), end_time=time(13))
        doctor_user = User.objects.create_user(phone="103", role="doctor", doctor=self.doctor)
        noon = self.now.replace(hour=12, minute=0)
        def book(minute):
            return self.client.post("/appointments/", {
                "doctor": self.doctor.pk, "scheduled_at": noon.replace(minute=minute).isoformat(),
            })

        original = book(0)
        self.assertEqual(original.status_code, 201)
        path = f"/appointments/{original.data['id']}/"
        for minute in (5, 10):
            self.client.force_authenticate(doctor_user)
            moved = self.client.patch(path, {
                "scheduled_at": noon.replace(minute=minute).isoformat(), "status": "rescheduled",
            })
            self.assertEqual(moved.status_code, 200)
            self.assertEqual(moved.data["status"], "approved")
            updates = self.patient.notifications.filter(kind="appointment_status")
            self.assertEqual(updates.count(), 1 if minute == 5 else 2)
            self.assertIn(f"12:{minute:02d} IST", updates.first().message)
            self.assertIn("approved", updates.first().message)
            self.client.force_authenticate(self.other)
            slots = self.client.get(self.url).json()["days"][0]["slots"]
            self.assertEqual(slots, [noon.replace(minute=m).isoformat() for m in (30, 45)])
            for blocked in (0, 15):
                self.assertEqual(book(blocked).status_code, 400)

        self.assertEqual(book(30).status_code, 201)
        self.client.force_authenticate(doctor_user)
        conflict = self.client.patch(path, {"scheduled_at": noon.replace(minute=20).isoformat()})
        self.assertEqual(conflict.status_code, 400)
        self.assertEqual(self.patient.notifications.count(), 2)
        adjacent = self.client.patch(path, {"scheduled_at": noon.replace(minute=15).isoformat()})
        self.assertEqual(adjacent.status_code, 200)
        self.assertEqual(self.client.patch(path, {"status": "cancelled"}).status_code, 200)
        self.client.force_authenticate(self.other)
        self.assertEqual(book(15).status_code, 201)

    def test_configured_duration_and_later_edits_preserve_booked_time(self):
        doctor_user = User.objects.create_user(phone="103", role="doctor", doctor=self.doctor)
        self.client.force_authenticate(doctor_user)
        window = self.client.post("/availabilities/", {
            "weekday": 0, "start_time": "12:00", "end_time": "12:55", "slot_minutes": 20,
        }, format="json")
        self.assertEqual(window.status_code, 201)
        path = f"/availabilities/{window.data['id']}/"
        for invalid in (0, -1, 56, 1.5):
            self.assertEqual(self.client.patch(path, {"slot_minutes": invalid}, format="json").status_code, 400)

        self.client.force_authenticate(self.patient)
        def starts():
            return [s[11:16] for s in self.client.get(self.url).json()["days"][0]["slots"]]

        self.assertEqual(starts(), ["12:00", "12:20"])
        booked = self.client.post("/appointments/", {
            "doctor": self.doctor.pk, "scheduled_at": self.now.replace(hour=12, minute=0).isoformat(),
            "duration_minutes": 1,
        })
        self.assertEqual(booked.data["duration_minutes"], 20)
        self.client.force_authenticate(doctor_user)
        self.assertEqual(self.client.patch(path, {"slot_minutes": 10}).status_code, 200)
        self.client.force_authenticate(self.patient)
        self.assertEqual(starts(), ["12:20", "12:30", "12:40"])
        DayAvailabilityOverride.objects.create(
            doctor=self.doctor, date=self.today, start_time=time(12), end_time=time(13), slot_minutes=15
        )
        self.assertEqual(starts(), ["12:30", "12:45"])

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


class IdentifierTests(TestCase):
    def test_patient_monthly_reset_doctor_sequence_and_repeat_visits(self):
        december = timezone.make_aware(datetime(2026, 12, 31, 23, 59))
        with patch("django.utils.timezone.now", return_value=december):
            doctor = Doctor.objects.create(first_name="A", last_name="Doctor", phone="9000000001")
            self.assertEqual(doctor.doctor_code, "MHD_01")
            for serial in range(1, 8):
                patient = User.objects.create_user(phone=str(serial))
                self.assertEqual(patient.patient_code, f"MHP_2612{serial:02d}")

        with patch("django.utils.timezone.now", return_value=december + timedelta(minutes=1)):
            self.assertEqual(User.objects.create_user(phone="8").patient_code, "MHP_270101")
            self.assertEqual(Doctor.objects.create(phone="9").doctor_code, "MHD_02")
            patient.name = "Updated"
            patient.save()
            self.assertEqual(patient.patient_code, "MHP_261207")

        start = timezone.make_aware(datetime(2027, 1, 5, 0, 5))
        first = Appointment.objects.create(patient=patient, doctor=doctor, scheduled_at=start)
        self.assertEqual(first.appointment_code, "MHA_2701051207")
        second = Appointment.objects.create(patient=patient, doctor=doctor, scheduled_at=start + timedelta(hours=2))
        self.assertEqual(second.appointment_code, "MHA_270105120702")
        first.scheduled_at += timedelta(days=1)
        first.save()
        self.assertEqual(first.appointment_code, "MHA_2701051207")

    def test_no_reuse_on_delete_or_overflow(self):
        from patients.models import IdentifierSequence

        prefix = timezone.localdate().strftime("MHP_%y%m")
        IdentifierSequence.objects.create(prefix=prefix, last_number=98)
        last = User.objects.create_user(phone="123")
        self.assertEqual(last.patient_code, prefix + "99")
        last.delete()
        self.assertEqual(User.objects.create_user(phone="456").patient_code, prefix + "100")

    def test_search_by_legacy_booking_code_and_doctor_code(self):
        doctor = Doctor.objects.create(phone="9")
        patient = User.objects.create_user(phone="8")
        visit = Appointment.objects.create(
            doctor=doctor, patient=patient, scheduled_at=timezone.now(), legacy_code="old-booking"
        )
        client = APIClient()
        client.force_authenticate(patient)
        for code in (visit.legacy_code, visit.appointment_code, doctor.doctor_code):
            data = client.post("/appointments/search/", {"search": code}).json()
            self.assertEqual(data["results"][0]["appointment_code"], visit.appointment_code)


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

    def test_read_history_cannot_push_unread_notifications_out_of_the_panel(self):
        from .views import NOTIFICATION_LIMIT

        self.client.force_authenticate(self.patient)
        inbox = self.patient.notifications
        inbox.create(kind="medikit_provided", message="Unread")
        for i in range(NOTIFICATION_LIMIT):
            inbox.create(kind="medikit_provided", message=str(i), is_read=True)

        data = self.client.get("/notifications/").data
        self.assertEqual(data["unread_count"], 1)
        self.assertEqual(len(data["notifications"]), NOTIFICATION_LIMIT)
        self.assertEqual(data["notifications"][0]["message"], "Unread")
        self.assertEqual(data["notifications"][1]["message"], str(NOTIFICATION_LIMIT - 1))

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


class ConsultationWorkflowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.patient = User.objects.create_user(phone="800110", name="Patient")
        self.other = User.objects.create_user(phone="800111", name="Other")
        self.doctor = Doctor.objects.create(first_name="Demo", phone="800112")
        self.account = User.objects.create_user(phone=self.doctor.phone, role="doctor", doctor=self.doctor)
        self.client.force_authenticate(self.account)
        self.visit = Appointment.objects.create(
            patient=self.patient, doctor=self.doctor, reason="Test visit",
            status="approved", scheduled_at=timezone.now() + timedelta(days=1),
        )
        self.url = f"/patients/{self.patient.pk}/chiefcomplaints/"
        self.payload = {
            "appointment_id": self.visit.pk, "visit_summary": "Example notes",
            "prescription_text": ["First entry", "Second entry"], "complete": True,
        }

    def test_first_consultation_is_atomic_and_visible_to_its_patient(self):
        with patch("core.views.notify", side_effect=RuntimeError("rollback")):
            with self.assertLogs("mediconnect.api", level="ERROR"):
                self.assertEqual(self.client.post(self.url, self.payload, format="json").status_code, 500)
        self.assertFalse(CaseSheet.objects.exists())
        self.assertFalse(Prescription.objects.exists())
        self.visit.refresh_from_db()
        self.assertEqual(self.visit.status, "approved")
        saved = self.client.post(self.url, self.payload, format="multipart")
        self.assertEqual(saved.status_code, 201, saved.data)
        self.assertEqual(saved.data["appointment_id"], self.visit.pk)
        self.assertEqual(len(saved.data["prescriptions"]), 2)
        self.assertEqual(self.client.post(self.url, self.payload, format="json").status_code, 400)
        self.assertEqual(CaseSheet.objects.count(), 1)
        self.assertEqual(ChiefComplaint.objects.count(), 1)
        appointment = self.client.get(f"/appointments/{self.visit.pk}/").data
        self.assertEqual(appointment["status"], "done")
        self.assertEqual(appointment["consultation_id"], saved.data["id"])
        self.assertEqual(self.client.patch(f"/appointments/{self.visit.pk}/", {"status": "cancelled"}).status_code, 400)
        self.assertEqual(self.client.get("/appointments/?for_consultation=1").data, [])
        history = f"/patients/{self.patient.pk}/timeline/"
        self.client.force_authenticate(self.patient)
        visit = self.client.get(history).data[0]["cases"][0]["complaints"][0]
        self.assertNotIn("visit_summary", visit)
        self.assertNotIn("scribble", visit)
        self.assertEqual(visit["doctor_name"], str(self.doctor))
        self.assertEqual(visit["prescriptions"][0]["prescription_text"], "First entry")
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(history).data, [])

    def test_visit_requires_correct_patient_doctor_and_status(self):
        self.client.force_authenticate(self.patient)
        self.assertEqual(self.client.post(self.url, self.payload, format="json").status_code, 403)
        self.client.force_authenticate(self.account)
        self.assertEqual(self.client.post(f"/patients/{self.other.pk}/chiefcomplaints/", self.payload, format="json").status_code, 404)
        self.visit.status = "scheduled"
        self.visit.save()
        self.assertEqual(self.client.post(self.url, self.payload, format="json").status_code, 400)
        self.visit.doctor = Doctor.objects.create(first_name="Another", phone="9999")
        self.visit.status = "approved"
        self.visit.save()
        self.assertEqual(self.client.post(self.url, self.payload, format="json").status_code, 404)
        self.assertFalse(CaseSheet.objects.exists())

    def test_completed_appointment_can_be_documented(self):
        self.visit.status = "done"
        self.visit.save()
        sheet = CaseSheet.objects.create(patient=self.patient, clinical_notes="Existing notes")
        self.assertEqual(self.client.get("/appointments/?for_consultation=1").data[0]["id"], self.visit.pk)
        result = self.client.post(self.url, self.payload, format="json")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result.data["case_sheet"], sheet.pk)
        self.assertEqual(CaseSheet.objects.get().clinical_notes, "Existing notes")

    def test_overview_ignores_cancelled_and_other_patients(self):
        self.assertFalse(self.client.get("/appointments/overview/").data["has_hours"])
        Availability.objects.create(doctor=self.doctor, weekday=1, start_time=time(9), end_time=time(14))
        self.assertTrue(self.client.get("/appointments/overview/").data["has_hours"])
        for patient, state in [(self.other, "approved"), (self.patient, "cancelled"), (self.patient, "done")]:
            Appointment.objects.create(patient=patient, doctor=self.doctor, status=state,
                                       scheduled_at=timezone.now() + timedelta(hours=1))
        self.client.force_authenticate(self.patient)
        self.assertEqual(self.client.get("/appointments/overview/").data["next"]["id"], self.visit.pk)
