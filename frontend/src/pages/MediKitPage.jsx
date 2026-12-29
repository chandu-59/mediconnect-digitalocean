import React, { useEffect, useState } from "react";
import { Api } from "../api/api";
import PatientPicker from "../components/PatientPicker";
import Layout from "../components/Layout";
import { useAuth } from "../contexts/AuthContext";
import { createLogger } from "../utils/logger";
import "../styles/MediKitPage.css";

const log = createLogger("MediKitPage");
const formatDate = (value) => new Date(value).toLocaleString();
const kitStatus = (item) => item.pending ? (item.fulfilled_at ? "Renewal requested" : "Kit requested") : "Provided";

export default function MediKitPage() {
  const { user } = useAuth();
  const isDoctor = user?.role === "doctor";
  const [kits, setKits] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [patient, setPatient] = useState(null);
  const [doctorId, setDoctorId] = useState("");
  const [details, setDetails] = useState("");
  const [medications, setMedications] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (isDoctor) {
          const kitList = await Api.listMediKits();
          if (!active) return;
          setKits(kitList);
        } else {
          const data = await Api.getMediKit();
          if (!active) return;
          setKits(data.kits);
          setDoctors(data.doctors);
        }
      } catch (err) {
        log.error("Failed to load Medi-Kit", err);
        if (active) setError(err.message || "Unable to load Medi-Kit.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [isDoctor]);

  async function requestKit(event, requestDoctorId) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const requested = await Api.requestMediKit({ doctor_id: Number(requestDoctorId) });
      setKits(previous => [requested, ...previous.filter(item => item.id !== requested.id)]);
      setDoctorId("");
      setSuccess("Your request has been sent to your doctor.");
    } catch (err) {
      log.error("Failed to request Medi-Kit", err);
      setError(err?.data?.detail || err.message || "Unable to request Medi-Kit.");
    } finally {
      setSaving(false);
    }
  }

  async function provideKit(event) {
    event.preventDefault();
    if (!patient || saving) return;
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const provided = await Api.provideMediKit({ patient_id: patient.id, medication_details: details });
      setKits(previous => [...previous.filter(item => item.id !== provided.id), provided]);
      setPatient(null);
      setDetails("");
      setSuccess("Medi-Kit provided and added to your tracker.");
    } catch (err) {
      log.error("Failed to provide Medi-Kit", err);
      setError(err?.data?.medication_details?.[0] || err?.data?.patient_id?.[0] || err?.data?.detail || err.message || "Unable to provide Medi-Kit.");
    } finally {
      setSaving(false);
    }
  }

  async function fulfillKit(event, id) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const updated = await Api.fulfillMediKit(id, medications[id]);
      setKits((previous) => previous.map((item) => item.id === id ? updated : item));
      setMedications((previous) => ({ ...previous, [id]: "" }));
      setSuccess("Medi-Kit marked as provided.");
    } catch (err) {
      log.error("Failed to fulfill Medi-Kit", err);
      setError(err?.data?.medication_details?.[0] || err?.data?.detail || err.message || "Unable to fulfill request.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Layout>
      <div className="medi-kit-page">
        <h2>{isDoctor ? "Medi-Kit Tracker" : "My Medi-Kit"}</h2>
        <p className="kit-intro">{isDoctor
          ? "Review patients’ medication kit requests, record what you provide and track renewals."
          : "A Medi-Kit is a set of medicines provided by your doctor. Request a kit here, check what was provided or ask for a renewal."}</p>
        {error && <p className="medi-kit-error" role="alert">{error}</p>}
        {success && <p className="medi-kit-success" role="status">{success}</p>}
        {loading ? <p>Loading Medi-Kit...</p> : isDoctor ? (
          <>
            <section className="medi-kit-card">
              <h3>Provide a Medi-Kit</h3>
              <form onSubmit={provideKit}>
                <label>Patient</label>
                <PatientPicker value={patient} disabled={saving} onChange={selected => {
                  if (patient && patient.id !== selected.id) setDetails("");
                  setPatient(selected);
                }} />
                <label htmlFor="new-kit-medications">Medication details</label>
                <textarea id="new-kit-medications" required maxLength={10000} disabled={saving} value={details} onChange={event => setDetails(event.target.value)} />
                <button type="submit" disabled={!patient || saving}>Provide Medi-Kit</button>
              </form>
            </section>
            {kits.length === 0 && <p>No Medi-Kits tracked yet.</p>}
            {kits.map((item) => (
            <section className="medi-kit-card" key={item.id}>
              <h3>{item.patient_name || "Patient"} · {item.patient_code || item.patient}</h3>
              <p>Phone: {item.patient_phone}</p>
              <p>Status: <strong>{kitStatus(item)}</strong></p>
              {item.requested_at && <p>Last requested: {formatDate(item.requested_at)}</p>}
              {item.fulfilled_at && <p>Last provided: {formatDate(item.fulfilled_at)}</p>}
              {item.medication_details && <p className="medi-kit-details">Medication details: {item.medication_details}</p>}
              {item.pending && (
                <form onSubmit={(event) => fulfillKit(event, item.id)}>
                  <label htmlFor={`medications-${item.id}`}>Medication details for this kit</label>
                  <textarea id={`medications-${item.id}`} required maxLength={10000} value={medications[item.id] || ""} onChange={(event) => setMedications((previous) => ({ ...previous, [item.id]: event.target.value }))} />
                  <button type="submit" disabled={saving}>Mark as provided</button>
                </form>
              )}
            </section>
            ))}
          </>
        ) : (
          <>
            {kits.map((item) => (
              <section className="medi-kit-card" key={item.id}>
                <p>Doctor: {item.doctor_name} · {item.doctor_code}</p>
                <p>Status: <strong>{kitStatus(item)}</strong></p>
                {item.requested_at && <p>Last requested: {formatDate(item.requested_at)}</p>}
                {item.fulfilled_at && <p>Last provided: {formatDate(item.fulfilled_at)}</p>}
                {item.medication_details && <p className="medi-kit-details">Medication details: {item.medication_details}</p>}
                {!item.pending && <form onSubmit={(event) => requestKit(event, item.doctor)}><button disabled={saving} type="submit">Request renewal</button></form>}
              </section>
            ))}
            <section className="medi-kit-card">
              {doctors.length ? (
                <form onSubmit={(event) => requestKit(event, doctorId)}>
                  <label htmlFor="kit-doctor">Request a Medi-Kit from one of your doctors</label>
                  <select id="kit-doctor" required value={doctorId} onChange={(event) => setDoctorId(event.target.value)}>
                    <option value="">Select doctor</option>
                    {doctors.map((doctor) => <option value={doctor.id} key={doctor.id}>Dr. {doctor.first_name} {doctor.last_name} {doctor.doctor_code}</option>)}
                  </select>
                  <button disabled={saving} type="submit">Request Medi-Kit</button>
                </form>
              ) : kits.length === 0 && <p>You need a non-cancelled appointment with a doctor before requesting a Medi-Kit.</p>}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}
