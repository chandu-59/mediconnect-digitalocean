import React, { useEffect, useState } from "react";
import { Api } from "../api/api";
import CaseSheetItem from "./CaseSheetItem";

export default function PatientTimelineItem({ patient }) {
  const [expanded, setExpanded] = useState(false);
  const [cases, setCases] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!expanded || cases || failed) return;
    const controller = new AbortController();
    Api.getPatientTimeline(patient.id, controller.signal).then(items => {
      if (controller.signal.aborted) return;
      const record = items?.[0];
      if (record?.id !== patient.id || !Array.isArray(record.cases)) {
        throw new Error("Missing patient timeline");
      }
      setCases(record.cases);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [patient.id, expanded, cases, failed]);

  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="timeline-patient">
        <div>
          <strong>{patient.name || "Unnamed patient"}</strong>
          <div>ID: {patient.patient_code || patient.id} · {patient.phone}</div>
        </div>
        <button type="button" className="btn btn-sm btn-outline" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? "Hide Cases" : "View Cases"}
        </button>
      </div>

      {expanded && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          {failed ? (
            <div role="alert">
              Could not load case history.{" "}
              <button type="button" className="btn btn-primary" onClick={() => setFailed(false)}>Retry</button>
            </div>
          ) : !cases ? (
            <span role="status">Loading case history...</span>
          ) : cases.length === 0 ? (
            <em>No case sheets available</em>
          ) : (
            cases.map(caseSheet => <CaseSheetItem key={caseSheet.id} caseSheet={caseSheet} />)
          )}
        </div>
      )}
    </div>
  );
}
