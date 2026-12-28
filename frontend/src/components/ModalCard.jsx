import React, { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export default function ModalCard({ title, children, onClose, className = "" }) {
  const dialog = useRef(null);
  const closing = useRef(false);

  const dismiss = useCallback(() => {
    if (closing.current) return;
    const backdrop = dialog.current?.parentElement;
    if (!backdrop?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onClose();
      return;
    }
    closing.current = true;
    dialog.current.inert = true;
    const fade = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 100, easing: "ease-out", fill: "forwards",
    });
    fade.finished.catch(() => {}).then(() => {
      if (dialog.current) onClose();
    });
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.focus({ preventScroll: true });
    return () => previous?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (event.key === "Escape" && dialogs[dialogs.length - 1] === dialog.current) dismiss();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [dismiss]);

  return createPortal(
    <div
      role="presentation"
      className="modal-backdrop"
      onClick={(event) => { event.stopPropagation(); dismiss(); }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`card modal-card ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-heading">
          <strong>{title}</strong>
          <button type="button" className="btn btn-xs" onClick={dismiss} aria-label="Close dialog">
            ×
          </button>
        </div>

        {children}
      </div>
    </div>, document.body
  );
}
