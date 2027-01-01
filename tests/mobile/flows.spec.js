const { test, expect } = require("@playwright/test");
const { readFileSync } = require("node:fs");

const password = "local-only-123";
const phone = (id) => String((test.info().project.name.includes("iPad") ? 8200000000 : 8100000000) + id);
const names = ["", "River", "Sky", "Ocean", "Forest", "Meadow", "Garden", "Lake", "", "", "Rain"];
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

async function openBooking(page) {
  await expect(page.locator(".appointment-form")).toHaveCount(0);
  await page.locator("#book-appointment").tap();
  await expect(page.getByRole("dialog", { name: "Book appointment" })).toBeVisible();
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
  const viewport = dialog.locator(".report-viewport");
  const canvas = dialog.locator("canvas").first();
  const second = dialog.getByLabel("Page 2 of 2");
  const pixel = (target = canvas) => target.evaluate(el => Array.from(el.getContext("2d").getImageData(10, 10, 1, 1).data));
  await expect(canvas).toBeVisible({ timeout: 12000 });
  expect(await pixel()).toEqual([255, 0, 0, 255]);
  await expect(dialog.locator("a[download]")).toHaveCount(embedded ? 0 : 1);
  await viewport.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(second).toBeInViewport();
  expect(await pixel(second)).toEqual([0, 0, 255, 255]);
  async function pinch(from, to) {
    await viewport.evaluate((el, [start, end]) => {
      const rect = el.getBoundingClientRect();
      for (const [type, distance] of [["touchstart", start], ["touchmove", end], ["touchend", 0]]) {
        const touches = distance ? [-1, 1].map(sign => ({
          clientX: rect.left + rect.width / 2 + sign * distance / 2,
          clientY: rect.top + rect.height / 2,
        })) : [];
        el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { touches }));
      }
    }, [from, to]);
  }
  await pinch(60, 120);
  await expect(dialog.getByText("200%")).toBeVisible();
  await pinch(120, 60);
  await expect(dialog.getByText("100%")).toBeVisible();
  await dialog.getByLabel("Zoom in").tap();
  await expect(dialog.getByText("150%")).toBeVisible();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(dialog.getByLabel("Close dialog")).toBeInViewport();
  await expect(viewport).toBeInViewport();
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await viewport.evaluate(el => { el.scrollTop = 0; });
  await expect(canvas).toBeInViewport();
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

const babyDoctor = page => page.getByRole("button", { name: "Tour with the baby doctor" });

async function consent(page) {
  const prompt = page.getByRole("dialog", { name: "Want a quick tour?" });
  await expect(prompt.locator(".tour-panel")).toBeInViewport({ ratio: 1 });
  await expect(prompt.locator(".tour-host.wave")).toBeVisible();
  await expect(prompt.locator(".tour-host img")).toHaveJSProperty("naturalWidth", 768);
  await expect(page.locator(".tour-doctor")).toBeHidden();
  await expect(page.locator(".tour-ring")).toHaveCount(0);
  await prompt.getByRole("button", { name: "Start tour" }).tap();
}

async function skipTour(page) {
  const tour = page.getByRole("dialog", { name: "Dashboard tour" });
  await tour.getByRole("button", { name: "Skip tour" }).tap();
  await expect(tour).toHaveCount(0);
}

