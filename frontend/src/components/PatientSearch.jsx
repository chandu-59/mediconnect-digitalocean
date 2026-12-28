import React, { useMemo, useRef } from "react";
import { Api } from "../api/api";
import usePagedSearch from "../hooks/usePagedSearch";
import Pagination from "./Pagination";

export default function PatientSearch({ compact = false, children }) {
  const { query, setFilters, setPage, data, loading, failed, refresh } =
    usePagedSearch(Api.searchPatients, { compact });
  const input = useRef(null);
  const { results, page, pages, count } = data || {};
  const rows = useMemo(() => results?.length ? children(results) : null, [children, results]);

  function changePage(next) {
    setPage(next);
    input.current?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className="patient-directory">
      <label htmlFor="patient-search">Search by name, phone, email or ID</label>
      <input ref={input} className="input" id="patient-search" type="search"
        maxLength={254} autoComplete="off" value={query.search}
        onChange={event => setFilters({ search: event.target.value })} />
      {loading && <p role="status" className={data ? "sr-only" : undefined}>Loading patients...</p>}
      {failed && (
        <div role="alert">
          Could not load patients.{" "}
          <button type="button" className="btn btn-primary" onClick={refresh}>Retry</button>
        </div>
      )}
      {data && (
        <div className="search-results" aria-busy={loading} inert={loading ? "" : undefined}>
          <p role="status">
            {count === 0 ? (query.search.trim() ? "No matching patients." : "No patients yet.")
              : count + (count === 1 ? " patient" : " patients")}
          </p>
          {count === 0 && query.search && (
            <button type="button" className="btn btn-primary" onClick={() => setFilters({ search: "" })}>
              Clear search
            </button>
          )}
          {rows}
          <Pagination page={page} pages={pages} count={count} label="Patients" onChange={changePage} />
        </div>
      )}
    </div>
  );
}
