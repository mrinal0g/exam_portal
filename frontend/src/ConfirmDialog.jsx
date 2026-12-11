import { useState } from "react";

export default function ConfirmDialog({ open, title, message, confirmLabel = "Confirm", danger = false, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false);
  if (!open) return null;

  async function confirm() {
    setBusy(true);
    try {
      const result = await onConfirm();
      if (result !== false) onClose();
    }
    finally { setBusy(false); }
  }

  return (
    <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
        <div className={`confirm-icon ${danger ? "danger" : "info"}`}>{danger ? "!" : "?"}</div>
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-message">{message}</p>
        <div className="confirm-actions"><button className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className={danger ? "danger-button" : ""} onClick={confirm} disabled={busy}>{busy ? "Working…" : confirmLabel}</button></div>
      </section>
    </div>
  );
}