async function register(page, id, doctor) {
  await visit(page, doctor ? "/doctor-signup" : "/signup");
  for (const [name, value] of Object.entries({
    first_name: names[id] || "Session", last_name: "Demo", email: phone(id) + "@example.invalid", phone: phone(id), password
  })) await page.locator("[name=" + name + "]").fill(value);
  await page.locator(".login-btn").click();
  if (!doctor) {
    await expect(page.getByText(/Account created/)).toBeVisible();
    await login(page, id);
  }
  await expect(page).toHaveURL(/dashboard$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return page.evaluate(() => JSON.parse(localStorage.user));
}

async function login(page, id) {
  await expect(page.locator(".login-btn")).toHaveText(/Sign in as/);
  await page.locator("[name=phone]").fill(phone(id));
  await page.locator("#password").fill(password);
  await page.locator(".login-btn").click();
}

async function selectPatient(page, patient) {
  await page.getByRole("button", { name: "Select a patient" }).tap();
  const dialog = page.getByRole("dialog", { name: "Select a patient" });
  await dialog.getByRole("searchbox").fill(patient.phone);
  await dialog.getByRole("button", { name: new RegExp(patient.patient_code + "\\)") }).tap();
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
    await expect(babyDoctor(page)).toBeVisible();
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

test.describe("Android WebView session", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36" });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.mediconnectApp = { postMessage(value) { this.userId = JSON.parse(value).userId; } };
    });
  });

  for (const [role, id] of [["doctor", 38], ["patient", 39]]) {
    test(`returning ${role} can decline or accept a tour despite previous bookings`, async ({ page }) => {
      const credentials = { phone: phone(id), password };
      const registration = await page.request.post("/patients/register/", {
        data: { ...credentials, role, first_name: "Returning", last_name: "Demo" },
      });
      expect(registration.status()).toBe(201);
      const login = await page.request.post("/patients/login/", { data: credentials });
      const { user, access, refresh } = await login.json();
      await page.route("**/appointments/overview/", route => route.fulfill({
        json: { has_appointments: true, has_completed: true, has_hours: true },
      }));
      await visit(page, "/");
      await page.evaluate(({ user, access, refresh }) => {
        localStorage.setItem("setup-dismissed-" + user.id, "yes");
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("token", access);
        localStorage.setItem("refresh", refresh);
      }, { user, access, refresh });
      await page.reload();
      const tour = page.getByRole("dialog", { name: "Dashboard tour" });
      const guide = babyDoctor(page);
      await expect(guide).toBeInViewport({ratio: 1});
      await expect(tour).toHaveCount(0);
      await guide.tap();
      await page.getByRole("button", {name: "Not now"}).tap();
      await expect(guide).toBeFocused();
      await expect(tour).toHaveCount(0);
      await guide.tap();
      await consent(page);
      await expect(tour.getByRole("heading")).toHaveText(role === "doctor" ? "Set your working hours" : "Book an appointment");
      await skipTour(page);
      await page.reload();
      await expect(page.locator(".appointments-table")).toBeVisible();
      await expect(tour).toHaveCount(0);
      await page.getByRole("button", { name: "Open menu" }).tap();
      await page.getByRole("button", { name: "Dashboard tour", exact: true }).tap();
      await consent(page);
      await expect(tour.locator(".tour-ring")).toBeInViewport({ ratio: 1 });
      await skipTour(page);
      await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
    });
  }

  for (const [role, id] of [["doctor", 13], ["patient", 14]]) {
    test(`${role} stays signed in through Back and relaunch until Logout`, async ({ page }) => {
      const registration = await page.request.post("/patients/register/", {
        data: { role, first_name: "Back", last_name: "Test", phone: phone(id), password },
      });
      expect(registration.status()).toBe(201);
      await visit(page, "/");
      const initialHistory = await page.evaluate(() => history.length);
      await page.getByRole("link", { name: "Doctor" }).tap();
      await page.getByRole("link", { name: "Create an account" }).tap();
      if (role === "patient") await page.getByRole("link", { name: "Patient" }).tap();
      await page.getByRole("link", { name: "Sign in" }).tap();
      await expect(page.locator(".login-btn")).toHaveText("Sign in as " + role);
      await login(page, id);
      await expect(page.locator(".appointments-table")).toBeVisible();
      expect(await page.evaluate(() => history.length)).toBe(initialHistory);
      const userId = await page.evaluate(() => window.mediconnectApp.userId);
      expect(userId).toBeTruthy();

      await page.locator(".menu-toggle").tap();
      await page.getByRole("link", { name: "Medi-Kit", exact: true }).tap();
      await expect(page.locator(".medi-kit-page")).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/dashboard$/);
      await expect(page.locator(".appointments-table")).toBeVisible();
      for (const path of ["/", "/doctor-login", "/signup", "/doctor-signup"]) {
        await page.goto(path);
        await expect(page.locator(".appointments-table")).toBeVisible();
        expect(await page.evaluate(() => window.mediconnectApp.userId)).toBe(userId);
      }

      await page.locator(".menu-toggle").tap();
      await save(page, () => page.locator(".logout-btn").tap(), "/api/token/blacklist/");
      await expect(page.locator(".login-btn")).toBeVisible();
      await page.goBack();
      await expect(page.locator(".login-btn")).toBeVisible();
      expect(await page.evaluate(() => window.mediconnectApp.userId)).toBeNull();
    });
  }

  test("access renewal survives an outage and expires at the original 30-day deadline", async ({ page }) => {
    await page.clock.install();
    await register(page, 15, false);
    await expect(page.locator(".appointments-table")).toBeVisible();
    const original = await page.evaluate(() => localStorage.refresh);
    const claims = token => JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
    const { exp, iat } = claims(original);
    expect(exp - iat).toBe(30 * 86400);

    // Several dashboard requests encounter the same expired access token.
    await page.evaluate(() => localStorage.token = "expired");
    await page.route("**/api/token/refresh/", route => route.fulfill({ status: 503 }));
    await page.reload();
    await expect(page.getByText(/Failed to load appointments/)).toBeVisible();
    expect(await page.evaluate(() => localStorage.refresh)).toBe(original);
    await page.unroute("**/api/token/refresh/");
    let renewals = 0;
    page.on("request", request => { if (request.url().endsWith("/api/token/refresh/")) renewals++; });
    await page.goto("/");
    await expect(page.locator(".appointments-table")).toBeVisible();
    const renewed = await page.evaluate(() => localStorage.refresh);
    expect(renewals).toBe(1);
    expect(renewed).not.toBe(original);
    expect(claims(renewed).exp).toBe(exp);

    await page.clock.fastForward(24 * 86400000);
    await page.clock.fastForward(5 * 86400000);
    await expect(page.locator(".appointments-table")).toBeVisible();
    await page.clock.fastForward(86400000);
    await expect(page.locator(".login-btn")).toBeVisible();
    expect(await page.evaluate(() => [localStorage.user, localStorage.token, localStorage.refresh]))
      .toEqual([undefined, undefined, undefined]);
    await page.goto("/dashboard");
    await expect(page.locator(".login-btn")).toBeVisible();
  });
});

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

test("an expired time disappears and clears the selection while booking", async ({ page }) => {
  await page.clock.install({ time: new Date(date + "T08:59:00+05:30") });
  await page.addInitScript(() => {
    localStorage.user = JSON.stringify({ id: 1, role: "patient" });
    localStorage.token = "synthetic";
    localStorage.refresh = "test." + btoa(JSON.stringify({ exp: Date.now() / 1000 + 3600 })) + ".test";
  });
  await page.route("**/doctors/choices/", route => route.fulfill({ json: [{ id: 1, first_name: "Test", last_name: "Doctor" }] }));
  await page.route("**/appointments/overview/", route => route.fulfill({ json: { has_appointments: false } }));
  await page.route("**/appointments/search/", route => route.fulfill({ json: { results: [], page: 1, pages: 1, count: 0 } }));
  await page.route("**/notifications/", route => route.fulfill({ json: { notifications: [], unread_count: 0 } }));
  const slots = [date + "T09:00:00+05:30", date + "T09:15:00+05:30"];
  let requests = 0;
  await page.route("**/available-slots/", route => route.fulfill({
    json: { today: date, days: [{ date, slots: slots.slice(requests++) }], next: null },
  }));
  await visit(page, "/dashboard");
  await openBooking(page);
  const form = page.locator(".appointment-form");
  await form.locator("select").selectOption("1");
  await form.getByText("9:00 AM").tap();
  await expect(form.locator("[type=submit]")).toBeEnabled();
  await page.clock.fastForward(61000);
  await expect(form.getByText("9:00 AM")).toHaveCount(0);
  await expect(form.getByText("9:15 AM")).toBeVisible();
  await expect(form.locator("[type=submit]")).toBeDisabled();
});

