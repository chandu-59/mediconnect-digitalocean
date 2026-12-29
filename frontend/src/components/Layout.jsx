import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigationType } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import ProfileWindow from "./ProfileWindow";
import NotificationCenter from "./NotificationCenter";
import { useTour } from "./TourGuide";
import "../styles/Layout.css";

// Keep navigation and its notification poll mounted while the page changes.
export function AppShell() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [patientMenuOpen, setPatientMenuOpen] = useState(false);
  const [appointmentUpdate, setAppointmentUpdate] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const requestTour = useTour();

  const menu = useRef(null);
  const toggle = useRef(null);
  const patients = useRef(null);

  useEffect(() => {
    if (!menuOpen && !patientMenuOpen) return;
    function dismiss(event) {
      if (toggle.current?.contains(event.target)) return;
      if (!menu.current?.contains(event.target)) setMenuOpen(false);
      if (!patients.current?.parentElement.contains(event.target)) setPatientMenuOpen(false);
    }
    function escape(event) {
      if (event.key !== "Escape") return;
      if (patientMenuOpen) {
        setPatientMenuOpen(false);
        patients.current?.focus();
      } else {
        setMenuOpen(false);
        toggle.current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen, patientMenuOpen]);

  // Collapse the mobile menu whenever the route changes
  useEffect(() => {
    setMenuOpen(false);
    setPatientMenuOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  return (
    <div className="dashboard-grid">
      <div className="header-bar" role="banner">
        <Link to="/dashboard" className="brand">
          <span className="brand-logo" aria-hidden="true" />
          <span className="welcome-text">Welcome, {user.role === "doctor" ? "Dr. " : ""}{user?.name || "User"}</span>
        </Link>

        <div className="header-actions">
          <button type="button" className="profile-toggle" aria-label="My profile" title="My profile"
            aria-haspopup="dialog" aria-expanded={profileOpen} onClick={() => setProfileOpen(true)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" />
            </svg>
          </button>
          <NotificationCenter onAppointmentsChanged={setAppointmentUpdate} />

          <button
            type="button"
            ref={toggle}
            className="menu-toggle"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="primary-menu"
            onClick={() => { setPatientMenuOpen(false); setMenuOpen(!menuOpen); }}
          >
            <span className="menu-toggle-bar" />
            <span className="menu-toggle-bar" />
            <span className="menu-toggle-bar" />
          </button>
        </div>

        <div ref={menu} id="primary-menu" onClick={event => {
          if (event.target.closest("a")) {
            setMenuOpen(false);
            setPatientMenuOpen(false);
          }
        }} className={`header-menu ${menuOpen ? "open" : ""}`}>
          <nav className="nav-links" aria-label="Main">
            <NavLink to="/dashboard">Dashboard</NavLink>
            {user.role === "patient" && <NavLink to="/my-visits">Visits &amp; prescriptions</NavLink>}
            <NavLink to="/my-medi-kit">Medi-Kit</NavLink>

            {user?.role === "doctor" && (
              <>
                <NavLink to="/doctor/availability">Availability</NavLink>

                <div className={`nav-dropdown ${patientMenuOpen ? "open" : ""}`}>
                  <button
                    type="button"
                    ref={patients}
                    aria-controls="patient-links"
                    className="nav-dropdown-trigger"
                    aria-expanded={patientMenuOpen}
                    onClick={() => setPatientMenuOpen((open) => !open)}
                  >
                    Patients <span className="nav-caret" aria-hidden="true" />
                  </button>

                  <div id="patient-links" className="nav-dropdown-menu" onClick={() => setPatientMenuOpen(false)}>
                    <NavLink end to="/patients">Patient List</NavLink>
                    <NavLink end to="/patients/new">New Patient</NavLink>
                    <div className="nav-dropdown-divider"></div>
                    <div className="nav-dropdown-title">Patient Workspace</div>
                    <NavLink end to="/patients/case-sheets/new">New Case Sheet</NavLink>
                    <NavLink end to="/patients/case-sheets/follow-ups">Follow-ups</NavLink>
                    <NavLink end to="/patients/case-sheets/prescriptions">Prescription History</NavLink>
                    <NavLink end to="/patients/timeline">Patient History</NavLink>
                  </div>
                </div>
              </>
            )}
            {pathname === "/dashboard" && (
              <button type="button" className="menu-tour" aria-haspopup="dialog" onClick={() => {
                setMenuOpen(false);
                setPatientMenuOpen(false);
                requestTour(toggle.current);
              }}>Dashboard tour</button>
            )}
          </nav>

          <button type="button" className="logout-btn" onClick={logout}>
            Logout
          </button>
        </div>
      </div>

      {profileOpen && <ProfileWindow onClose={() => setProfileOpen(false)} />}
      <Suspense fallback={<main className="route-loading" role="status">Loading…</main>}>
        <Outlet context={{ appointmentUpdate }} />
      </Suspense>
    </div>
  );
}

export default function Layout({ children }) {
  const navigation = useNavigationType();
  useLayoutEffect(() => {
    if (navigation !== "POP") window.scrollTo(0, 0);
  }, [navigation]);

  return <main className="page-content">{children}</main>;
}
