# MediConnect 

MediConnect is a minimal full‑stack template for a clinic: manage **Patients, Doctors, Availability, Appointments**, and contact doctors via **WhatsApp**.

- Backend: **Django + Django REST Framework** (SQLite in dev)
- Frontend: **React + Vite**

## Quick Start

### 1) Backend
```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate  |  macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py createsuperuser  # optional
python manage.py runserver  # runs at http://127.0.0.1:8000
```

### 2) Frontend
Use Node.js 22.13 or later in the 22.x series, or Node.js 24 or later.

```bash
cd ../frontend
npm install
cp .env.example .env
npm run dev  # usually http://127.0.0.1:5173
```

Open the app in the browser. The frontend expects the API at `http://127.0.0.1:8000` by default.

## Patient, doctor and appointment IDs

- Patient IDs use the month the ID was issued in IST. The seventh patient in December 2026 is `MHP_261207`. The first in January 2027 is `MHP_270101`.
- Doctor IDs start at `MHD_01` and continue across months. Both serials use at least two digits and expand past 99.
- For a visit on 5 January 2027, patient `MHP_261207` receives `MHA_2701051207`. The last four digits are the patient's issue month and serial. A repeated code gets a sequence suffix beginning with `02`. Rescheduling keeps the original ID.

The public IDs are separate from numeric database keys. Existing patients receive IDs in the migration month, in database ID order, because historical registration dates are unavailable. Existing appointments use their scheduled date at migration. Previous booking codes remain searchable. Visits without a linked patient use `0000` for the patient portion.

## My profile

Open the profile icon beside the notification bell to edit your name, phone, email, date of birth and optional address. Clear the address and save to remove it. Changing your sign-in phone number or recovery email requires your current password. Doctors' names and contact details also update on their doctor records. The address stays private to the account.

The dark mode switch applies immediately and is remembered in this browser. Changing your password signs you out and invalidates outstanding refresh tokens. Existing access tokens on other devices can remain valid until they expire (up to 15 minutes).

Apply migration `patients.0003_user_address` before running the updated app.

## Medi-Kit

Patients can request a kit from a doctor with whom they have a non-cancelled appointment. The selected doctor sees the request in Medi-Kit, enters medication details, and marks the kit as provided. Patients can then request renewal from the same doctor. The tracker shows the latest request, fulfillment date, and medication details; fulfilling a renewal replaces the previous medication details.

Run `python manage.py migrate` in `backend` before using this feature.

## iOS and iPadOS

See [iOS installation, native builds and sandbox tests](ios/README.md). The login page offers Safari Home Screen instructions and can show a public TestFlight or App Store link.

## Appointment booking

Patients open **Book appointment** on the dashboard and choose a doctor to see the next three available dates and the number of openings on each. The arrows show earlier or later dates. All booking times use India Standard Time (IST).

While a request awaits approval, patients can open **Appointment details** or **View details** and select **Reschedule appointment**. The patient can send only `scheduled_at` to `PATCH /appointments/{id}/`. The new slot determines the duration. The booking keeps its ID, reason and attachments, and the doctor receives a notification. The request remains pending with status `rescheduled`. Patients contact the doctor to change approved visits.

Doctors can set **Slot duration (minutes)** for each weekly window and one-day override in **Availability**. The default is 15 minutes. Slots start at the beginning of the window and must end by closing time. One-day overrides replace weekly hours for that date. If all overrides on a date are inactive, the doctor is unavailable that day.

Bookings keep their original duration when hours change or a doctor reschedules them. A 15-minute visit moved to 12:10 occupies the time until 12:25, blocking both 12:00 and 12:15 on a 15-minute schedule. Another visit can start exactly when the first ends. Cancelling releases the occupied time.

Migration `core.0021_configurable_slot_duration` sets existing availability windows and visits to 15 minutes.

## Finding appointments and patients

The dashboard shows today's appointments and future visits in chronological order, followed by older visits with the most recent first. Dates and rescheduling use IST. When a doctor changes the time of an active appointment, the new time is automatically approved and the patient is notified, even if the original time was already approved. Both roles can filter by date and status, search by booking code, and change the page size. Doctors can also search by patient name or phone. Patients can search by doctor name. The doctor's totals cover the full schedule even when filters are active.

Doctors can search by name, phone, email or ID in the directory, timeline, case sheets, follow-ups, prescription history and Medi-Kit. **View Cases** fetches the selected patient's history on demand. The case sheet form still accepts a manually entered patient ID.

