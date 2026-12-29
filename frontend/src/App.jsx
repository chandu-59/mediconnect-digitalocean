import React, { lazy } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import LoginPage, { PasswordRecovery } from "./pages/Login";
import Unauthorized from "./pages/Unauthorized";
import PrivateRoute from "./components/PrivateRoute";
import { AppShell } from "./components/Layout";
import TourGuide from "./components/TourGuide";
import Dashboard from "./pages/Dashboard";

// Keep sign-in and its destination in one build, even if an update happens
// while the Android WebView is in the background. Other routes load on demand.
const MyVisits = lazy(() => import("./pages/MyVisits"));
const DoctorsPage = lazy(() => import("./pages/DoctorsPage"));
const PatientsPage = lazy(() => import("./pages/PatientsPage"));
const PatientForm = lazy(() => import("./components/PatientForm"));
const CaseSheetForm = lazy(() => import("./pages/Case_sheets/CaseSheetForm"));
const PatientTimelinePage = lazy(() => import("./pages/PatientTimelinePage"));
const Prescriptions = lazy(() => import("./pages/Case_sheets/Prescriptions"));
const FollowUpsPage = lazy(() => import("./pages/Case_sheets/FollowUpsPage"));
const ComplaintPage = lazy(() => import("./pages/Case_sheets/ComplaintPage"));
const DoctorAvailabilityPage = lazy(() => import("./pages/DoctorAvailabilityPage"));
const MediKitPage = lazy(() => import("./pages/MediKitPage"));

function RoleBasedRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/" replace />;
  const canUseDashboard = ["doctor", "patient"].includes(user.role?.toLowerCase());
  return <Navigate to={canUseDashboard ? "/dashboard" : "/unauthorized"} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <Router future={{ v7_startTransition: true }}>
        <TourGuide>
          <Routes>
            <Route path="/" element={<LoginPage />} />
            <Route path="/reset-password" element={<PasswordRecovery />} />
            <Route path="/signup" element={<LoginPage register />} />
            <Route path="/doctor-login" element={<LoginPage doctor />} />
            <Route path="/doctor-signup" element={<LoginPage doctor register />} />
            <Route path="/home" element={<RoleBasedRedirect />} />

            <Route element={<PrivateRoute roles={["patient", "doctor"]}><AppShell /></PrivateRoute>}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/my-visits" element={<PrivateRoute roles={["patient"]}><MyVisits /></PrivateRoute>} />
              <Route path="/my-medi-kit" element={<MediKitPage />} />
              <Route element={<PrivateRoute roles={["doctor"]}><Outlet /></PrivateRoute>}>
                <Route path="/doctors" element={<DoctorsPage />} />
                <Route path="/patients" element={<PatientsPage />} />
                <Route path="/patients/new" element={<PatientForm />} />
                <Route path="/patients/case-sheets/new" element={<CaseSheetForm />} />
                <Route path="/patients/timeline" element={<PatientTimelinePage />} />
                <Route path="/patients/case-sheets/prescriptions" element={<Prescriptions />} />
                <Route path="/patients/case-sheets/follow-ups" element={<FollowUpsPage />} />
                <Route path="/patients/:patientId/complaint" element={<ComplaintPage />} />
                <Route path="/doctor/availability" element={<DoctorAvailabilityPage />} />
              </Route>
            </Route>

            <Route path="/unauthorized" element={<Unauthorized />} />
            <Route path="*" element={<Navigate to="/home" replace />} />
          </Routes>
        </TourGuide>
      </Router>
    </AuthProvider>
  );
}