test("patient can recover from a slot taken during booking", async ({ page }) => {
  async function account(role, number) {
    const credentials = { phone: number, password };
    const registration = await page.request.post("/patients/register/", {
      data: { ...credentials, role, first_name: "Booking", last_name: "Test" },
    });
    expect(registration.status()).toBe(201);
    const login = await page.request.post("/patients/login/", { data: credentials });
    const { user, access } = await login.json();
    return { user, headers: { Authorization: "Bearer " + access } };
  }
  const doctor = await account("doctor", phone(11));
  const other = await account("patient", phone(12));
  const doctorId = doctor.user.doctor_id;
  await register(page, 10, false);
  await openBooking(page);
  const form = page.locator(".appointment-form");
  const submit = form.locator("[type=submit]");
  const select = form.getByLabel("Doctor", { exact: true });
  await select.selectOption(String(doctorId));
  await expect(form.getByText(/No open slots/)).toBeVisible();
  await expect(submit).toBeDisabled();
  await select.selectOption("");
  const schedule = await page.request.post("/availability-overrides/", {
    headers: doctor.headers, data: { date, start_time: "09:00", end_time: "18:00" },
  });
  expect(schedule.status()).toBe(201);
  await page.route("**/available-slots/", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await select.selectOption(String(doctorId));
  await form.getByText("Retry").tap();
  await form.getByText("9:15 AM").tap();
  await expect(form.getByLabel("Next dates")).toBeHidden();
  for (const width of [320, 390, 768, 1366]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await form.evaluate(el => el.scrollWidth - el.clientWidth), "booking width " + width).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await form.getByLabel("Reason").fill("Follow-up");
  await form.locator("#reports").setInputFiles({ name: reportName, mimeType: "application/pdf", buffer: twoPageReport() });
  const selected = form.getByRole("list", { name: "Selected attachments" });
  await expect(selected).toContainText(reportName);
  await form.locator("#reports").setInputFiles({ name: "extra.pdf", mimeType: "application/pdf", buffer: twoPageReport() });
  await expect(selected.getByRole("listitem")).toHaveCount(2);
  expect(await form.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await selected.getByRole("button", { name: "Remove extra.pdf" }).tap();
  await expect(selected.getByRole("listitem")).toHaveCount(1);
  const taken = await page.request.post("/appointments/", {
    headers: other.headers, data: { doctor: doctorId, scheduled_at: date + "T09:15:00+05:30" },
  });
  expect(taken.status()).toBe(201);
  await submit.tap();
  await expect(form.getByRole("alert")).toContainText("no longer available");
  await expect(submit).toBeDisabled();
  await expect(form.getByText("35 slots")).toBeVisible();
  await expect(form.getByText("9:15 AM")).toHaveCount(0);
  await form.getByText("9:45 AM").tap();
  const booked = await save(page, () => submit.tap(), "/appointments/");
  expect(booked.reason).toBe("Follow-up");
  expect(booked.attachments).toHaveLength(1);
  expect(booked.attachments[0].name).toBe(reportName);
  expect(booked.scheduled_at).toBe(date + "T09:45:00+05:30");

  const nextDay = "2036-03-04";
  const tomorrow = await page.request.post("/availability-overrides/", {
    headers: doctor.headers, data: { date: nextDay, start_time: "10:00", end_time: "11:00" },
  });
  expect(tomorrow.status()).toBe(201);
  await page.getByRole("button", { name: "Appointment details" }).tap();
  const reschedule = page.getByRole("button", { name: "Reschedule appointment" });
  await reschedule.tap();
  const picker = page.getByRole("dialog", { name: "Reschedule appointment" });
  const confirm = picker.getByRole("button", { name: "Confirm new time" });
  await expect(confirm).toBeDisabled();
  await picker.getByRole("button", { name: /Tuesday/ }).tap();
  await picker.getByText("10:15 AM", { exact: true }).tap();
  expect(await picker.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const endpoint = "/appointments/" + booked.id + "/";
  const moved = await save(page, () => confirm.tap(), endpoint, "PATCH");
  expect(moved.status).toBe("rescheduled");
  expect(moved.scheduled_at).toBe(nextDay + "T10:15:00+05:30");
  expect(moved.attachments).toEqual(booked.attachments);
  await expect(page.locator(".dashboard-guide")).toContainText(/10:15\s*am/i);
  await expect(page.locator(".booking-confirmation")).toContainText(/Rescheduled to.*10:15/i);
  await expect(page.locator(".appointments-table .badge")).toContainText("awaiting approval");
  await page.getByText("View details").tap();
  await reschedule.tap();
  await picker.getByText("9:45 AM", { exact: true }).tap();
  // Let the server see the approval before the patient's next notification poll.
  await page.route("**/notifications/", route => route.fulfill({ json: { notifications: [], unread_count: 0 } }));
  const approval = await page.request.patch(endpoint, { headers: doctor.headers, data: { status: "approved" } });
  expect(approval.status()).toBe(200);
  await confirm.tap();
  await expect(page.getByRole("alert")).toContainText("can no longer be rescheduled");
  await expect(page.locator(".dashboard-guide")).toContainText("Approved");
  await expect(page.locator(".dashboard-guide")).toContainText(/10:15\s*am/i);
  await expect(page.locator(".appointments-table .badge")).toHaveText("Approved");
  await page.getByText("View details").tap();
  await expect(reschedule).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Ask your doctor on WhatsApp/ })).toBeVisible();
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
    await openBooking(patient);
    await patient.locator("[name=doctor]").selectOption(String(user.doctor_id));
    const dates = patient.getByRole("group", { name: "Available dates" });
    const times = patient.getByRole("group", { name: "Available times" });
    const submit = patient.locator(".appointment-form [type=submit]");
    await expect(patient.locator("input[type=datetime-local]")).toHaveCount(0);
    await expect(submit).toBeDisabled();
    await expect(dates.getByRole("button", { name: /Monday/ })).toHaveCount(3);
    const nextMonday = dates.getByRole("button").nth(1);
    const dayLabel = await nextMonday.getAttribute("aria-label");
    await nextMonday.tap();
    await times.getByText("10:30 AM").tap();
    await expect(submit).toBeEnabled();
    await patient.getByLabel("Next dates").tap();
    await expect(submit).toBeDisabled();
    await expect(nextMonday).not.toHaveAttribute("aria-label", dayLabel);
    await patient.getByLabel("Previous dates").tap();
    await expect(nextMonday).toHaveAttribute("aria-label", dayLabel);
    await nextMonday.tap();
    await times.getByText("10:30 AM").tap();
    await patient.locator("[name=reason]").fill("Sandbox visit");
    const upload = patient.locator("#reports");
    await upload.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
    await patient.locator(".appointment-form [type=submit]").tap();
    await expect(patient.locator(".appointment-form [role=alert]")).toContainText("Choose a PDF");
    await patient.getByRole("button", { name: "Remove invalid.png" }).tap();
    await expect(patient.locator(".appointment-form [role=alert]")).toHaveCount(0);
    await upload.setInputFiles([
      { name: reportName, mimeType: "application/pdf", buffer: twoPageReport() },
      { name: "apple-touch-icon.png", mimeType: "image/png", buffer: readFileSync("../../frontend/public/icons/apple-touch-icon.png") },
      { name: "photo.jpg", mimeType: "image/jpeg", buffer: readFileSync("../../frontend/src/styles/assets/logo.jpg") },
    ]);
    const appointment = await save(patient, () => patient.locator(".appointment-form [type=submit]").tap(), "/appointments/");
    await expect(patient.locator(".booking-confirmation")).toContainText(appointment.appointment_code);
    expect(appointment.appointment_code).toBe("MHA_" +
      appointment.scheduled_at.slice(2, 10).replaceAll("-", "") + profile.patient_code.slice(6));
    expect(appointment.scheduled_at).toMatch(/T10:30:00\+05:30$/);
    await expect(dates).toBeHidden();
    await expect(patient.locator(".appointment-details-button")).toContainText("3 files");
    const doctorCell = patient.locator('.appointments-table td[data-label="Doctor"]');
    expect(await doctorCell.evaluate(cell => Math.abs(
      cell.getBoundingClientRect().right - cell.querySelector(".appt-code").getBoundingClientRect().right
    )), "Booking code aligns with the doctor name").toBeLessThanOrEqual(1);
    const bookingSearch = patient.getByRole("searchbox");
    await bookingSearch.tap();
    await bookingSearch.fill(appointment.appointment_code);
    await expect(bookingSearch).toHaveValue(appointment.appointment_code);
    await expect(patient.getByText("1 matching appointment")).toBeVisible();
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
    await expect(patient.getByLabel("Close dialog")).toHaveCount(1);
    await patient.getByLabel("Close dialog").tap();
    await expect(patient.getByLabel("Close dialog")).toHaveCount(0);
    await visit(doctor, "/dashboard");
    await doctor.locator(".notif-bell").tap();
    await expect(doctor.locator(".notif-item").first()).toContainText("Sky");
    await save(doctor, () => doctor.getByText("Mark all read").tap(), "/read-all/");
    await doctor.locator(".notif-bell").tap();
    const reason = doctor.locator(".appt-patient .appt-reason");
    await expect(reason).toHaveText("Sandbox visit");
    expect(await reason.evaluate(el => el.parentElement.clientWidth - el.clientWidth),
      "Visit reason spans the card without squeezing the patient name").toBeLessThanOrEqual(1);
    await checkReport(doctor, true);
    await doctor.getByText(/View apple-touch-icon/).tap();
    await expect.poll(() => doctor.locator('img[alt="apple-touch-icon.png"]').evaluateAll(imgs => imgs[0]?.naturalWidth)).toBeGreaterThan(0);
    await doctor.getByLabel("Close dialog").tap();
    const endpoint = "/appointments/" + appointment.id + "/";
    const approved = await save(doctor, () => doctor.getByTitle("Approve appointment").tap(), endpoint, "PATCH");
    expect(approved.status).toBe("approved");
    await expect(doctor.locator(".appointments-table .badge.approved")).toBeVisible();
    await visit(doctor, "/patients/case-sheets/new");
    await doctor.getByPlaceholder("Patient ID").fill(profile.patient_code);
    await doctor.getByText("Handwritten Notes", { exact: true }).tap();
    const canvas = doctor.locator("canvas");
    await canvas.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    async function draw() {
      const box = await canvas.boundingBox();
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
    await save(doctor, () => doctor.locator("form [type=submit]").tap(), "/chiefcomplaints/");
    await visit(doctor, "/patients/case-sheets/prescriptions");
    await selectPatient(doctor, profile);
    await expect(doctor.locator(".prescription-list")).toContainText("Sample entry");
    const histories = [];
    doctor.on("request", request => {
      if (/patients-timeline\/|patients\/\d+\/timeline\//.test(request.url())) histories.push(request.url());
    });
    await visit(doctor, "/patients/timeline");
    await doctor.getByRole("searchbox").fill(profile.phone);
    const record = doctor.locator(".card").filter({ hasText: "Sky Demo" }).filter({ hasText: "ID: " + profile.patient_code }).last();
    await expect(record.getByText("View Cases")).toBeVisible();
    expect(histories).toHaveLength(0);
    await record.getByText("View Cases").tap();
    await expect(record.getByText("View Visits")).toBeVisible();
    await record.getByText("Hide Cases").tap();
    await record.getByText("View Cases").tap();
    await record.getByText("View Visits").tap();
    expect(histories).toHaveLength(1);
    expect(histories[0]).toContain("/patients/" + profile.id + "/timeline/");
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
    await openBooking(patient);
    await patient.locator("[name=doctor]").selectOption(String(user.doctor_id));
    await nextMonday.tap();
    await expect(times.getByText("10:30 AM")).toHaveCount(0);
    await times.getByText("Afternoon").tap();
    await times.getByText("2:30 PM", { exact: true }).tap();
    await patient.locator("[name=reason]").fill("Reschedule test");
    const second = await save(patient, () => patient.locator(".appointment-form [type=submit]").tap(), "/appointments/");
    await visit(doctor, "/dashboard");
    const time = doctor.locator("input[type=datetime-local]").last();
    const secondUrl = "/appointments/" + second.id + "/";
    const moved = await save(doctor, async () => {
      await time.focus();
      await time.fill(second.scheduled_at.slice(0, 10) + "T15:00");
      await time.blur();
    }, secondUrl, "PATCH");
    expect(moved.status).toBe("approved");
    const doctorRow = doctor.locator(".appointments-table tbody tr").filter({hasText: second.appointment_code});
    await expect(doctorRow.locator(".badge")).toHaveText("Approved");
    await expect(doctorRow.getByText("Start consultation")).toBeVisible();
    await expect(doctorRow.getByTitle("Approve appointment")).toHaveCount(0);
    await visit(patient, "/dashboard");
    const patientRow = patient.locator(".appointments-table tbody tr").filter({hasText: second.appointment_code});
    await expect(patientRow.locator(".badge")).toHaveText("Approved");
    await expect(patientRow).toContainText(/3:00\s*pm/i);
    const cancelled = await save(doctor, () => doctor.getByTitle("Cancel appointment").last().tap(), secondUrl, "PATCH");
    expect(cancelled.status).toBe("cancelled");
    await visit(patient, "/patients");
    await expect(patient).toHaveURL(/unauthorized$/);
    await visit(doctor, "/dashboard");
    const completed = await save(doctor, () => doctor.getByTitle("Mark as completed").first().tap(), endpoint, "PATCH");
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
  expect(profile.patient_code).toMatch(/^MHP_[0-9]{6,}$/);
  await page.locator("#patient-search").fill(profile.patient_code);
  await expect(page.locator(".search-results")).toHaveAttribute("aria-busy", "false");
  await page.getByRole("link", { name: "Test Record" }).tap();
  await expect(page).toHaveURL(/complaint$/);
  await visit(page, "/patients/case-sheets/new");
  await selectPatient(page, profile);
  await expect(page.getByPlaceholder("Patient ID")).toHaveValue(profile.patient_code);
  await page.locator("textarea").first().fill("Synthetic note");
  const sheet = await save(page, () => page.locator("form [type=submit]").tap(), "/casesheets/");
  await visit(page, "/patients/case-sheets/follow-ups");
  await selectPatient(page, profile);
  await page.locator("select").first().selectOption(String(sheet.id));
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
  await override.getByLabel("Slot duration (minutes)").fill("20");
  const row = await save(page, () => override.locator("[type=submit]").tap(), endpoint);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByText("20 min", { exact: true })).toBeVisible();
  await page.getByText("Edit", { exact: true }).tap();
  await page.locator("table").getByLabel("Slot duration (minutes)").fill("30");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const saveButton = page.getByText("Save", { exact: true });
  await saveButton.scrollIntoViewIfNeeded();
  await expect(saveButton).toBeInViewport({ ratio: 1 });
  await page.locator("table input[type=time]").last().fill("17:30");
  const changed = await save(page, () => page.getByText("Save", { exact: true }).tap(), endpoint, "PATCH");
  expect(changed.end_time).toBe("17:30:00");
  expect(changed.slot_minutes).toBe(30);
  await save(page, () => page.getByText("Delete", { exact: true }).tap(), endpoint + row.id, "DELETE");
  await expect(page.getByText(/No special hours yet/)).toBeVisible();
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

test("dashboard filters, pagination and retries keep the doctor's totals", async ({ page }) => {
  const doctor = await register(page, 16, true);
  const headers = { Authorization: "Bearer " + await page.evaluate(() => localStorage.token) };
  const createPatient = await page.request.post("/patients/patients/", {
    headers, data: { name: "Searchable Example", phone: phone(17) },
  });
  expect(createPatient.status()).toBe(201);
  const patient = await createPatient.json();
  const schedule = await page.request.post("/availability-overrides/", {
    headers, data: { date, start_time: "09:00", end_time: "18:00" },
  });
  expect(schedule.status()).toBe(201);
  let appointment;
  for (let i = 0; i < 6; i++) {
    const response = await page.request.post("/appointments/", {
      headers, data: {
        patient: patient.id, doctor: doctor.doctor_id, status: i === 5 ? "approved" : "scheduled",
        scheduled_at: date + "T" + (10 + i) + ":00:00+05:30",
      },
    });
    expect(response.status()).toBe(201);
    appointment = await response.json();
  }

  await visit(page, "/dashboard");
  await page.setViewportSize({ width: 320, height: 568 });
  const rows = page.locator(".appointments-table tbody tr");
  const total = page.locator(".stat-card").filter({ hasText: "Total" });
  await expect(total).toContainText("6");
  await page.getByLabel("Show", { exact: true }).selectOption("5");
  await expect(rows).toHaveCount(5);
  await page.getByRole("navigation", { name: "Appointments - top" }).getByText("Next").tap();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Approved");
  const search = page.getByRole("searchbox");
  await search.fill("no patient matches this");
  await expect(page.getByText("No matching appointments.")).toBeVisible();
  await search.fill(patient.phone);
  await expect(rows).toHaveCount(5);
  await page.getByLabel("Appointment status").selectOption("approved");
  await expect(rows).toHaveCount(1);
  await expect(total).toContainText("6");
  await page.getByLabel("Appointment dates").selectOption("past");
  await expect(page.getByText("No matching appointments.")).toBeVisible();
  await page.getByText("Clear filters").tap();
  await expect(rows).toHaveCount(5);
  await page.route("**/appointments/search/", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await search.fill(appointment.appointment_code);
  await page.getByText("Retry", { exact: true }).tap();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Approved");
  await expect.poll(() => page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth
  )).toBeLessThanOrEqual(1);
});

test("notification polling sleeps while hidden and resumes immediately", async ({ page }) => {
  await page.clock.install();
  let calls = 0;
  await page.route("**/notifications/", route => {
    calls++;
    return route.fulfill({ json: { notifications: [], unread_count: 0 } });
  });
  await register(page, 18, false);
  await expect.poll(() => calls).toBe(1);
  await page.locator(".notif-bell").tap();
  await expect(page.locator(".notif-panel")).toContainText("all caught up");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(61000);
  expect(calls).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => calls).toBe(2);
});

test("navigation and slow searches keep content stable and respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await register(page, 19, true);
  const dashboard = page.locator(".appointments-table");
  await expect(dashboard).toBeVisible();
  const header = await page.getByRole("banner").elementHandle();
  const mainTop = () => page.locator("main").evaluate(el => el.offsetTop);
  const before = await mainTop();
  await page.getByRole("button", { name: "Open menu" }).tap();
  await expect(page.locator("#primary-menu")).toBeVisible();
  await page.locator(".nav-dropdown-trigger").tap();
  const link = page.getByRole("link", { name: "Patient List" });
  await expect(link).toBeInViewport();
  expect(await mainTop()).toBe(before);

  let releasePage, releaseSearch;
  const loadingPage = new Promise(resolve => { releasePage = resolve; });
  const loadingSearch = new Promise(resolve => { releaseSearch = resolve; });
  const chunk = "**/PatientsPage-*.js";
  await page.route(chunk, async route => {
    await loadingPage;
    await route.continue();
  });
  await page.route("**/patients/search/", async route => {
    const search = route.request().postDataJSON().search;
    if (search) await loadingSearch;
    const results = search ? [] : [{ id: 1, name: "Example Patient" }];
    await route.fulfill({ json: { results, count: results.length, page: 1, pages: 1 } });
  });
  try {
    await Promise.all([page.waitForRequest(chunk), link.tap()]);
    await expect(dashboard).toBeVisible();
    await expect(page.locator(".route-loading")).toHaveCount(0);
    releasePage();
    const results = page.locator(".search-results");
    await expect(results).toContainText("Example Patient");
    expect(await header.evaluate(el => el.isConnected)).toBe(true);
    await page.getByRole("searchbox").fill("unmatched");
    await expect(results).toHaveAttribute("aria-busy", "true");
    await expect(results).toHaveAttribute("inert", "");
    await expect(results.locator("table")).toBeVisible();
    releaseSearch();
    await expect(results).toContainText("No matching patients.");
    await expect(results).toHaveAttribute("aria-busy", "false");
  } finally {
    releasePage();
    releaseSearch();
  }

  const animation = () => page.locator("main").evaluate(el => getComputedStyle(el).animationName);
  expect(await animation()).toBe("page-enter");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(animation).toBe("none");
  expect(await page.locator("#primary-menu").evaluate(el => getComputedStyle(el).transitionDuration)).toBe("0s");

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("link", { name: "Dashboard" }).tap();
  await expect(dashboard).toBeVisible();
  await expect(page.locator(".menu-toggle")).toBeHidden();
  const search = page.getByRole("searchbox");
  const width = await search.evaluate(el => el.offsetWidth);
  await search.fill("unmatched");
  await expect(page.getByText("No matching appointments.")).toBeVisible();
  expect(await search.evaluate(el => el.offsetWidth)).toBe(width);
});

test("read notifications stay collapsed until requested", async ({ page }) => {
  let unread = true;
  await page.route("**/notifications/read-all/", route => {
    unread = false;
    return route.fulfill({ status: 204 });
  });
  await page.route("**/notifications/", route => route.fulfill({ json: {
    unread_count: unread ? 1 : 0,
    notifications: Array.from({ length: 20 }, (_, i) => ({
      id: 20 - i, message: "Update " + i, is_read: i > 0 || !unread,
      kind: "appointment_status", created_at: "2026-01-01T12:00:00Z",
    })),
  } }));
  await register(page, 20, true);
  const bell = page.locator(".notif-bell");
  await bell.tap();
  const rows = page.locator(".notif-item");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Update 0");
  await page.getByText("Mark all read").tap();
  await expect(page.getByText("You're all caught up.")).toBeVisible();
  await expect(rows).toHaveCount(0);
  const history = page.getByRole("button", { name: /Recent read notifications/ });
  await expect(history).toContainText("(20)");
  await history.tap();
  await expect(rows).toHaveCount(20);
  await bell.tap();
  await bell.tap();
  await expect(history).toHaveAttribute("aria-expanded", "false");
  await expect(rows).toHaveCount(0);
});

test("rescheduling between slots hides both overlapping times on the booking screen", async ({ page, browser }, info) => {
  const doctor = await register(page, 21, true);
  const headers = { Authorization: "Bearer " + await page.evaluate(() => localStorage.token) };
  await visit(page, "/doctor/availability");
  const weekly = page.locator("form").first();
  await weekly.locator("input[type=time]").first().fill("12:00");
  await weekly.locator("input[type=time]").last().fill("13:00");
  await expect(weekly.getByLabel("Slot duration (minutes)")).toHaveValue("15");
  await save(page, () => weekly.locator("[type=submit]").tap(), "/availabilities/");

  const patient = await browser.newPage({ ...info.project.use, baseURL: "http://127.0.0.1:8765", timezoneId: "Asia/Kolkata" });
  try {
    await patient.route("**/*", route => new URL(route.request().url()).origin === "http://127.0.0.1:8765"
      ? route.continue() : route.abort());
    await register(patient, 22, false);
    const chooseDay = async () => {
      await openBooking(patient);
      await patient.locator("[name=doctor]").selectOption(String(doctor.doctor_id));
      await patient.getByRole("group", { name: "Available dates" }).getByRole("button").nth(1).tap();
    };
    await chooseDay();
    const times = patient.locator(".slot-times button");
    await expect(times).toHaveText(["12:00 PM", "12:15 PM", "12:30 PM", "12:45 PM"]);
    await times.first().tap();
    await patient.locator("[name=reason]").fill("Test booking");
    const booking = await save(patient, () => patient.locator(".appointment-form [type=submit]").tap(), "/appointments/");
    for (const minute of ["05", "10"]) {
      const response = await page.request.patch("/appointments/" + booking.id + "/", {
        headers, data: { status: "rescheduled", scheduled_at: booking.scheduled_at.slice(0, 10) + "T12:" + minute + ":00+05:30" },
      });
      expect(response.status()).toBe(200);
      expect((await response.json()).status).toBe("approved");
      await patient.reload();
      await expect(patient.locator(".dashboard-guide")).toContainText("Approved");
      await chooseDay();
      await expect(times).toHaveText(["12:30 PM", "12:45 PM"]);
    }
  } finally {
    await patient.close();
  }
});

test("profile edits, appearance, password change and sign-in", async ({ page }) => {
  await register(page, 23, false);
  await page.setViewportSize({ width: 320, height: 568 });
  const open = page.getByRole("button", { name: "My profile" });
  const dialog = page.getByRole("dialog", { name: "My profile" });
  await open.tap();
  await dialog.getByRole("switch", { name: "Dark mode" }).tap();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await dialog.getByLabel("Full name").fill("Updated Name");
  await dialog.getByLabel("Date of birth").fill("1990-01-02");
  await dialog.getByLabel("Address").fill("12 Example Street");
  await dialog.getByText("Save changes").tap();
  await expect(dialog.getByText("Profile saved.")).toBeVisible();
  await expect(page.getByRole("banner")).toContainText("Updated Name");
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await open.tap();
  await expect(dialog.getByLabel("Address")).toHaveValue("12 Example Street");
  await dialog.getByRole("button", { name: "Password", exact: true }).tap();
  await dialog.getByLabel("Current password").fill(password);
  await dialog.getByLabel("New password", { exact: true }).fill("updated-example-123");
  await dialog.getByLabel("Confirm new password").fill("wrong-password");
  await dialog.getByText("Change password").tap();
  await expect(dialog.getByRole("alert")).toContainText("do not match");
  await dialog.getByLabel("Confirm new password").fill("updated-example-123");
  await dialog.getByText("Change password").tap();
  await page.locator("[name=phone]").fill(phone(23));
  await page.locator("#password").fill("updated-example-123");
  await page.locator(".login-btn").tap();
  await open.tap();
  await dialog.getByRole("switch").tap();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await dialog.getByLabel("Close dialog").tap();
  await expect(dialog).toHaveCount(0);
});

test("doctors can change their sign-in number and clear a private address", async ({ page }) => {
  await register(page, 24, true);
  await page.setViewportSize({ width: 1280, height: 800 });
  const open = page.getByRole("button", { name: "My profile" });
  await open.tap();
  const dialog = page.getByRole("dialog", { name: "My profile" });
  await dialog.getByLabel("Phone number").fill(phone(25));
  await dialog.getByLabel("Current password to change sign-in number").fill(password);
  await dialog.getByLabel("Address").fill("Example address");
  const submit = dialog.getByText("Save changes");
  await submit.tap();
  await expect(dialog.getByText("Profile saved.")).toBeVisible();
  await expect(dialog.getByLabel("Current password to change sign-in number")).toHaveCount(0);
  await dialog.getByLabel("Address").fill("");
  const result = await save(page, () => submit.tap(), "/patients/profile/", "PATCH");
  expect(result.address).toBeNull();
  expect(result.phone).toBe(phone(25));
  await dialog.getByRole("switch").tap();
  await expect(dialog).toHaveCSS("background-color", "rgb(23, 36, 56)");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".dashboard-grid")).toHaveCSS("background-color", "rgb(11, 19, 34)");
  await page.locator(".logout-btn").click();
  await page.getByRole("link", { name: "Doctor", exact: true }).click();
  await expect(page.locator(".login-btn")).toHaveText("Sign in as doctor");
  await login(page, 25);
  await expect(page).toHaveURL(/dashboard$/);
});


