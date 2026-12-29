import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { Api } from "../api/api";
import Layout from "../components/Layout";

const when = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
});

export function VisitHistory({ patientId, visitId }) {
  const { user } = useAuth();
  const [history, setHistory] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setHistory(null);
    Api.getPatientTimeline(patientId, controller.signal).then(([patient]) => {
      if (!controller.signal.aborted) setHistory(patient || { failed: true });
    }).catch(() => {
      if (!controller.signal.aborted) setHistory({ failed: true });
    });
    return () => controller.abort();
  }, [patientId, retry]);

  if (!history) return <p role="status">Loading visits…</p>;
  if (history.failed) return <p role="alert">Unable to load visits. <button className="btn" onClick={() => setRetry(n => n + 1)}>Retry</button></p>;
  const visits = history.cases.flatMap(c => c.complaints)
    .filter(v => !visitId || String(v.id) === visitId)
    .sort((a, b) => new Date(b.scheduled_at || b.visit_at) - new Date(a.scheduled_at || a.visit_at));

  return (
    <div className="visit-list">
      {user.role === "doctor" && <strong>{history.name} · {history.patient_code}</strong>}
      {!visits.length && <p className="visit-help">{visitId ? "Visit not found." : "No visits recorded yet. Prescriptions appear here when a doctor saves a consultation."}</p>}
      {visits.map(v => (
        <article className="visit-record" key={v.id}>
          <h2>{v.is_followup && "Follow-up · "}{v.complaint}</h2>
          <p>{v.doctor_name && v.doctor_name + " · "}{when.format(new Date(v.scheduled_at || v.visit_at))} IST</p>
          {user.role === "doctor" && <>
            <h3>Clinical notes</h3>
            {v.visit_summary && <p>{v.visit_summary}</p>}
            {v.scribble && <img src={v.scribble} alt="Handwritten clinical notes" />}
          </>}
          <h3>Prescriptions</h3>
          {v.prescriptions.length ? <ul>{v.prescriptions.map(p =>
            <li key={p.id}>{p.prescription_text}</li>)}</ul> : <p>No prescriptions recorded for this visit.</p>}
        </article>
      ))}
    </div>
  );
}

export default function MyVisits() {
  const { user } = useAuth();
  return (
    <Layout>
      <section className="visit-list">
        <Link to="/dashboard">Back to dashboard</Link>
        <h1>Visits &amp; prescriptions</h1>
        <VisitHistory patientId={user.id} />
      </section>
    </Layout>
  );
}
