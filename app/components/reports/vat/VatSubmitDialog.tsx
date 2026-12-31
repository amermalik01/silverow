// app/components/reports/vat/VatSubmitDialog.tsx
// Submit VAT Return: posting date, then online to HMRC or by other means. Shows the boxes and
// the settlement journal that will be posted (open entries only), and HMRC's receipt after.

"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import type { HmrcObligation, VatReturnMethod, VatReturnPreview, VatReturnRow, VatSettingsView } from "@/types/finance/vat-return";

import { hmrcClientInfo } from "./hmrcBrowser";
import { Note, VAT_API, VatModal, errText, fmtAmount, fmtDay, fmtWhen, vBtn, vBtnPrimary, vInput, vLabel, vatJson } from "./vatUi";

const DECLARATION =
  "When you submit this VAT information you are making a legal declaration that the information is true and complete. A false declaration can result in prosecution.";

export default function VatSubmitDialog({
  open,
  onClose,
  from: initialFrom,
  to: initialTo,
  includeOpenBefore,
  onSubmitted,
  onOpenSettings,
}: {
  open: boolean;
  onClose: () => void;
  from: string;
  to: string;
  includeOpenBefore: boolean;
  onSubmitted: (r: VatReturnRow) => void;
  onOpenSettings: () => void;
}) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [postingDate, setPostingDate] = useState(initialTo);
  const [method, setMethod] = useState<VatReturnMethod>("hmrc");
  const [settings, setSettings] = useState<VatSettingsView | null>(null);
  const [preview, setPreview] = useState<VatReturnPreview | null>(null);
  const [obligations, setObligations] = useState<HmrcObligation[] | null>(null);
  const [periodKey, setPeriodKey] = useState("");
  const [postJournal, setPostJournal] = useState(true);
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<VatReturnRow | null>(null);

  // Mounted fresh each time it opens (the page renders it only while open)
  useEffect(() => {
    let cancelled = false;
    vatJson<VatSettingsView>(`${VAT_API}/settings`)
      .then((s) => {
        if (cancelled) return;
        setSettings(s);
        setMethod(s.hmrc.configured && s.hmrc.connected ? "hmrc" : "other");
        setPostJournal(Boolean(s.settlement_account));
      })
      .catch((e) => !cancelled && setError(errText(e, "Could not load the VAT return settings.")));
    return () => {
      cancelled = true;
    };
  }, []);

  // The boxes for the current dates (a preview for other dates counts as still loading)
  useEffect(() => {
    if (!from || !to) return;
    let cancelled = false;
    vatJson<VatReturnPreview>(`${VAT_API}/returns/preview`, { method: "POST", body: { from, to, include_open_before: includeOpenBefore } })
      .then((p) => !cancelled && setPreview(p))
      .catch((e) => !cancelled && setError(errText(e, "Could not prepare the VAT return.")));
    return () => {
      cancelled = true;
    };
  }, [from, to, includeOpenBefore]);

  const loadObligations = async () => {
    setBusy("obligations");
    setError(null);
    try {
      const list = await vatJson<HmrcObligation[]>(`${VAT_API}/hmrc/obligations`, { method: "POST", body: { client: hmrcClientInfo() } });
      setObligations(list);
      const match = list.find((o) => o.start === from && o.end === to);
      if (match) setPeriodKey(match.period_key);
    } catch (e) {
      setError(errText(e, "Could not load the VAT periods from HMRC."));
    } finally {
      setBusy(null);
    }
  };

  const chosen = obligations?.find((o) => o.period_key === periodKey) ?? null;
  const datesMatch = !chosen || (chosen.start === from && chosen.end === to);

  const pickObligation = (key: string) => {
    setPeriodKey(key);
    const o = obligations?.find((x) => x.period_key === key);
    if (o && (o.start !== from || o.end !== to)) {
      setFrom(o.start);
      setTo(o.end);
      setPostingDate(o.end);
    }
  };

  const submit = async () => {
    if (busy) return;
    setBusy("submit");
    setError(null);
    try {
      const row = await vatJson<VatReturnRow>(`${VAT_API}/returns`, {
        method: "POST",
        body: {
          method,
          from,
          to,
          include_open_before: includeOpenBefore,
          posting_date: postingDate,
          post_journal: postJournal,
          reference: method === "other" ? reference : null,
          notes,
          period_key: method === "hmrc" ? periodKey : null,
          period_start: chosen?.start ?? null,
          period_end: chosen?.end ?? null,
          declaration: declared,
          client: method === "hmrc" ? hmrcClientInfo() : undefined,
        },
      });
      setDone(row);
      onSubmitted(row);
    } catch (e) {
      setError(errText(e, "The VAT return could not be submitted."));
    } finally {
      setBusy(null);
    }
  };

  const current = preview && preview.from === from && preview.to === to ? preview : null;
  const cur = preview?.currency ?? "GBP";
  const h = settings?.hmrc;
  const hmrcReady = Boolean(h?.configured && h.connected && settings?.vrn);
  const noDocs = current ? current.documents === 0 : true;
  const canSubmit =
    !busy &&
    !done &&
    Boolean(current) &&
    !noDocs &&
    Boolean(postingDate) &&
    (method === "other" || (hmrcReady && Boolean(periodKey) && declared && datesMatch)) &&
    (!postJournal || Boolean(settings?.settlement_account) || (current?.journal.length ?? 0) === 0);

  /* ---------------- receipt ---------------- */
  if (done) {
    return (
      <VatModal
        open={open}
        title={done.method === "hmrc" ? "VAT Return Submitted to HMRC" : "VAT Return Recorded"}
        icon="tabler:circle-check"
        onClose={onClose}
        footer={
          <>
            <button type="button" className={vBtn} onClick={() => window.print()}>
              <Icon icon="tabler:printer" />
              Print
            </button>
            <button type="button" className={vBtnPrimary} onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Note tone="ok">
            {done.method === "hmrc"
              ? `HMRC received your VAT return for ${fmtDay(done.period_from)} to ${fmtDay(done.period_to)}. Keep this receipt.`
              : `Return ${done.return_no} is recorded as submitted by other means. Its ${done.document_count} documents are now closed.`}
          </Note>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {(
              [
                ["Return No.", done.return_no],
                ["Period", `${fmtDay(done.period_from)} – ${fmtDay(done.period_to)}`],
                ["Posting date", fmtDay(done.posting_date)],
                ["Settlement journal", done.journal_no ?? "Not posted"],
                ...(done.hmrc
                  ? ([
                      ["HMRC processing date", fmtWhen(done.hmrc.processing_date)],
                      ["Form bundle number", done.hmrc.form_bundle_number ?? "—"],
                      ["Payment indicator", done.hmrc.payment_indicator === "DD" ? "Direct Debit" : done.hmrc.payment_indicator === "BANK" ? "Bank payment" : (done.hmrc.payment_indicator ?? "—")],
                      ["Charge reference", done.hmrc.charge_ref ?? "—"],
                      ["Receipt ID", done.hmrc.receipt_id ?? "—"],
                    ] as [string, string][])
                  : ([["Reference", done.reference ?? "—"]] as [string, string][])),
              ] as [string, string][]
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-dashed border-slate-200 py-1 dark:border-slate-800">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-semibold text-slate-900 dark:text-white">{v}</dd>
              </div>
            ))}
          </dl>
          <BoxTable boxes={done.boxes} cur={cur} />
        </div>
      </VatModal>
    );
  }

  return (
    <VatModal
      open={open}
      title="Submit VAT Return Options"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className={vBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={vBtnPrimary} disabled={!canSubmit} onClick={() => void submit()}>
            <Icon icon={busy === "submit" ? "tabler:loader-2" : "tabler:send"} className={busy === "submit" ? "animate-spin" : ""} />
            {method === "hmrc" ? "Submit to HMRC" : "Record as Submitted"}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          {error && <Note tone="error">{error}</Note>}

          <div className="rounded-xl bg-gradient-to-r from-emerald-900 to-emerald-700 px-4 py-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-emerald-100">
                  Posting Date <span className="text-rose-300">*</span>
                </label>
                <DatePicker value={postingDate ? parseISO(postingDate) : undefined} onChange={(d) => setPostingDate(d ? format(d, "yyyy-MM-dd") : "")} className={vInput} />
              </div>
              <div className="text-xs text-emerald-100">
                <p className="font-semibold">VAT period</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {fmtDay(from)} – {fmtDay(to)}
                </p>
                {includeOpenBefore && <p>incl. open entries before {fmtDay(from)}</p>}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                ["hmrc", "Submit online to HMRC", "tabler:world-upload"],
                ["other", "Submit to HMRC by other means", "tabler:clipboard-check"],
              ] as const
            ).map(([value, label, icon]) => (
              <label
                key={value}
                className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-3.5 text-center transition-colors ${
                  method === value ? "border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600 dark:bg-emerald-950/30" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700"
                }`}
              >
                <Icon icon={icon} className="h-7 w-7 text-emerald-700" />
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{label}</span>
                <input type="radio" name="vat-method" className="h-4 w-4 accent-emerald-700" checked={method === value} onChange={() => setMethod(value)} />
              </label>
            ))}
          </div>

          {method === "hmrc" ? (
            <div className="space-y-3">
              {!h?.configured ? (
                <Note tone="warn">HMRC isn&apos;t set up on this server yet. Use &quot;by other means&quot;, or ask the platform administrator.</Note>
              ) : !h.connected || !settings?.vrn ? (
                <Note tone="warn">
                  {!settings?.vrn ? "Enter the VAT registration number" : "Connect to HMRC"} in{" "}
                  <button type="button" className="font-semibold underline" onClick={onOpenSettings}>
                    VAT Return Settings
                  </button>{" "}
                  first.
                </Note>
              ) : (
                <>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className={vLabel}>HMRC VAT period</label>
                      <button type="button" className="text-xs font-semibold text-emerald-700 hover:underline" onClick={() => void loadObligations()} disabled={Boolean(busy)}>
                        {busy === "obligations" ? "Loading…" : obligations ? "Refresh" : "Load open periods from HMRC"}
                      </button>
                    </div>
                    <select className={vInput} value={periodKey} onChange={(e) => pickObligation(e.target.value)} disabled={!obligations?.length}>
                      <option value="">{obligations ? (obligations.length ? "Choose the period" : "No open periods at HMRC") : "Load the periods first"}</option>
                      {(obligations ?? []).map((o) => (
                        <option key={o.period_key} value={o.period_key}>
                          {fmtDay(o.start)} – {fmtDay(o.end)} · due {fmtDay(o.due)}
                        </option>
                      ))}
                    </select>
                    {chosen && !datesMatch && <p className="mt-1 text-xs text-amber-700">The figures are being worked out for the HMRC period dates.</p>}
                  </div>
                  <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-800 dark:border-slate-700 dark:text-slate-200">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-700" checked={declared} onChange={(e) => setDeclared(e.target.checked)} />
                    <span>{DECLARATION}</span>
                  </label>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className={vLabel}>Reference</label>
                <input className={vInput} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. HMRC online account submission reference" maxLength={100} />
              </div>
              <Note>The return is saved and its entries closed here; send the figures to HMRC yourself (e.g. through your accountant or HMRC&apos;s service).</Note>
            </div>
          )}

          <div>
            <label className={vLabel}>Notes</label>
            <textarea className={`${vInput} h-16 py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </div>

          <label className="flex items-start gap-2 text-sm text-slate-800 dark:text-slate-200">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-700" checked={postJournal} onChange={(e) => setPostJournal(e.target.checked)} />
            <span>
              Post the VAT settlement journal on the posting date
              {!settings?.settlement_account && (
                <span className="block text-xs text-amber-700">
                  Choose the settlement account in{" "}
                  <button type="button" className="font-semibold underline" onClick={onOpenSettings}>
                    VAT Return Settings
                  </button>{" "}
                  first.
                </span>
              )}
            </span>
          </label>
        </div>

        <div className="space-y-4">
          {!current ? (
            <p className="py-10 text-center text-sm text-slate-500">Working out the return…</p>
          ) : (
            <>
              {noDocs && <Note tone="warn">There are no open VAT entries for these dates: nothing to submit.</Note>}
              <BoxTable boxes={current.boxes} cur={cur} />
              <p className="text-xs text-slate-500">
                {current.documents} open document{current.documents === 1 ? "" : "s"} will be closed.
                {method === "hmrc" ? " Boxes 6–9 go to HMRC in whole pounds." : ""}
              </p>
              {postJournal && current.journal.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                  <p className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 dark:bg-slate-900/50 dark:text-slate-300">Settlement journal</p>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {current.journal.map((l) => (
                        <tr key={`${l.account_code}-${l.debit}-${l.credit}`}>
                          <td className="px-3 py-1.5 font-mono">{l.account_code}</td>
                          <td className="px-3 py-1.5">{l.account_name}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{l.debit ? fmtAmount(l.debit, cur) : ""}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{l.credit ? fmtAmount(l.credit, cur) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </VatModal>
  );
}

export function BoxTable({ boxes, cur }: { boxes: { box: number; description: string; amount: number }[]; cur: string }) {
  return (
    <table className="w-full overflow-hidden rounded-xl text-[13px]">
      <thead>
        <tr className="bg-emerald-800 text-left text-white">
          <th className="w-14 px-3 py-2 font-semibold">Box</th>
          <th className="px-3 py-2 font-semibold">Description</th>
          <th className="px-3 py-2 text-right font-semibold">Amount</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {boxes.map((b) => (
          <tr key={b.box} className={b.box === 5 ? "bg-emerald-100/70 font-bold dark:bg-emerald-950/40" : b.box === 3 ? "bg-slate-50 font-semibold dark:bg-slate-900/40" : ""}>
            <td className="px-3 py-1.5 font-semibold text-emerald-800">{b.box}</td>
            <td className="px-3 py-1.5">{b.description}</td>
            <td className={`whitespace-nowrap px-3 py-1.5 text-right tabular-nums ${b.amount < -0.004 ? "text-rose-600" : ""}`}>{fmtAmount(b.amount, cur)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