test("guided first visit, prescription history and scheduling a follow-up", async ({page: doctor, browser}, info) => {
  const account = await register(doctor, 30, true);
  await doctor.getByRole("link", {name:"Set working hours"}).tap();
  const schedule = doctor.locator("form").first();
  await schedule.locator("input[type=time]").first().fill("09:00");
  await schedule.locator("input[type=time]").last().fill("12:00");
  await save(doctor, () => schedule.locator("[type=submit]").tap(), "/availabilities/");
  const patient = await browser.newPage({ ...info.project.use, baseURL: "http://127.0.0.1:8765", timezoneId:"Asia/Kolkata" });
  try {
    await patient.route("**/*", route => new URL(route.request().url()).origin === "http://127.0.0.1:8765"
      ? route.continue() : route.abort());
    await register(patient, 31, false);
    await expect(patient.getByRole("button", { name: "Take a dashboard tour" })).toBeVisible();
    await openBooking(patient);
    await patient.locator("#booking-doctor").selectOption(String(account.doctor_id));
    await patient.getByText("9:15 AM", {exact:true}).tap();
    await patient.locator("#booking-reason").fill("First consultation");
    const booking = await save(patient, () => patient.locator(".appointment-form [type=submit]").tap(), "/appointments/");
    await expect(patient.locator(".dashboard-guide")).toContainText("Awaiting approval");
    await patient.getByText("Appointment details", {exact:true}).tap();
    await expect(patient.getByRole("dialog").getByRole("link", {name:/WhatsApp/})).toHaveAttribute("href", /^https:\/\/wa.me/);
    await visit(doctor,"/dashboard");
    await save(doctor, () => doctor.getByTitle("Approve appointment").tap(), "/appointments/" + booking.id + "/", "PATCH");
    await doctor.getByText("Start consultation", {exact:true}).tap();
    await expect(doctor.locator(".form-support-text")).toContainText("First consultation");
    await doctor.locator("#visit-summary").fill("Internal note");
    await babyDoctor(doctor).tap();
    await consent(doctor);
    await doctor.getByText("Skip tour").tap();
    await expect(doctor.locator("#visit-summary")).toHaveValue("Internal note");
    await doctor.locator(".prescription-row input").first().fill("Sample prescription");
    await doctor.getByRole("button", {name:"Patient history"}).tap();
    await expect(doctor.getByRole("dialog")).toContainText("No visits recorded");
    await doctor.getByLabel("Close dialog").tap();
    await save(doctor, () => doctor.getByText("Save & complete").tap(), "/chiefcomplaints/");
    await expect(doctor.getByText("Consultation completed")).toBeVisible();
    await doctor.getByRole("link", {name:"Back to dashboard"}).tap();
    await expect(doctor.locator(".appointments-table")).toContainText("Completed");
    await doctor.getByText("View consultation").tap();
    await expect(doctor.locator(".visit-record")).toContainText("Internal note");
    await visit(patient,"/my-visits");
    await expect(patient.locator(".visit-record")).toContainText("Sample prescription");
    await expect(patient.locator(".visit-record")).not.toContainText("Internal note");
    await visit(doctor, "/dashboard");
    await doctor.getByText("Schedule follow-up").tap();
    await doctor.getByText("10:00 AM", {exact:true}).tap();
    await save(doctor, () => doctor.getByText("Confirm follow-up").tap(), "/appointments/");
    await visit(patient, "/dashboard");
    await expect(patient.locator(".dashboard-guide")).toContainText("Approved");
  } finally {
    await patient.close();
  }
});


