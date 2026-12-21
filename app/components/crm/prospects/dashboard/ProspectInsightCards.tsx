// app/components/crm/prospects/dashboard/ProspectInsightCards.tsx
//
// Prospect dashboard widgets under the pipeline / follow-ups row:
// 6-month trend, conversion, prospects by source, top open deals and salespeople.

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

import type { ProspectDashboardData } from "@/types/prospect";
import { PRIORITY_BADGE, STATUS_BADGE, initials, statusLabel } from "./dashboardUtils";

type CardProps = { data: ProspectDashboardData | null; loading: boolean };

const cardCls = "h-full rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900";

function CardHead({ icon, title, hint, action }: { icon: string; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-2">
      <div>
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
          <Icon icon={icon} className="text-xl text-emerald-700" />
          {title}
        </h3>
        {hint && <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

const Skeleton = ({ h = "h-48" }: { h?: string }) => <div className={`${h} animate-pulse rounded-lg bg-slate-50 dark:bg-slate-800/50`} />;
const Empty = ({ text }: { text: string }) => (
  <p className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 text-center text-xs text-slate-500 dark:border-slate-700">
    {text}
  </p>
);

/** 12,500 → "12.5k" for small chips; full figure in the title. */
const compact = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}m` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
const money = (n: number, code?: string | null) => {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: code || "GBP", maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${code ?? ""} ${Math.round(n).toLocaleString("en-GB")}`.trim();
  }
};

/* ------------------------------------------------------------------ */
/* New vs converted, last 6 months                                     */
/* ------------------------------------------------------------------ */

