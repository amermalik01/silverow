// app/components/shared/DateRangeFilter.tsx
//
// Date filter for dashboards and lists: presets (All time, This year, Last 30 days…) plus a
// custom from / to. The ranges themselves live in lib/date-range.ts.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import { DATE_PRESETS, formatRangeLabel, rangeForPreset, rangeName, type DateRange } from "@/lib/date-range";

import FilterPopover, { filterFieldClass, filterTriggerClass } from "./FilterPopover";

export default function DateRangeFilter({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (range: DateRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(value.from ?? "");
  const [customTo, setCustomTo] = useState(value.to ?? "");

  return (
    <FilterPopover
      open={open}
      setOpen={setOpen}
      trigger={
        <button
          type="button"
          onClick={() => {
            setCustomFrom(value.from ?? "");
            setCustomTo(value.to ?? "");
            setOpen(!open);
          }}
          title={formatRangeLabel(value)}
          className={filterTriggerClass}
        >
          <Icon icon="tabler:calendar" className="text-lg text-slate-600" />
          <span className="whitespace-nowrap tabular-nums">
            {rangeName(value)}
          </span>
          <Icon icon="tabler:chevron-down" className="text-slate-500" />
        </button>
      }
    >
      <div className="flex w-72 flex-col gap-3">
        <div className="grid grid-cols-2 gap-1">
          {DATE_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => {
                onChange(rangeForPreset(preset.value));
                setOpen(false);
              }}
              className={`rounded-md px-2 py-1.5 text-left text-sm ${
                value.preset === preset.value
                  ? "bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                  : "text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
          <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
            Custom range
          </p>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={customFrom}
              max={customTo || undefined}
              onChange={(event) => setCustomFrom(event.target.value)}
              className={filterFieldClass}
            />
            <input
              type="date"
              value={customTo}
              min={customFrom || undefined}
              onChange={(event) => setCustomTo(event.target.value)}
              className={filterFieldClass}
            />
          </div>
          <button
            type="button"
            disabled={!customFrom && !customTo}
            onClick={() => {
              onChange({
                preset: "custom",
                from: customFrom || null,
                to: customTo || null,
              });
              setOpen(false);
            }}
            className="mt-2 h-8 w-full rounded-md bg-emerald-800 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
          >
            Apply
          </button>
        </div>
      </div>
    </FilterPopover>
  );
}
