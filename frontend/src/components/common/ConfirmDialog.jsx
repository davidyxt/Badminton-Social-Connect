import { useEffect } from "react";
import { createPortal } from "react-dom";
import Spinner from "./Spinner";
import "./ConfirmDialog.css";

// A confirmation sheet for actions that are hard to undo.
//   tone: "danger" (red confirm button) or none
//   children: extra content, e.g. a reason box
function ConfirmDialog({
  open,
  title,
  message,
  warning,
  confirmLabel,
  cancelLabel = "Keep it",
  tone,
  busy = false,
  onConfirm,
  onCancel,
  children,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && !busy && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return createPortal(
    <div className="confirm-layer">
      <button
        type="button"
        className="confirm-backdrop"
        aria-label="Close"
        onClick={() => !busy && onCancel()}
      />
      <div
        className="confirm-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
      >
        <h2 id="confirm-title">{title}</h2>
        {message && <p className="confirm-message">{message}</p>}
        {warning && <p className="confirm-warning">{warning}</p>}
        {children}
        <div className="confirm-actions">
          <button
            type="button"
            className="confirm-cancel"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`confirm-ok${tone ? ` confirm-ok--${tone}` : ""}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? <Spinner inline label="Working" /> : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default ConfirmDialog;
