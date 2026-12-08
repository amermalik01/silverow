// app/components/hr/employees/tabs/EmployeeMultiSelect.tsx
"use client";

// Multi-select field + picker modal (Departments, Designations) in the
// system theme: gradient header, search, clear selection state, Apply/Cancel.

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

export type MultiOption = { id: string; name: string };

/* ------------------------------------------------------------------ */
/* Trigger (the field in the form)                                     */
/* ------------------------------------------------------------------ */

type TriggerProps = {
  options: MultiOption[];
  value: string[];
  placeholder: string;
  disabled?: boolean;
  onOpen: () => void;
  onRemove: (id: string) => void;
};

export function MultiSelectTrigger({ options, value, placeholder, disabled, onOpen, onRemove }: TriggerProps) {
  const selected = options.filter((o) => value.includes(o.id));

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={() => !disabled && onOpen()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "flex min-h-9 w-full items-center gap-2 rounded-lg border px-2 py-1 text-left text-sm transition",
        disabled
          ? "cursor-default border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60"
          : "cursor-pointer border-slate-300 bg-white hover:border-emerald-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {selected.length ? (
          selected.map((o) => (
            <span
              key={o.id}
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-50 py-0.5 pl-2 pr-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
            >
              <span className="truncate">{o.name}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${o.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(o.id);
                  }}
                  className="flex size-4 items-center justify-center rounded text-emerald-700 hover:bg-emerald-200/70 dark:hover:bg-emerald-900"
                >
                  <Icon icon="tabler:x" width={11} />
                </button>
              )}
            </span>
          ))
        ) : (
          <span className="px-1 text-slate-400">{disabled ? "—" : placeholder}</span>
        )}
      </div>
      {!disabled && (
        <span className="flex shrink-0 items-center gap-1 text-slate-400">
          {selected.length > 0 && (
            <span className="rounded-md bg-emerald-800 px-1.5 text-[10px] font-bold text-white">{selected.length}</span>
          )}
          <Icon icon="tabler:selector" width={16} />
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                                */
/* ------------------------------------------------------------------ */

type ModalProps = {
  title: string;
  subtitle: string;
  icon: string;
  /** Noun for counts and empty text, e.g. "department". */
  noun: string;
  options: MultiOption[];
  value: string[];
  onApply: (ids: string[]) => void;
  onClose: () => void;
};

/** Mount only while open: the working copy starts from `value` each time. */
export function MultiSelectModal({ title, subtitle, icon, noun, options, value, onApply, onClose }: ModalProps) {
  const [draft, setDraft] = useState<string[]>(value);
  const [search, setSearch] = useState("");

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const q = search.trim().toLowerCase();
  const visible = useMemo(
    () => (q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options),
    [options, q],
  );

  const toggle = (id: string) =>
    setDraft((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const allVisibleSelected = visible.length > 0 && visible.every((o) => draft.includes(o.id));

  const toggleAllVisible = () =>
    setDraft((cur) =>
      allVisibleSelected
        ? cur.filter((id) => !visible.some((o) => o.id === id))
        : Array.from(new Set([...cur, ...visible.map((o) => o.id)])),
    );

  const changed = draft.length !== value.length || draft.some((id) => !value.includes(id));
  const selectedOptions = options.filter((o) => draft.includes(o.id));
  const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150 dark:border-slate-800 dark:bg-[#11161D]"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-5 py-4 text-white">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
              <Icon icon={icon} width={20} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold">{title}</h3>
              <p className="text-[12px] text-emerald-100/85">{subtitle}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
            >
              <Icon icon="tabler:x" width={18} />
            </button>
          </div>

          <div className="relative mt-3.5">
            <Icon
              icon="tabler:search"
              width={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${noun}s…`}
              className="h-9 w-full rounded-xl border-0 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none ring-1 ring-white/30 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-300 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Selected summary */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-[#eef3ec]/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
          <span className="text-xs font-semibold text-[#36543b] dark:text-emerald-300">
            {draft.length ? `${plural(draft.length)} selected` : `No ${noun} selected`}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleAllVisible}
              disabled={!visible.length}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-emerald-800 transition hover:bg-[#d5e2d2] disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
            >
              {allVisibleSelected ? "Unselect shown" : q ? "Select shown" : "Select all"}
            </button>
            <button
              type="button"
              onClick={() => setDraft([])}
              disabled={!draft.length}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-40 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              Clear
            </button>
          </div>
        </div>

        {selectedOptions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-5 py-2.5 dark:border-slate-800">
            {selectedOptions.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => toggle(o.id)}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-800 py-0.5 pl-2.5 pr-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-900"
              >
                {o.name}
                <Icon icon="tabler:x" width={12} className="opacity-80" />
              </button>
            ))}
          </div>
        )}

        {/* Options */}
        <div className="min-h-[160px] flex-1 overflow-y-auto p-3">
          {options.length === 0 ? (
            <div className="flex flex-col items-center gap-1 py-10 text-center">
              <Icon icon="tabler:database-off" width={28} className="text-slate-300" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">No {noun}s yet</p>
              <p className="text-xs text-slate-500">Add them in Setup → Human Resource Setup.</p>
            </div>
          ) : visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No {noun} matches “{search}”.</p>
          ) : (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {visible.map((o) => {
                const active = draft.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="checkbox"
                    aria-checked={active}
                    onClick={() => toggle(o.id)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
                      active
                        ? "border-emerald-500 bg-emerald-50 shadow-sm dark:border-emerald-700 dark:bg-emerald-950/30"
                        : "border-slate-200 hover:border-emerald-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-md border transition",
                        active
                          ? "border-emerald-700 bg-emerald-700 text-white"
                          : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900",
                      )}
                    >
                      {active && <Icon icon="tabler:check" width={14} />}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 truncate text-sm",
                        active ? "font-semibold text-emerald-900 dark:text-emerald-200" : "text-slate-700 dark:text-slate-300",
                      )}
                    >
                      {o.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
          <span className="text-[11px] text-slate-500">{changed ? "Unsaved selection" : "No changes"}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draft);
                onClose();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900"
            >
              <Icon icon="tabler:check" width={15} />
              Apply{draft.length ? ` (${draft.length})` : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
