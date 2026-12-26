import React, { useState, useSyncExternalStore } from "react";

// Chrome fires beforeinstallprompt once, possibly before a login page has rendered,
// so it is captured when this module loads.
let installPrompt = null;
let installed = false;
const listeners = new Set();

function update(prompt, isInstalled = installed) {
  installPrompt = prompt;
  installed = isInstalled;
  listeners.forEach((listener) => listener());
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  update(event, false);
});
window.addEventListener("appinstalled", () => update(null, true));

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Only show a native download after Apple has issued a distribution link.
function appleDownload() {
  const value = import.meta.env.VITE_IOS_DOWNLOAD_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (url.hostname === "apps.apple.com" && /\/id\d+\/?$/.test(url.pathname)) {
      return { href: url.href, label: "Download on the App Store" };
    }
    if (url.hostname === "testflight.apple.com" && /^\/join\/[a-zA-Z0-9]+\/?$/.test(url.pathname)) {
      return { href: url.href, label: "Join the iOS beta in TestFlight" };
    }
  } catch {
    return null;
  }
  return null;
}

const download = appleDownload();

export default function InstallAppButton() {
  const prompt = useSyncExternalStore(subscribe, () => installPrompt);
  const isInstalled = useSyncExternalStore(subscribe, () => installed);
  const [showHelp, setShowHelp] = useState(false);

  const ua = navigator.userAgent;
  // iPadOS identifies itself as a Mac.
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  // "; wv)" marks an Android WebView, which includes the MediConnect Android app.
  const isWebView = /; wv\)/.test(ua);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  if (window.mediconnectApp || isInstalled || isStandalone || isWebView || !(prompt || isIOS || isAndroid)) {
    return null;
  }

  if (isIOS) {
    return (
      <section className="install-app ios-install" aria-label="Install MediConnect">
        {download && <a className="install-btn" href={download.href}>{download.label}</a>}
        <button className="install-btn" type="button" aria-expanded={showHelp}
          aria-controls="ios-install-help" onClick={() => setShowHelp(!showHelp)}>
          Add to Home Screen
        </button>
        <div id="ios-install-help" className="install-help" hidden={!showHelp}>
          <ol>
            <li>Open this page in <strong>Safari</strong>.</li>
            <li>Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. If missing, select Edit Actions.</li>
            <li>Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
          </ol>
          <p>Open MediConnect from your Home Screen. Internet access is required.</p>
        </div>
      </section>
    );
  }

  const handleClick = async () => {
    if (!prompt) {
      setShowHelp(true);
      return;
    }
    prompt.prompt();
    await prompt.userChoice;
    // A prompt can only be used once.
    update(null);
  };

  return (
    <div className="install-app">
      <button type="button" className="install-btn" onClick={handleClick}>
        📲 Install app
      </button>
      {showHelp && !prompt && (
        <p className="install-help" role="status">
          Open your browser menu (⋮), then tap “Install app” or “Add to Home screen”.
        </p>
      )}
    </div>
  );
}
