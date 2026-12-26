import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Api } from "../api/api";
import Layout from "../components/Layout";
import Pagination from "../components/Pagination";

const PAGE_SIZE = 20;

export default function PatientsPage() {
  const [patients, setPatients] = useState([]);
  const [status, setStatus] = useState("loading");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (status !== "loading") return;
    let active = true;
    Api.listPatients().then(data => {
      if (!active) return;
      if (!Array.isArray(data)) throw new Error("Invalid patient list");
      setPatients(data);
      setStatus("ready");
    }).catch(() => {
      if (active) setStatus("failed");
    });
    return () => { active = false; };
  }, [status]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return patients;
    return patients.filter(p => [p.id, p.name, p.phone, p.email].some(
      value => String(value ?? "").toLowerCase().includes(term)
    ));
  }, [patients, search]);

  function changeSearch(value) {
    setSearch(value);
    setPage(1);
  }

  return (
    <Layout>
      <section className="card patient-directory">
        <div className="directory-heading">
          <h1>Patients</h1>
          <Link className="btn btn-primary" to="/patients/new">+ New patient</Link>
        </div>
        {status === "loading" && <p role="status">Loading patients...</p>}
        {status === "failed" && (
          <div role="alert">
            Could not load patients.{" "}
            <button className="btn btn-primary" onClick={() => setStatus("loading")}>Retry</button>
          </div>
        )}
        {status === "ready" && (
          <>
            <label htmlFor="patient-search">Search by name, phone, email or ID</label>
            <input className="input" id="patient-search" type="search" value={search}
              onChange={event => changeSearch(event.target.value)} />
            <p role="status">
              {patients.length === 0 ? "No patients yet." : matches.length === 0 ?
                "No matching patients." : matches.length + (matches.length === 1 ? " patient" : " patients")}
            </p>
            {matches.length === 0 && search && (
              <button className="btn btn-primary" onClick={() => changeSearch("")}>Clear search</button>
            )}
            {matches.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>ID</th><th>Name</th><th>Date of birth</th><th>Phone</th><th>Email</th></tr>
                  </thead>
                  <tbody>
                    {matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(p => (
                      <tr key={p.id}>
                        <td data-label="ID">{p.id}</td>
                        <td data-label="Name">
                          <Link to={`/patients/${p.id}/complaint`}>{p.name || "Patient #" + p.id}</Link>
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
            <Pagination page={page} pages={Math.ceil(matches.length / PAGE_SIZE)}
              count={matches.length} label="Patients" onChange={next => {
                setPage(next);
                window.scrollTo(0, 0);
              }} />
          </>
        )}
      </section>
    </Layout>
  );
}
