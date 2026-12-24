import React, { Suspense, lazy } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import LoginPage from "./pages/Login";
import PrivateRoute from "./components/PrivateRoute";

// Every page except login is split into its own chunk so the first screen loads fast.
const SignUp = lazy(() => import("./pages/SignUp"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const DoctorsPage = lazy(() => import("./pages/DoctorsPage"));
const Unauthorized = lazy(() => import("./pages/Unauthorized"));
const PatientsPage = lazy(() => import("./pages/PatientsPage"));
const DoctorLoginPage = lazy(() => import("./pages/DoctorLogin"));
const DoctorSignupPage = lazy(() => import("./pages/DoctorSignUp"));
const PatientForm = lazy(() => import("./components/PatientForm"));
const CaseSheetForm = lazy(() => import("./pages/Case_sheets/CaseSheetForm"));
const PatientTimelinePage = lazy(() => import("./pages/PatientTimelinePage"));
const Prescriptions = lazy(() => import("./pages/Case_sheets/Prescriptions"));
const FollowUpsPage = lazy(() => import("./pages/Case_sheets/FollowUpsPage"));
const ComplaintPage = lazy(() => import("./pages/Case_sheets/ComplaintPage"));
const DoctorAvailabilityPage = lazy(() => import("./pages/DoctorAvailabilityPage"));
const MediKitPage = lazy(() => import("./pages/MediKitPage"));

function RouteFallback() {
  return (
    <div className="route-loading" role="status" aria-live="polite">
      Loading…
    </div>
  );
}

// ✅ Redirect doctors/patients to the right start page after login
function RoleBasedRedirect() {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (user.role?.toLowerCase() === "doctor") {
    return <Navigate to="/dashboard" replace />;
  }

  if (user.role?.toLowerCase() === "patient") {
    return <Navigate to="/dashboard" replace />;
  }

  // fallback if role is unknown
  return <Navigate to="/unauthorized" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <Router>
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/doctor-login" element={<DoctorLoginPage />} />
          <Route path="/doctor-signup" element={<DoctorSignupPage />} />
          {/* 🔀 Redirect based on role after login */}
          <Route path="/home" element={<RoleBasedRedirect />} />

          {/* ✅ Both patients & doctors can access dashboard */}
          <Route
            path="/dashboard"
            element={
              <PrivateRoute roles={["patient", "doctor"]}>
                <Dashboard />
              </PrivateRoute>
            }
          />

          <Route
            path="/my-medi-kit"
            element={
              <PrivateRoute roles={["patient", "doctor"]}>
                <MediKitPage />
              </PrivateRoute>
            }
          />

          {/* ✅ Doctors-only page */}
          <Route
            path="/doctors"
            element={
              <PrivateRoute roles={["doctor"]}>
                <DoctorsPage />
              </PrivateRoute>
            }
          />
                  <Route
          path="/patients"
          element={
            <PrivateRoute roles={["doctor"]}>
              <PatientsPage />
            </PrivateRoute>
          }
        />
          <Route
            path="/patients/new"
            element={
              <PrivateRoute roles={["doctor"]}>
                <PatientForm />
              </PrivateRoute>
            }
          />
          
          <Route
            path="/patients/case-sheets/new"
            element={
              <PrivateRoute roles={["doctor"]}>
                <CaseSheetForm />
              </PrivateRoute>
            }
          />

          <Route
            path="/patients/timeline"
            element={
              <PrivateRoute roles={["doctor"]}>
                <PatientTimelinePage />
              </PrivateRoute>
            }
          />

          <Route
            path="/patients/case-sheets/prescriptions"
            element={
              <PrivateRoute roles={["doctor"]}>
                <Prescriptions />
              </PrivateRoute>
            }
          />

          <Route
            path="/patients/case-sheets/follow-ups"
            element={
              <PrivateRoute roles={["doctor"]}>
                <FollowUpsPage />
              </PrivateRoute>
            }
          />

          <Route
            path="/patients/:patientId/complaint"
            element={
              <PrivateRoute roles={["doctor"]}>
                <ComplaintPage />
              </PrivateRoute>
            }
          />

          <Route
            path="/doctor/availability"
            element={
              <PrivateRoute roles={["doctor"]}>
                <DoctorAvailabilityPage />
              </PrivateRoute>
            }
          />


          <Route path="/unauthorized" element={<Unauthorized />} />
        </Routes>
        </Suspense>
      </Router>
    </AuthProvider>
  );
}
