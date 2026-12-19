"use client";
import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({
  open,
  title,
  kicker,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  kicker?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modalBackdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`modalDialog ${wide ? "modalWide" : ""}`}>
        <div className="modalHead">
          <div>
            {kicker && <div className="eyebrow">{kicker}</div>}
            <h2 id="modal-title">{title}</h2>
          </div>
          <button
            type="button"
            className="iconBtn"
            onClick={onClose}
            aria-label="Zamknij okno"
          >
            <X size={18} />
          </button>
        </div>
        <div className="modalContent">{children}</div>
        {footer && <div className="modalFoot">{footer}</div>}
      </div>
    </div>
  );
}
