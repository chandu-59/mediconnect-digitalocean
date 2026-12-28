from django.test import TestCase
from rest_framework.test import APIClient

from core.models import Doctor
from .models import User


class ProfileTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.path = "/patients/profile/"
        self.patient = User.objects.create_user(phone="123", name="Patient", password="example-password")
        self.doctor = Doctor.objects.create(first_name="Doctor", last_name="Demo", phone="456")
        self.account = User.objects.create_user(
            phone="456", name="Doctor Demo", role="doctor", doctor=self.doctor, password="doctor-password"
        )

    def test_self_only_and_nullable_address(self):
        self.assertEqual(self.client.get(self.path).status_code, 401)
        self.assertEqual(self.client.patch(self.path, {"name": "Test"}).status_code, 401)
        self.client.force_authenticate(self.patient)
        self.assertIsNone(self.client.get(self.path).data["address"])
        result = self.client.patch(self.path, {
            "id": self.account.id, "role": "doctor", "doctor": self.doctor.id, "is_staff": True,
            "address": "Street 1", "name": "New name", "email": "name@example.org", "date_of_birth": "2001-01-01",
        }, format="json")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data["role"], "patient")
        self.assertNotIn("password", result.data)
        self.patient.refresh_from_db()
        self.assertFalse(self.patient.is_staff)
        self.assertIsNone(self.patient.doctor_id)
        self.assertEqual(self.patient.address, "Street 1")
        self.assertEqual(self.patient.name, "New name")
        self.client.force_authenticate(self.account)
        self.assertIsNone(self.client.get(self.path).data["address"])
        self.assertNotIn("address", self.client.post("/patients/search/", {}, format="json").data["results"][0])
        self.client.force_authenticate(self.patient)
        self.assertIsNone(self.client.patch(self.path, {"address": ""}).data["address"])
        self.patient.refresh_from_db()
        self.assertIsNone(self.patient.address)

    def test_doctor_updates_and_phone_verification(self):
        self.client.force_authenticate(self.account)
        for invalid in ({"phone": "999"}, {"date_of_birth": "2999-01-01"},
                        {"phone": "123", "current_password": "doctor-password"}, {"email": "invalid"}):
            self.assertEqual(self.client.patch(self.path, invalid).status_code, 400)
        result = self.client.patch(self.path, {
            "name": "New Doctor", "email": "new@example.org", "phone": "789",
            "current_password": "doctor-password", "address": "Private",
        })
        self.assertEqual(result.status_code, 200)
        self.assertNotIn("current_password", result.data)
        self.doctor.refresh_from_db()
        self.assertEqual(self.doctor.first_name, "New")
        self.assertEqual(self.doctor.last_name, "Doctor")
        self.assertEqual(self.doctor.phone, "789")
        self.assertEqual(self.doctor.email, "new@example.org")

    def test_change_password_requires_current_password_and_revokes_refresh(self):
        login = self.client.post("/patients/login/", {"phone": "123", "password": "example-password"}).data
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + login["access"])
        url = self.path + "password/"
        for old, new in [("wrong", "new-password"), ("example-password", "short")]:
            result = self.client.post(url, {"current_password": old, "new_password": new})
            self.assertEqual(result.status_code, 400)
        result = self.client.post(url, {"current_password": "example-password", "new_password": "new-password"})
        self.assertEqual(result.status_code, 204)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": login["refresh"]}).status_code, 401)
        self.patient.refresh_from_db()
        self.assertTrue(self.patient.check_password("new-password"))
        self.assertFalse(self.patient.check_password("example-password"))
