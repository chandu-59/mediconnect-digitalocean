import { useTour } from "../components/TourGuide";
import AppointmentAttachments from "../components/AppointmentAttachments";
import Pagination from "../components/Pagination";
import { Link, useOutletContext } from "react-router-dom";
import React, { useEffect, useState, useCallback, useRef } from "react";
import { Api } from "../api/api";
import AppointmentSlots from "../components/AppointmentSlots";
import AppointmentForm from "../components/AppointmentForm";
import { useAuth } from "../contexts/AuthContext";
import Layout from "../components/Layout";
import ModalCard from "../components/ModalCard";
import usePagedSearch from "../hooks/usePagedSearch";
import "../styles/Dashboard.css";
import MediKitPopup from "../components/MediKitPopup";

const statCards = [
  { key: "today", label: "Today" },
  { key: "total", label: "Total" },
  { key: "completed", label: "Completed", color: "#10b981" },
  { key: "cancelled", label: "Cancelled", color: "#ef4444" },
];
const initialFilters = { search: "", period: "all", status: "" };
const hasFilters = query => Boolean(query.search.trim() || query.period !== "all" || query.status);

/* ==============================
   Small, stable components
============================== */

const WhatsappIcon = React.memo(({ size = 24, title = "WhatsApp", variant = "filled" }) => {
  const commonProps = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    role: "img",
    "aria-label": title,
    xmlns: "http://www.w3.org/2000/svg",
  };

  if (variant === "outline") {
    return (
      <svg {...commonProps} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <title>{title}</title>
        <path d="M21 11.5A8.5 8.5 0 1 1 8.5 3 8.51 8.51 0 0 1 21 11.5z" />
        <path d="M6.2 19.8l-1.2 3 3-1.1" />
        <path d="M16.1 14.9c-.4-.2-1.2-.6-1.6-.7-.4-.1-.7 0-1 .3l-.6.6a7.2 7.2 0 0 1-2.1-2.1l.6-.6c.3-.3.4-.6.3-1-.1-.4-.4-1.2-.7-1.6-.3-.4-.7-.5-1-.4-.3 0-.7 0-1 .1-.3.1-1.1.4-1.6.7-.6.4-1.1 1.1-1.4 1.8-.3.7-.5 1.6-.2 2.7.3 1.1 1 2.6 2.6 3.9 1.6 1.3 3.1 1.8 4 1.9 1 .1 1.9 0 2.6-.3.7-.3 1.4-.8 1.8-1.4.4-.6.6-1.1.5-1.5-.1-.4-.3-.7-.5-.9z" />
      </svg>
    );
  }

  return (
    <svg {...commonProps}>
      <title>{title}</title>
      <path
        fill="var(--wa-green, #25D366)"
        d="M12 .5a11.5 11.5 0 1 1-5.52 21.59L.4 23.7l1.64-6.45A11.5 11.5 0 0 1 12 .5Z"
      />
      <path
        fill="none"
        stroke="#fff"
        strokeWidth="1.5"
        d="M12 2.25a9.75 9.75 0 1 1-5.23 17.98l-4.05 1.08 1.1-4.06A9.75 9.75 0 0 1 12 2.25Z"
      />
      <path
        d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.472-.148-.672.149-.2.297-.773.967-.947 1.165-.174.199-.347.223-.644.075-.297-.149-1.255-.462-2.39-1.475-.884-.788-1.48-1.761-1.653-2.059-.174-.297-.018-.458.13-.606.134-.134.297-.347.446-.52.149-.174.198-.298.298-.496.099-.198.05-.372-.025-.521-.075-.149-.672-1.612-.92-2.207-.242-.579-.487-.5-.672-.51l-.572-.01c-.199 0-.52.074-.793.372-.273.297-1.04 1.015-1.04 2.479 0 1.464 1.065 2.884 1.213 3.082.149.198 2.095 3.2 5.076 4.487.709.306 1.262.489 1.695.628.712.227 1.36.195 1.872.118.571-.086 1.758-.718 2.006-1.412.248-.694.248-1.287.174-1.412-.074-.124-.272-.198-.57-.347z"
        fill="#fff"
      />
    </svg>
  );
});

