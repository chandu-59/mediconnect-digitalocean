const patientSteps = [
  ["#booking-doctor", "Choose a doctor", "Start here to book a visit. Pick a doctor to see available dates and times, then choose a time that works for you."],
  ["#booking-reason", "Tell your doctor why", "Briefly describe the reason for your visit. This helps your doctor prepare."],
  ["#reports", "Share reports if needed", "Attach up to three reports or photos, then press Book appointment to request your time. You can also book without files."],
  [".appt-toolbar-controls", "Track your appointments", "Search by doctor or booking code. Awaiting approval means your doctor still needs to confirm. Open appointment details to request changes on WhatsApp."],
  [".appt-toolbar .btn-primary", "Your Medi-Kit", "Check which medicines your doctor provided, request a kit or ask for a renewal."],
  ['.nav-links a[href="/my-visits"]', "Visits & prescriptions", "Open Visits & prescriptions in the menu to see past visits and prescriptions saved by your doctor."],
];

const doctorSteps = [
  ['.nav-links a[href="/doctor/availability"]', "Set your working hours", "Open Availability in the menu. Set your weekly hours and appointment length so patients can request a time."],
  [".stats-grid", "See your schedule at a glance", "Check today’s appointment count and your totals for all bookings, completed visits and cancellations."],
  [".appt-toolbar-controls", "Find an appointment", "Search by name, phone or code. Filter by date or status to find requests awaiting approval."],
  [".appt-toolbar h3", "Run a consultation", "Approve a request here, then choose Start consultation. Add notes and prescriptions and select Save & complete. The first visit creates a case sheet for you."],
  [".nav-dropdown-trigger", "Patient records", "Open Patients to add someone, review a patient’s history or record follow-up notes. You can schedule a follow-up from a completed appointment."],
  ['.nav-links a[href="/my-medi-kit"]', "Manage Medi-Kits", "Review requests for medicines, record what you provided and track renewals."],
];

const sharedSteps = [
  [".profile-toggle", "Your profile", "Update your contact details, change your password or switch to dark mode here."],
  [".notif-bell", "Stay up to date", "Check the bell for appointment and Medi-Kit updates. Tap the little doctor on any page for a tour of that screen."],
];

const accountType = [".role-selector", "Choose your role", "Select Patient to manage your visits or Doctor to manage your practice."];
const patientPicker = [".patient-picker", "Choose a patient", "Search by name, phone, email or ID, then select the matching patient."];
const patientSearch = ["#patient-search", "Find a patient", "Enter a name, phone number, email or patient ID to narrow the list."];
const back = ['main a[href="/dashboard"]', "Back to your dashboard", "Return here to manage your appointments."];

