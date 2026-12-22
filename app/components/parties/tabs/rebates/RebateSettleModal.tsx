// app/components/parties/tabs/rebates/RebateSettleModal.tsx
// Settle rebates earned up to a date: shows what will be paid back and creates the document —
// a posted credit note to the customer, or a posted debit note (claim) against the supplier.

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { cardClass, formatRebateDate, formatRebateNumber, primaryButtonClass, secondaryButtonClass } from "./styles";

type Group = {
  currency_code: string;
  amount: number;
  lines: number;
  agreements: { rebate_id: string; rebate_no: string; name: string; amount: number }[];
};
type Preview = { side: "SALES" | "PURCHASE"; document: string; accrue_at_posting: boolean; groups: Group[] };
type Settlement = { id: string; document_no: string; amount: number; currency_code: string | null; up_to_date: string; posting_date: string };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function RebateSettleModal({
  title,
  side,
  previewUrl,
  postUrl,
  partyId,
  extraBody,
  onClose,
  onDone,
}: {
  title: string;
  side: "SALES" | "PURCHASE";
  /** GET url; "upTo" is added. */
  previewUrl: string;
  postUrl: string;
  partyId: string;
  extraBody?: Record<string, unknown>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [upTo, setUpTo] = useState(today());
  const [postingDate, setPostingDate] = useState(today());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Settlement[]>([]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const sep = previewUrl.includes("?") ? "&" : "?";
    fetch(`${previewUrl}${sep}upTo=${upTo}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Could not load what is due.");
        return j.data as Preview;
      })
      .then((p) => alive && setPreview(p))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Could not load what is due."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [previewUrl, upTo]);

  useEffect(() => {
    fetch(`/api/parties/${partyId}/rebates/settlements?side=${side}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setHistory(Array.isArray(j.data) ? j.data.slice(0, 5) : []))
      .catch(() => undefined);
  }, [partyId, side]);

  const payable = (preview?.groups ?? []).filter((g) => g.amount > 0);
  const docName = side === "SALES" ? "credit note" : "debit note";

  const settle = async () => {
    setBusy(true);
    try {
      const res = await fetch(postUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...extraBody, upTo, postingDate }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Settlement failed");
      const docs = (j.data?.documents ?? []) as { document_no: string; amount: number; currency_code: string }[];
      toast.success(
        docs.length
          ? `Settled: ${docs.map((d) => `${d.document_no} (${d.currency_code} ${formatRebateNumber(d.amount)})`).join(", ")}`
          : "Settled.",
      );
      if (j.data?.skipped?.length) toast.warning(`Not settled: ${j.data.skipped.join("; ")}`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Settlement failed");
    } finally {
      setBusy(false);
    }
  };

  const input =
    "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
      <div className={`${cardClass} w-full max-w-2xl p-0 overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600/15 text-emerald-800 dark:text-emerald-400">
              <Icon icon="tabler:cash-banknote" className="h-6 w-6" />
            </span>
            <div>
              <h3 className="text-base font-bold text-black dark:text-white">{title}</h3>
              <p className="text-xs text-slate-500">Creates a posted {preview?.document ?? docName} for the rebates earned up to the date.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Settle rebates earned up to
              <input type="date" value={upTo} onChange={(e) => setUpTo(e.target.value)} className={`${input} mt-1.5`} />
            </label>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Posting date of the {docName}
              <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={`${input} mt-1.5`} />
            </label>
          </div>

          {loading ? (
            <p className="py-6 text-center text-sm text-slate-500">
              <Icon icon="tabler:loader-2" className="mr-2 inline h-4 w-4 animate-spin" />
              Working out what is due...
            </p>
          ) : error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
          ) : !preview?.groups.length ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900/40">
              Nothing earned and unsettled up to {formatRebateDate(upTo)}.
            </p>
          ) : (
            <div className="space-y-3">
              {preview.groups.map((g) => (
                <div key={g.currency_code} className="rounded-xl border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between bg-emerald-50 px-4 py-2.5 dark:bg-emerald-950/30">
                    <span className="text-sm font-bold text-black dark:text-white">
                      {docName[0].toUpperCase() + docName.slice(1)} in {g.currency_code || "base currency"} · {g.lines} line{g.lines === 1 ? "" : "s"}
                    </span>
                    <span className={`text-sm font-bold tabular-nums ${g.amount > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600"}`}>
                      {formatRebateNumber(g.amount)}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                    {g.agreements.map((a) => (
                      <li key={a.rebate_id} className="flex items-center justify-between px-4 py-2">
                        <span className="text-slate-700 dark:text-slate-300">
                          <span className="font-mono text-xs">{a.rebate_no}</span> {a.name}
                        </span>
                        <span className="tabular-nums">{formatRebateNumber(a.amount)}</span>
                      </li>
                    ))}
                  </ul>
                  {g.amount <= 0 && <p className="px-4 pb-2 text-[11px] text-rose-600">Returns exceed the rebate earned: this currency is not settled.</p>}
                </div>
              ))}
              <p className="text-[11px] text-slate-500">
                {preview.accrue_at_posting
                  ? side === "SALES"
                    ? "Accrued rebates clear the Rebates payable account; the credit note reduces what the customer owes."
                    : "Accrued rebates clear the Rebates receivable account; the debit note reduces what you owe the supplier."
                  : side === "SALES"
                    ? "The credit note posts to the Rebate expense account and reduces what the customer owes."
                    : "The debit note posts to the Purchase rebate income account and reduces what you owe the supplier."}
              </p>
            </div>
          )}

          {history.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">Recent settlements</p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                {history.map((s) => (
                  <li key={s.id} className="flex items-center justify-between px-3 py-2">
                    <span className="font-mono font-semibold text-black dark:text-white">{s.document_no}</span>
                    <span className="text-slate-500">
                      to {formatRebateDate(s.up_to_date)} · posted {formatRebateDate(s.posting_date)}
                    </span>
                    <span className="tabular-nums font-semibold">
                      {s.currency_code} {formatRebateNumber(s.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button type="button" onClick={onClose} disabled={busy} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" onClick={() => void settle()} disabled={busy || loading || !payable.length} className={primaryButtonClass}>
            <Icon icon={busy ? "tabler:loader-2" : "tabler:check"} className={`text-base ${busy ? "animate-spin" : ""}`} />
            {busy ? "Settling..." : `Settle & Post ${docName}`}
          </button>
        </div>
      </div>
    </div>
  );
}