/* ==============================
   Utilities (stable)
============================== */

const dateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
});
const timeOnly = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", timeStyle: "short",
});
const clinicDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });
const formatDateTime = iso => iso ? dateTime.format(new Date(iso)) + " IST" : "";

// Django returns appointment times in the clinic's +05:30 time zone.
// Keep the wall time unchanged even if the doctor's device is in another zone.
const toDateTimeLocal = iso => iso.slice(0, 16);

const statusLabel = value => ({
  scheduled: "Awaiting approval", approved: "Approved", rescheduled: "Rescheduled · awaiting approval",
  done: "Completed", cancelled: "Cancelled",
}[value] || value);

const statusClass = (status) => {
  const map = {
    scheduled: "badge scheduled",
    completed: "badge completed",
    cancelled: "badge cancelled",
    rescheduled: "badge rescheduled",
    approved: "badge approved",
    done: "badge done",
  };
  return map[status?.toLowerCase()] || "badge";
};

const formatScheduledLabel = (iso) => {
  const scheduled = new Date(iso);
  const date = clinicDate.format(scheduled);
  const now = Date.now();
  const time = timeOnly.format(scheduled) + " IST";
  if (date === clinicDate.format(now)) return `Today, ${time}`;
  if (date === clinicDate.format(now + 86400000)) return `Tomorrow, ${time}`;
  return formatDateTime(iso);
};

/* ==============================
   WhatsApp Contact Logic
============================== */

const normalizePhoneCandidate = (candidate) => {
  if (!candidate) return null;

  const s = String(candidate).trim();
  const lower = s.toLowerCase();

  if (lower.startsWith("https://wa.me/") || lower.startsWith("https://api.whatsapp.com/")) {
    return s;
  }

  const digitsOnly = s.replace(/[^\d]/g, "");
  if (digitsOnly.length < 7) return null;

  return digitsOnly;
};

const extractPhone = (phoneField) => {
  if (!phoneField) return null;

  if (Array.isArray(phoneField)) {
    for (const cand of phoneField) {
      const n = normalizePhoneCandidate(cand);
      if (n) return n;
    }
    return null;
  }

  if (typeof phoneField === "object") {
    const keys = ["whatsapp", "mobile", "phone", "contact", "phone_number", "number"];
    for (const k of keys) {
      if (phoneField[k]) {
        const n = normalizePhoneCandidate(phoneField[k]);
        if (n) return n;
      }
    }
    return null;
  }

  return normalizePhoneCandidate(phoneField);
};

const buildWhatsappUrl = ({ phone, doctor, doctor_name, scheduled_at, appointment_code}) => {
  const phoneDigitsOrUrl = extractPhone(phone);
  if (!phoneDigitsOrUrl) return null;

  if (
    phoneDigitsOrUrl.startsWith("https://wa.me/") ||
    phoneDigitsOrUrl.startsWith("https://api.whatsapp.com/")
  ) {
    return phoneDigitsOrUrl;
  }

  const name = doctor_name || doctor?.first_name || doctor?.name || "Doctor";
  const when = scheduled_at ? ` on ${formatDateTime(scheduled_at)}` : "";
  const appt_code = appointment_code || "";
  const message = `Hello ${name}, I am contacting regarding my appointment ${appt_code}${when}.`;

  return `https://wa.me/${phoneDigitsOrUrl}?text=${encodeURIComponent(message)}`;
};

/* ==============================
   Main Component
============================== */

