// app/components/fixed-assets/depreciation/depreciationParts.tsx
// Pieces of the Depreciation screen: line status badge, run summary, journal preview and run history.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import type { FaDepreciationLine, FaDepreciationRun, FaDepreciationSchedule, FaJournalPreviewLine } from "@/types/fixed-asset";
import { SectionCard, formatDate, type FaMoney } from "../faUi";

/* ------------------------------------------------------------------ */

const LINE_STATES: Record<FaDepreciationLine["state"], { label: string; cls: string; hint: string }> = {
  DUE: { label: "Due", cls: "bg-amber-50 text-amber-700 ring-amber-200", hint: "Will be depreciated by this month's run" },
  POSTED: { label: "Posted", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", hint: "Already depreciated for this month" },
  SCHEDULED: { label: "Scheduled", cls: "bg-sky-50 text-sky-700 ring-sky-200", hint: "Depreciation starts in a later month" },
  BEHIND: { label: "Behind", cls: "bg-rose-50 text-rose-700 ring-rose-200", hint: "An earlier month has not been run for this asset" },
  COMPLETE: { label: "Complete", cls: "bg-slate-100 text-slate-600 ring-slate-200", hint: "Fully depreciated" },
};

export function LineStateBadge({ state }: { state: FaDepreciationLine["state"] }) {
  const s = LINE_STATES[state] ?? LINE_STATES.COMPLETE;
  return (
    <span title={s.hint} className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.cls}`}>
      {s.label}
    </span>
  );
}

export const monthLabel = (ym: string | null | undefined) => {
  if (!ym) return "—";
  const d = new Date(`${ym.slice(0, 7)}-01T00:00:00`);
  return Number.isNaN(d.getTime()) ? ym : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
};

/* ------------------------------------------------------------------ */

export type RunOptions = { validate: boolean; preview: boolean; postToGl: boolean };

export function RunSummaryCard({
  data,
  money,
  postingDate,
  postingDateInput,
  notes,
  onNotes,
  options,
  onOptions,
  checks,
  canPost = true,
}: {
  canPost?: boolean;
  data: FaDepreciationSchedule | null;
  money: FaMoney;
  postingDate: string;
  postingDateInput: ReactNode;
  notes: string;
  onNotes: (v: string) => void;
  options: RunOptions;
  onOptions: (o: RunOptions) => void;
  checks: { ok: boolean; text: string }[];
}) {
  const run = data?.run ?? null;
  const postedRuns = data?.postedRuns ?? [];
  const badge = (posted: boolean) => (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${posted ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
      {posted ? "Posted" : "Draft"}
    </span>
  );
  const rows: [string, ReactNode][] = [
    ["Period", data?.period.label ?? "—"],
    ["Assets Due", (data?.summary.dueCount ?? 0).toLocaleString("en-GB")],
    ["Depreciation Amount", money.precise(data?.summary.dueAmount ?? 0)],
    [
      "Already Posted",
      postedRuns.length
        ? `${money.precise(data?.summary.postedAmount ?? 0)} · ${data?.summary.postedCount ?? 0} asset${data?.summary.postedCount === 1 ? "" : "s"}`
        : money.precise(0),
    ],
  ];
  // Posted runs of the month (with their journals), then the draft of a further run
  postedRuns.forEach((r, i) =>
    rows.push([
      postedRuns.length > 1 ? `Run ${i + 1}` : "Run",
      <span key={r.id} className="text-right">
        <span className="font-semibold">{r.run_no}</span> {badge(true)}
        {r.journal_entry_no && <span className="block font-mono text-xs font-semibold text-emerald-800">{r.journal_entry_no}</span>}
      </span>,
    ]),
  );
  if (run) {
    rows.push([
      postedRuns.length ? "Further Run" : "Run",
      <span key="draft" className="text-right">
        <span className="font-semibold">{run.run_no}</span> {badge(false)}
      </span>,
    ]);
  } else if (!postedRuns.length) {
    rows.push(["Run", <span key="none" className="text-slate-400">Not run yet</span>]);
  }

  const toggle = (key: keyof RunOptions) => onOptions({ ...options, [key]: !options[key] });

  return (
    <SectionCard icon="tabler:clipboard-list" title="Run Summary">
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <dt className="text-slate-600 dark:text-slate-400">{label}</dt>
            <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
        <div>
          <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Posting Date</span>
          {postingDateInput}
          {!postingDate && <p className="mt-1 text-[11px] text-slate-500">Defaults to the last day of the period.</p>}
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Notes</span>
          <input
            value={notes}
            onChange={(e) => onNotes(e.target.value)}
            disabled={run?.status === "POSTED"}
            placeholder="Optional"
            className="h-8 w-full rounded-md border border-slate-300 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <div className="space-y-1.5">
          {(
            [
              ["validate", "Validate before running"],
              ["preview", "Show journal preview"],
              ["postToGl", "Post to G/L when running"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={key === "postToGl" ? options[key] && canPost : options[key]}
                disabled={key === "postToGl" && !canPost}
                onChange={() => toggle(key)}
                className="h-4 w-4 accent-emerald-700"
              />
              {label}
              {key === "postToGl" && !canPost && <span className="text-[11px] text-slate-400">(needs Post permission)</span>}
            </label>
          ))}
        </div>

        {options.validate && checks.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-800/50">
            {checks.map((c) => (
              <li key={c.text} className={`flex items-start gap-1.5 ${c.ok ? "text-emerald-700" : "text-rose-700"}`}>
                <Icon icon={c.ok ? "tabler:circle-check" : "tabler:alert-circle"} className="mt-0.5 shrink-0" />
                {c.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */

export function JournalPreviewCard({ lines, money, posted }: { lines: FaJournalPreviewLine[]; money: FaMoney; posted: boolean }) {
  const debit = lines.reduce((s, l) => s + l.debit, 0);
  const credit = lines.reduce((s, l) => s + l.credit, 0);
  return (
    <SectionCard icon="tabler:file-invoice" title="Journal Preview" bodyClassName="p-0">
      {lines.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">{posted ? "This month has been posted." : "Nothing to post for this period."}</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
            <tr>
              <th className="px-4 py-2">Account</th>
              <th className="px-3 py-2 text-right">Debit</th>
              <th className="px-4 py-2 text-right">Credit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {lines.map((l) => (
              <tr key={`${l.account_id}-${l.debit ? "d" : "c"}`}>
                <td className="px-4 py-2">
                  <span className="block font-semibold text-slate-900 dark:text-slate-100">{l.account_label}</span>
                  <span className="block text-[11px] text-slate-500">{l.description}</span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{l.debit ? money.precise(l.debit) : ""}</td>
                <td className="px-4 py-2 text-right tabular-nums">{l.credit ? money.precise(l.credit) : ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 font-bold dark:border-slate-700">
            <tr>
              <td className="px-4 py-2">Total</td>
              <td className="px-3 py-2 text-right tabular-nums">{money.precise(debit)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{money.precise(credit)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </SectionCard>
  );
}

/* ------------------------------------------------------------------ */

export function RunHistoryCard({
  runs,
  money,
  currentPeriod,
  onOpen,
  onDelete,
}: {
  runs: FaDepreciationRun[];
  money: FaMoney;
  currentPeriod: string;
  onOpen: (period: string) => void;
  /** Left out when the user may not delete drafts. */
  onDelete?: (run: FaDepreciationRun) => void;
}) {
  return (
    <SectionCard icon="tabler:history" title="Run History" bodyClassName="p-0">
      {runs.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">No depreciation runs yet.</p>
      ) : (
        <ul className="max-h-[300px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {runs.map((r) => {
            const period = r.period_start.slice(0, 7);
            return (
              <li key={r.id} className={`flex items-center gap-3 px-4 py-2.5 ${period === currentPeriod ? "bg-emerald-50/60 dark:bg-emerald-950/20" : ""}`}>
                <button type="button" onClick={() => onOpen(period)} className="min-w-0 flex-1 text-left" title="Open this period">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{monthLabel(period)}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${r.status === "POSTED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                      {r.status === "POSTED" ? "Posted" : "Draft"}
                    </span>
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {r.run_no} · {r.asset_count} assets{r.journal_entry_no ? ` · ${r.journal_entry_no}` : ""} · {formatDate(r.posting_date)}
                  </span>
                </button>
                <span className="text-sm font-semibold tabular-nums">{money.precise(r.total_amount)}</span>
                {r.status === "DRAFT" && onDelete && (
                  <button type="button" title="Delete draft" onClick={() => onDelete(r)} className="text-rose-600 hover:text-rose-800">
                    <Icon icon="tabler:trash" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
