from rest_framework import serializers
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from core.pagination import SearchQuerySerializer
from .models import User


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            "id",
            "patient_code",
            "phone",
            "name",
            "email",
            "date_of_birth",
            "role",      # ✅ patient / doctor / admin
        ]


class PatientSearchSerializer(SearchQuerySerializer):
    compact = serializers.BooleanField(default=False)


class PatientChoiceSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "patient_code", "name", "phone"]


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    first_name = serializers.CharField(write_only=True, required=False, allow_blank=True)
    last_name = serializers.CharField(write_only=True, required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=["patient", "doctor"], write_only=True)

    class Meta:
        model = User
        fields = [
            "phone",
            "name",
            "email",
            "date_of_birth",
            "password",
            "role",
            "first_name",
            "last_name",
        ]

    def validate_phone(self, value):
        if User.objects.filter(phone=value).exists():
            raise serializers.ValidationError("A user with this phone already exists.")
        return value

    def create(self, validated_data):
        password = validated_data.pop("password")
        role = validated_data.pop("role")
        first_name = validated_data.pop("first_name", "")
        last_name = validated_data.pop("last_name", "")
        validated_data.pop("name", None)

        from django.db import transaction
        from core.models import Doctor

        with transaction.atomic():
            name = " ".join(part for part in (first_name, last_name) if part).strip()
            doctor = None
            if role == "doctor":
                doctor = Doctor.objects.create(
                    first_name=first_name or name,
                    last_name=last_name,
                    phone=validated_data["phone"],
                    email=validated_data.get("email", ""),
                )

            user = User.objects.create_user(
                password=password,
                role=role,
                name=name,
                doctor=doctor,
                **validated_data,
            )
        return user


class LoginSerializer(serializers.Serializer):
    phone = serializers.CharField()
    password = serializers.CharField(write_only=True)

    def validate(self, data):
        phone = data.get("phone")
        password = data.get("password")

        if phone and password:
            user = authenticate(request=self.context.get("request"), phone=phone, password=password)
            if not user:
                raise serializers.ValidationError("Invalid phone or password")
        else:
            raise serializers.ValidationError("Must include 'phone' and 'password'")

        data["user"] = user
        return data

class ProfileSerializer(serializers.ModelSerializer):
    doctor_code = serializers.CharField(source="doctor.doctor_code", read_only=True, default=None)
    current_password = serializers.CharField(write_only=True, required=False, trim_whitespace=False)

    class Meta:
        model = User
        fields = ["id", "role", "patient_code", "doctor_code", "name", "phone", "email", "date_of_birth", "address", "current_password"]
        read_only_fields = ["id", "role", "patient_code", "doctor_code"]
        extra_kwargs = {"name": {"allow_blank": False}}

    def validate_date_of_birth(self, value):
        if value and value > timezone.localdate():
            raise serializers.ValidationError("Date of birth cannot be in the future.")
        return value

    def validate_address(self, value):
        return value or None

    def validate(self, attrs):
        password = attrs.pop("current_password", "")
        if any(k in attrs and attrs[k] != getattr(self.instance, k) for k in ("phone", "email")):
            if not self.instance.check_password(password):
                raise serializers.ValidationError({"current_password": "Enter your current password to change your phone number or email."})
        return attrs

    def update(self, instance, validated_data):
        changed = {key: value for key, value in validated_data.items() if getattr(instance, key) != value}
        if not changed:
            return instance
        for key, value in changed.items():
            setattr(instance, key, value)
        instance.save(update_fields=list(changed))
        if instance.role == "doctor" and instance.doctor_id:
            doctor = instance.doctor
            fields = []
            for field in ("phone", "email"):
                if field in changed:
                    setattr(doctor, field, changed[field])
                    fields.append(field)
            if "name" in changed:
                doctor.first_name, _, doctor.last_name = instance.name.partition(" ")
                fields.extend(["first_name", "last_name"])
            if fields:
                doctor.save(update_fields=fields)
        return instance


class NewPasswordSerializer(serializers.Serializer):
    new_password = serializers.CharField(write_only=True, min_length=8, trim_whitespace=False)

    def validate_new_password(self, value):
        if value != value.strip():
            raise serializers.ValidationError("Remove spaces at the beginning or end of the password.")
        validate_password(value, self.instance)
        return value


class PasswordChangeSerializer(NewPasswordSerializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_current_password(self, value):
        if not self.instance.check_password(value):
            raise serializers.ValidationError("Current password is incorrect.")
        return value

    def validate(self, attrs):
        if attrs["current_password"] == attrs["new_password"]:
            raise serializers.ValidationError({"new_password": "Choose a different password."})
        return attrs


class RecoveryRequestSerializer(serializers.Serializer):
    phone = serializers.CharField(max_length=15)
    email = serializers.EmailField(max_length=254)
    role = serializers.ChoiceField(choices=["doctor", "patient"])


class RecoveryTokenSerializer(serializers.Serializer):
    uid = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    token = serializers.CharField(max_length=128)