test("password recovery keeps the role, confirms a password and clears the link fragment", async ({ page }) => {
  await visit(page, "/doctor-login");
  await page.getByText("Forgot password?").tap();
  await expect(page.locator("form")).toContainText("doctor account");
  await page.locator("[name=phone]").fill(phone(32));
  await page.locator("[name=email]").fill("test@example.org");
  await page.route("**/patients/password-reset/", route => route.fulfill({status:204}));
  await page.locator(".login-btn").tap();
  await expect(page.getByRole("status")).toContainText("check your email");
  await visit(page, "/reset-password#uid=1&token=test&role=doctor");
  await expect(page).toHaveURL(/reset-password\?role=doctor$/);
  await page.locator("[name=new_password]").fill(password);
  await page.locator("[name=confirm]").fill("different");
  await page.locator(".login-btn").tap();
  await expect(page.getByRole("alert")).toContainText("do not match");
  await page.locator("[name=confirm]").fill(password);
  await page.route("**/patients/password-reset/confirm/", route => {
    expect(route.request().postDataJSON()).toEqual({uid:"1",token:"test",new_password:password});
    return route.fulfill({status:204});
  });
  await page.locator(".login-btn").tap();
  await expect(page.getByRole("status")).toContainText("Password changed");
  await page.getByText("Back to doctor sign in").tap();
  await expect(page.locator(".login-btn")).toHaveText("Sign in as doctor");
});


