import React, { useState } from "react";
import poses from "../styles/assets/baby-doctor.webp";

export function TourHost({ wave = false }) {
  return (
    <span className={`baby-doctor tour-host ${wave ? "wave" : "guide"}`} aria-hidden="true">
      <img src={poses} alt="" />
    </span>
  );
}

export default function BabyDoctor() {
  const [ready, setReady] = useState(false);

  return (
    <span className={ready ? "baby-doctor ready" : "baby-doctor"} aria-hidden="true">
      <span className="doctor-window">
        <span className="doctor-pose">
          <img src={poses} alt="" onLoad={() => setReady(true)} />
        </span>
      </span>
      {/* The hands stay on the tab while the doctor peeks over it. */}
      <span className="doctor-hands"><img src={poses} alt="" /></span>
    </span>
  );
}
