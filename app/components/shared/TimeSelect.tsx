// app/components/shared/TimeSelect.tsx
// Easy time picker: hour, minute and AM/PM drop-downs. Value is "HH:MM" (24 h) or "" for none.

"use client";

import { Icon } from "@iconify/react";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Shows a small "clear" button when a time is set (for optional times). */
  clearable?: boolean;
  /** Used when someone picks a minute or AM/PM before the hour. */
  fallbackHour?: number;
  disabled?: boolean;
  label?: string;
};

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

const partClass =
  "h-10 min-w-0 flex-1 cursor-pointer rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-semibold tabular-nums text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

function split(value: string): { hour: number; minute: string; pm: boolean } | null {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const h24 = Number(match[1]);
  return { hour: h24 % 12 === 0 ? 12 : h24 % 12, minute: match[2], pm: h24 >= 12 };
}

function join(hour: number, minute: string, pm: boolean): string {
  const h24 = (hour % 12) + (pm ? 12 : 0);
  return `${String(h24).padStart(2, "0")}:${minute}`;
}

/** Morning for 7–11, afternoon otherwise: the likely guess for office hours. */
const guessPm = (hour: number) => !(hour >= 7 && hour <= 11);

export default function TimeSelect({ value, onChange, clearable = false, fallbackHour = 9, disabled, label }: Props) {
  const parts = split(value);
  const minutes = parts && !MINUTES.includes(parts.minute) ? [...MINUTES, parts.minute].sort() : MINUTES;

  const setHour = (raw: string) => {
    if (!raw) return onChange("");
    const hour = Number(raw);
    onChange(join(hour, parts?.minute ?? "00", parts ? parts.pm : guessPm(hour)));
  };
  const setMinute = (minute: string) => {
    const hour = parts?.hour ?? fallbackHour;
    onChange(join(hour, minute, parts ? parts.pm : guessPm(hour)));
  };
  const setPm = (pm: boolean) => onChange(join(parts?.hour ?? fallbackHour, parts?.minute ?? "00", pm));

  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <select
        aria-label={label ? `${label} hour` : "Hour"}
        value={parts ? String(parts.hour) : ""}
        disabled={disabled}
        onChange={(e) => setHour(e.target.value)}
        className={partClass}
      >
        <option value="">--</option>
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="font-bold text-slate-400">:</span>
      <select
        aria-label={label ? `${label} minute` : "Minute"}
        value={parts?.minute ?? ""}
        disabled={disabled}
        onChange={(e) => setMinute(e.target.value)}
        className={partClass}
      >
        {!parts && <option value="">--</option>}
        {minutes.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <div className="flex h-10 shrink-0 overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700">
        {(["AM", "PM"] as const).map((p) => {
          const active = parts ? parts.pm === (p === "PM") : false;
          return (
            <button
              key={p}
              type="button"
              disabled={disabled}
              onClick={() => setPm(p === "PM")}
              className={`px-2 text-xs font-bold transition ${
                active
                  ? "bg-emerald-800 text-white"
                  : "bg-white text-slate-500 hover:bg-emerald-50 dark:bg-slate-950 dark:text-slate-400 dark:hover:bg-slate-900"
              }`}
            >
              {p}
            </button>
          );
        })}
      </div>
      {clearable && parts && !disabled && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear time"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <Icon icon="tabler:x" />
        </button>
      )}
    </div>
  );
}
