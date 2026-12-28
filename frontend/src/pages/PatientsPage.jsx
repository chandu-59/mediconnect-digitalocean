import React from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import PatientSearch from "../components/PatientSearch";

export default function PatientsPage() {
  return (
    <Layout>
      <section className="card">
        <div className="directory-heading">
          <h1>Patients</h1>
          <Link className="btn btn-primary" to="/patients/new">+ New patient</Link>
        </div>
        <PatientSearch>
          {patients => (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>ID</th><th>Name</th><th>Date of birth</th><th>Phone</th><th>Email</th></tr>
                </thead>
                <tbody>
                  {patients.map(p => (
                    <tr key={p.id}>
                      <td data-label="ID">{p.patient_code || p.id}</td>
                      <td data-label="Name">
                        <Link to={`/patients/${p.patient_code || p.id}/complaint`}>{p.name || "Patient " + (p.patient_code || p.id)}</Link>
                      </td>
                      <td data-label="Date of birth">{p.date_of_birth || "-"}</td>
                      <td data-label="Phone">{p.phone || "-"}</td>
                      <td data-label="Email">{p.email || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PatientSearch>
      </section>
    </Layout>
  );
}
