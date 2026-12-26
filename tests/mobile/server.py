"""Serve a production-style build and a disposable Django database on loopback."""
import os
from pathlib import Path
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = "http://127.0.0.1:8765"


def main(sandbox):
    frontend = ROOT / "frontend"
    dist = sandbox / "dist"
    subprocess.run(
        ["node", "node_modules/vite/bin/vite.js", "build", "--base=/static/",
         "--outDir", str(dist)],
        cwd=frontend, check=True, env={**os.environ, "VITE_API_BASE": ORIGIN,
                                      "VITE_IOS_DOWNLOAD_URL": "https://testflight.apple.com/join/Sandbox1"},
    )
    sys.path.insert(0, str(ROOT / "backend"))
    os.environ.update(DJANGO_ENV="development", ALLOWED_HOSTS="127.0.0.1",
                      FIREBASE_CREDENTIALS_BASE64="", LOG_LEVEL="ERROR",
                      SECRET_KEY=os.urandom(40).hex())
    from unittest.mock import patch
    with patch("dotenv.load_dotenv"):
        from mediconnect import settings
    settings.DATABASES["default"]["NAME"] = sandbox / "db.sqlite3"
    settings.MEDIA_ROOT = sandbox / "media"
    settings.STATIC_ROOT = dist
    settings.TEMPLATES[0]["DIRS"] = [dist]
    settings.STATICFILES_DIRS = []
    settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["login"] = "100/minute"
    os.environ["DJANGO_SETTINGS_MODULE"] = "mediconnect.settings"
    import django
    django.setup()
    from django.core.management import call_command
    call_command("migrate", interactive=False, verbosity=0)
    if "--simulator" in sys.argv:
        from patients.models import User
        from core.models import Doctor
        doctor = Doctor.objects.create(first_name="Sandbox", last_name="Doctor", phone="7000000001")
        User.objects.create_user(phone=doctor.phone, password="sandbox123", role="doctor",
                                 name="Sandbox Doctor", doctor=doctor)
        User.objects.create_user(phone="7000000002", password="sandbox123", role="patient",
                                 name="Sandbox Patient")
    from django.db import connections
    try:
        call_command("runserver", "127.0.0.1:8765", use_reloader=False, use_static_handler=False)
    finally:
        connections.close_all()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    with TemporaryDirectory(prefix="mediconnect-mobile-") as directory:
        main(Path(directory))
