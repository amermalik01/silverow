// app/components/shared/FilterPopover.tsx
//
// Small panel that opens under a filter button. Closes on an outside click or Escape, and
// shifts sideways when it would run off the screen (phones).

"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

/** Look of the button that opens a filter panel. */
export const filterTriggerClass =
  "flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

/** Look of the inputs and selects inside a filter panel. */
export const filterFieldClass =
  "h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200";

const SCREEN_MARGIN = 8;

export default function FilterPopover({
  trigger,
  children,
  open,
  setOpen,
  align = "right",
}: {
  trigger: ReactNode;
  children: ReactNode;
  open: boolean;
  setOpen: (open: boolean) => void;
  align?: "left" | "right";
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointer = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;

    const rect = panel.getBoundingClientRect();
    const overRight = rect.right - (document.documentElement.clientWidth - SCREEN_MARGIN);
    const shift = rect.left < SCREEN_MARGIN ? SCREEN_MARGIN - rect.left : overRight > 0 ? -overRight : 0;
    if (shift) panel.style.transform = `translateX(${shift}px)`;
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      {trigger}
      {open && (
        <div
          ref={panelRef}
          className={`absolute top-full z-40 mt-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