The frontend uses these read endpoints. Search terms travel in JSON request bodies to keep them out of URLs.

| Endpoint | Purpose |
| --- | --- |
| `POST /appointments/search/` | Search the signed-in user's appointments. Supports `period` (`all`, `today`, `upcoming`, `past`) and `status` (`scheduled`, `approved`, `rescheduled`, `done`, `cancelled`). Doctors also receive `stats`. |
| `POST /patients/search/` | Doctor-only directory search. Set `compact` to `true` for just ID, name and phone. |
| `GET /doctors/choices/` | Active doctor IDs, names and specialities for booking. |

Both search endpoints accept `search`, `page` (starting at 1) and `page_size` (1–50, default 20). They return `results`, `page`, `pages` and `count`. The dashboard requests 10 appointments by default. The original list endpoints still return arrays.

## Appointment attachments

In **Book appointment**, patients can add files together or separately. Each selected file appears under **Attachments** with its size and a remove button. Files upload when the patient submits the booking.

On the dashboard, patients can tap **View details** to see the files attached to a booking. Doctors can open files under the patient's name. Images and PDFs open inside MediConnect with zoom controls and pinch gestures. Scroll through multi-page PDFs continuously. Password-protected PDFs prompt for the document password. The viewer loads PDF.js and its supporting files from the app itself.

Review `python manage.py migrate --plan` before deploying. If `core.0018_remove_chiefcomplaint_voice_note` is pending, it deletes legacy voice files and drops their database field. Preserve those files and the database together before running that migration. The container entrypoint runs pending migrations by default. The new attachment feature requires `core.0020_appointment_attachment`. Patients may include up to three PDF, JPEG or PNG files of up to 5 MiB each when booking. Reports are stored in a separate database table and deleted with the appointment. Include their size and privacy requirements when planning database storage, backups and retention.

Appointment responses contain file metadata. The authenticated download endpoint checks the booking patient or assigned doctor before returning bytes. File extension, size and signature checks do not perform malware scanning. No files selected before this feature were saved by the old form.

## Android app

[`android/`](android/README.md) contains an Android app that opens the deployed MediConnect site. It includes build and install instructions.

## Notes
- WhatsApp linking uses `https://wa.me/<digits>?text=...`.
- For production, use Postgres, HTTPS, authentication, and stricter CORS.
- Copy `backend/.env.example` and `frontend/.env.example` before running locally.
- The backend requires Django 5.1 and the pinned Django REST Framework packages.
- API authentication uses JWT access and refresh tokens. The frontend refreshes expired access tokens automatically.
- The login pages offer **Install app**, which adds MediConnect to the phone's home screen. It requires HTTPS (or `localhost`). The app name and icons are in `frontend/public/`.
- Android browsers also get **Download Android app**, which serves `frontend/public/download/mediconnect.apk`. Native Android and configured iOS apps support phone notifications.

## First visits and follow-ups

Run `python manage.py migrate` in `backend` before serving this version. Migration `core.0023_consultation_appointment` adds a link between each new consultation and its booking. Earlier notes remain in history with their recorded dates. The migration leaves their appointment links empty because the previous records do not identify a unique booking.

1. Doctors set working hours under **Availability**. Patients choose an open time and submit a request.
2. The doctor approves the request and selects **Start consultation** on the dashboard. **Patient history** opens alongside the visit form.
3. **Save & complete** records the visit, prescriptions and appointment status together. It creates the first case sheet if needed. A completed booking without linked notes offers **Add visit notes**. Check history first for older appointments.
4. **Schedule follow-up** creates a new approved booking for the agreed time and sends a notification. **Follow-up notes** records outcomes for the existing case.
5. Patients can open **Visits & prescriptions**. To request a time change or cancellation, use the WhatsApp link in appointment details. The doctor makes the change.

## Password recovery

Set `PASSWORD_RESET_ORIGIN` to the public HTTPS website origin, for example `https://clinic.example.org`. Configure `DEFAULT_FROM_EMAIL`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER` and `EMAIL_HOST_PASSWORD` in the server environment. Use STARTTLS on port 587 by default. For implicit TLS on port 465 set `EMAIL_USE_TLS=false` and `EMAIL_USE_SSL=true`. Keep live credentials out of version control and restart the backend after changes.

**Forgot password?** uses the phone, role and email on the account. Links expire after 30 minutes and cannot be reused after changing the password. Without an HTTPS origin, SMTP host and sender, the request screen directs users to the clinic. Test delivery to a controlled inbox before rollout.
