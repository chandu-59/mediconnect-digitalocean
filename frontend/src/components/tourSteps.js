const patientSteps = [
  ["#book-appointment", "Book an appointment", "Let’s book a visit! Pick a doctor and time, then tell them why you’re coming. You can attach up to three reports or photos."],
  [".appt-toolbar-controls", "Track your appointments", "Need a different time? Search by doctor or booking code. You can reschedule a pending visit in its details. For an approved visit, contact your doctor."],
  [".appt-toolbar .btn-primary", "Your Medi-Kit", "Here’s where you can see which medicines your doctor provided, request a kit or ask for a renewal."],
  ['.nav-links a[href="/my-visits"]', "Visits & prescriptions", "Looking for an old prescription? Open this menu link to see the visits and prescriptions your doctor saved."],
];

const doctorSteps = [
  ['.nav-links a[href="/doctor/availability"]', "Set your working hours", "Let’s start with your hours. Open Availability and set your weekly schedule and visit length so patients can request a time."],
  [".stats-grid", "Your schedule", "How busy is today? Check today’s count, total bookings, completed visits and cancellations here."],
  [".appt-toolbar-controls", "Find an appointment", "Here’s a shortcut. Filter by status to see who’s waiting for approval. You can also filter by date or search by name, phone or code."],
  [".appt-toolbar h3", "Run a consultation", "Approve a request, then choose Start consultation. Add notes and prescriptions, then Save & complete. The first visit creates a case sheet."],
  [".nav-dropdown-trigger", "Patient records", "Open Patients to add someone, check their history or record notes. Need a follow-up? Book it from a completed visit."],
  ['.nav-links a[href="/my-medi-kit"]', "Manage Medi-Kits", "Here’s where you can review requests, record the medicines you provided and track renewals."],
];

const sharedSteps = [
  [".profile-toggle", "Your profile", "Prefer dark mode? You’ll find it here, along with your contact details and password settings."],
  [".notif-bell", "Stay up to date", "This bell shows appointment and Medi-Kit updates. That’s our tour! Tap me on any page and I’ll show you around."],
];

const accountType = [".role-selector", "Choose your role", "Let’s start here. Choose Patient to manage your visits or Doctor to manage your practice."];
const patientPicker = [".patient-picker", "Choose a patient", "Let’s find the right patient. Search by name, phone, email or ID, then select the matching record."];
const patientSearch = ["#patient-search", "Find a patient", "Let’s narrow down the list. Try a name, phone number, email or patient ID."];
const back = ['main a[href="/dashboard"]', "Back to your dashboard", "This link takes you back to your appointments. I’ll meet you on the dashboard!"];

