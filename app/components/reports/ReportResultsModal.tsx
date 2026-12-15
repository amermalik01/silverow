// app/components/reports/ReportResultsModal.tsx
// Report results in a large pop-up with Download PDF / Download Excel buttons.

"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

export function ReportResultsModal({
  open,
  icon,
  title,
  subtitle,
  onClose,
  onPdf,
  onExcel,
  pdfBusy,
  toolbar,
  children,
}: {
  open: boolean;
  icon: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onPdf?: () => void;
  onExcel?: () => void;
  pdfBusy?: boolean;
  /** Controls shown under the header, e.g. currency or display options. */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const btn =
    "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60";

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px] sm:p-5" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[94vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-2xl bg-slate-50 shadow-2xl dark:bg-[#0B0F14]"
      >
        <header className="relative shrink-0 overflow-hidden bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-700 px-5 py-4 text-white">
          <span className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-white/10" />
          <div className="relative flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
                <Icon icon={icon} className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold tracking-tight text-white sm:text-xl">{title}</h2>
                {subtitle && <p className="truncate text-xs text-emerald-100 sm:text-sm">{subtitle}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onPdf && (
                <button type="button" onClick={onPdf} disabled={pdfBusy} className={`${btn} bg-white text-rose-700 hover:bg-rose-50`}>
                  <Icon icon={pdfBusy ? "tabler:loader-2" : "tabler:file-type-pdf"} className={`h-5 w-5 ${pdfBusy ? "animate-spin" : ""}`} />
                  Download PDF
                </button>
              )}
              {onExcel && (
                <button type="button" onClick={onExcel} className={`${btn} bg-white text-emerald-800 hover:bg-emerald-50`}>
                  <Icon icon="tabler:file-spreadsheet" className="h-5 w-5" />
                  Download Excel
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                title="Close (Esc)"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 transition hover:bg-white/25"
              >
                <Icon icon="tabler:x" className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>
        {toolbar && (
          <div className="shrink-0 border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-[#11161D]">{toolbar}</div>
        )}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
