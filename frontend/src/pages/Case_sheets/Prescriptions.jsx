import React, { useMemo, useState } from "react";
import PatientPicker from "../../components/PatientPicker";
import Layout from "../../components/Layout";
import { Api } from "../../api/api";
import "../../styles/PrescriptionsPage.css";
import { createLogger } from "../../utils/logger";

const log = createLogger("Prescriptions");

export default function Prescriptions() {
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [prescriptions, setPrescriptions] = useState([]);

  const [loadingPrescriptions, setLoadingPrescriptions] = useState(false);
  const [error, setError] = useState(null);

  const [searchTerm, setSearchTerm] = useState("");

  async function handlePatientSelect(patient) {
    setSelectedPatient(patient);
    setPrescriptions([]);
    setSearchTerm("");
    setError(null);
    setLoadingPrescriptions(true);

    try {
      const data = await Api.getPrescriptionHistory(patient.id);
      setPrescriptions(Array.isArray(data) ? data : []);
    } catch (err) {
      log.error("Failed to load prescriptions", err);
      setPrescriptions([]);
      setError(
        err?.data?.error ||
          err?.data?.detail ||
          err?.message ||
          "Unable to load prescription history for this patient."
      );
    } finally {
      setLoadingPrescriptions(false);
    }
  }

  const filteredPrescriptions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    if (!q) return prescriptions;

    return prescriptions.filter(item => item.prescription_text.toLowerCase().includes(q));
  }, [prescriptions, searchTerm]);

  const totalCount = prescriptions.length;
  const uniqueRemedies = useMemo(() => new Set(
    prescriptions.map(p => p.prescription_text.trim().toLowerCase()).filter(Boolean)
  ).size, [prescriptions]);

  return (
    <Layout>
      <div className="prescription-page-container">
        <div className="prescription-page-header">
          <h2>Prescription History</h2>
          <p className="prescription-subtitle">
            Select a patient to view prescription history.
          </p>
        </div>

        <div className="prescription-card">
          {error && (
            <div className="alert alert-error">
              <svg className="alert-icon" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 9.586 8.707 8.293z"
                  clipRule="evenodd"
                />
              </svg>
              <span>{error}</span>
            </div>
          )}

          <div className="prescription-controls">
            <div className="form-group">
              <label className="form-label">
                Patient
                <span className="required">*</span>
              </label>

              <PatientPicker value={selectedPatient} onChange={handlePatientSelect} disabled={loadingPrescriptions} />
            </div>

            <div className="form-group">
              <label className="form-label">Search</label>
              <input
                type="text"
                className="form-input"
                placeholder="Search prescription text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                disabled={!selectedPatient || loadingPrescriptions}
              />
            </div>
          </div>

          {selectedPatient && (
            <div className="stats-row">
              <div className="stat-card">
                <span className="stat-value">{totalCount}</span>
                <span className="stat-label">Total Prescriptions</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{uniqueRemedies}</span>
                <span className="stat-label">Unique Remedies</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{filteredPrescriptions.length}</span>
                <span className="stat-label">Matching Results</span>
              </div>
            </div>
          )}

          {!selectedPatient ? (
            <div className="empty-state">
              <p>Select a patient to view prescription history.</p>
            </div>
          ) : loadingPrescriptions ? (
            <div className="loading-state history-loading">
              <div className="spinner"></div>
              <span>Loading prescription history...</span>
            </div>
          ) : filteredPrescriptions.length === 0 ? (
            <div className="empty-state">
              <p>
                {searchTerm.trim()
                  ? "No prescriptions match your search."
                  : "No prescription records available for this patient."}
              </p>
            </div>
          ) : (
            <div className="prescription-list">
              {filteredPrescriptions.map((item) => (
                <article key={item.id} className="prescription-item">
                  <div className="prescription-item-header">
                    <h3>{item.prescription_text || "Unnamed Prescription"}</h3>
                    <span className="prescription-id">Rx #{item.id}</span>
                  </div>

                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
