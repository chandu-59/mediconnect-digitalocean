import React, { useLayoutEffect, useRef, useState } from "react";
import "../styles/DashboardTour.css";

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
  [".notif-bell", "Stay up to date", "Check the bell for appointment and Medi-Kit updates. You can replay this guide with the Tour button beside your appointments heading."],
];

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

// Measure the real controls so the guide follows text wrapping, rotation and the sticky header.
function placeStep(dialog, target, panel, ring) {
  const gap = 16;
  const width = dialog.clientWidth;
  const height = dialog.clientHeight;
  const header = document.querySelector(".header-bar").getBoundingClientRect();
  const inHeader = target.closest(".header-bar");
  const menu = target.closest(".header-menu");
  const card = panel.getBoundingClientRect();

  if (menu && menu.clientHeight) {
    menu.scrollTop += target.getBoundingClientRect().top - menu.getBoundingClientRect().top - 12;
  } else if (!inHeader) {
    const box = target.getBoundingClientRect();
    const room = height - header.bottom - card.height - 3 * gap;
    const top = header.bottom + gap + Math.max(0, (room - box.height) / 2);
    window.scrollBy({ top: box.top - top, behavior: "instant" });
  }

  const box = target.getBoundingClientRect();
  const pad = 4;
  const x = Math.max(pad, box.left - pad);
  const y = Math.max(inHeader ? pad : header.bottom + pad, box.top - pad);
  let right = Math.min(width - pad, box.right + pad);
  const bottom = Math.min(height - pad, box.bottom + pad);
  let left = (x + right - card.width) / 2;
  let top = bottom + gap;
  if (top + card.height > height - gap) {
    if (y > card.height + 2 * gap) {
      top = y - gap - card.height;
    } else if (right + card.width + 2 * gap <= width || x >= card.width + 2 * gap) {
      left = x >= card.width + 2 * gap ? x - card.width - gap : right + gap;
      top = (y + bottom - card.height) / 2;
    } else {
      // In short landscape windows, leave the left of a full-width control visible.
      if (width - card.width - x > 140) {
        left = width - card.width - gap;
        right = left - gap;
        top = (height - card.height) / 2;
      } else {
        top = height - card.height - gap;
      }
    }
  }
  Object.assign(ring.style, {
    top: y + "px", left: x + "px", width: right - x + "px", height: bottom - y + "px",
  });
  Object.assign(panel.style, {
    top: clamp(top, gap, height - card.height - gap) + "px",
    left: clamp(left, gap, width - card.width - gap) + "px",
  });
}

export default function DashboardTour({ doctor, onClose }) {
  const steps = [...(doctor ? doctorSteps : patientSteps), ...sharedSteps];
  const [index, setIndex] = useState(0);
  const [selector, title, description] = steps[index];
  const last = index === steps.length - 1;
  const dialog = useRef(null);
  const ring = useRef(null);
  const panel = useRef(null);
  const next = useRef(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    const scrollY = window.scrollY;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    element.showModal();
    next.current.focus({ preventScroll: true });
    return () => {
      element.close();
      root.style.overflow = overflow;
      previous?.focus({ preventScroll: true });
      window.scrollTo({ top: scrollY, behavior: "instant" });
    };
  }, []);

  useLayoutEffect(() => {
    const target = document.querySelector(selector);
    const menu = target.closest(".header-menu");
    menu?.classList.add("tour-expanded");
    panel.current.scrollTop = 0;
    const reposition = () => placeStep(dialog.current, target, panel.current, ring.current);
    reposition();
    const observer = new ResizeObserver(reposition);
    for (const el of [target, panel.current, dialog.current, document.querySelector("main")]) observer.observe(el);
    return () => {
      observer.disconnect();
      menu?.classList.remove("tour-expanded");
    };
  }, [selector]);

  return (
    <dialog ref={dialog} className="dashboard-tour" aria-label="Dashboard tour"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <div ref={ring} className="tour-ring" aria-hidden="true" />
      <div ref={panel} className="tour-panel">
        <div aria-live="polite" aria-atomic="true">
          <div className="tour-progress">
            <span>{doctor ? "Doctor" : "Patient"} tour</span>
            <span>Step {index + 1} of {steps.length}</span>
          </div>
          <div className="tour-track" aria-hidden="true">
            <div style={{ width: (index + 1) / steps.length * 100 + "%" }} />
          </div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <div className="tour-controls">
          <button type="button" className="tour-skip" onClick={onClose}>Skip tour</button>
          <button type="button" disabled={!index} onClick={() => setIndex(index - 1)}>Back</button>
          <button type="button" className="tour-next" ref={next}
            onClick={() => last ? onClose() : setIndex(index + 1)}>{last ? "Finish" : "Next"}</button>
        </div>
      </div>
    </dialog>
  );
}
