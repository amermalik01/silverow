// app/components/setup/system/roles/matrix/MatrixToolbar.tsx
"use client";

import { Icon } from "@iconify/react";

type Props = {
  query: string;
  onlyTicked: boolean;
  onQueryChange: (value: string) => void;
  onOnlyTickedChange: (value: boolean) => void;
};

export default function MatrixToolbar({
  query,
  onlyTicked,
  onQueryChange,
  onOnlyTickedChange,
}: Props) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 pb-3 dark:border-slate-800">
      <div className="relative min-w-[200px] flex-1">
        <Icon
          icon="solar:magnifer-linear"
          width={15}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search all areas, e.g. invoice, VAT, leave…"
          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
            aria-label="Clear search"
          >
            <Icon icon="solar:close-circle-linear" width={16} />
          </button>
        )}
      </div>
      <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 select-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
        <input
          type="checkbox"
          checked={onlyTicked}
          onChange={(e) => onOnlyTickedChange(e.target.checked)}
          className="accent-emerald-600"
        />
        Show only ticked
      </label>
    </div>
  );
}
