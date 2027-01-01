import { CircleAlert, CircleCheck, Download, Info, X } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon =
          toast.kind === "success" ? CircleCheck : toast.kind === "error" ? CircleAlert : toast.kind === "update" ? Download : Info;
        return (
          <div key={toast.id} className={`toast toast--${toast.kind}`} role="status">
            <span className="toast__icon">
              <Icon size={18} />
            </span>
            <div className="toast__body">
              <strong>{toast.title}</strong>
              {toast.message && <span>{toast.message}</span>}
            </div>
            <button type="button" className="toast__close" onClick={() => dismissToast(toast.id)} aria-label="Cerrar">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
