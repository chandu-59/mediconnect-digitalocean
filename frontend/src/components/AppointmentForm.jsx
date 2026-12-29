import React, { memo, useCallback, useEffect, useState } from "react";
import { Api } from "../api/api";
import AppointmentSlots from "./AppointmentSlots";

const bookingTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
});

function AppointmentForm({ onCreated }) {
  const [doctors, setDoctors] = useState([]);
  const [doctorError, setDoctorError] = useState(false);
  const [doctor, setDoctor] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [reason, setReason] = useState("");
  const [revision, setRevision] = useState(0);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function loadDoctors() {
    setDoctorError(false);
    Api.doctorChoices().then(setDoctors).catch(() => setDoctorError(true));
  }

  useEffect(loadDoctors, []);

  const selectTime = useCallback((value, message = "") => {
    setScheduledAt(value);
    setSubmitError(message);
  }, []);

  function refreshSlots(message) {
    selectTime("", message);
    setRevision(n => n + 1);
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (submitting || !doctor || !scheduledAt) return;
    if (Date.parse(scheduledAt) <= Date.now()) {
      refreshSlots("That time has passed. Choose another slot.");
      return;
    }
    const element = e.currentTarget;
    const files = element.elements.attachments.files;
    if (files.length > 3 || Array.from(files).some(file => file.size > 5 * 1024 * 1024)) {
      setSubmitError("Choose up to 3 files, each 5 MB or smaller.");
      return;
    }

    setSubmitError("");
    setSubmitting(true);
    try {
      const payload = new FormData();
      payload.append("doctor", doctor);
      payload.append("scheduled_at", scheduledAt);
      payload.append("reason", reason);
      for (const file of files) payload.append("attachments", file);
      const created = await Api.createAppt(payload);
      element.elements.attachments.value = "";
      setDoctor("");
      setScheduledAt("");
      setReason("");
      onCreated?.(created);
    } catch (err) {
      if (err.data?.scheduled_at) {
        refreshSlots("That time is no longer available. Please choose another slot.");
      } else {
        setSubmitError(err.data?.attachments?.[0] || err.data?.non_field_errors?.[0] ||
          err.message || "Failed to create appointment.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="appointment-form">
      <div className="booking-doctor-field">
        <label className="label" htmlFor="booking-doctor">Doctor</label>
        <select
          name="doctor"
          id="booking-doctor"
          value={doctor}
          onChange={event => {
            setDoctor(event.target.value);
            selectTime("");
          }}
          disabled={submitting}
          required
        >
          <option value="">Select doctor</option>
          {doctors.map(d => (
            <option key={d.id} value={d.id}>
              Dr. {d.first_name} {d.last_name} ({d.speciality || "General"}) {d.doctor_code}
            </option>
          ))}
        </select>
        {doctor && <small className="doctor-choice">Doctor ID {doctors.find(d => String(d.id) === doctor)?.doctor_code}</small>}
        {doctorError && (
          <p role="alert">Couldn’t load doctors. <button type="button" onClick={loadDoctors}>Retry</button></p>
        )}
      </div>

      {doctor ? (
        <AppointmentSlots key={doctor} doctor={doctor} value={scheduledAt}
          onChange={selectTime} disabled={submitting} revision={revision} />
      ) : (
        <p className="booking-hint">Choose a doctor to see available dates and times.</p>
      )}

      <div>
        <label className="label" htmlFor="booking-reason">Reason</label>
        <textarea
          className="input"
          id="booking-reason"
          name="reason"
          value={reason}
          onChange={event => setReason(event.target.value)}
          disabled={submitting}
          required
        />
      </div>
      <div>
        <label className="label" htmlFor="reports">Attachments (optional)</label>
        <input
          className="input"
          type="file"
          id="reports"
          name="attachments"
          accept="image/png,image/jpeg,application/pdf"
          multiple
          aria-describedby="report-help"
          disabled={submitting}
        />
        <small id="report-help">Up to 3 PDF, JPEG or PNG files, 5 MB each. Shared with your doctor.</small>
      </div>

      {submitError && <p role="alert">{submitError}</p>}
      {scheduledAt && (
        <p role="status" className="booking-summary">
          {bookingTime.format(new Date(scheduledAt))} IST
        </p>
      )}
      <button className="btn btn-primary" type="submit" disabled={submitting || !scheduledAt}>
        {submitting ? "Booking…" : "Book appointment"}
      </button>
    </form>
  );
}

export default memo(AppointmentForm);
