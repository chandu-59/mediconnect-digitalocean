const patientSteps = [
  ["#book-appointment", "Book an appointment", "Let’s pick a doctor and time. Add a note and up to three reports or photos."],
  [".appt-toolbar-controls", "Track your appointments", "Search by doctor or booking code. Reschedule pending visits in the details. For approved visits, contact your doctor."],
  [".appt-toolbar .btn-primary", "Your Medi-Kit", "See your medicines, request a kit or ask for a renewal."],
  ['.nav-links a[href="/my-visits"]', "Visits & prescriptions", "Find past visits and the prescriptions your doctor saved."],
];

const doctorSteps = [
  ['.nav-links a[href="/doctor/availability"]', "Set your working hours", "Let’s set your weekly hours and visit length in Availability."],
  [".stats-grid", "Your schedule", "See today’s count, total bookings, completed visits and cancellations."],
  [".appt-toolbar-controls", "Find an appointment", "Search by name, phone or code. Filter by date or status to find pending requests."],
  [".appt-toolbar h3", "Run a consultation", "Approve a request, then choose Start consultation. Save & complete creates a case sheet on the first visit."],
  [".nav-dropdown-trigger", "Patient records", "Add patients, review their history or record notes. Book follow-ups from completed visits."],
  ['.nav-links a[href="/my-medi-kit"]', "Manage Medi-Kits", "Review requests, record medicines and track renewals."],
];

const sharedSteps = [
  [".profile-toggle", "Your profile", "Update your contact details, change your password or switch to dark mode."],
  [".notif-bell", "Stay up to date", "Check the bell for appointment and Medi-Kit updates. Tap me anytime for another tour."],
];

const accountType = [".role-selector", "Choose your role", "Choose Patient for your visits or Doctor for your practice."];
const patientPicker = [".patient-picker", "Choose a patient", "Search by name, phone, email or ID, then select the patient."];
const patientSearch = ["#patient-search", "Find a patient", "Search by name, phone, email or patient ID."];
const back = ['main a[href="/dashboard"]', "Back to your dashboard", "Follow me back to your appointments."];

const screens = {
  login: ["Sign-in", [
    accountType,
    ['input[name="phone"]', "Sign in", "Use the phone number and password you registered with."],
    [".login-form a", "Forgot your password?", "Request a reset link by email."],
    [".signup-text a", "New here?", "Create an account here. I can guide you through it."],
  ]],
  signup: ["Registration", [
    accountType,
    [".login-names", "Your details", "Add your name, email and phone number. You’ll sign in with your phone number."],
    ["#password", "Choose a password", "Use at least eight characters. Tap Show to check what you typed."],
    [".login-btn", "Create your account", "Check the role on the button. Already registered? Use Sign in below."],
  ]],
  "/reset-password": ["Password reset", [
    [".login-form input[name=phone]", "Find your account", "Enter your registered phone number and email to request a reset link."],
    ["input[name=new_password]", "Choose a password", "Enter your new password twice, then choose Change password."],
    [".signup-text a", "Return to sign-in", "After the reset, sign in with your new password."],
  ]],
  "/my-visits": ["Visit history", [
    [".visit-list h1", "Visits and prescriptions", "Your latest visit is first. Each visit lists its prescriptions."],
    back,
  ]],
  "/my-medi-kit": ["Medi-Kit", [
    [".kit-intro", "Track your kits", "Check your kit’s status. Once it’s ready, see what’s inside or request a renewal."],
    ["#kit-doctor", "Request a kit", "Choose a doctor you’ve booked with, then tap Request Medi-Kit."],
  ]],
  doctorKits: ["Medi-Kit", [
    [".kit-intro", "Review requests", "Enter the medicines on a kit or renewal request to mark it as provided."],
    patientPicker,
    ["#new-kit-medications", "Record a new kit", "Enter the medicines, then select Provide Medi-Kit to save them to the patient’s record."],
  ]],
  "/doctor/availability": ["Availability", [
    [".availability-form h3", "Set weekly hours", "Pick a time range for each day you see patients."],
    [".availability-form input[type=number]", "Appointment length", "Enter the visit length in minutes. Save your hours to open slots for booking."],
    [".availability-list h3", "Check your schedule", "Edit or remove your weekly hours here."],
    [".override-note", "Change a single day", "Special hours replace your usual schedule for the selected date only."],
  ]],
  "/doctors": ["Doctor directory", [
    [".grid input", "Find a doctor", "Search by name or speciality. Each card shows availability and contact options."],
  ]],
  "/patients": ["Patient list", [
    patientSearch,
    [".patient-directory table tbody a", "Open a consultation", "Select a patient’s name to open their consultation."],
    [".directory-heading a", "Add a patient", "If the patient isn’t listed, create a record here."],
  ]],
  "/patients/new": ["New patient", [
    ["#first_name", "Enter the patient’s name", "Enter both first and last names. Date of birth is optional."],
    ["#phone", "Contact details", "Enter the patient’s phone number. Email is optional."],
    ['main button[type="submit"]', "Save the record", "Save to get the patient ID you’ll need for a case sheet."],
  ]],
  "/patients/timeline": ["Patient history", [
    patientSearch,
    [".timeline-patient button", "Review cases", "Choose View Cases to see the patient’s history."],
  ]],
  "/patients/case-sheets/new": ["Case sheet", [
    ["#case-patient-id", "Check the patient ID", "Check that the ID matches the patient before adding notes."],
    ['main button[aria-pressed="true"]', "Add notes", "Type or write by hand. You can also dictate in typed mode."],
    ['main button[type="submit"]', "Save the case sheet", "Review your notes, then save them to the patient’s record."],
  ]],
  "/patients/case-sheets/follow-ups": ["Follow-up notes", [
    patientPicker,
    [".followup-grid select", "Choose the case sheet", "Select a case and follow-up date. Link a prescription if needed."],
    [".followup-form textarea", "Record the outcome", "Note the patient’s response, your observations and next steps."],
  ]],
  "/patients/case-sheets/prescriptions": ["Prescription history", [
    patientPicker,
    [".prescription-controls input", "Find a prescription", "Type part of a prescription to filter this patient’s results."],
  ]],
  consultation: ["Consultation", [
    [".visit-actions button", "Patient history", "Review earlier visits before recording this consultation."],
    [".top-grid .form-group:nth-child(2) label", "Confirm the appointment", "Check that you’ve selected the right appointment."],
    ['label[for="visit-summary"]', "Add notes", "Choose how to enter your notes for this visit."],
    [".prescriptions-header h3", "Add prescriptions", "Use one row per prescription, then review the visit before saving."],
    [".visit-list h1, .visit-list h2", "Review the visit", "Check the saved notes and prescriptions for this visit."],
    back,
  ]],
  "/unauthorized": ["Account access", [
    ["main a", "Return to MediConnect", "This account can’t open the page. Use this link to go back."],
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
  return { title, steps };
}
