// app/components/support/tickets/SystemPicker.tsx

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import { fetchData, inputClass } from "./ticketUi";

/**
 * Pick a record that already exists in the system (a product, a sales order).
 * Typing only searches: nothing typed is saved unless it is picked from the list.
 */
export default function SystemPicker<T extends { id: string }>({
  id,
  icon,
  label,
  linked,
  placeholder,
  emptyText,
  searchUrl,
  renderOption,
  onPick,
  onClear,
}: {
  id: string;
  icon: string;
  /** What is chosen now, shown when the box isn't being searched. */
  label: string;
  /** Whether `label` is a record in the system (true) or text from an old ticket (false). */
  linked: boolean;
  placeholder: string;
  emptyText: string;
  searchUrl: (term: string) => string;
  renderOption: (option: T) => ReactNode;
  onPick: (option: T) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const { data: options, isLoading, error } = useSWR<T[]>(open ? searchUrl(term) : null, fetchData<T[]>, {
    keepPreviousData: true,
  });

  const start = () => {
    setText("");
    setTerm("");
    setOpen(true);
  };

  return (
    <div ref={boxRef} className="relative">
      <Icon icon={icon} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500" />
      <input
        value={open ? text : label}
        onChange={(e) => setText(e.target.value)}
        onFocus={start}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            e.currentTarget.blur();
          }
        }}
        placeholder={open && label ? label : placeholder}
        className={`${inputClass} pl-9 pr-9`}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
      />

      {!open && label && (
        <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {linked ? (
            <Icon icon="solar:verified-check-bold" className="text-lg text-emerald-600" aria-label="From the system" />
          ) : (
            <Icon
              icon="tabler:alert-circle"
              className="text-lg text-amber-500"
              aria-label="Typed on an old ticket, not in the system"
            />
          )}
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <Icon icon="tabler:x" className="text-sm" />
          </button>
        </span>
      )}

      {!open && label && !linked && (
        <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">Not in the system. Search to link it.</p>
      )}

      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {error && <li className="px-3 py-2 text-xs text-rose-600">Could not search. Try again.</li>}
          {!options && isLoading && <li className="px-3 py-2 text-xs text-slate-500">Searching…</li>}
          {options?.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">{emptyText}</li>}
          {options?.map((o) => (
            <li key={o.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => {
                  onPick(o);
                  setOpen(false);
                }}
                className="flex w-full flex-col px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
              >
                {renderOption(o)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
