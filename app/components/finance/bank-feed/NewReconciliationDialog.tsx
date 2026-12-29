// app/components/finance/bank-feed/NewReconciliationDialog.tsx
// Starts a reconciliation: the account, the statement date and the statement's closing balance.
// Matched ledger entries up to that date are ticked straight away.

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { FeedAccount, ReconciliationDetail } from "@/types/finance/bank-feed";

import { BANK_FEED_API, ErrorNote, errorText, fetchData, inputClass, labelClass, money, outlineButton, sendJson, shortDate, solidButton } from "./bankFeedUi";

type StartInfo = {
  opening_balance: number;
  last_rec_no: string | null;
  last_statement_date: string | null;
  draft: { id: string; rec_no: string } | null;
  statement_date: string | null;
  statement_balance: number | null;
};

export default function NewReconciliationDialog({
  accounts,
  accountId: initialAccount,
  onClose,
}: {
  accounts: FeedAccount[];
  accountId?: string;
  onClose: () => void;
}) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const active = accounts.filter((a) => a.is_active);
  const [accountId, setAccountId] = useState(initialAccount || (active.length === 1 ? active[0].id : ""));
  const [info, setInfo] = useState<StartInfo | null>(null);
  const [date, setDate] = useState("");
  const [closing, setClosing] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const account = accounts.find((a) => a.id === accountId);

  const changeAccount = (next: string) => {
    setAccountId(next);
    setInfo(null);
    setError("");
  };

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    fetchData<StartInfo>(`${BANK_FEED_API}/reconciliations/start?account_id=${accountId}`)
      .then((i) => {
        if (!live) return;
        setInfo(i);
        setDate(i.statement_date && (!i.last_statement_date || i.statement_date > i.last_statement_date) ? i.statement_date : "");
        setClosing(i.statement_balance === null ? "" : String(i.statement_balance));
      })
      .catch((err) => live && setError(errorText(err, "Could not load the account")));
    return () => {
      live = false;
    };
  }, [accountId]);

  const start = async () => {
    if (!accountId || !date || closing.trim() === "") {
      setError("Choose the account, the statement date and the closing balance.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const detail = await sendJson<ReconciliationDetail>(`${BANK_FEED_API}/reconciliations`, "POST", {
        account_id: accountId,
        statement_date: date,
        closing_balance: Number(closing),
        notes: notes || null,
      });
      router.push(`/${slug}/finance/bank-feed/reconciliations/${detail.reconciliation.id}`);
    } catch (err) {
      setError(errorText(err, "Could not start the reconciliation"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:scale" className="text-emerald-700" />
          New reconciliation
        </DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          Enter the balance printed on the bank statement. The ledger entries already matched to bank lines up to that date are ticked for you.
        </DialogDescription>
        <div className="space-y-3">
          <div>
            <label className={labelClass}>Account</label>
            <select value={accountId} onChange={(e) => changeAccount(e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          {info?.draft && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {info.draft.rec_no} is still a draft for this account.{" "}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => router.push(`/${slug}/finance/bank-feed/reconciliations/${info.draft?.id}`)}
              >
                Open it
              </button>
            </div>
          )}
          {info && !info.draft && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              Opening balance {money(info.opening_balance, account?.currency)}
              {info.last_rec_no ? ` (from ${info.last_rec_no}, ${shortDate(info.last_statement_date)})` : " (the account's opening balance)"}.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Statement date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} disabled={Boolean(info?.draft)} />
            </div>
            <div>
              <label className={labelClass}>Closing balance ({account?.currency ?? "GBP"})</label>
              <input
                type="number"
                step="0.01"
                value={closing}
                onChange={(e) => setClosing(e.target.value)}
                className={`${inputClass} text-right tabular-nums`}
                disabled={Boolean(info?.draft)}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} maxLength={1000} disabled={Boolean(info?.draft)} />
          </div>
          <ErrorNote message={error} />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={saving} className={outlineButton}>
            Cancel
          </button>
          <button type="button" onClick={() => void start()} disabled={saving || !info || Boolean(info.draft)} className={solidButton}>
            {saving ? "Starting…" : "Start reconciling"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
