const { test, expect } = require("@playwright/test");
const { readFileSync } = require("node:fs");

const password = "local-only-123";
const phone = (id) => (test.info().project.name.includes("iPad") ? "820000000" : "810000000") + id;
const names = ["", "River", "Sky", "Ocean", "Forest", "Meadow", "Garden", "Lake"];
const date = "2036-03-03"; // Monday
const reportName = "Appointment-laboratory-results-" + "1234567890".repeat(5) + ".pdf";

// Use different colours to verify the actual rendered page, even without a PDF plug-in.
function twoPageReport() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 400] >>",
    ...[5, 6].map(id => `<< /Type /Page /Parent 2 0 R /Resources << >> /Contents ${id} 0 R >>`),
    ...["1 0 0", "0 0 1"].map(color => {
      const stream = color + " rg 0 0 300 400 re f\n";
      return `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
    }),
  ];
  let pdf = "%PDF-1.4\n";
  let xref = "xref\n0 7\n0000000000 65535 f \n";
  objects.forEach((object, index) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  return Buffer.from(pdf + xref + `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`);
}

async function checkReport(page, embedded) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 568 });
  const button = page.getByRole("button", { name: "View " + reportName });
  await expect(button).toBeVisible();
  await expect.poll(() => button.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const card = element.closest('tr, [role="dialog"]').getBoundingClientRect();
    return bounds.left >= card.left && bounds.right <= card.right &&
      bounds.top >= card.top && bounds.bottom <= card.bottom && bounds.width > 200;
  })).toBe(true);
  if (embedded) await page.evaluate(() => { window.mediconnectApp = { postMessage() {} }; });
  await button.tap();
  const dialog = page.getByRole("dialog", { name: reportName });
  const canvas = dialog.locator("canvas");
  const pixel = () => canvas.evaluate(el => Array.from(el.getContext("2d").getImageData(10, 10, 1, 1).data));
  await expect(canvas).toBeVisible({ timeout: 12000 });
  expect(await pixel()).toEqual([255, 0, 0, 255]);
  await expect(dialog.locator("a[download]")).toHaveCount(embedded ? 0 : 1);
  await dialog.getByLabel("Next page").tap();
  await expect(canvas).toBeVisible();
  expect(await pixel()).toEqual([0, 0, 255, 255]);
  await dialog.getByLabel("Zoom in").tap();
  await expect(dialog.getByText("150%")).toBeVisible();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(dialog.getByLabel("Close dialog")).toBeInViewport();
  await expect(canvas).toBeInViewport();
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.getByLabel("Previous page").tap();
  await expect(canvas).toBeVisible();
  expect(await pixel()).toEqual([255, 0, 0, 255]);
  await dialog.getByLabel("Close dialog").tap();
  if (embedded) await page.evaluate(() => { delete window.mediconnectApp; });
  await page.setViewportSize(original);
}

async function visit(page, path) {
  if (page.url() !== "about:blank") await page.waitForLoadState("networkidle");
  const response = await page.goto(path);
  expect(response.status(), path).toBe(200);
  await expect(page.locator("main")).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth
  ), { message: "Horizontal overflow at " + path }).toBeLessThanOrEqual(1);
}

async function register(page, id, doctor) {
  await visit(page, doctor ? "/doctor-signup" : "/signup");
  for (const [name, value] of Object.entries({
    first_name: names[id], last_name: "Demo", email: phone(id) + "@example.invalid", phone: phone(id), password
  })) await page.locator("[name=" + name + "]").fill(value);
  await page.locator(".login-btn").click();
  if (!doctor) {
    await expect(page.getByText(/Account created/)).toBeVisible();
    await login(page, id);
  }
  await expect(page).toHaveURL(/dashboard$/);
  return page.evaluate(() => JSON.parse(localStorage.user));
}

async function login(page, id) {
  await page.locator("[name=phone]").fill(phone(id));
  await page.locator("#password").fill(password);
  await page.locator(".login-btn").click();
}

async function save(page, action, endpoint, method = "POST") {
  const response = page.waitForResponse(r => r.request().method() === method && r.url().includes(endpoint), { timeout: 10000 });
  await action();
  const result = await response;
  if (!result.ok()) throw Error(endpoint + " " + result.status() + " " + await result.text());
  return result.status() === 204 ? null : result.json();
}

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", route => new URL(route.request().url()).origin === "http://127.0.0.1:8765"
    ? route.continue() : route.abort());
  page.on("dialog", dialog => dialog.accept());
  page.on("pageerror", error => { throw error; });
});

test("Safari install, icons, standalone mode and native app suppression", async ({ page }) => {
  await visit(page, "/");
  const button = page.getByRole("button", { name: "Add to Home Screen" });
  await expect(page.getByRole("link", { name: /TestFlight/ })).toHaveAttribute("href", "https://testflight.apple.com/join/Sandbox1");
  await button.tap();
  await expect(page.locator("#ios-install-help")).toContainText("Open as Web App");
  await button.tap();
  await expect(page.locator("#ios-install-help")).toBeHidden();
  await expect(page.locator("a[download]")).toHaveCount(0);
  const icon = await page.request.get(await page.locator("link[rel=apple-touch-icon]").getAttribute("href"));
  expect(icon.headers()["content-type"]).toContain("image/png");
  const manifest = await page.request.get(await page.locator("link[rel=manifest]").getAttribute("href"));
  expect(await manifest.json()).toMatchObject({ display: "standalone", start_url: "/" });
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await visit(page, "/doctor-login");
  await expect(page.locator(".install-app")).toHaveCount(0);
});

for (const [role, id] of [["doctor", 9], ["patient", 0]]) {
  test(`Android WebView can finish ${role} login across a deployment`, async ({ page }) => {
    const registration = await page.request.post("/patients/register/", {
      data: { role, first_name: "Update", last_name: "Test", phone: phone(id), password },
    });
    expect(registration.status()).toBe(201);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 14; wv)" });
      window.mediconnectApp = { postMessage() {} };
    });
    await visit(page, role === "doctor" ? "/doctor-login" : "/");

    // The WebView still has the login page, but the server replaced its assets.
    const assets = /\/static\/assets\/.*\.(js|css)$/;
    await page.route(assets, route => route.fulfill({ status: 404 }));
    await login(page, id);
    await expect(page).toHaveURL(/dashboard$/);
    await expect(page.locator(".appointments-table")).toBeVisible();
    await expect(page.locator(".appt-toolbar")).toContainText(
      role === "doctor" ? "Patient Appointments" : "My Appointments"
    );

    // A later, on-demand page should offer recovery without losing the session.
    await page.locator(".menu-toggle").tap();
    await page.getByRole("link", { name: "Medi-Kit", exact: true }).tap();
    const reload = page.getByRole("button", { name: "Reload", exact: true });
    await expect(reload).toBeVisible();
    await page.unroute(assets);
    await reload.tap();
    await expect(page.locator(".medi-kit-page")).toBeVisible();
  });
}

test("native bridge signs in and removes its notification token at logout", async ({ page }) => {
  await page.addInitScript(() => {
    window.mediconnectApp = { postMessage(value) {
      if (JSON.parse(value).userId) this.onmessage({ data: JSON.stringify({ pushToken: "ios:synthetic" }) });
    }};
  });
  await visit(page, "/");
  await expect(page.locator(".install-app")).toHaveCount(0);
  await save(page, () => register(page, 4, true), "/notifications/devices/");
  await page.locator(".menu-toggle").tap();
  await save(page, () => page.locator(".logout-btn").tap(), "/devices/unregister/");
  await expect(page.locator(".login-btn")).toBeVisible();
  await expect(page.locator(".install-app")).toHaveCount(0);
});

test("doctor availability, patient booking, appointment updates, notifications and Medi-Kit", async ({ page: doctor, browser }, info) => {
  const user = await register(doctor, 1, true);
  await visit(doctor, "/doctor/availability");
  const slot = doctor.locator("form").first();
  await slot.locator("input[type=time]").first().fill("09:00");
  await slot.locator("input[type=time]").last().fill("17:00");
  await save(doctor, () => slot.locator("[type=submit]").tap(), "/availabilities/");
  const patient = await browser.newPage({ ...info.project.use, baseURL: "http://127.0.0.1:8765", timezoneId: "Asia/Kolkata" });
  try {
    patient.on("pageerror", error => { throw error; });
    await patient.route("**/*", route => new URL(route.request().url()).origin === "http://127.0.0.1:8765"
      ? route.continue() : route.abort());
    const profile = await register(patient, 2, false);
    await patient.locator("[name=doctor]").selectOption(String(user.doctor_id));
    await patient.locator("[name=scheduled_at]").fill(date + "T10:30");
    await patient.locator("[name=reason]").fill("Sandbox visit");
    const upload = patient.locator("#reports");
    await upload.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
    await patient.locator(".appointment-form [type=submit]").tap();
    await expect(patient.locator(".appointment-form [role=alert]")).toContainText("Choose a PDF");
    await upload.setInputFiles([
      { name: reportName, mimeType: "application/pdf", buffer: twoPageReport() },
      { name: "apple-touch-icon.png", mimeType: "image/png", buffer: readFileSync("../../frontend/public/icons/apple-touch-icon.png") },
      { name: "photo.jpg", mimeType: "image/jpeg", buffer: readFileSync("../../frontend/src/styles/assets/logo.jpg") },
    ]);
    const appointment = await save(patient, () => patient.locator(".appointment-form [type=submit]").tap(), "/appointments/");
    await expect(patient.locator(".whatsapp-btn")).toHaveAttribute("href", new RegExp("^https://wa.me/" + phone(1)));
    await expect(patient.locator(".appointment-details-button")).toContainText("3 files");
    await patient.getByText("View details").tap();
    await expect(patient.getByRole("dialog")).toContainText("Sandbox visit");
    await checkReport(patient, false);
    await patient.getByText(/View apple-touch-icon/).tap();
    await patient.getByRole("dialog", { name: "apple-touch-icon.png" }).waitFor();
    await expect.poll(() => patient.locator('img[alt="apple-touch-icon.png"]').evaluateAll(imgs => imgs[0]?.naturalWidth)).toBeGreaterThan(0);
    await patient.getByLabel("Close dialog").last().tap();
    await patient.route("**/attachments/*/", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    await patient.getByText(/View photo.jpg/).tap();
    const photo = patient.getByRole("dialog", { name: "photo.jpg" });
    await expect(photo.getByRole("alert")).toContainText("Unable to open");
    await photo.getByText("Retry").tap();
    await expect.poll(() => photo.locator("img").evaluateAll(imgs => imgs[0]?.naturalWidth)).toBeGreaterThan(0);
    await photo.getByLabel("Zoom in").tap();
    await expect(photo.getByText("150%")).toBeVisible();
    await photo.getByLabel("Close dialog").tap();
    await patient.getByLabel("Close dialog").tap();
    await visit(doctor, "/dashboard");
    await doctor.locator(".notif-bell").tap();
    await expect(doctor.locator(".notif-item").first()).toContainText("Sky");
    await save(doctor, () => doctor.getByText("Mark all read").tap(), "/read-all/");
    await doctor.locator(".notif-bell").tap();
    await checkReport(doctor, true);
    await doctor.getByText(/View apple-touch-icon/).tap();
    await expect.poll(() => doctor.locator('img[alt="apple-touch-icon.png"]').evaluateAll(imgs => imgs[0]?.naturalWidth)).toBeGreaterThan(0);
    await doctor.getByLabel("Close dialog").tap();
    const endpoint = "/appointments/" + appointment.id + "/";
    const approved = await save(doctor, () => doctor.getByTitle("Approve appointment").tap(), endpoint, "PUT");
    expect(approved.status).toBe("approved");
    await expect(doctor.locator(".appointments-table .badge.approved")).toBeVisible();
    await visit(doctor, "/patients/case-sheets/new");
    await doctor.getByPlaceholder("Patient ID").fill(String(profile.id));
    await doctor.getByText("Scribble", { exact: true }).tap();
    const canvas = doctor.locator("canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    async function draw() {
      await doctor.mouse.move(box.x + 15, box.y + 15);
      await doctor.mouse.down();
      await doctor.mouse.move(box.x + 70, box.y + 55);
      await doctor.mouse.up();
    }
    await draw();
    await doctor.getByText("Undo").tap();
    await expect(doctor.getByText("Save Case Sheet")).toBeDisabled();
    await draw();
    const note = await save(doctor, () => doctor.getByText("Save Case Sheet").tap(), "/casesheets/");
    expect(note.scribble).toContain(".png");
    await visit(doctor, "/patients/" + profile.id + "/complaint");
    await doctor.locator(".dropdown-trigger").tap();
    await doctor.locator(".dropdown-item").first().tap();
    await doctor.locator("#visit-summary").fill("Synthetic summary");
    await doctor.locator(".prescription-row input").first().fill("Sample entry");
    await save(doctor, () => doctor.locator("form [type=submit]").tap(), "/prescriptions/");
    await visit(doctor, "/patients/case-sheets/prescriptions");
    await doctor.locator(".dropdown-trigger").tap();
    await doctor.locator(".dropdown-item").filter({ hasText: "Sky Demo" }).last().tap();
    await expect(doctor.locator(".prescription-list")).toContainText("Sample entry");
    await visit(doctor, "/patients/timeline");
    const record = doctor.locator(".card").filter({ hasText: "Sky Demo" }).filter({ hasText: "ID: " + profile.id }).last();
    await record.getByText("View Cases").tap();
    await record.getByText("View Visits").tap();
    await doctor.getByText("Synthetic summary").tap();
    await expect(doctor.getByRole("dialog", { name: "Visit Details" })).toContainText("Sample entry");
    await visit(patient, "/my-medi-kit");
    await patient.locator("#kit-doctor").selectOption(String(user.doctor_id));
    await save(patient, () => patient.getByText("Request Medi-Kit", { exact: true }).tap(), "/medi-kit/");
    await visit(doctor, "/my-medi-kit");
    await doctor.locator("[id^=medications-]").fill("Synthetic kit");
    await save(doctor, () => doctor.getByText("Mark as provided").tap(), "/fulfill/");
    await patient.reload();
    await expect(patient.getByText(/Synthetic kit/)).toBeVisible();
    await save(patient, () => patient.getByText("Request renewal").tap(), "/medi-kit/");
    await visit(patient, "/dashboard");
    await patient.locator("[name=doctor]").selectOption(String(user.doctor_id));
    await patient.locator("[name=scheduled_at]").fill(date + "T14:30");
    await patient.locator("[name=reason]").fill("Reschedule test");
    const second = await save(patient, () => patient.locator(".appointment-form [type=submit]").tap(), "/appointments/");
    await visit(doctor, "/dashboard");
    const time = doctor.locator("input[type=datetime-local]").last();
    const secondUrl = "/appointments/" + second.id + "/";
    const moved = await save(doctor, async () => {
      await time.focus();
      await time.fill(date + "T15:00");
      await time.blur();
    }, secondUrl, "PUT");
    expect(moved.status).toBe("rescheduled");
    const cancelled = await save(doctor, () => doctor.getByTitle("Cancel appointment").last().tap(), secondUrl, "PUT");
    expect(cancelled.status).toBe("cancelled");
    await visit(patient, "/patients");
    await expect(patient).toHaveURL(/unauthorized$/);
    await visit(doctor, "/dashboard");
    const completed = await save(doctor, () => doctor.getByTitle("Mark as completed").first().tap(), endpoint, "PUT");
    expect(completed.status).toBe("done");
  } finally {
    await patient.close();
  }
});

test("case notes, follow-up, directory, history and direct links", async ({ page }) => {
  await register(page, 3, true);
  await visit(page, "/patients/new");
  await page.locator("#first_name").fill("Test");
  await page.locator("#last_name").fill("Record");
  await page.locator("#phone").fill(phone(5));
  await page.locator("#dob").fill("1990-01-02");
  const profile = await save(page, () => page.getByText("Save Patient").tap(), "/patients/patients/");
  expect(profile.name).toBe("Test Record");
  expect(profile.date_of_birth).toBe("1990-01-02");
  await visit(page, "/patients");
  await page.locator("#patient-search").fill(phone(5));
  await page.getByText("Test Record").tap();
  await expect(page).toHaveURL(/complaint$/);
  await visit(page, "/patients/case-sheets/new");
  await page.getByPlaceholder("Patient ID").fill(String(profile.id));
  await page.locator("textarea").first().fill("Synthetic note");
  const sheet = await save(page, () => page.locator("form [type=submit]").tap(), "/casesheets/");
  await visit(page, "/patients/case-sheets/follow-ups");
  await page.locator("select").first().selectOption(String(profile.id));
  await page.locator("select").nth(1).selectOption(String(sheet.id));
  await page.locator("input[type=date]").fill(date);
  await page.locator("textarea").first().fill("Synthetic follow-up");
  await save(page, () => page.locator("form [type=submit]").tap(), "/followups/");
  await expect(page.locator(".history-list")).toContainText("Synthetic follow-up");
  for (const path of ["/patients/case-sheets/prescriptions", "/patients/timeline", "/doctors"]) {
    await visit(page, path);
    await expect(page.locator("main")).not.toBeEmpty();
  }
});

test("failed login, password display, role selection, session recovery and navigation", async ({ page }) => {
  await visit(page, "/");
  await page.getByRole("button", { name: "Show password" }).tap();
  await expect(page.locator("#password")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).tap();
  await login(page, 8);
  await expect(page.getByRole("alert")).toContainText(/invalid phone/i);
  await page.getByRole("link", { name: "Doctor" }).tap();
  await expect(page.locator("#password")).toHaveValue("");
  await page.evaluate(() => localStorage.setItem("user", "broken"));
  await page.goto("/dashboard");
  await expect(page.locator(".login-btn")).toBeVisible();
});

test("one-day availability override create, edit, delete and menu", async ({ page }) => {
  await register(page, 6, true);
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.getByRole("link", { name: "Availability" }).tap();
  const override = page.locator("form").last();
  const endpoint = "/availability-overrides/";
  await override.locator("input[type=date]").fill(date);
  await override.locator("input[type=time]").first().fill("14:00");
  await override.locator("input[type=time]").last().fill("16:00");
  const row = await save(page, () => override.locator("[type=submit]").tap(), endpoint);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByText("Edit", { exact: true }).tap();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const saveButton = page.getByText("Save", { exact: true });
  await saveButton.scrollIntoViewIfNeeded();
  await expect(saveButton).toBeInViewport({ ratio: 1 });
  await page.locator("table input[type=time]").last().fill("17:30");
  const changed = await save(page, () => page.getByText("Save", { exact: true }).tap(), endpoint, "PATCH");
  expect(changed.end_time).toBe("17:30:00");
  await save(page, () => page.getByText("Delete", { exact: true }).tap(), endpoint + row.id, "DELETE");
  await expect(page.getByText(/No one-day overrides yet/)).toBeVisible();
});

test("failed notification refresh, retry, mobile menu and dictation fallback", async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
  });
  await page.route("**/notifications/", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await register(page, 7, true);
  await page.locator(".notif-bell").tap();
  await expect(page.locator(".notif-panel")).toContainText("Could not refresh");
  await page.locator(".notif-panel").getByText("Retry").tap();
  await expect(page.locator(".notif-panel")).toContainText("all caught up");
  await page.locator(".menu-toggle").tap();
  await page.locator(".nav-dropdown-trigger").tap();
  await page.getByText("New Case Sheet").tap();
  await expect(page.getByText(/use keyboard dictation/)).toBeVisible();
  await expect(page.locator("textarea")).toBeEditable();
});

test("portrait and landscape install flow, iPad desktop mode", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1.15" });
    Object.defineProperty(navigator, "maxTouchPoints", { value: 5 });
  });
  for (const [width, height] of [[320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await visit(page, "/doctor-login");
    await page.getByText("Add to Home Screen", { exact: true }).first().tap();
    await expect(page.locator("#ios-install-help")).toBeVisible();
    await expect(page.locator("a[download]")).toHaveCount(0);
  }
});

test("Android and embedded WebView installation choices remain separate", async ({ browser }) => {
  for (const embedded of [false, true]) {
    const page = await browser.newPage({
      baseURL: "http://127.0.0.1:8765",
      userAgent: embedded ? "Mozilla/5.0 (Linux; Android 14; wv)" : "Mozilla/5.0 (Linux; Android 14)",
    });
    try {
      await visit(page, "/");
      await expect(page.getByText(/TestFlight/)).toHaveCount(0);
      if (embedded) await expect(page.locator(".install-app")).toHaveCount(0);
      else {
        await expect(page.locator("a[download]")).toHaveAttribute("href", "/static/download/mediconnect.apk");
        await page.addInitScript(() => { window.mediconnectApp = { postMessage() {} }; });
        await visit(page, "/");
        await expect(page.locator(".install-app")).toHaveCount(0);
      }
    } finally {
      await page.close();
    }
  }
});
