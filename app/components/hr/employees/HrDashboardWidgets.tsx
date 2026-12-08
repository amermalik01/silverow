// app/components/hr/employees/HrDashboardWidgets.tsx
//
// Graphical widgets for the HR dashboard: employment type donut, attendance
// overview (period filter, stacked bars) and leave overview (period filter,
// donut by leave type, status counts, upcoming leave).

"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

export type Period = "this_month" | "last_month" | "last_30_days" | "this_year" | "last_year";

const PERIODS: { value: Period; label: string }[] = [
  { value: "this_month", label: "This Month" },
  { value: "last_month", label: "Last Month" },
  { value: "last_30_days", label: "Last 30 Days" },
  { value: "this_year", label: "This Year" },
  { value: "last_year", label: "Last Year" },
];

const PALETTE = ["#047857", "#0ea5e9", "#f59e0b", "#8b5cf6", "#f43f5e", "#14b8a6", "#f97316", "#64748b"];

/** Leave type colour names (types/hr/leave LEAVE_COLORS) as hex. */
const LEAVE_HEX: Record<string, string> = {
  emerald: "#10b981",
  sky: "#0ea5e9",
  amber: "#f59e0b",
  rose: "#f43f5e",
  violet: "#8b5cf6",
  teal: "#14b8a6",
  orange: "#f97316",
  slate: "#64748b",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const shortDate = (value: string) => {
  const [y, m, d] = value.split("-").map(Number);
  return d ? `${d} ${MONTHS[(m || 1) - 1]}` : `${MONTHS[(m || 1) - 1]} ${String(y).slice(2)}`;
};

/* ------------------------------------------------------------------ */
/*  Shared bits                                                        */
/* ------------------------------------------------------------------ */

function PeriodSelect({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="relative">
      <Icon icon="tabler:calendar" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-700" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Period)}
        className="h-8 appearance-none rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        {PERIODS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <Icon icon="tabler:chevron-down" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
    </div>
  );
}

function WidgetHeader({
  icon,
  title,
  subtitle,
  right,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
          <Icon icon={icon} className="h-5 w-5 text-emerald-700" />
          {title}
        </h3>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

function WidgetMessage({ loading, error, empty }: { loading?: boolean; error?: string | null; empty?: string }) {
  if (loading)
    return (
      <div className="flex h-40 items-center justify-center text-sm text-emerald-700">
        <Icon icon="svg-spinners:180-ring-with-bg" className="mr-2 h-5 w-5" />
        Loading…
      </div>
    );
  if (error)
    return (
      <div className="flex h-40 flex-col items-center justify-center gap-1 text-center text-sm text-slate-500">
        <Icon icon="tabler:lock" className="h-6 w-6 text-slate-300" />
        {error}
      </div>
    );
  return <div className="flex h-40 items-center justify-center text-sm text-slate-400">{empty}</div>;
}

/** Simple SVG donut with centre label and legend. */
export function DonutChart({
  segments,
  centerValue,
  centerLabel,
}: {
  segments: { label: string; value: number; color: string }[];
  centerValue: string;
  centerLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = segments.reduce((s, x) => s + x.value, 0);
  const R = 52;
  const C = 2 * Math.PI * R;

  let offset = 0;
  const arcs = segments.map((seg, i) => {
    const len = total > 0 ? (seg.value / total) * C : 0;
    const arc = { ...seg, i, dash: `${Math.max(len - (segments.length > 1 ? 2 : 0), 0)} ${C}`, offset: -offset };
    offset += len;
    return arc;
  });

  const active = hover !== null ? segments[hover] : null;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <svg viewBox="0 0 140 140" className="h-40 w-40 shrink-0 -rotate-90">
        <circle cx="70" cy="70" r={R} fill="none" stroke="currentColor" strokeWidth="18" className="text-slate-100 dark:text-slate-800" />
        {arcs.map((a) => (
          <circle
            key={a.label}
            cx="70"
            cy="70"
            r={R}
            fill="none"
            stroke={a.color}
            strokeWidth={hover === a.i ? 22 : 18}
            strokeDasharray={a.dash}
            strokeDashoffset={a.offset}
            className="cursor-pointer transition-all duration-200"
            onMouseEnter={() => setHover(a.i)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${a.label}: ${a.value}`}</title>
          </circle>
        ))}
        <g className="rotate-90" style={{ transformOrigin: "70px 70px" }}>
          <text x="70" y="68" textAnchor="middle" className="fill-slate-900 text-[22px] font-bold dark:fill-white">
            {active ? active.value : centerValue}
          </text>
          <text x="70" y="86" textAnchor="middle" className="fill-slate-500 text-[9px]">
            {active ? (active.label.length > 16 ? `${active.label.slice(0, 15)}…` : active.label) : centerLabel}
          </text>
        </g>
      </svg>

      <ul className="w-full min-w-0 flex-1 space-y-1.5">
        {segments.map((seg, i) => (
          <li
            key={seg.label}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-sm transition-colors ${hover === i ? "bg-slate-50 dark:bg-slate-800/60" : ""}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: seg.color }} />
              <span className="truncate text-slate-700 dark:text-slate-300">{seg.label}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-slate-100">{seg.value.toLocaleString("en-GB")}</span>
              <span className="ml-1.5 text-xs text-slate-400">{total > 0 ? Math.round((seg.value / total) * 100) : 0}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Employment type                                                    */
/* ------------------------------------------------------------------ */

export function EmploymentTypeWidget({
  rows,
  loading,
}: {
  rows: { name: string; count: number }[];
  loading: boolean;
}) {
  const total = rows.reduce((s, r) => s + r.count, 0);
  return (
    <section className={`${cardClass} p-5`}>
      <WidgetHeader icon="tabler:chart-donut-3" title="Employees Overview" subtitle="Active employees by employment type" />
      {loading || rows.length === 0 ? (
        <WidgetMessage loading={loading} empty="No active employees yet." />
      ) : (
        <DonutChart
          segments={rows.map((r, i) => ({ label: r.name, value: r.count, color: PALETTE[i % PALETTE.length] }))}
          centerValue={total.toLocaleString("en-GB")}
          centerLabel="Employees"
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Attendance                                                         */
/* ------------------------------------------------------------------ */

type AttendanceData = {
  from: string;
  to: string;
  granularity: "day" | "month";
  totals: {
    present: number;
    half_day: number;
    absent: number;
    leave: number;
    holiday: number;
    late: number;
    avg_worked_minutes: number;
    attendance_rate: number | null;
  };
  series: { label: string; present: number; half_day: number; absent: number; leave: number }[];
};

const ATT_KEYS = [
  { key: "present", label: "Present", color: "#059669" },
  { key: "half_day", label: "Half Day", color: "#2dd4bf" },
  { key: "leave", label: "On Leave", color: "#0ea5e9" },
  { key: "absent", label: "Absent", color: "#f43f5e" },
] as const;

function useWidgetData<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(url)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (res.status === 403) throw new Error("You don't have access to these figures.");
        if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
        if (!cancelled) setData(body.data);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Could not load."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [url]);

  return { data, loading, error };
}

export function AttendanceWidget({ slug }: { slug: string }) {
  const [period, setPeriod] = useState<Period>("this_month");
  const { data, loading, error } = useWidgetData<AttendanceData>(`/api/hr/employees/dashboard/attendance?period=${period}`);
  const [hover, setHover] = useState<number | null>(null);

  const series = data?.series ?? [];
  const max = useMemo(
    () => Math.max(1, ...series.map((s) => s.present + s.half_day + s.absent + s.leave)),
    [series],
  );
  const t = data?.totals;
  const hasData = !!t && t.present + t.half_day + t.absent + t.leave + t.holiday > 0;
  const avgHours = t ? `${Math.floor(t.avg_worked_minutes / 60)}h ${String(t.avg_worked_minutes % 60).padStart(2, "0")}m` : "—";

  const stats = [
    { label: "Attendance Rate", value: t?.attendance_rate != null ? `${t.attendance_rate}%` : "—", icon: "tabler:percentage", tone: "text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300" },
    { label: "Present Days", value: t ? (t.present + t.half_day).toLocaleString("en-GB") : "—", icon: "tabler:user-check", tone: "text-teal-700 bg-teal-50 dark:bg-teal-950/40 dark:text-teal-300" },
    { label: "Absences", value: t ? t.absent.toLocaleString("en-GB") : "—", icon: "tabler:user-x", tone: "text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300" },
    { label: "Late Arrivals", value: t ? t.late.toLocaleString("en-GB") : "—", icon: "tabler:clock-exclamation", tone: "text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300" },
    { label: "Avg. Hours / Day", value: avgHours, icon: "tabler:hourglass", tone: "text-sky-700 bg-sky-50 dark:bg-sky-950/40 dark:text-sky-300" },
  ];

  const W = 640;
  const H = 190;
  const pad = { top: 10, bottom: 26, left: 4, right: 4 };
  const slot = series.length > 0 ? (W - pad.left - pad.right) / series.length : 0;
  const barW = Math.max(3, Math.min(28, slot * 0.62));
  const labelEvery = Math.ceil(series.length / 12);
  const hovered = hover !== null ? series[hover] : null;

  return (
    <section className={`${cardClass} p-5`}>
      <WidgetHeader
        icon="tabler:calendar-stats"
        title="Attendance Overview"
        subtitle={data ? `${shortDate(data.from)} – ${shortDate(data.to)}` : undefined}
        right={
          <div className="flex items-center gap-2">
            <PeriodSelect value={period} onChange={setPeriod} />
            <Link
              href={`/${slug}/hr/attendance`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-slate-700 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
            >
              Open
              <Icon icon="tabler:arrow-up-right" className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />

      {error ? (
        <WidgetMessage error={error} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {stats.map((s) => (
              <div key={s.label} className="flex items-center gap-2 rounded-xl border border-slate-200/80 px-2.5 py-2 dark:border-slate-800">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${s.tone}`}>
                  <Icon icon={s.icon} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{s.label}</p>
                  <p className="truncate text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{loading ? "—" : s.value}</p>
                </div>
              </div>
            ))}
          </div>

          {loading || !hasData ? (
            <WidgetMessage loading={loading} empty="No attendance recorded for this period." />
          ) : (
            <div className="relative">
              {/* hover summary */}
              <div className="mb-2 flex min-h-[20px] flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                {hovered ? (
                  <>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {data!.granularity === "day" ? shortDate(hovered.label) : shortDate(`${hovered.label}-00`)}
                    </span>
                    {ATT_KEYS.map((k) => (
                      <span key={k.key} className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: k.color }} />
                        {k.label}: <strong className="tabular-nums">{hovered[k.key]}</strong>
                      </span>
                    ))}
                  </>
                ) : (
                  ATT_KEYS.map((k) => (
                    <span key={k.key} className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: k.color }} />
                      {k.label}
                    </span>
                  ))
                )}
              </div>

              <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full" preserveAspectRatio="none">
                {[0.25, 0.5, 0.75, 1].map((g) => (
                  <line
                    key={g}
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={pad.top + (H - pad.top - pad.bottom) * (1 - g)}
                    y2={pad.top + (H - pad.top - pad.bottom) * (1 - g)}
                    className="stroke-slate-100 dark:stroke-slate-800"
                    strokeDasharray="3 4"
                  />
                ))}
                {series.map((s, i) => {
                  const x = pad.left + slot * i + (slot - barW) / 2;
                  let y = H - pad.bottom;
                  const plotH = H - pad.top - pad.bottom;
                  return (
                    <g
                      key={s.label}
                      onMouseEnter={() => setHover(i)}
                      onMouseLeave={() => setHover(null)}
                      className="cursor-pointer"
                    >
                      <rect x={pad.left + slot * i} y={pad.top} width={slot} height={plotH} fill="transparent" />
                      {ATT_KEYS.map((k) => {
                        const h = (s[k.key] / max) * plotH;
                        y -= h;
                        return h > 0 ? (
                          <rect
                            key={k.key}
                            x={x}
                            y={y}
                            width={barW}
                            height={h}
                            fill={k.color}
                            opacity={hover === null || hover === i ? 1 : 0.45}
                            rx={1.5}
                          />
                        ) : null;
                      })}
                      {(i % labelEvery === 0 || i === series.length - 1) && (
                        <text x={pad.left + slot * i + slot / 2} y={H - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">
                          {data!.granularity === "day" ? Number(s.label.slice(8)) : MONTHS[Number(s.label.slice(5, 7)) - 1]}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Leaves                                                             */
/* ------------------------------------------------------------------ */

type LeaveData = {
  from: string;
  to: string;
  byStatus: { pending: number; approved: number; rejected: number; cancelled: number };
  approvedDays: number;
  onLeaveToday: number;
  byType: { name: string; color: string; days: number; requests: number }[];
  upcoming: {
    id: string;
    employee_name: string;
    leave_type_name: string;
    leave_type_color: string;
    start_date: string;
    end_date: string;
    total_days: number;
  }[];
};

export function LeaveWidget({ slug }: { slug: string }) {
  const [period, setPeriod] = useState<Period>("this_month");
  const { data, loading, error } = useWidgetData<LeaveData>(`/api/hr/employees/dashboard/leaves?period=${period}`);

  const statusTiles = [
    { label: "On Leave Today", value: data?.onLeaveToday, icon: "tabler:beach", tone: "text-sky-700 bg-sky-50 dark:bg-sky-950/40 dark:text-sky-300" },
    { label: "Pending", value: data?.byStatus.pending, icon: "tabler:hourglass-high", tone: "text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300" },
    { label: "Approved", value: data?.byStatus.approved, icon: "tabler:circle-check", tone: "text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300" },
    { label: "Rejected", value: data?.byStatus.rejected, icon: "tabler:circle-x", tone: "text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300" },
  ];

  const fmtDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

  return (
    <section className={`${cardClass} p-5`}>
      <WidgetHeader
        icon="tabler:beach"
        title="Leave Overview"
        subtitle={data ? `${shortDate(data.from)} – ${shortDate(data.to)}` : undefined}
        right={
          <div className="flex items-center gap-2">
            <PeriodSelect value={period} onChange={setPeriod} />
            <Link
              href={`/${slug}/hr/leaves`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-slate-700 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
            >
              Open
              <Icon icon="tabler:arrow-up-right" className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />

      {error ? (
        <WidgetMessage error={error} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            {statusTiles.map((s) => (
              <div key={s.label} className="flex items-center gap-2 rounded-xl border border-slate-200/80 px-2.5 py-2 dark:border-slate-800">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${s.tone}`}>
                  <Icon icon={s.icon} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{s.label}</p>
                  <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {loading || s.value === undefined ? "—" : s.value.toLocaleString("en-GB")}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Approved days by type</p>
              {loading || !data || data.byType.length === 0 ? (
                <WidgetMessage loading={loading} empty="No approved leave in this period." />
              ) : (
                <DonutChart
                  segments={data.byType.map((t, i) => ({
                    label: t.name,
                    value: Math.round(t.days * 10) / 10,
                    color: LEAVE_HEX[t.color] ?? PALETTE[i % PALETTE.length],
                  }))}
                  centerValue={fmtDays(data.approvedDays)}
                  centerLabel="Days taken"
                />
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Upcoming (next 30 days)</p>
              {loading ? (
                <WidgetMessage loading />
              ) : !data || data.upcoming.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400 dark:border-slate-700">
                  No upcoming approved leave.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.upcoming.map((u) => {
                    const color = LEAVE_HEX[u.leave_type_color] ?? "#64748b";
                    return (
                      <li key={u.id} className="flex items-center gap-3 rounded-xl border border-slate-200/80 px-3 py-2 dark:border-slate-800">
                        <span className="h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{u.employee_name}</span>
                          <span className="block truncate text-[11px] text-slate-500">{u.leave_type_name}</span>
                        </span>
                        <span className="shrink-0 text-right text-[11px]">
                          <span className="block font-semibold text-slate-700 dark:text-slate-300">
                            {shortDate(u.start_date)}
                            {u.end_date !== u.start_date ? ` – ${shortDate(u.end_date)}` : ""}
                          </span>
                          <span className="block text-slate-400">
                            {fmtDays(u.total_days)} day{u.total_days === 1 ? "" : "s"}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
