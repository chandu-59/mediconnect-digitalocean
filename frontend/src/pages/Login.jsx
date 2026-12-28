import React, { useState } from "react";
import { Link, Navigate, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import InstallAppButton from "../components/InstallAppButton";
import DownloadAppButton from "../components/DownloadAppButton";
import logo from "../styles/assets/mediconnect.png";
import "../styles/LoginPage.css";

function errorMessage(error) {
  if (error instanceof TypeError) return "Could not connect. Check your connection and try again.";
  const messages = Object.entries(error.data || {}).flatMap(([field, value]) =>
    Array.isArray(value) ? value.map(message =>
      field === "non_field_errors" ? message : field.replaceAll("_", " ") + ": " + message
    ) : []
  );
  return messages.join(" ") || error.message || "Please try again.";
}

export default function LoginPage({ doctor = false, register = false }) {
  const { user } = useAuth();
  const signInPath = doctor ? "/doctor-login" : "/";
  const role = doctor ? "doctor" : "patient";

  // Covers successful sign-in, WebView relaunches at / and older Back entries.
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">
          <img src={logo} alt="" width="44" height="44" />
          MediConnect
        </div>
        <h1>{register ? "Create your account" : "Welcome back"}</h1>
        <nav aria-label="Account type" className="role-selector" data-role={role}>
          <NavLink replace end to={register ? "/signup" : "/"}>Patient</NavLink>
          <NavLink replace to={register ? "/doctor-signup" : "/doctor-login"}>Doctor</NavLink>
        </nav>
        <LoginForm key={role + (register ? "-signup" : "-login")}
          doctor={doctor} register={register} signInPath={signInPath} role={role} />
        <p className="signup-text">
          {register ? "Already registered? " : "New to MediConnect? "}
          <Link replace to={register ? signInPath : doctor ? "/doctor-signup" : "/signup"}>
            {register ? "Sign in" : "Create an account"}
          </Link>
        </p>
        {!register && <><DownloadAppButton /><InstallAppButton /></>}
      </section>
    </main>
  );
}

// A new form clears credentials and errors while the account selector stays mounted.
function LoginForm({ doctor, register, signInPath, role }) {
  const { login, loginDoctor, signup, signupDoctor } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [visible, setVisible] = useState(false);
  async function handleSubmit(event) {
    event.preventDefault();
    if (pending) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    fields.phone = fields.phone.trim();
    setPending(true);
    setError("");
    let created = false;
    try {
      if (register) {
        await (doctor ? signupDoctor : signup)(fields);
        created = true;
        if (!doctor) {
          navigate(signInPath, { replace: true, state: { created } });
          return;
        }
      }
      await (doctor ? loginDoctor : login)(fields.phone, fields.password);
    } catch (err) {
      if (created) navigate(signInPath, { replace: true, state: { created } });
      else setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {state?.created && !error && <p role="status">Account created. Sign in to continue.</p>}
      <form className="login-form" onSubmit={handleSubmit} aria-busy={pending}>
        {register && (
          <>
            <div className="login-names">
              <label>First name<input name="first_name" autoComplete="given-name" required /></label>
              <label>Last name<input name="last_name" autoComplete="family-name" required /></label>
            </div>
            <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          </>
        )}
        <label>Phone number
          <input name="phone" type="tel" autoComplete={register ? "tel" : "username"} required />
        </label>
        <div>
          <label htmlFor="password">Password</label>
          <div className="password-field">
            <input id="password" name="password" type={visible ? "text" : "password"}
              autoComplete={register ? "new-password" : "current-password"}
              minLength={register ? 8 : undefined} required />
            <button type="button" onClick={() => setVisible(!visible)}
              aria-label={visible ? "Hide password" : "Show password"}>
              {visible ? "Hide" : "Show"}
            </button>
          </div>
          {register && <small>Use at least 8 characters.</small>}
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="login-btn" disabled={pending}>
          {pending ? (register ? "Creating account..." : "Signing in...") :
            register ? "Create " + role + " account" : "Sign in as " + role}
        </button>
      </form>
    </>
  );
}