test("baby doctor greets once, then stays behind the Tour tab across pages", async ({ page }) => {
  await visit(page, "/");
  const guide = babyDoctor(page);
  const character = guide.locator(".baby-doctor");
  await expect(character).toBeVisible();
  await expect(guide.locator(".doctor-pose img")).toHaveJSProperty("naturalWidth", 768);

  // Sample the same positions without relying on the speed of the test device.
  const sample = time => character.evaluate((el, ms) => {
    for (const animation of el.getAnimations({subtree: true})) {
      animation.pause();
      animation.currentTime = ms;
    }
    const pose = el.querySelector(".doctor-pose").getBoundingClientRect();
    const hands = getComputedStyle(el.querySelector(".doctor-hands"));
    return { top: pose.top, hands: hands.opacity };
  }, time);
  const greeting = await sample(450);
  const resting = await sample(3500);
  expect(greeting.hands).toBe("0");
  expect(resting.hands).toBe("1");
  expect(resting.top).toBeGreaterThan(greeting.top + 10);
  await page.getByRole("link", { name: "Create an account" }).tap();
  await expect(page.getByLabel("First name")).toBeVisible();
  await expect(character).toBeVisible();
  expect(await character.evaluate(el => el.getAnimations({ subtree: true }).some(a => a.playState === "running"))).toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => sample(0)).toEqual(resting);
});

