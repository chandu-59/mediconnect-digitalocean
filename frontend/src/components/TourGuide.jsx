import React, { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import BabyDoctor, { TourHost } from "./BabyDoctor";
import { screenTour } from "./tourSteps";
import "../styles/DashboardTour.css";
import "../styles/BabyDoctor.css";

const TourContext = createContext(null);
export const useTour = () => useContext(TourContext);

export default function TourGuide({ children }) {
  const { user } = useAuth();
  const { pathname, key } = useLocation();
  const [tour, setTour] = useState(null);
  const closeTour = useCallback(() => setTour(null), []);

  // Never carry a prompt, spotlight or consent over to another page or account.
  useLayoutEffect(closeTour, [key, user?.id, closeTour]);

  function requestTour(trigger) {
    trigger.focus({ preventScroll: true });
    setTour(screenTour(pathname, user?.role === "doctor"));
  }

  return (
    <TourContext.Provider value={requestTour}>
      {children}
      {tour && <TourDialog tour={tour} onClose={closeTour} />}
      <button type="button" className="tour-doctor" aria-haspopup="dialog"
        aria-label="Tour with the baby doctor" onClick={event => requestTour(event.currentTarget)}>
        <BabyDoctor />
        <span className="tour-tab">Tour</span>
      </button>
    </TourContext.Provider>
  );
}

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

// Measure the real controls so the guide follows text wrapping, rotation and the sticky header.
function placeStep(dialog, target, panel, ring) {
  const width = dialog.clientWidth;
  const height = dialog.clientHeight;
  const gap = height <= 440 ? 8 : 14;
  const pad = 4;
  const headerBottom = document.querySelector(".header-bar")?.getBoundingClientRect().bottom ?? 0;
  const inHeader = target.closest(".header-bar");
  const menu = target.closest(".header-menu");
  const card = panel.getBoundingClientRect();

  if (menu && menu.clientHeight) {
    menu.scrollTop += target.getBoundingClientRect().top - menu.getBoundingClientRect().top - 12;
  } else if (!inHeader) {
    const box = target.getBoundingClientRect();
    // Keep the page still when the target and its guide already fit together.
    const visible = box.top >= headerBottom + gap && box.bottom <= height - gap;
    const space = Math.max(box.top - headerBottom, height - box.bottom);
    if (!visible || space < card.height + 2 * gap + pad) {
      const room = height - headerBottom - card.height - 3 * gap;
      const top = headerBottom + gap + Math.max(0, (room - box.height) / 2);
      window.scrollBy({ top: box.top - top, behavior: "instant" });
    }
  }

  const box = target.getBoundingClientRect();
  const x = Math.max(pad, box.left - pad);
  const y = Math.max(inHeader ? pad : headerBottom + pad, box.top - pad);
  let right = Math.min(width - pad, box.right + pad);
  const bottom = Math.min(height - pad, box.bottom + pad);
  let left = (x + right - card.width) / 2;
  let top = bottom + gap;
  if (top + card.height > height - gap) {
    if (y > card.height + 2 * gap) {
      top = y - gap - card.height;
    } else if (right + card.width + 2 * gap <= width || x >= card.width + 2 * gap) {
      left = x >= card.width + 2 * gap ? x - card.width - gap : right + gap;
      top = (y + bottom - card.height) / 2;
    } else {
      // In short landscape windows, leave the left of a full-width control visible.
      if (width - card.width - x > 140) {
        left = width - card.width - gap;
        right = left - gap;
        top = (height - card.height) / 2;
      } else {
        top = height - card.height - gap;
      }
    }
  }
  Object.assign(ring.style, {
    top: y + "px", left: x + "px", width: right - x + "px", height: bottom - y + "px",
  });
  Object.assign(panel.style, {
    top: clamp(top, gap, height - card.height - gap) + "px",
    left: clamp(left, gap, width - card.width - gap) + "px",
  });
}

function TourDialog({ tour, onClose }) {
  const [index, setIndex] = useState(-1);
  const { steps } = tour;
  const [selector, title, description] = steps[index] || [];
  const last = index === steps.length - 1;
  const dialog = useRef(null);
  const ring = useRef(null);
  const panel = useRef(null);
  const next = useRef(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    const scrollY = window.scrollY;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      root.style.overflow = overflow;
      previous?.focus({ preventScroll: true });
      window.scrollTo({ top: scrollY, behavior: "instant" });
    };
  }, []);

  useLayoutEffect(() => {
    if (!selector) return;
    const target = document.querySelector(selector);
    if (!target) {
      onClose();
      return;
    }
    next.current.focus({ preventScroll: true });
    const menu = target.closest(".header-menu");
    menu?.classList.add("tour-expanded");
    panel.current.scrollTop = 0;
    const reposition = () => placeStep(dialog.current, target, panel.current, ring.current);
    reposition();
    const observer = new ResizeObserver(reposition);
    for (const el of [target, panel.current, dialog.current, document.querySelector("main")]) observer.observe(el);
    return () => {
      observer.disconnect();
      menu?.classList.remove("tour-expanded");
    };
  }, [selector, onClose]);

  if (index === -1) {
    return (
      <dialog ref={dialog} className="tour-invite" aria-labelledby="tour-question"
        aria-describedby="tour-detail" onCancel={event => { event.preventDefault(); onClose(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div className="tour-panel">
          <div className="tour-header">
            <TourHost wave />
            <div>
              <h2 id="tour-question">Want a quick tour?</h2>
              <p id="tour-detail">{steps.length === 1 ? "I have one tip for this page." : `I’ll show you around in ${steps.length} steps.`}</p>
            </div>
          </div>
          <div className="tour-controls">
            <button type="button" onClick={onClose}>Not now</button>
            <button type="button" className="tour-next" onClick={() => setIndex(0)}>Start tour</button>
          </div>
        </div>
      </dialog>
    );
  }

  return (
    <dialog ref={dialog} className="dashboard-tour" aria-label={tour.title + " tour"}
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <div ref={ring} className="tour-ring" aria-hidden="true" />
      <div ref={panel} className="tour-panel">
        <div aria-live="polite" aria-atomic="true">
          <div className="tour-header">
            <TourHost wave={last} />
            <div>
              <div className="tour-progress">Step {index + 1} of {steps.length}</div>
              <h2>{title}</h2>
            </div>
          </div>
          <p>{description}</p>
        </div>
        <div className="tour-controls">
          <button type="button" className="tour-skip" onClick={onClose}>Skip tour</button>
          {index > 0 && <button type="button" onClick={() => setIndex(index - 1)}>Back</button>}
          <button type="button" className="tour-next" ref={next}
            onClick={() => last ? onClose() : setIndex(index + 1)}>{last ? "Finish" : "Next"}</button>
        </div>
      </div>
    </dialog>
  );
}