function AppointmentTimeDialog({ appointment, onClose, onSaved, reschedule = false, onUnavailable }) {
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const select = useCallback((value, message = "") => {
    setTime(value);
    setError(message);
  }, []);

  async function submit() {
    if (!time || busy) return;
    setBusy(true);
    try {
      const saved = reschedule
        ? await Api.updateAppt(appointment.id, { scheduled_at: time })
        : await Api.createAppt({ doctor: appointment.doctor, patient: appointment.patient,
            reason: "Follow-up visit", scheduled_at: time, status: "approved" });
      onSaved(saved);
    } catch (err) {
      if (reschedule && [403, 404].includes(err.status)) {
        onUnavailable();
      } else if (err.data?.scheduled_at) {
        select("", "That time is no longer available. Please choose another slot.");
        setRevision(n => n + 1);
      } else {
        setError("Could not save this time. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalCard title={reschedule ? "Reschedule appointment" : "Schedule follow-up"} onClose={onClose}>
      <div className="appointment-form">
        {reschedule ? (
          <div className="reschedule-summary">
            <strong>{appointment.doctor_name}</strong>
            <p>Currently booked for <time dateTime={appointment.scheduled_at}>{formatDateTime(appointment.scheduled_at)}</time></p>
            <p className="booking-hint">Your doctor will need to approve the new time.</p>
          </div>
        ) : (
          <div>
            <strong>{appointment.patient_name}</strong>
            <p className="visit-help">Choose a time agreed with the patient. The new appointment will be approved and the patient will be notified.</p>
          </div>
        )}
        <AppointmentSlots doctor={appointment.doctor} value={time} onChange={select} disabled={busy} revision={revision} />
        {error && <p role="alert">{error}</p>}
        {reschedule && time && <p className="booking-summary" role="status">{formatDateTime(time)}</p>}
        <button type="button" className="btn btn-primary" disabled={!time || busy} onClick={submit}>
          {busy ? "Saving…" : reschedule ? "Confirm new time" : "Confirm follow-up"}
        </button>
      </div>
    </ModalCard>
  );
}

function DashboardSummary({ doctor, bookingResult, onDetails }) {
  const { appointmentUpdate } = useOutletContext();
  const [overview, setOverview] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Api.overview(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setOverview(data);
    }).catch(() => {
      if (!controller.signal.aborted) setOverview({ failed: true });
    });
    return () => controller.abort();
  }, [bookingResult, retry, appointmentUpdate]);

  if (!overview) return null;
  if (overview.failed) return <p role="alert">Could not load your dashboard summary. <button className="btn" onClick={() => setRetry(n => n + 1)}>Retry summary</button></p>;
  const next = overview.next;
  if (next) return (
    <section className="card dashboard-guide">
      <div>
        <h2>Next appointment</h2>
        <strong>{next.doctor_name}</strong>
        <p>{formatDateTime(next.scheduled_at)}</p>
        <span className={statusClass(next.status)}>{statusLabel(next.status)}</span>
      </div>
      <button className="btn btn-primary" onClick={() => onDetails(next)}>Appointment details</button>
    </section>
  );

  if (!doctor || overview.has_hours) return null;
  return (
    <section className="card dashboard-guide">
      <h2>Set your hours so patients can book</h2>
      <Link className="btn btn-primary" to="/doctor/availability">Set working hours</Link>
    </section>
  );
}