const screens = {
  login: ["Sign-in", [
    accountType,
    ['input[name="phone"]', "Sign in", "Enter the phone number and password you registered with, then choose Sign in."],
    [".login-form a", "Forgot your password?", "Use this link to request a password reset by email."],
    [".signup-text a", "New here?", "Create an account here if you haven’t registered yet."],
  ]],
  signup: ["Registration", [
    accountType,
    [".login-names", "Your details", "Enter your name and email. Use a phone number you can remember for signing in."],
    ["#password", "Choose a password", "Use at least eight characters. Tap Show to check your password before submitting."],
    [".login-btn", "Create your account", "Check the role on the button before creating your account. Already registered? Use Sign in below."],
  ]],
  "/reset-password": ["Password reset", [
    [".login-form input[name=phone]", "Find your account", "Enter the phone number and email you registered with, then request a reset link."],
    ["input[name=new_password]", "Choose a password", "Enter your new password twice, then choose Change password."],
    [".signup-text a", "Return to sign-in", "Once you’ve changed your password, follow this link to sign in again."],
  ]],
  "/my-visits": ["Visit history", [
    [".visit-list h1", "Visits and prescriptions", "Your doctor’s saved visits appear here, newest first. Each visit lists its prescriptions."],
    back,
  ]],
  "/my-medi-kit": ["Medi-Kit", [
    [".kit-intro", "Track your kits", "Check the status of a kit here. Once your doctor provides it, you can review its contents and request a renewal."],
    ["#kit-doctor", "Request a kit", "Choose a doctor you’ve booked with, then select Request Medi-Kit."],
  ]],
  doctorKits: ["Medi-Kit", [
    [".kit-intro", "Review requests", "Pending kit and renewal requests appear below. Enter the medication details on a request to mark it as provided."],
    patientPicker,
    ["#new-kit-medications", "Record a new kit", "Enter what you provided and select Provide Medi-Kit to add it to the patient’s record."],
  ]],
  "/doctor/availability": ["Availability", [
    [".availability-form h3", "Set weekly hours", "Choose a day and a time range. Repeat for each day you see patients."],
    [".availability-form input[type=number]", "Appointment length", "Enter the length of a visit in minutes. Save active hours to let patients request open slots."],
    [".availability-list h3", "Check your schedule", "Edit or remove existing weekly hours here."],
    [".override-note", "Change a single day", "Special hours replace your regular schedule for the date you select."],
  ]],
  "/doctors": ["Doctor directory", [
    [".grid input", "Find a doctor", "Search by name or speciality. Check the doctor’s card for availability and contact options."],
  ]],
  "/patients": ["Patient list", [
    patientSearch,
    [".patient-directory table tbody a", "Open a consultation", "Select a patient’s name to open their consultation page."],
    [".directory-heading a", "Add a patient", "If the patient isn’t listed, create a record here."],
  ]],
  "/patients/new": ["New patient", [
    ["#first_name", "Enter the patient’s name", "Both first and last names are required. Add a date of birth if you have it."],
    ["#phone", "Contact details", "Enter the patient’s phone number. Email is optional."],
    ['main button[type="submit"]', "Save the record", "Save the patient to get their ID. You can use that ID to add a case sheet."],
  ]],
  "/patients/timeline": ["Patient history", [
    patientSearch,
    [".timeline-patient button", "Review cases", "Choose View Cases to expand this patient’s history."],
  ]],
  "/patients/case-sheets/new": ["Case sheet", [
    ["#case-patient-id", "Check the patient ID", "Make sure the ID matches the patient before adding background notes."],
    ['main button[aria-pressed="true"]', "Add notes", "Choose typed or handwritten notes. You can also dictate in typed mode."],
    ['main button[type="submit"]', "Save the case sheet", "Review the notes and save them to the selected patient’s record."],
  ]],
  "/patients/case-sheets/follow-ups": ["Follow-up notes", [
    patientPicker,
    [".followup-grid select", "Choose the case sheet", "Select the case, then set the follow-up date and link a prescription if needed."],
    [".followup-form textarea", "Record the outcome", "Add the patient’s response, your observations and the next plan before saving."],
  ]],
  "/patients/case-sheets/prescriptions": ["Prescription history", [
    patientPicker,
    [".prescription-controls input", "Find a prescription", "Type part of a prescription to filter this patient’s results."],
  ]],
  consultation: ["Consultation", [
    [".visit-actions button", "Patient history", "Review earlier visits before you record this consultation."],
    [".top-grid .form-group:nth-child(2) label", "Confirm the appointment", "Check that you’re recording notes for the right appointment."],
    ['label[for="visit-summary"]', "Add notes", "Choose how to enter your consultation notes."],
    [".prescriptions-header h3", "Add prescriptions", "Add a row for each prescription, then review the consultation before saving."],
    [".visit-list h1, .visit-list h2", "Review the visit", "Check the saved consultation and any prescriptions for this visit."],
    back,
  ]],
  "/unauthorized": ["Account access", [
    ["main a", "Return to MediConnect", "This account can’t open that page. Use this link to return to the app."],
  ]],
};

// Only include controls present in the current form, including empty and read-only states.
export function screenTour(pathname, doctor) {
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  let screen = screens[path];
  if (path === "/dashboard") screen = ["Dashboard", [...(doctor ? doctorSteps : patientSteps), ...sharedSteps]];
  if (path === "/" || path === "/doctor-login") screen = screens.login;
  if (path === "/signup" || path === "/doctor-signup") screen = screens.signup;
  if (path === "/my-medi-kit" && doctor) screen = screens.doctorKits;
  if (path.endsWith("/complaint")) screen = screens.consultation;

  if (!screen) return null;
  const [title, choices] = screen;
  const steps = choices.filter(([selector]) => document.querySelector(selector));
  if (!steps.length) return null;
  return { title, steps, label: path === "/dashboard" ? (doctor ? "Doctor" : "Patient") : title };
}
