// app/components/finance/bank-feed/ReconciliationRecord.tsx
//
// A reconciliation: tick the ledger entries that are on the bank statement until
// opening + cleared = the statement's closing balance, then finalise.

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { ReconciliationDetail } from "@/types/finance/bank-feed";

import {
  BANK_FEED_API,
  ErrorNote,
  RecStatusChip,
  RecordHeader,
  SignedAmount,
  TableTabs,
  cardClass,
  errorText,
  fetchData,
  inputClass,
  labelClass,
  money,
  outlineButton,
  sendJson,
  shortDate,
  solidButton,
} from "./bankFeedUi";

const VIEWS = [
  { key: "all", label: "All entries" },
  { key: "open", label: "Not cleared" },
  { key: "cleared", label: "Cleared" },
] as const;
type View = (typeof VIEWS)[number]["key"];

export default function ReconciliationRecord({ id }: { id: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const { data, error, mutate } = useSWR<ReconciliationDetail, Error>(`${BANK_FEED_API}/reconciliations/${id}`, fetchData<ReconciliationDetail>);
  const [view, setView] = useState<View>("all");
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const [closing, setClosing] = useState("");
  const rec = data?.reconciliation;
  const draft = rec?.status === "draft";
  const canEdit = draft && can("bank_feed.edit");

  const savedDate = rec?.statement_date;
  const savedClosing = rec?.closing_balance;
  useEffect(() => {
    if (savedDate !== undefined) setDate(savedDate);
    if (savedClosing !== undefined) setClosing(String(savedClosing));
  }, [savedDate, savedClosing]);

  const entries = useMemo(() => {
    const all = data?.entries ?? [];
    return view === "open" ? all.filter((e) => !e.cleared) : view === "cleared" ? all.filter((e) => e.cleared) : all;
  }, [data, view]);
  const counts = useMemo(() => ({ open: data?.entries.filter((e) => !e.cleared).length ?? 0 }), [data]);

  const save = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    try {
      const next = await sendJson<ReconciliationDetail>(`${BANK_FEED_API}/reconciliations/${id}`, "PUT", body);
      await mutate(next, { revalidate: false });
      if (done) toast.success(done);
    } catch (err) {
      toast.error(errorText(err, "Could not save the reconciliation"));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (ids: string[], cleared: boolean) => {
    if (!data || !ids.length) return;
    // Show the tick at once
    void mutate(
      {
        ...data,
        entries: data.entries.map((e) => (ids.includes(e.id) ? { ...e, cleared } : e)),
      },
      { revalidate: false },
    );
    void save({ toggle: ids.map((gl_entry_id) => ({ gl_entry_id, cleared })) });
  };

  const run = async (action: "finalise" | "undo") => {
    if (!rec) return;
    const ok = await confirm(
      action === "finalise"
        ? {
            title: `Finalise ${rec.rec_no}?`,
            description: `The ${rec.item_count} cleared entries are locked and their bank lines marked reconciled. The account is reconciled to ${money(rec.closing_balance, rec.currency)} on ${shortDate(rec.statement_date)}.`,
            confirmLabel: "Finalise",
          }
        : {
            title: `Undo ${rec.rec_no}?`,
            description: "It goes back to draft: the entries are unlocked and the bank lines return to matched.",
            confirmLabel: "Undo",
            tone: "warning",
          },
    );
    if (!ok) return;
    setBusy(true);
    try {
      const next = await sendJson<ReconciliationDetail>(`${BANK_FEED_API}/reconciliations/${id}/${action}`, "POST");
      await mutate(next, { revalidate: false });
      toast.success(action === "finalise" ? `${rec.rec_no} finalised` : `${rec.rec_no} is a draft again`);
    } catch (err) {
      toast.error(errorText(err, `Could not ${action} the reconciliation`));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!rec || !(await confirm({ title: `Delete the draft ${rec.rec_no}?`, confirmLabel: "Delete", tone: "danger" }))) return;
    try {
      await sendJson(`${BANK_FEED_API}/reconciliations/${id}`, "DELETE");
      toast.success(`${rec.rec_no} deleted`);
      router.push(`/${slug}/finance/bank-feed/reconciliations`);
    } catch (err) {
      toast.error(errorText(err, "Could not delete the reconciliation"));
    }
  };

  const balanced = rec ? Math.abs(rec.difference) < 0.005 : false;
  const headerChanged = rec && (date !== rec.statement_date || Number(closing) !== rec.closing_balance);

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "Finance" },
          { label: "Bank Feed", href: `/${slug}/finance/bank-feed` },
          { label: "Reconciliations", href: `/${slug}/finance/bank-feed/reconciliations` },
          { label: rec?.rec_no ?? "Reconciliation" },
        ]}
      />
      <ErrorNote message={error?.message} />
      {rec && data && (
        <>
          <RecordHeader
            icon="tabler:scale"
            title={`${rec.rec_no} · ${rec.account_name}`}
            subtitle={
              <>
                <span>Statement {shortDate(rec.statement_date)}</span>
                {rec.finalised_at && <>· <span>finalised {shortDate(rec.finalised_at.slice(0, 10))} by {rec.finalised_by_name ?? "—"}</span></>}
                {!rec.finalised_at && rec.created_by_name && <>· <span>started by {rec.created_by_name}</span></>}
              </>
            }
            chip={<RecStatusChip status={rec.status} />}
            actions={
              <>
                {draft && can("bank_feed.post") && (
                  <button type="button" onClick={() => void run("finalise")} disabled={busy || !balanced || Boolean(headerChanged)} className={solidButton} title={balanced ? undefined : "The difference must be nil"}>
                    <Icon icon="tabler:lock-check" />
                    Finalise
                  </button>
                )}
                {!draft && data.is_latest && can("bank_feed.post") && (
                  <button type="button" onClick={() => void run("undo")} disabled={busy} className={outlineButton}>
                    <Icon icon="tabler:arrow-back-up" className="text-amber-600" />
                    Undo
                  </button>
                )}
                {draft && can("bank_feed.delete") && (
                  <button type="button" onClick={() => void remove()} disabled={busy} className={outlineButton}>
                    <Icon icon="tabler:trash" className="text-rose-600" />
                    Delete
                  </button>
                )}
                <button type="button" onClick={() => router.push(`/${slug}/finance/bank-feed/reconciliations`)} className={outlineButton}>
                  Close
                </button>
              </>
            }
            tiles={[
              { icon: "tabler:flag", label: "Opening balance", value: money(rec.opening_balance, rec.currency) },
              { icon: "tabler:checks", label: "Cleared", value: money(rec.cleared_total, rec.currency), sub: `${rec.item_count} entries ticked` },
              { icon: "tabler:file-dollar", label: "Statement closing balance", value: money(rec.closing_balance, rec.currency) },
              {
                icon: balanced ? "tabler:circle-check" : "tabler:alert-triangle",
                label: "Difference",
                value: balanced ? "Nil" : money(rec.difference, rec.currency),
                sub: balanced ? "ready to finalise" : "closing − opening − cleared",
              },
            ]}
          />

          {draft && data.open_lines > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <Icon icon="tabler:alert-circle" className="text-lg" />
              {data.open_lines} bank line(s) up to {shortDate(rec.statement_date)} are not matched yet: match them first so their ledger entries can be ticked.
              <Link href={`/${slug}/finance/bank-feed/transactions?account=${rec.account_id}`} className="font-semibold underline">
                Open the transactions
              </Link>
            </div>
          )}

          {canEdit && (
            <section className={`${cardClass} flex flex-wrap items-end gap-3 p-4`}>
              <div>
                <label className={`${labelClass} mb-1 block`}>Statement date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className={`${labelClass} mb-1 block`}>Closing balance ({rec.currency})</label>
                <input type="number" step="0.01" value={closing} onChange={(e) => setClosing(e.target.value)} className={`${inputClass} text-right tabular-nums`} />
              </div>
              {data.statement_balance_hint !== null && Number(closing) !== data.statement_balance_hint && (
                <button type="button" className="mb-2 text-xs font-semibold text-emerald-700 hover:underline" onClick={() => setClosing(String(data.statement_balance_hint))}>
                  Use the imported balance {money(data.statement_balance_hint, rec.currency)}
                </button>
              )}
              {headerChanged && (
                <button
                  type="button"
                  disabled={busy || !date || closing.trim() === ""}
                  onClick={() => void save({ statement_date: date, closing_balance: Number(closing) }, "Saved")}
                  className={solidButton}
                >
                  Save
                </button>
              )}
              <div className="ml-auto flex gap-2">
                <button type="button" disabled={busy} onClick={() => void save({ clear_matched: true }, "Matched entries ticked")} className={outlineButton}>
                  <Icon icon="tabler:link" />
                  Tick all matched
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => toggle(entries.filter((e) => !e.cleared).map((e) => e.id), true)}
                  className={outlineButton}
                >
                  <Icon icon="tabler:checks" />
                  Tick shown
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => toggle(entries.filter((e) => e.cleared).map((e) => e.id), false)}
                  className={outlineButton}
                >
                  <Icon icon="tabler:square" />
                  Untick shown
                </button>
              </div>
            </section>
          )}

          <section className={`${cardClass} min-w-0`}>
            <TableTabs tabs={VIEWS.map((v) => ({ ...v, count: v.key === "open" && draft ? counts.open : undefined }))} active={view} onChange={setView} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th className="w-10 px-3 py-2" />
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Document</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2">Party</th>
                    <th className="px-3 py-2">Bank line</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {!entries.length ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-10 text-center text-slate-500">
                        No ledger entries {view === "cleared" ? "ticked" : view === "open" ? "left to tick" : "on this account up to the statement date"}.
                      </td>
                    </tr>
                  ) : (
                    entries.map((e) => (
                      <tr
                        key={e.id}
                        onClick={() => canEdit && !busy && toggle([e.id], !e.cleared)}
                        className={`border-t border-slate-100 dark:border-slate-800 ${canEdit ? "cursor-pointer" : ""} ${e.cleared ? "bg-emerald-50/50 dark:bg-emerald-950/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}`}
                      >
                        <td className="px-3 py-2">
                          <input type="checkbox" checked={e.cleared} readOnly disabled={!canEdit} className="h-4 w-4 accent-emerald-700" aria-label="Cleared" />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums">{shortDate(e.posting_date)}</td>
                        <td className="px-3 py-2 font-mono text-xs">{e.document_no ?? "—"}</td>
                        <td className="max-w-[300px] truncate px-3 py-2" title={e.description ?? ""}>
                          {e.description ?? "—"}
                        </td>
                        <td className="px-3 py-2">{e.party_name || "—"}</td>
                        <td className="px-3 py-2 text-xs">
                          {e.matched_line_id ? (
                            <Link
                              href={`/${slug}/finance/bank-feed/transactions/${e.matched_line_id}`}
                              onClick={(ev) => ev.stopPropagation()}
                              className="text-emerald-700 hover:underline"
                              title={e.bank_line_description ?? ""}
                            >
                              {shortDate(e.bank_line_date)}
                            </Link>
                          ) : (
                            <span className="text-slate-400">not matched</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <SignedAmount amount={e.amount} currency={rec.currency} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />}
    </div>
  );
}
