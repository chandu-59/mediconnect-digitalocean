import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export default function ModalCard({ title, children, onClose }) {
  const dialog = useRef(null);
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
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(0,0,0,0.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000
      }}
      onClick={(event) => { event.stopPropagation(); onClose(); }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="card"
        style={{
          width: "600px",
          maxWidth: "calc(100vw - 32px)",
          maxHeight: "80vh",
          overflowY: "auto",
          padding: 20,
          position: "relative"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12
          }}
        >
          <strong style={{ overflowWrap: "anywhere" }}>{title}</strong>
          <button className="btn btn-xs" onClick={onClose} aria-label="Close dialog">
            ×
          </button>
        </div>

        {children}
      </div>
    </div>, document.body
  );
}