test("baby doctor tours stay on the current screen and preserve form entries", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({width: 320, height: 568});
  await visit(page, "/");
  const doctor = babyDoctor(page);
  await expect(doctor).toBeInViewport({ratio: 1});
  const signUp = await page.getByRole("link", {name: "Create an account"}).boundingBox();
  expect(signUp.x + signUp.width).toBeLessThanOrEqual((await doctor.boundingBox()).x);
  expect(await doctor.evaluate(el => el.getAnimations({subtree: true}).length)).toBe(0);
  await page.locator("[name=phone]").fill("9988776655");
  await doctor.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Want a quick tour?")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(doctor).toBeFocused();
  await doctor.tap();
  await consent(page);
  await expect(page.getByRole("heading", { name: "Choose your role" })).toBeVisible();
  const host = page.getByRole("dialog").locator(".tour-host");
  await expect(host).toBeVisible();
  expect(await host.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByText("Skip tour").tap();
  await expect(page.locator("[name=phone]")).toHaveValue("9988776655");
  for (const path of ["/doctor-login", "/signup", "/doctor-signup", "/reset-password", "/unauthorized"]) {
    await checkPageTour(page, path);
  }
});

async function checkPageTour(page, path) {
  await visit(page, path);
  const guide = babyDoctor(page);
  await expect(guide).toBeInViewport({ratio: 1});
  await guide.tap();
  await consent(page);
  const tour = page.getByRole("dialog");
  await expect(tour.locator(".tour-ring")).toBeInViewport({ratio: 1});
  await tour.getByText("Skip tour").tap();
  await expect(guide).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(path);
}

