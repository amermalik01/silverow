// app/components/finance/general-journal/AccountSelect.tsx
// Searchable G/L account picker for a journal line: shows "6100 – Marketing Expense",
// opens a list you can type to filter. The list is drawn in a fixed layer so the
// table's scroll container never cuts it off.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

export type GLAccountOption = {
  id: string;
  code: string;
  name: string;
  account_type?: string | null;
};

type Props = {
  accounts: GLAccountOption[];
  value: string;
  /** Shown when the chosen account is not in `accounts` (e.g. now inactive). */
  fallbackLabel?: string;
  onChange: (account: GLAccountOption) => void;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
};

const label = (a: GLAccountOption) => `${a.code} – ${a.name}`;

export default function AccountSelect({
  accounts,
  value,
  fallbackLabel,
  onChange,
  disabled,
  invalid,
  placeholder = "Select account",
}: Props) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);

  const selected = accounts.find((a) => a.id === value);
  const text = selected ? label(selected) : value ? fallbackLabel || "Account" : "";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) => a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q));
  }, [accounts, query]);

  const place = () => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const height = 300;
    const up = r.bottom + height > window.innerHeight && r.top > height;
    setPos({ left: r.left, top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 320), up });
  };

  const openList = () => {
    if (disabled) return;
    place();
    setQuery("");
    setActive(Math.max(0, accounts.findIndex((a) => a.id === value)));
    setOpen(true);
  };

  // Close on outside click, scroll elsewhere or resize
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t) || listRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // Keep the highlighted row in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (a: GLAccountOption | undefined) => {
    if (!a) return;
    onChange(a);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            openList();
          }
        }}
        title={text || undefined}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900 ${
          invalid ? "border-rose-400" : "border-slate-200 dark:border-slate-700"
        }`}
      >
        <span className={`truncate ${text ? "" : "text-slate-400"}`}>{text || placeholder}</span>
        {!disabled && <Icon icon="tabler:chevron-down" className="h-4 w-4 shrink-0 text-slate-500" />}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={listRef}
            style={{
              position: "fixed",
              left: pos.left,
              width: pos.width,
              ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
            }}
            className="z-[80] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="border-b border-slate-100 p-2 dark:border-slate-800">
              <div className="relative">
                <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActive((i) => Math.min(i + 1, filtered.length - 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActive((i) => Math.max(i - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      choose(filtered[active]);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setOpen(false);
                      buttonRef.current?.focus();
                    }
                  }}
                  placeholder="Search code or name..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2 text-sm outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500">No accounts match “{query}”.</p>
              ) : (
                filtered.map((a, i) => {
                  const isSelected = a.id === value;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      data-index={i}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(a)}
                      className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm ${
                        i === active ? "bg-emerald-50 dark:bg-emerald-950/40" : ""
                      }`}
                    >
                      <span className="w-14 shrink-0 font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-400">{a.code}</span>
                      <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-200">{a.name}</span>
                      {isSelected && <Icon icon="tabler:check" className="h-4 w-4 shrink-0 text-emerald-700" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
