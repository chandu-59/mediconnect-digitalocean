import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export default function ModalCard({ title, children, onClose, className = "" }) {
  const dialog = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.focus({ preventScroll: true });
    return () => previous?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (event.key === "Escape" && dialogs[dialogs.length - 1] === dialog.current) onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      role="presentation"
      className="modal-backdrop"
      onClick={(event) => { event.stopPropagation(); onClose(); }}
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
          <button type="button" className="btn btn-xs" onClick={onClose} aria-label="Close dialog">
            ×
          </button>
        </div>

        {children}
      </div>
    </div>, document.body
  );
}