test("baby doctor tours cover doctor and patient pages without leaving the form", async ({ page }) => {
  await register(page, 40, true);
  for (const path of ["/my-medi-kit", "/doctor/availability", "/patients", "/patients/timeline",
    "/patients/case-sheets/new", "/patients/case-sheets/prescriptions", "/patients/case-sheets/follow-ups",
    "/doctors", "/patients/new"]) {
    await checkPageTour(page, path);
  }
  await page.locator("#first_name").fill("Draft");
  await babyDoctor(page).tap();
  await consent(page);
  await page.getByText("Next", {exact:true}).tap();
  await page.getByText("Next", {exact:true}).tap();
  await page.getByText("Finish", {exact:true}).tap();
  await expect(page.locator("#first_name")).toHaveValue("Draft");
  await page.locator(".menu-toggle").tap();
  await page.locator(".logout-btn").tap();
  await expect(page.locator(".login-btn")).toBeVisible();
  await register(page, 41, false);
  await checkPageTour(page, "/my-visits");
  await checkPageTour(page, "/my-medi-kit");
});

for (const doctor of [false, true]) {
  test(`${doctor ? "doctor" : "patient"} dashboard tour highlights controls, skips and replays`, async ({ page }) => {
    await page.setViewportSize({width: 320, height: 568});
    await register(page, doctor ? 37 : 36, doctor);
    const tour = page.getByRole("dialog", {name:"Dashboard tour"});
    const replay = page.getByRole("button", {name:"Take a dashboard tour"});
    const next = tour.getByRole("button", {name:"Next", exact:true});
    const count = doctor ? 8 : 6;
    const first = doctor ? "Set your working hours" : "Book an appointment";
    await expect(tour).toHaveCount(0);
    await babyDoctor(page).tap();
    await consent(page);
    await expect(tour.getByRole("heading")).toHaveText(first);
    await expect(tour.getByRole("button", { name: "Back" })).toHaveCount(0);
    const firstScrollY = await page.evaluate(() => window.scrollY);
    await next.tap();
    await expect(tour).toContainText(`Step 2 of ${count}`);
    // Both patient controls already have room for the guide at this size.
    if (!doctor) expect(await page.evaluate(() => window.scrollY)).toBe(firstScrollY);
    await tour.getByText("Back", {exact:true}).tap();
    await expect(tour.getByRole("heading")).toHaveText(first);
    await skipTour(page);
    await visit(page, "/dashboard");
    await expect(tour).toHaveCount(0);
    await replay.tap();
    await consent(page);
    for (let i = 1; i <= count; i++) {
      await expect(tour).toContainText(`Step ${i} of ${count}`);
      const host = tour.locator(i === count ? ".tour-host.wave" : ".tour-host.guide");
      await expect(host).toBeVisible();
      await expect(host.locator("img")).toHaveJSProperty("naturalWidth", 768);
      await expect(host).toBeInViewport({ratio: 1});
      expect(await host.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
      await expect(page.locator(".tour-doctor")).toBeHidden();
      await expect(tour.locator(".tour-panel")).toBeInViewport({ratio: 1});
      await expect(tour.locator(".tour-ring")).toBeInViewport({ratio: 1});
      const overlap = await tour.evaluate(el => {
        const ring = el.querySelector(".tour-ring").getBoundingClientRect();
        const panel = el.querySelector(".tour-panel").getBoundingClientRect();
        return ring.bottom > panel.top && ring.top < panel.bottom && ring.left < panel.right && ring.right > panel.left;
      });
      expect(overlap, "step " + i).toBe(false);
      if (i < count) await next.tap();
    }
    await tour.getByText("Finish", {exact:true}).tap();
    await expect(replay).toBeFocused();
    await expect(page.locator("#primary-menu")).toBeHidden();
    await expect(babyDoctor(page)).toBeInViewport({ratio: 1});
    await page.setViewportSize({width:1280, height:800});
    await replay.click();
    await consent(page);
    await expect(tour.getByRole("heading")).toHaveText(first);
    await expect(tour.locator(".tour-ring")).toBeInViewport({ratio:1});
    await page.setViewportSize({ width:568, height:320 });
    await expect(tour.locator(".tour-panel")).toBeInViewport({ratio: 1});
    await expect(tour.locator(".tour-ring")).toBeInViewport({ratio: 1});
    await expect(next).toBeInViewport({ratio: 1});
    if (!doctor) {
      const booking = await page.locator("#book-appointment").boundingBox();
      expect((await tour.locator(".tour-panel").boundingBox()).y).toBeGreaterThan(booking.y + booking.height);
    }
    await page.keyboard.press("Escape");
    await expect(tour).toHaveCount(0);
    await expect(replay).toBeFocused();
    await visit(page, "/dashboard");
    await expect(tour).toHaveCount(0);
  });
}
