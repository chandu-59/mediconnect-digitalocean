import { useSearchParams } from "react-router-dom";
import React, { useState, useEffect } from "react";
import PatientPicker from "../../components/PatientPicker";
import Layout from "../../components/Layout";
import { Api } from "../../api/api";
import "../../styles/FollowUpsPage.css";
import { createLogger } from "../../utils/logger";

const log = createLogger("FollowUpsPage");

const INITIAL_FORM = {
  date: new Date().toISOString().slice(0, 10),
  patient_response: "",
  doctor_observation: "",
  next_plan: "",
  prescription: "",
};

export default function FollowUpsPage() {
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [caseSheets, setCaseSheets] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);

  const [selectedCaseSheetId, setSelectedCaseSheetId] = useState("");
  const [form, setForm] = useState(INITIAL_FORM);

  const [loadingCaseSheets, setLoadingCaseSheets] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState("");

  const [params] = useSearchParams();
  const patientId = params.get("patient");
  useEffect(() => {
    if (!patientId) return;
    const controller = new AbortController();
    setLoadingCaseSheets(true);
    Api.getPatientTimeline(patientId, controller.signal).then(([patient]) => {
      if (controller.signal.aborted) return;
      if (!patient) throw new Error();
      setSelectedPatient(patient);
      setCaseSheets(patient.cases);
      if (patient.cases.length === 1) onSelectCaseSheet(String(patient.cases[0].id));
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load this patient. Select a patient below.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingCaseSheets(false);
    });
    return () => controller.abort();
  }, [patientId]);

  async function onSelectPatient(patient) {
    if (selectedPatient?.id === patient.id) return;
    setSelectedPatient(patient);
    setForm(INITIAL_FORM);
    setSelectedCaseSheetId("");
    setCaseSheets([]);
    setFollowUps([]);
    setPrescriptions([]);
    setError(null);
    setSuccess("");
    setLoadingCaseSheets(true);

    try {
      const data = await Api.listCaseSheetsByPatient(patient.id);
      setCaseSheets(Array.isArray(data) ? data : []);
    } catch (err) {
      log.error("Failed to load case sheets", err);
      setSelectedPatient(null);
      setError("Unable to load case sheets for selected patient.");
    } finally {
      setLoadingCaseSheets(false);
    }
  }

  async function onSelectCaseSheet(caseSheetId) {
    setSelectedCaseSheetId(caseSheetId);
    setForm(INITIAL_FORM);
    setFollowUps([]);
    setPrescriptions([]);
    setError(null);
    setSuccess("");
    if (!caseSheetId) return;
    setLoadingDetails(true);

    try {
      const details = await Api.getCaseSheetById(caseSheetId);
      setFollowUps(details.followups);
      setPrescriptions(details.complaints.flatMap(c => c.prescriptions));
    } catch (err) {
      log.error("Failed to load case details", err);
      setSelectedCaseSheetId("");
      setError("Unable to load follow-up context for selected case sheet.");
      setFollowUps([]);
      setPrescriptions([]);
    } finally {
      setLoadingDetails(false);
    }
  }

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!selectedCaseSheetId || saving || loadingDetails) return;
    setSaving(true);
    setError(null);
    setSuccess("");

    try {
      const payload = {
        ...form,
        prescription: form.prescription || null,
      };
      const created = await Api.addFollowUp(selectedCaseSheetId, payload);
      setFollowUps(previous => [...previous, created]);
      setSuccess("Follow-up saved successfully.");
      setForm((prev) => ({
        ...INITIAL_FORM,
        date: prev.date || INITIAL_FORM.date,
      }));
    } catch (err) {
      log.error("Failed to save follow-up", err);
      setError(
        err?.data?.error ||
          err?.data?.detail ||
          err?.message ||
          "Failed to save follow-up."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Layout>
      <div className="followup-page-container">
        <div className="followup-page-header">
          <h2>Follow-Up Notes</h2>
          <p className="followup-subtitle">
            Record follow-up outcomes and link them to previous prescriptions.
          </p>
        </div>

        <div className="followup-card">
          {error && <div className="alert alert-error">{error}</div>}
          {success && <div className="alert alert-success">{success}</div>}

          <div className="followup-grid">
            <div className="form-group">
              <label className="form-label">Patient</label>
              <PatientPicker value={selectedPatient} onChange={onSelectPatient}
                disabled={loadingCaseSheets || loadingDetails || saving} />
            </div>

            <div className="form-group">
              <label className="form-label">Case Sheet</label>
              <select
                className="form-input"
                value={selectedCaseSheetId}
                onChange={(e) => onSelectCaseSheet(e.target.value)}
                disabled={!selectedPatient || loadingCaseSheets || loadingDetails || saving}
              >
                <option value="">Select case sheet</option>
                {caseSheets.map((c) => (
                  <option key={c.id} value={c.id}>
                    Case #{c.id} - {new Date(c.visit_date).toLocaleString()}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedPatient && (
            <div className="patient-pill">
              Selected: {selectedPatient.name || "Unnamed"} (ID: {selectedPatient.patient_code || selectedPatient.id})
            </div>
          )}

          <form onSubmit={handleSubmit} className="followup-form">
            <div className="followup-grid">
              <div className="form-group">
                <label className="form-label">Follow-Up Date</label>
                <input
                  type="date"
                  className="form-input"
                  value={form.date}
                  onChange={(e) => updateField("date", e.target.value)}
                  required
                  disabled={!selectedCaseSheetId || loadingDetails || saving}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Linked Prescription</label>
                <select
                  className="form-input"
                  value={form.prescription}
                  onChange={(e) => updateField("prescription", e.target.value)}
                  disabled={!selectedCaseSheetId || loadingDetails || saving}
                >
                  <option value="">None</option>
                  {prescriptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.prescription_text || `Prescription #${p.id}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Patient Response</label>
              <textarea
                className="form-textarea"
                value={form.patient_response}
                onChange={(e) => updateField("patient_response", e.target.value)}
                required
                disabled={!selectedCaseSheetId || loadingDetails || saving}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Doctor Observation</label>
              <textarea
                className="form-textarea"
                value={form.doctor_observation}
                onChange={(e) => updateField("doctor_observation", e.target.value)}
                disabled={!selectedCaseSheetId || loadingDetails || saving}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Next Plan</label>
              <textarea
                className="form-textarea"
                value={form.next_plan}
                onChange={(e) => updateField("next_plan", e.target.value)}
                disabled={!selectedCaseSheetId || loadingDetails || saving}
              />
            </div>

            <div className="form-footer">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!selectedCaseSheetId || saving || loadingDetails}
              >
                {saving ? "Saving..." : "Save Follow-Up"}
              </button>
            </div>
          </form>

          <div className="history-block">
            <h3>Follow-Up History</h3>
            {loadingDetails ? (
              <p>Loading follow-up history...</p>
            ) : followUps.length === 0 ? (
              <p>No follow-ups recorded for this case sheet.</p>
            ) : (
              <div className="history-list">
                {followUps.map((f) => (
                  <article className="history-item" key={f.id}>
                    <div className="history-head">
                      <strong>{new Date(f.date).toLocaleDateString()}</strong>
                      <span>FU #{f.id}</span>
                    </div>
                    <p><strong>Patient:</strong> {f.patient_response || "-"}</p>
                    <p><strong>Observation:</strong> {f.doctor_observation || "-"}</p>
                    <p><strong>Plan:</strong> {f.next_plan || "-"}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}
