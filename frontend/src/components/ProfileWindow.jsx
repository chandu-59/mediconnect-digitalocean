import React, { useEffect, useState } from "react";
import { Api } from "../api/api";
import { readSession } from "../api/session";
import { useAuth } from "../contexts/AuthContext";
import ModalCard from "./ModalCard";
import "../styles/Profile.css";

function showError(error) {
  if (error.data && typeof error.data === "object") {
    return Object.entries(error.data).map(([field, value]) =>
      Array.isArray(value) ? field.replaceAll("_", " ") + " — " + value.join(" ") : value
    ).join(" ");
  }
  return "Could not connect. Please try again.";
}

export default function ProfileWindow({ onClose }) {
  const { user, logout, updateIdentity } = useAuth();
  const [profile, setProfile] = useState(null);
  const [retry, setRetry] = useState(0);
  const [section, setSection] = useState("Details");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Api.profile(controller.signal).then(data => {
      if (controller.signal.aborted || data.id !== user.id) return;
      setProfile(data);
      setPhone(data.phone);
      setEmail(data.email);
    }).catch(err => {
      if (!controller.signal.aborted) setError(showError(err));
    });
    return () => controller.abort();
  }, [retry, user.id]);

  function changeTheme() {
    const theme = dark ? "light" : "dark";
    localStorage.setItem("appearance", theme);
    document.documentElement.dataset.theme = theme;
    setDark(!dark);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || readSession()?.user.id !== user.id) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setSaved(false);
    setBusy(true);
    try {
      if (section === "Password") {
        if (data.new_password !== data.confirm) {
          setError("The new passwords do not match.");
          return;
        }
        await Api.changePassword({ current_password: data.current_password, new_password: data.new_password });
        if (readSession()?.user.id === user.id) logout();
      } else {
        const next = await Api.updateProfile({ ...data, date_of_birth: data.date_of_birth || null,
          address: data.address.trim() || null });
        setProfile(next);
        setPhone(next.phone);
        setEmail(next.email);
        updateIdentity(next);
        setSaved(true);
      }
    } catch (err) {
      setError(showError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalCard title="My profile" onClose={onClose} className="profile-window">
      <div className="profile-identity">
        <span aria-hidden="true">{(user.name || user.phone).slice(0, 1).toUpperCase()}</span>
        <div><strong>{user.role === "doctor" ? "Dr. " : ""}{user.name || user.phone}</strong><small>{user.role} account</small>
          <strong>{profile?.patient_code || profile?.doctor_code}</strong></div>
      </div>
      <div className="profile-theme">
        <span>Dark mode</span>
        <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode" onClick={changeTheme} />
      </div>
      <div className="profile-sections">
        {["Details", "Password"].map(name => (
          <button type="button" key={name} disabled={busy || !profile} aria-pressed={section === name}
            onClick={() => { setSection(name); setError(""); setSaved(false); }}>{name}</button>
        ))}
      </div>
      {!profile && !error && <p role="status">Loading profile…</p>}
      {profile && (
        <form onSubmit={submit} onInput={() => { setSaved(false); setError(""); }}>
          <fieldset className="profile-fields" disabled={busy || section !== "Details"} hidden={section !== "Details"}>
            <label>Full name<input name="name" required maxLength={100} autoComplete="name" defaultValue={profile.name} /></label>
            <div className="profile-pair">
              <label>Phone number<input name="phone" type="tel" required maxLength={15} autoComplete="tel"
                value={phone} onChange={event => setPhone(event.target.value)} /></label>
              <label>Date of birth<input name="date_of_birth" type="date" autoComplete="bday"
                defaultValue={profile.date_of_birth || ""} /></label>
            </div>
            {(phone.trim() !== profile.phone || email.trim() !== profile.email) && <label>Current password to change sign-in number or email
              <input name="current_password" type="password" required autoComplete="current-password" />
            </label>}
            <label>Email<input type="email" name="email" autoComplete="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></label>
            <label>Address (optional)<textarea name="address" rows={2} maxLength={500}
              autoComplete="street-address" defaultValue={profile.address || ""} /></label>
          </fieldset>
          {section === "Password" && (
            <fieldset className="profile-fields" disabled={busy}>
              <label>Current password<input name="current_password" type="password" autoComplete="current-password" required /></label>
              <label>New password<input name="new_password" type="password" minLength={8} autoComplete="new-password" required /></label>
              <label>Confirm new password<input name="confirm" type="password" minLength={8} autoComplete="new-password" required /></label>
              <p>Use at least 8 characters. Saving will sign you out.</p>
            </fieldset>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : section === "Details" ? "Save changes" : "Change password"}
          </button>
        </form>
      )}
      {saved && <p role="status">Profile saved.</p>}
      {error && <p role="alert">{error} {!profile && (
        <button className="btn" onClick={() => { setError(""); setRetry(n => n + 1); }}>Retry</button>
      )}</p>}
    </ModalCard>
  );
}
