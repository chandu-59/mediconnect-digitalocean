import React from "react";
import Layout from "../components/Layout";
import Timeline from "../components/Timeline";
import PatientSearch from "../components/PatientSearch";

export default function PatientTimelinePage() {
  return (
    <Layout>
      <section className="card">
        <h3>Patient Timeline</h3>
        <PatientSearch compact>
          {patients => <Timeline patients={patients} />}
        </PatientSearch>
      </section>
    </Layout>
  );
}