export function ProspectTrendCard({ data, loading }: CardProps) {
  const rows = data?.insights?.trend ?? [];
  const max = Math.max(1, ...rows.map((r) => Math.max(r.created, r.converted)));
  const totalCreated = rows.reduce((s, r) => s + r.created, 0);
  const totalConverted = rows.reduce((s, r) => s + r.converted, 0);

  return (
    <section className={cardCls}>
      <CardHead
        icon="tabler:chart-bar"
        title="New vs Converted"
        hint="Last 6 months"
        action={
          <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-300" /> New ({totalCreated})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-800" /> Converted ({totalConverted})
            </span>
          </div>
        }
      />
      {loading && !data ? (
        <Skeleton />
      ) : !rows.length ? (
        <Empty text="No prospects in the last 6 months." />
      ) : (
        <div className="flex h-48 items-end gap-3 border-b border-slate-200 px-1 dark:border-slate-700">
          {rows.map((r) => {
            const label = new Date(`${r.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short" });
            return (
              <div key={r.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <div className="flex h-full w-full items-end justify-center gap-1">
                  {(["created", "converted"] as const).map((k) => (
                    <div key={k} className="flex h-full w-1/3 max-w-[22px] flex-col items-center justify-end">
                      <span className="mb-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">{r[k] || ""}</span>
                      <div
                        title={`${label}: ${r[k]} ${k === "created" ? "new" : "converted"}`}
                        className={`w-full rounded-t ${k === "created" ? "bg-emerald-300" : "bg-emerald-800"}`}
                        style={{ height: `${(r[k] / max) * 82}%`, minHeight: r[k] ? 3 : 0 }}
                      />
                    </div>
                  ))}
                </div>
                <span className="pb-1 text-[11px] text-slate-500">{label}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Conversion                                                          */
/* ------------------------------------------------------------------ */

export function ProspectConversionCard({ data, loading }: CardProps) {
  const t = data?.insights?.totals;
  const created = t?.created ?? 0;
  const rate = created ? Math.round(((t?.converted ?? 0) / created) * 1000) / 10 : 0;
  const lostRate = created ? Math.round(((t?.lost ?? 0) / created) * 1000) / 10 : 0;
  const R = 46;
  const C = 2 * Math.PI * R;

  return (
    <section className={cardCls}>
      <CardHead icon="tabler:target-arrow" title="Conversion" hint="Prospects created in the selected period" />
      {loading && !data ? (
        <Skeleton />
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row xl:flex-col 2xl:flex-row">
          <div className="relative h-32 w-32 shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r={R} fill="none" strokeWidth="12" className="stroke-slate-100 dark:stroke-slate-800" />
              <circle
                cx="60"
                cy="60"
                r={R}
                fill="none"
                strokeWidth="12"
                strokeLinecap="round"
                className="stroke-emerald-700"
                strokeDasharray={`${(C * rate) / 100} ${C}`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{rate}%</span>
              <span className="text-[10px] font-medium text-slate-500">converted</span>
            </div>
          </div>
          <dl className="grid w-full grid-cols-2 gap-2 text-center">
            {[
              { label: "Created", value: created, tone: "text-slate-900 dark:text-white" },
              { label: "Converted", value: t?.converted ?? 0, tone: "text-emerald-700 dark:text-emerald-400" },
              { label: "Open", value: t?.open ?? 0, tone: "text-sky-700 dark:text-sky-400" },
              { label: `Lost (${lostRate}%)`, value: t?.lost ?? 0, tone: "text-rose-600 dark:text-rose-400" },
            ].map((s) => (
              <div key={s.label} className="rounded-lg bg-slate-50 px-2 py-2 dark:bg-slate-800/60">
                <dd className={`text-lg font-bold tabular-nums ${s.tone}`}>{s.value.toLocaleString("en-GB")}</dd>
                <dt className="text-[11px] text-slate-500">{s.label}</dt>
              </div>
            ))}
            <div className="col-span-2 rounded-lg bg-emerald-50 px-2 py-2 dark:bg-emerald-950/30">
              <dd className="text-base font-bold tabular-nums text-emerald-800 dark:text-emerald-300">{money(t?.openValue ?? 0)}</dd>
              <dt className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">Open pipeline value (estimated)</dt>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* By source                                                           */
/* ------------------------------------------------------------------ */

export function ProspectSourcesCard({ data, loading, onSelectSource }: CardProps & { onSelectSource?: (source: string) => void }) {
  const rows = data?.insights?.bySource ?? [];
  const max = Math.max(1, ...rows.map((r) => r.total));

  return (
    <section className={cardCls}>
      <CardHead icon="tabler:world-search" title="Prospects by Source" hint="Where prospects come from · converted share" />
      {loading && !data ? (
        <Skeleton />
      ) : !rows.length ? (
        <Empty text="No prospects in this period." />
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => {
            const rate = r.total ? Math.round((r.converted / r.total) * 100) : 0;
            const clickable = Boolean(onSelectSource) && r.source !== "Not set";
            return (
              <li key={r.source}>
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && onSelectSource?.(r.source)}
                  title={clickable ? `Show ${r.source} prospects` : undefined}
                  className="group w-full text-left disabled:cursor-default"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-slate-800 group-enabled:group-hover:text-emerald-700 dark:text-slate-200">{r.source}</span>
                    <span className="shrink-0 tabular-nums text-slate-500">
                      <span className="font-bold text-slate-900 dark:text-white">{r.total}</span> · {rate}% won
                    </span>
                  </div>
                  <div className="relative h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-300" style={{ width: `${(r.total / max) * 100}%` }} />
                    <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-800" style={{ width: `${(r.converted / max) * 100}%` }} />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Top open deals                                                      */
/* ------------------------------------------------------------------ */

export function ProspectTopDealsCard({ data, loading, slug }: CardProps & { slug: string }) {
  const rows = data?.insights?.topDeals ?? [];
  return (
    <section className={cardCls}>
      <CardHead icon="tabler:trophy" title="Top Open Deals" hint="Largest estimated deal values still open" />
      {loading && !data ? (
        <Skeleton />
      ) : !rows.length ? (
        <Empty text="No open prospects with a deal value." />
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r, i) => (
            <li key={r.id}>
              <Link
                href={`/${slug}/sales/prospects/${r.id}`}
                className="flex items-center gap-3 rounded-lg px-1.5 py-2 transition hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20"
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    i === 0 ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                  }`}
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.company_name}</p>
                  <p className="flex items-center gap-1.5 truncate text-[11px] text-slate-500">
                    <span className={`rounded px-1.5 py-px font-semibold ${STATUS_BADGE[r.status] ?? "bg-slate-100 text-slate-700"}`}>{statusLabel(r.status)}</span>
                    {r.priority && (
                      <span className={`rounded px-1.5 py-px font-semibold ${PRIORITY_BADGE[r.priority as keyof typeof PRIORITY_BADGE] ?? ""}`}>{r.priority}</span>
                    )}
                    {r.assigned_to_name && <span className="truncate">· {r.assigned_to_name}</span>}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-emerald-800 dark:text-emerald-400" title={money(r.estimated_deal_value, r.currency_code)}>
                  {money(r.estimated_deal_value, r.currency_code)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Salespeople                                                         */
/* ------------------------------------------------------------------ */

export function ProspectSalespeopleCard({ data, loading }: CardProps) {
  const rows = data?.insights?.bySalesperson ?? [];
  return (
    <section className={cardCls}>
      <CardHead icon="tabler:users-group" title="Salesperson Performance" hint="Open, converted and lost · open pipeline value" />
      {loading && !data ? (
        <Skeleton />
      ) : !rows.length ? (
        <Empty text="No prospects in this period." />
      ) : (
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="text-[11px] font-semibold text-slate-500">
              <th className="pb-2">Salesperson</th>
              <th className="pb-2 text-center">Open</th>
              <th className="pb-2 text-center">Won</th>
              <th className="pb-2 text-center">Lost</th>
              <th className="pb-2 text-right">Pipeline</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="py-2">
                  <span className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                      {r.name === "Unassigned" ? <Icon icon="tabler:user-question" className="h-4 w-4" /> : initials(r.name)}
                    </span>
                    <span className="truncate font-semibold text-slate-800 dark:text-slate-200">{r.name}</span>
                  </span>
                </td>
                <td className="py-2 text-center font-semibold tabular-nums text-sky-700 dark:text-sky-400">{r.open}</td>
                <td className="py-2 text-center font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{r.converted}</td>
                <td className="py-2 text-center font-semibold tabular-nums text-rose-600 dark:text-rose-400">{r.lost}</td>
                <td className="py-2 text-right font-bold tabular-nums text-slate-900 dark:text-white" title={money(r.value)}>
                  {compact(r.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