export default function Dashboard() {
  const { user } = useAuth();

  const isDoctor = user.role === "doctor";
  const listRef = useRef(null);
  const { query, appliedQuery, data, loading, failed, setFilters, setPage, refresh } = usePagedSearch(
    Api.searchAppointments, { ...initialFilters, page_size: 5 }
  );
  const stats = data?.stats;
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingResult, setBookingResult] = useState(null);
  const booking = bookingResult?.appointment;
  const [saving, setSaving] = useState({});
  const [selectedAppointment, setSelectedAppointment] = useState(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [rowError, setRowError] = useState({});
  const [followUp, setFollowUp] = useState(null);
  const [followUpSaved, setFollowUpSaved] = useState(false);
  const [showMediKit, setShowMediKit] = useState(false);
  const { appointmentUpdate } = useOutletContext();
  const requestTour = useTour();
  const lastUpdate = useRef(appointmentUpdate);
  useEffect(() => {
    if (lastUpdate.current === appointmentUpdate) return;
    lastUpdate.current = appointmentUpdate;
    setBookingResult(null);
    refresh();
  }, [appointmentUpdate, refresh]);

  useEffect(() => {
    if (!data?.results) return;
    setSelectedAppointment(current => current && (data.results.find(a => a.id === current.id) || current));
  }, [data]);

  const handlePageChange = useCallback(next => {
    setPage(next);
    listRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [setPage]);

  const handleBooking = useCallback(created => {
    setBookingOpen(false);
    setBookingResult({ appointment: created });
    setFilters(initialFilters);
  }, [setFilters]);

  const closeAppointmentDetails = useCallback(() => {
    setRescheduling(false);
    setSelectedAppointment(null);
  }, []);

  const canReschedule = ["scheduled", "rescheduled"].includes(selectedAppointment?.status);

  const updateAppt = useCallback(
    async (id, updates) => {
      try {
        setSaving((s) => ({ ...s, [id]: true }));
        setRowError((r) => ({ ...r, [id]: null }));
        await Api.updateAppt(id, updates);
        refresh();
      } catch (e) {
        setRowError((r) => ({ ...r, [id]: String(e.data?.scheduled_at || e.message || "Update failed") }));
      } finally {
        setSaving((s) => ({ ...s, [id]: false }));
      }
    },
    [refresh]
  );

  /* ==============================
     Appointment Action Handlers
  ============================== */

  const handleReschedule = useCallback(
    (apptId, localDateTimeValue) => {
      updateAppt(apptId, {
        scheduled_at: localDateTimeValue + "+05:30",
      });
    },
    [updateAppt]
  );

  const handleCancel = useCallback(
    (appt) => {
      if (!window.confirm("Are you sure you want to cancel this appointment?")) return;

      updateAppt(appt.id, { status: "cancelled" });
    },
    [updateAppt]
  );

  const handleComplete = useCallback(
    (appt) => {
      if (!window.confirm("Are you sure you want to mark this appointment as completed?")) return;

      updateAppt(appt.id, { status: "done" });
    },
    [updateAppt]
  );

  const handleApprove = useCallback(
    (appt) => {
      updateAppt(appt.id, { status: "approved" });
    },
    [updateAppt]
  );

  return (
    <Layout>
      {followUp && <AppointmentTimeDialog appointment={followUp} onClose={() => setFollowUp(null)}
        onSaved={() => { setFollowUp(null); setFollowUpSaved(true); setFilters(initialFilters); }} />}
      {followUpSaved && <p role="status">Follow-up scheduled. The patient has been notified. <button className="btn btn-sm" onClick={() => setFollowUpSaved(false)}>Dismiss</button></p>}
      {bookingResult?.unavailable && (
        <p role="alert">This appointment can no longer be rescheduled. Check its latest status.
          {" "}<button className="btn btn-sm" onClick={() => setBookingResult(null)}>Dismiss</button>
        </p>
      )}
      <DashboardSummary doctor={isDoctor} bookingResult={bookingResult} onDetails={setSelectedAppointment} />
      <div className="appointments-page">
        {user?.role === "patient" && (
          <div>
            <button type="button" id="book-appointment" className="btn btn-primary"
              aria-haspopup="dialog" onClick={() => setBookingOpen(true)}>
              Book appointment
            </button>
            {bookingOpen && (
              <ModalCard title="Book appointment" onClose={() => setBookingOpen(false)}>
                <AppointmentForm onCreated={handleBooking} />
              </ModalCard>
            )}
            {booking && (
              <p role="status" className="booking-confirmation">
                {booking.status === "rescheduled" ? "Rescheduled to" : "Requested for"} {formatDateTime(booking.scheduled_at)}. Awaiting doctor approval.{" "}
                <button type="button" onClick={() => setSelectedAppointment(booking)}>
                  View booking {booking.appointment_code}
                </button>
              </p>
            )}
          </div>
        )}

        <div className="appointments-container">
          {/* Statistics Cards (Doctor only) */}
          {isDoctor && (
            <div className="stats-grid" aria-busy={loading && !stats}>
              {statCards.map(({ key, label, color }) => (
                <div className="stat-card" key={key}>
                  <h4>{label}</h4>
                  <p className="stat-value" style={{ color }}>
                    {stats?.[key] ?? (loading ? <span className="skeleton" aria-hidden="true" /> : "—")}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="card appointment-list" ref={listRef}>
            <div className="appt-toolbar">
              <div className="appointment-heading">
                <h3>{isDoctor ? "Patient Appointments" : "My Appointments"}</h3>
                <button className="tour-launch" type="button" aria-label="Take a dashboard tour"
                  aria-haspopup="dialog" onClick={event => requestTour(event.currentTarget)}>
                  <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
                    <circle cx="10" cy="10" r="8.5" />
                    <path d="M7.6 7.5a2.45 2.45 0 1 1 4.1 1.8C10.6 10.2 10 10.4 10 11.5M10 14.2v.2" strokeLinecap="round" />
                  </svg>
                  Tour
                </button>
              </div>
              {user?.role === "patient" && (
                <button className="btn btn-primary" type="button" onClick={() => setShowMediKit(true)}>
                  💊 My Medi-Kit
                </button>
              )}
            </div>

            <div className="appt-toolbar-controls">
              <div className="appt-search">
                <input
                  type="search"
                  placeholder={isDoctor ? "Name, phone or code" : "Doctor or booking code"}
                  aria-label={isDoctor ? "Search appointments by patient name, phone or code" : "Search by doctor or booking code"}
                  value={query.search}
                  maxLength={254}
                  onChange={event => setFilters({ search: event.target.value })}
                  className="search-input"
                />
              </div>
              <select aria-label="Appointment dates" value={query.period}
                onChange={event => setFilters({ period: event.target.value })}>
                <option value="all">All dates</option>
                <option value="today">Today</option>
                <option value="upcoming">Upcoming</option>
                <option value="past">Past</option>
              </select>
              <select aria-label="Appointment status" value={query.status}
                onChange={event => setFilters({ status: event.target.value })}>
                <option value="">All statuses</option>
                <option value="scheduled">Awaiting approval</option>
                <option value="approved">Approved</option>
                <option value="rescheduled">Rescheduled</option>
                <option value="done">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <div className="appt-page-size">
                <label htmlFor="itemsPerPage">Show</label>
                <select id="itemsPerPage" value={query.page_size}
                  onChange={event => setFilters({ page_size: Number(event.target.value) })}>
                  {[5, 10, 15, 20, 25, 50].map(size => <option key={size}>{size}</option>)}
                </select>
              </div>
              <button type="button" className="btn btn-sm" disabled={!hasFilters(query)}
                onClick={() => setFilters(initialFilters)}>
                Clear filters
              </button>
            </div>

            {loading && (
              <div className={data ? "sr-only" : "loading-text"} role="status">Loading appointments...</div>
            )}

            {failed && (
              <div className="error-text" role="alert">
                Failed to load appointments. <button className="btn btn-primary" onClick={refresh}>Retry</button>
              </div>
            )}

            {data && (
              <div className="search-results" aria-busy={loading} inert={loading ? "" : undefined}>
                <AppointmentResults data={data} isDoctor={isDoctor} filtered={hasFilters(appliedQuery)}
                  saving={saving} rowError={rowError} setSelectedAppointment={setSelectedAppointment} setFollowUp={setFollowUp}
                  handlePageChange={handlePageChange} handleReschedule={handleReschedule}
                  handleApprove={handleApprove} handleCancel={handleCancel} handleComplete={handleComplete} />
              </div>
            )}
          </div>
        </div>
      </div>
      {showMediKit && user?.role === "patient" && (
        <MediKitPopup onClose={() => setShowMediKit(false)} />
      )}
      {selectedAppointment && user?.role === "patient" && (rescheduling && canReschedule ? (
        <AppointmentTimeDialog appointment={selectedAppointment} reschedule
          onClose={() => setRescheduling(false)}
          onSaved={updated => {
            closeAppointmentDetails();
            setBookingResult({ appointment: updated });
            refresh();
          }}
          onUnavailable={() => {
            closeAppointmentDetails();
            setBookingResult({ unavailable: true });
            refresh();
          }}
        />
      ) : (
        <ModalCard
          title={`Appointment ${selectedAppointment.appointment_code || `#${selectedAppointment.id}`}`}
          onClose={closeAppointmentDetails}
        >
          {canReschedule && (
            <button type="button" className="btn btn-primary reschedule-button"
              onClick={() => setRescheduling(true)}>Reschedule appointment</button>
          )}
          <AppointmentAttachments appointment={selectedAppointment} />
          <dl className="appointment-details-list">
            <AppointmentDetail label="Appointment ID" value={selectedAppointment.appointment_code} />
            <AppointmentDetail label="Patient" value={selectedAppointment.patient_name || user.name} />
            <AppointmentDetail label="Patient ID" value={selectedAppointment.patient_code || selectedAppointment.patient} />
            <AppointmentDetail label="Doctor" value={selectedAppointment.doctor_name} />
            <AppointmentDetail label="Doctor ID" value={selectedAppointment.doctor_code || selectedAppointment.doctor} />
            <AppointmentDetail label="Scheduled for" value={formatDateTime(selectedAppointment.scheduled_at)} />
            <AppointmentDetail label="Status" value={statusLabel(selectedAppointment.status)} />
            <AppointmentDetail label="Reason" value={selectedAppointment.reason || "Not provided"} />
            <AppointmentDetail label="Created at" value={formatDateTime(selectedAppointment.created_at)} />
          </dl>
          {["scheduled", "approved", "rescheduled"].includes(selectedAppointment.status) && (
            <p className="visit-help">{canReschedule ? "Need to cancel?" : "Need to cancel or change the time?"}{" "}
              {selectedAppointment.doctor_phone
                ? <a href={buildWhatsappUrl({ ...selectedAppointment, phone: selectedAppointment.doctor_phone })}
                    target="_blank" rel="noopener noreferrer">Ask your doctor on WhatsApp</a>
                : "Contact your clinic."}{!canReschedule && " Your booking stays unchanged until the doctor updates it."}
            </p>
          )}
          {selectedAppointment.status === "done" && <Link to="/my-visits">See visits and prescriptions</Link>}
        </ModalCard>
      ))}
    </Layout>
  );
}

function AppointmentDetail({ label, value }) {
  return (
    <div className="appointment-details-row">
      <dt>{label}</dt>
      <dd>{value || "Not provided"}</dd>
    </div>
  );
}

// Editing filters or opening a dialog should not reformat every visible row.
const AppointmentResults = React.memo(function AppointmentResults({
  data, isDoctor, filtered, saving, rowError, setSelectedAppointment, setFollowUp,
  handlePageChange, handleReschedule, handleApprove, handleCancel, handleComplete,
}) {
  const { results: appts, page, pages, count } = data;
  return (
    <>
      {filtered && count > 0 && (
        <p role="status">{count} matching {count === 1 ? "appointment" : "appointments"}</p>
      )}
      <Pagination page={page} pages={pages} count={count}
        onChange={handlePageChange} label="Appointments - top" />

      {/* Patient View */}
      {!isDoctor && (
        <div className="appointments-table-wrapper">
          <table className="appointments-table patient-appointments-table">
            <thead>
              <tr>
                <th>Doctor</th>
                <th>Date & Time</th>
                <th>Status</th>
                <th>Contact</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {appts.length > 0 ? (
                appts.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setSelectedAppointment(a)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedAppointment(a);
                      }
                    }}
                    tabIndex={0}
                    aria-label={`View appointment ${a.appointment_code || a.id}`}
                  >
                    <td data-label="Doctor">
                      <div>
                        <strong>{a.doctor_name}</strong>
                        <div className="appt-code">{a.appointment_code}</div>
                      </div>
                    </td>
                    <td data-label="Date & Time">
                      <time dateTime={a.scheduled_at}>{formatDateTime(a.scheduled_at)}</time>
                    </td>
                    <td data-label="Status">
                      <span className={statusClass(a.status)}>{statusLabel(a.status)}</span>
                    </td>
                    <td data-label="Contact">
                      <a
                        className="icon-btn whatsapp-btn"
                        href={buildWhatsappUrl({
                          phone: a.doctor_phone,
                          doctor_name: a.doctor_name,
                          scheduled_at: a.scheduled_at,
                          appointment_code: a.appointment_code,
                        }) || undefined}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Contact ${a.doctor_name} on WhatsApp`}
                      >
                        <WhatsappIcon size={24} variant="filled" />
                      </a>
                    </td>
                    <td data-label="Details">
                      <button
                        type="button"
                        className="appointment-details-button"
                        onClick={() => setSelectedAppointment(a)}
                      >
                        View details
                        {!!a.attachments?.length && (
                          <span className="attachment-count">
                            {a.attachments.length} {a.attachments.length === 1 ? "file" : "files"}
                          </span>
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="5">
                    <div className="empty-state">{filtered ? "No matching appointments." : "No appointments found. Book one now!"}</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Doctor View */}
      {isDoctor && (
        <div className="appointments-table-wrapper">
          <table className="appointments-table doctor-appointments-table">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Scheduled Time</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {appts.length > 0 ? (
                appts.map((a) => (
                  <tr key={a.id}>
                    <td data-label="Patient" className="appt-patient">
                      <div>
                        <strong>{a.patient_name}</strong>
                        <div className="appt-code">{a.patient_code}</div>
                        <div className="appt-code">{a.appointment_code}</div>
                      </div>
                      {a.reason && <p className="appt-reason">{a.reason}</p>}
                      <AppointmentAttachments appointment={a} />
                    </td>

                    <td data-label="Scheduled" className="appt-schedule">
                      <time dateTime={a.scheduled_at}>{formatScheduledLabel(a.scheduled_at)}</time>
                      {!["done", "cancelled"].includes(a.status) && <div className="appt-reschedule">
                        <input
                          type="datetime-local"
                          key={a.scheduled_at + (rowError[a.id] || "")}
                          defaultValue={toDateTimeLocal(a.scheduled_at)}
                          onBlur={(e) => {
                            const newVal = e.target.value;
                            const oldVal = toDateTimeLocal(a.scheduled_at);
                            if (newVal && newVal !== oldVal) {
                              handleReschedule(a.id, newVal);
                            }
                          }}
                          aria-label={`Reschedule appointment for ${a.patient_name}`}
                          disabled={!!saving[a.id]}
                        />
                        <small>{a.duration_minutes} min · Changing the time (IST) also approves the appointment.</small>
                      </div>}
                      {rowError[a.id] && <div className="row-error" role="alert">{rowError[a.id]}</div>}
                    </td>

                    <td data-label="Status">
                      <span className={statusClass(a.status)}>{statusLabel(a.status)}</span>
                    </td>

                    <td data-label="Actions">
                      <div className="appt-actions">
                        {a.patient && a.status === "done" && (
                          <button type="button" className="btn btn-sm" onClick={() => setFollowUp(a)}>Schedule follow-up</button>
                        )}
                        {a.patient && ["approved", "done"].includes(a.status) && (
                          a.consultation_id ? <>
                            <Link className="btn btn-sm btn-primary" to={`/patients/${a.patient}/complaint?visit=${a.consultation_id}`}>View consultation</Link>
                            <Link className="btn btn-sm" to={`/patients/case-sheets/follow-ups?patient=${a.patient}`}>Follow-up notes</Link>
                          </> : (
                            <Link className="btn btn-sm btn-primary" to={`/patients/${a.patient}/complaint?appointment=${a.id}`}>
                              {a.status === "done" ? "Add visit notes" : "Start consultation"}
                            </Link>
                          )
                        )}
                        {["scheduled", "rescheduled"].includes(a.status) && (
                          <button
                            onClick={() => handleApprove(a)}
                            disabled={!!saving[a.id]}
                            className="btn btn-sm btn-success"
                            title="Approve appointment"
                          >
                            {saving[a.id] ? "..." : "✓ Approve"}
                          </button>
                        )}

                        {a.status?.toLowerCase() !== "cancelled" && a.status?.toLowerCase() !== "done" && (
                          <button
                            onClick={() => handleCancel(a)}
                            disabled={!!saving[a.id]}
                            className="btn btn-sm btn-danger"
                            title="Cancel appointment"
                          >
                            ✕ Cancel
                          </button>
                        )}

                        {a.status === "approved" && a.consultation_id && (
                          <button
                            onClick={() => handleComplete(a)}
                            disabled={!!saving[a.id]}
                            className="btn btn-sm btn-success"
                            title="Mark as completed"
                          >
                            ✔️ Complete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="4">
                    <div className="empty-state">{filtered ? "No matching appointments." : "No appointments yet."}</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pages={pages} count={count}
        onChange={handlePageChange} label="Appointments - bottom" />
    </>
  );
});
