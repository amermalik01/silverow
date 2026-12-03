// app/components/crm/prospects/components/ProspectAccordionItem.tsx
//
// Shared accordion row used by the prospect Notes and Activity tabs so both
// lists look and behave the same: only the subject line is shown, clicking it
// expands the full message.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

type Props = {
  icon: string;
  /** Tailwind classes for the round icon badge (bg + text colour). */
  iconClassName?: string;
  title: string;
  /** Small coloured label next to the title (e.g. activity type). */
  badge?: ReactNode;
  date: string;
  author?: string | null;
  open: boolean;
  onToggle: () => void;
  /** Edit / delete buttons shown on the right of the header row. */
  actions?: ReactNode;
  children: ReactNode;
};

export default function ProspectAccordionItem({
  icon,
  iconClassName = "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400",
  title,
  badge,
  date,
  author,
  open,
  onToggle,
  actions,
  children,
}: Props) {
  return (
    <div
      className={`group overflow-hidden rounded-xl border transition-colors ${
        open
          ? "border-emerald-200 bg-emerald-50/40 shadow-2xs dark:border-emerald-900/70 dark:bg-emerald-950/20"
          : "border-slate-200 bg-white hover:border-emerald-200 dark:border-slate-800 dark:bg-[#11161D] dark:hover:border-emerald-900/70"
      }`}
    >
      <div className="flex items-center gap-2 pr-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left"
        >
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconClassName}`}
          >
            <Icon icon={icon} className="h-4 w-4" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span
                className={`truncate text-sm font-semibold ${
                  open
                    ? "text-emerald-900 dark:text-emerald-200"
                    : "text-slate-900 dark:text-slate-100"
                }`}
              >
                {title}
              </span>
              {badge}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Icon icon="lucide:clock" className="h-3 w-3" />
                {date}
              </span>
              {author && (
                <span className="flex items-center gap-1">
                  <Icon icon="lucide:user" className="h-3 w-3" />
                  {author}
                </span>
              )}
            </span>
          </span>

          <Icon
            icon="lucide:chevron-down"
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
              open ? "rotate-180 text-emerald-600" : ""
            }`}
          />
        </button>

        {actions && (
          <span className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
            {actions}
          </span>
        )}
      </div>

      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden">
          <div className="border-t border-emerald-100 px-4 py-3 pl-[3.25rem] dark:border-emerald-900/50">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Small toolbar shared by both tabs (refresh, expand/collapse all, add). */
export function ProspectAccordionToolbar({
  loading,
  onRefresh,
  count,
  allOpen,
  onToggleAll,
  addLabel,
  onAdd,
}: {
  loading: boolean;
  onRefresh: () => void;
  count: number;
  allOpen: boolean;
  onToggleAll: () => void;
  addLabel?: string;
  onAdd?: () => void;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline disabled:opacity-50 dark:text-emerald-400"
        >
          <Icon
            icon="lucide:refresh-cw"
            className={loading ? "animate-spin" : ""}
          />
          {loading ? "Refreshing..." : "Refresh"}
        </button>

        {count > 1 && (
          <button
            type="button"
            onClick={onToggleAll}
            className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <Icon
              icon={allOpen ? "lucide:chevrons-down-up" : "lucide:chevrons-up-down"}
            />
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}

        {count > 0 && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {count}
          </span>
        )}
      </div>

      {addLabel && onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="flex items-center gap-1.5 rounded-md bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900"
        >
          <Icon icon="lucide:plus" className="text-sm" />
          {addLabel}
        </button>
      )}
    </div>
  );
}
