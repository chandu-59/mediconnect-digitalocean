// The server validates the JWTs. The UI only reads the refresh deadline so it
// can lock an idle or backgrounded screen without waiting for another request.
export function readSession() {
  try {
    const user = JSON.parse(localStorage.getItem("user"));
    const token = localStorage.getItem("token");
    const refresh = localStorage.getItem("refresh");
    if (!user?.id || !token || !refresh) return null;
    const payload = refresh.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const expiresAt = JSON.parse(atob(payload)).exp * 1000;
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
    return { user, token, expiresAt };
  } catch {
    return null;
  }
}

export function saveSession({ user, access, refresh }) {
  if (user) localStorage.setItem("user", JSON.stringify(user));
  if (refresh) localStorage.setItem("refresh", refresh);
  localStorage.setItem("token", access);
  window.dispatchEvent(new Event("sessionchange"));
}

function removeCredentials() {
  localStorage.removeItem("user");
  localStorage.removeItem("token");
  localStorage.removeItem("refresh");
}

export function clearSession() {
  removeCredentials();
  window.dispatchEvent(new Event("sessionchange"));
}

export function watchSession(onChange) {
  let timer;
  function sync() {
    clearTimeout(timer);
    const session = readSession();
    if (session) {
      // A single 30-day timeout would overflow the browser's signed 32-bit delay.
      timer = setTimeout(sync, Math.min(session.expiresAt - Date.now(), 2 ** 31 - 1));
    } else {
      removeCredentials();
    }
    onChange(session);
  }

  sync();
  window.addEventListener("sessionchange", sync);
  window.addEventListener("storage", sync);
  window.addEventListener("pageshow", sync);
  document.addEventListener("visibilitychange", sync);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("sessionchange", sync);
    window.removeEventListener("storage", sync);
    window.removeEventListener("pageshow", sync);
    document.removeEventListener("visibilitychange", sync);
  };
}
