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

  if (isInstalled || isStandalone || isWebView || !(prompt || isIOS || isAndroid)) {
    return null;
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
          {isIOS
            ? "In Safari, tap the Share button, then “Add to Home Screen”."
            : "Open your browser menu (⋮), then tap “Install app” or “Add to Home screen”."}
        </p>
      )}
    </div>
  );
}
