import React, { useState } from "react";

// The signed APK built from android/ (see android/README.md).
const APK_URL = `${import.meta.env.BASE_URL}download/mediconnect.apk`;

export default function DownloadAppButton() {
  const [started, setStarted] = useState(false);
  const ua = navigator.userAgent;
  // Android browsers only. "; wv)" marks a WebView, which includes the Android app itself.
  if (window.mediconnectApp || !/Android/.test(ua) || /; wv\)/.test(ua)) {
    return null;
  }

  return (
    <div className="install-app">
      <a className="install-btn" href={APK_URL} download="MediConnect.apk" onClick={() => setStarted(true)}>
        ⬇️ Download Android app
      </a>
      <p className="install-help" role="status">
        {started
          ? "Open the downloaded file. If Android asks, allow installing from this browser."
          : "Includes phone notifications."}
      </p>
    </div>
  );
}