const screens = {
  login: ["Sign-in", [
    accountType,
    ['input[name="phone"]', "Sign in", "Next, enter the phone number and password you registered with, then choose Sign in."],
    [".login-form a", "Forgot your password?", "Here’s where you can request a reset link by email."],
    [".signup-text a", "New here?", "If you’re new, start here to create an account. I can show you that page too!"],
  ]],
  signup: ["Registration", [
    accountType,
    [".login-names", "Your details", "Now add your name, email and phone number. You’ll use that number to sign in."],
    ["#password", "Choose a password", "Use at least eight characters. Want to double-check what you typed? Tap Show."],
    [".login-btn", "Create your account", "One last check! Make sure the button shows the right role. If you already have an account, use Sign in below."],
  ]],
  "/reset-password": ["Password reset", [
    [".login-form input[name=phone]", "Find your account", "Let’s get you back in. Enter the phone number and email you registered with to request a reset link."],
    ["input[name=new_password]", "Choose a password", "Let’s set your new password. Enter it twice, then choose Change password."],
    [".signup-text a", "Return to sign-in", "Once you’ve changed your password, follow me back to sign in."],
  ]],
  "/my-visits": ["Visit history", [
    [".visit-list h1", "Visits and prescriptions", "Looking for a prescription? You’ll find it under the visit it came from. Your newest visit is first."],
    back,
  ]],
  "/my-medi-kit": ["Medi-Kit", [
    [".kit-intro", "Track your kits", "Let’s check your kit’s status. Once your doctor provides it, you can see what’s inside and request a renewal."],
    ["#kit-doctor", "Request a kit", "Need a kit? Choose a doctor you’ve booked with, then select Request Medi-Kit."],
  ]],
  doctorKits: ["Medi-Kit", [
    [".kit-intro", "Review requests", "Let’s start with the pending kit and renewal requests below. Enter the medication details on a request to mark it as provided."],
    patientPicker,
    ["#new-kit-medications", "Record a new kit", "Now enter what you provided. Choose Provide Medi-Kit to add it to the patient’s record."],
  ]],
  "/doctor/availability": ["Availability", [
    [".availability-form h3", "Set weekly hours", "Let’s build your weekly schedule. Pick a day and time range for each day you see patients."],
    [".availability-form input[type=number]", "Appointment length", "How long is each visit? Enter the minutes here, then save your active hours so patients can request a slot."],
    [".availability-list h3", "Check your schedule", "Need to make a change? You can edit or remove weekly hours here."],
    [".override-note", "Change a single day", "Here’s my tip for a one-day change. Special hours replace your usual schedule only for the date you choose."],
  ]],
  "/doctors": ["Doctor directory", [
    [".grid input", "Find a doctor", "Let’s find a doctor! Search by name or speciality, then check their card for availability and ways to get in touch."],
  ]],
  "/patients": ["Patient list", [
    patientSearch,
    [".patient-directory table tbody a", "Open a consultation", "See the patient you’re looking for? Select their name to open the consultation page."],
    [".directory-heading a", "Add a patient", "Can’t find them? Here’s where you can create a patient record."],
  ]],
  "/patients/new": ["New patient", [
    ["#first_name", "Enter the patient’s name", "Let’s start with the patient’s first and last names. You can add a date of birth if you have it."],
    ["#phone", "Contact details", "Next, enter the patient’s phone number. You can leave the email blank."],
    ['main button[type="submit"]', "Save the record", "Save the record to get the patient’s ID. You’ll need it if you add a case sheet."],
  ]],
  "/patients/timeline": ["Patient history", [
    patientSearch,
    [".timeline-patient button", "Review cases", "Want to see more? Choose View Cases to open this patient’s history."],
  ]],
  "/patients/case-sheets/new": ["Case sheet", [
    ["#case-patient-id", "Check the patient ID", "Let’s check that the ID matches the patient before you add any background notes."],
    ['main button[aria-pressed="true"]', "Add notes", "You can type or write by hand. Here’s a tip — typed mode also lets you dictate."],
    ['main button[type="submit"]', "Save the case sheet", "One last look! Review the notes, then save them to the selected patient’s record."],
  ]],
  "/patients/case-sheets/follow-ups": ["Follow-up notes", [
    patientPicker,
    [".followup-grid select", "Choose the case sheet", "Now choose the case and follow-up date. You can link a prescription here too."],
    [".followup-form textarea", "Record the outcome", "Before you save, add the patient’s response, your observations and what you plan to do next."],
  ]],
  "/patients/case-sheets/prescriptions": ["Prescription history", [
    patientPicker,
    [".prescription-controls input", "Find a prescription", "Looking for a particular prescription? Type part of it here to narrow down the results."],
  ]],
  consultation: ["Consultation", [
    [".visit-actions button", "Patient history", "Let’s start with the patient’s earlier visits. You can review them here before recording this consultation."],
    [".top-grid .form-group:nth-child(2) label", "Confirm the appointment", "Before you add notes, let’s check you have the right appointment."],
    ['label[for="visit-summary"]', "Add notes", "Here’s where you choose how to enter your notes for this visit."],
    [".prescriptions-header h3", "Add prescriptions", "Have prescriptions to add? Use one row for each, then review the consultation before saving."],
    [".visit-list h1, .visit-list h2", "Review the visit", "Here’s the saved consultation, along with any prescriptions for this visit."],
    back,
  ]],
  "/unauthorized": ["Account access", [
    ["main a", "Return to MediConnect", "This account can’t open that page. Let me point you back to MediConnect."],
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
