// app/components/reports/vat/VatReturnsDialog.tsx
// Submitted VAT returns (online to HMRC, or by other means): boxes, HMRC receipt, settlement
// journal and the documents each closed. Returns recorded by other means can be cancelled.

"use client";

import { Fragment, useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import type { VatReturnMethod, VatReturnRow } from "@/types/finance/vat-return";

import { BoxTable } from "./VatSubmitDialog";
import { Note, VAT_API, VatModal, errText, fmtAmount, fmtDay, fmtWhen, vBtn, vatJson } from "./vatUi";

type Doc = { id: string; side: "sales" | "purchases"; posting_date: string; document_no: string | null; document_type: string | null; net: number; vat: number };

export default function VatReturnsDialog({ method, onClose, canCancel }: { method: VatReturnMethod; onClose: () => void; canCancel: boolean }) {
  const confirm = useConfirm();
  const [rows, setRows] = useState<VatReturnRow[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [docs, setDocs] = useState<Record<string, Doc[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    vatJson<VatReturnRow[]>(`${VAT_API}/returns?method=${method}`)
      .then((list) => !cancelled && setRows(list))
      .catch((e) => {
        if (cancelled) return;
        setError(errText(e, "Could not load the VAT returns."));
        setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [method, reload]);

  const toggle = async (id: string) => {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    if (!docs[id]) {
      try {
        const list = await vatJson<Doc[]>(`${VAT_API}/returns/${id}`);
        setDocs((d) => ({ ...d, [id]: list.map((x) => ({ ...x, net: Number(x.net), vat: Number(x.vat) })) }));
      } catch (e) {
        setError(errText(e, "Could not load the documents."));
      }
    }
  };

  const cancel = async (r: VatReturnRow) => {
    const ok = await confirm({
      title: `Cancel VAT return ${r.return_no}?`,
      description: `Its ${r.document_count} documents open again${r.journal_no ? ` and the settlement journal ${r.journal_no} is reversed` : ""}. Only cancel a return that was recorded by mistake.`,
      confirmLabel: "Cancel Return",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(r.id);
    setError(null);
    try {
      await vatJson(`${VAT_API}/returns/${r.id}/cancel`, { method: "POST" });
      setReload((n) => n + 1);
    } catch (e) {
      setError(errText(e, "Could not cancel the VAT return."));
    } finally {
      setBusy(null);
    }
  };

  const box5 = (r: VatReturnRow) => r.boxes.find((b) => b.box === 5)?.amount ?? 0;

  return (
    <VatModal
      open
      wide
      title={method === "hmrc" ? "Submitted VAT Returns" : "Submitted VAT Returns Through Other Means"}
      icon={method === "hmrc" ? "tabler:building-bank" : "tabler:files"}
      onClose={onClose}
      footer={
        <button type="button" className={vBtn} onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="space-y-3">
        {error && <Note tone="error">{error}</Note>}
        {!rows ? (
          <p className="py-10 text-center text-sm text-slate-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Icon icon="tabler:file-off" className="h-10 w-10 text-slate-300" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No VAT returns {method === "hmrc" ? "submitted to HMRC" : "recorded by other means"} yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-emerald-800 text-left text-xs font-semibold text-white">
                <tr>
                  <th className="px-3 py-2.5">Return No.</th>
                  <th className="px-3 py-2.5">Period</th>
                  <th className="px-3 py-2.5">Submitted</th>
                  <th className="px-3 py-2.5 text-right">Net VAT (Box 5)</th>
                  <th className="px-3 py-2.5">{method === "hmrc" ? "HMRC receipt" : "Reference"}</th>
                  <th className="px-3 py-2.5">Journal</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                      <td className="px-3 py-2 font-mono font-semibold text-emerald-800">{r.return_no}</td>
                      <td className="px-3 py-2">
                        {fmtDay(r.period_from)} – {fmtDay(r.period_to)}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {fmtWhen(r.submitted_at)}
                        {r.submitted_by_name && <span className="block text-slate-500">{r.submitted_by_name}</span>}
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums ${box5(r) < 0 ? "text-rose-600" : ""}`}>{fmtAmount(box5(r))}</td>
                      <td className="px-3 py-2 text-xs">{method === "hmrc" ? (r.hmrc?.form_bundle_number ?? "—") : (r.reference ?? "—")}</td>
                      <td className="px-3 py-2 font-mono text-xs">{r.journal_no ?? "—"}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ${
                            r.status === "submitted" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200"
                          }`}
                        >
                          {r.status === "submitted" ? "Submitted" : "Cancelled"}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          <button type="button" className={`${vBtn} h-7 px-2 text-xs`} onClick={() => void toggle(r.id)}>
                            <Icon icon={openId === r.id ? "tabler:chevron-up" : "tabler:eye"} />
                            {openId === r.id ? "Hide" : "View"}
                          </button>
                          {canCancel && r.method === "other" && r.status === "submitted" && (
                            <button type="button" className={`${vBtn} h-7 px-2 text-xs text-rose-700`} disabled={busy === r.id} onClick={() => void cancel(r)}>
                              <Icon icon={busy === r.id ? "tabler:loader-2" : "tabler:x"} className={busy === r.id ? "animate-spin" : ""} />
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {openId === r.id && (
                      <tr className="bg-slate-50/60 dark:bg-slate-900/30">
                        <td colSpan={8} className="px-3 py-3">
                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                            <div className="space-y-3">
                              <BoxTable boxes={r.boxes} cur="GBP" />
                              {r.hmrc && (
                                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                  <dt className="text-slate-500">Processing date</dt>
                                  <dd>{fmtWhen(r.hmrc.processing_date)}</dd>
                                  <dt className="text-slate-500">Form bundle number</dt>
                                  <dd>{r.hmrc.form_bundle_number ?? "—"}</dd>
                                  <dt className="text-slate-500">Payment indicator</dt>
                                  <dd>{r.hmrc.payment_indicator === "DD" ? "Direct Debit" : r.hmrc.payment_indicator === "BANK" ? "Bank payment" : (r.hmrc.payment_indicator ?? "—")}</dd>
                                  <dt className="text-slate-500">Charge reference</dt>
                                  <dd>{r.hmrc.charge_ref ?? "—"}</dd>
                                  <dt className="text-slate-500">Receipt ID</dt>
                                  <dd className="break-all">{r.hmrc.receipt_id ?? "—"}</dd>
                                </dl>
                              )}
                              {r.notes && <p className="text-xs text-slate-600">Notes: {r.notes}</p>}
                              {r.status === "cancelled" && (
                                <p className="text-xs text-slate-500">
                                  Cancelled {fmtWhen(r.cancelled_at)}
                                  {r.cancelled_by_name ? ` by ${r.cancelled_by_name}` : ""}.
                                </p>
                              )}
                            </div>
                            <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
                              <table className="w-full text-xs">
                                <thead className="sticky top-0 bg-slate-100 text-left dark:bg-slate-900">
                                  <tr>
                                    <th className="px-2 py-1.5">Date</th>
                                    <th className="px-2 py-1.5">Document</th>
                                    <th className="px-2 py-1.5">Type</th>
                                    <th className="px-2 py-1.5 text-right">Net</th>
                                    <th className="px-2 py-1.5 text-right">VAT</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                  {(docs[r.id] ?? []).map((d) => (
                                    <tr key={d.id}>
                                      <td className="px-2 py-1">{fmtDay(d.posting_date)}</td>
                                      <td className="px-2 py-1 font-mono">{d.document_no ?? "—"}</td>
                                      <td className="px-2 py-1">{d.document_type ?? "—"}</td>
                                      <td className="px-2 py-1 text-right tabular-nums">{fmtAmount(d.net, "")}</td>
                                      <td className="px-2 py-1 text-right tabular-nums">{fmtAmount(d.vat, "")}</td>
                                    </tr>
                                  ))}
                                  {!docs[r.id] && (
                                    <tr>
                                      <td colSpan={5} className="px-2 py-4 text-center text-slate-500">
                                        Loading…
                                      </td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </VatModal>
  );
}
