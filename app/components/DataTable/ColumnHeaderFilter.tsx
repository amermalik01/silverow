// app/components/DataTable/ColumnHeaderFilter.tsx
//
// Inline filter shown under each column header when "Column Filters" is on.
// Light inputs that match the table theme. Empty values stay empty (no NaN),
// so opening the filter row never applies a filter by itself.

"use client";

import React from "react";
import { format } from "date-fns";
import { ColumnConfig, FilterValue } from "@/types/table";
import { DatePicker } from "@/components/ui/date-picker";

interface Props {
  column: ColumnConfig;
  filters: FilterValue;
  onFilterChange: (columnKey: string, filterData: FilterValue[string]) => void;
}

const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-emerald-200 bg-white px-2 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-emerald-900 dark:bg-slate-950 dark:text-slate-100";

/** Keep only digits, one dot and a leading minus. */
function sanitizeNumber(input: string) {
  let value = input.replace(/[^\d.-]/g, "");
  value = value.replace(/(?!^)-/g, "");
  const dot = value.indexOf(".");
  if (dot !== -1) {
    value = value.slice(0, dot + 1) + value.slice(dot + 1).replace(/\./g, "");
  }
  return value;
}

const toDate = (value?: string | number) =>
  value ? new Date(`${value}T00:00:00`) : undefined;

export const ColumnHeaderFilter: React.FC<Props> = ({
  column,
  filters,
  onFilterChange,
}) => {
  const current = filters[column.columnKey] || { type: column.dataType };

  /* ---------------------------------------------------------------------- */
  /* Date range                                                              */
  /* ---------------------------------------------------------------------- */
  if (column.dataType === "date") {
    return (
      <div className="flex w-full min-w-[120px] flex-col gap-1">
        <DatePicker
          value={toDate(current.from)}
          onChange={(date) =>
            onFilterChange(column.columnKey, {
              ...current,
              type: "date",
              from: date ? format(date, "yyyy-MM-dd") : "",
            })
          }
          maxDate={toDate(current.to)}
          placeholder="From"
          className={inputClass}
        />
        <DatePicker
          value={toDate(current.to)}
          onChange={(date) =>
            onFilterChange(column.columnKey, {
              ...current,
              type: "date",
              to: date ? format(date, "yyyy-MM-dd") : "",
            })
          }
          minDate={toDate(current.from)}
          placeholder="To"
          className={inputClass}
        />
      </div>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Number range                                                            */
  /* ---------------------------------------------------------------------- */
  if (column.dataType === "number") {
    const numberInput = (part: "from" | "to", placeholder: string) => (
      <input
        type="text"
        inputMode="decimal"
        placeholder={placeholder}
        value={current[part] ?? ""}
        onChange={(e) =>
          onFilterChange(column.columnKey, {
            ...current,
            type: "number",
            [part]: sanitizeNumber(e.target.value),
          })
        }
        className={`${inputClass} text-right tabular-nums`}
      />
    );

    return (
      <div className="flex w-full min-w-[90px] flex-col gap-1">
        {numberInput("from", "Min")}
        {numberInput("to", "Max")}
      </div>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Select                                                                  */
  /* ---------------------------------------------------------------------- */
  if (column.dataType === "select") {
    return (
      <select
        value={current.value ?? ""}
        onChange={(e) =>
          onFilterChange(column.columnKey, {
            ...current,
            type: "select",
            value: e.target.value,
          })
        }
        className={`${inputClass} cursor-pointer`}
      >
        <option value="">All</option>
        {column.options?.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Text                                                                    */
  /* ---------------------------------------------------------------------- */
  return (
    <input
      type="text"
      placeholder={`Filter ${column.label.toLowerCase()}…`}
      value={current.value ?? ""}
      onChange={(e) =>
        onFilterChange(column.columnKey, {
          ...current,
          type: "text",
          value: e.target.value,
        })
      }
      className={inputClass}
    />
  );
};
