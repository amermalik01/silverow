// app/components/support/tickets/page/WarrantyTab.tsx
// Whether the product is in warranty, and the claims made to the supplier for it.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { addYears, differenceInCalendarDays, format, parseISO } from "date-fns";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";
import type { UndoRedo } from "@/lib/hooks/useUndoRedo";
import { CLAIM_STATUSES, CLAIM_TYPES, type ClaimStatus, type ClaimType } from "@/lib/support/ticket-options";
import type {
  SupportTicketDetail,
  SupportTicketSupplierOption,
  SupportTicketWarranty,
  SupportWarrantyClaim,
} from "@/types/support/ticket";

import SystemPicker from "../SystemPicker";
import {
  fetchData,
  inputClass,
  labelClass,
  outlineButtonClass,
  postJson,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  sendJson,
} from "../ticketUi";
import { Card, Empty, Row, TabError, TabSkeleton, dateText, money, todayIso } from "./pageUi";

const CLAIM_BADGE: Record<ClaimStatus, string> = {
  Draft: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  Submitted: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  Approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  Rejected: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300",
  Credited: "bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300",
};

const iso = (d: Date | undefined) => (d ? format(d, "yyyy-MM-dd") : "");

function Dates({ ticket, warranty, canEdit }: { ticket: SupportTicketDetail; warranty: SupportTicketWarranty; canEdit: boolean }) {
  const { mutate } = useSWRConfig();
  const [purchase, setPurchase] = useState(warranty.purchase_date ?? "");
  const [until, setUntil] = useState(warranty.warranty_until ?? "");
  const [saving, setSaving] = useState(false);

  const dirty = purchase !== (warranty.purchase_date ?? "") || until !== (warranty.warranty_until ?? "");

  const save = async () => {
    setSaving(true);
    try {
      await sendJson(`/api/support/tickets/${ticket.id}/warranty`, "PUT", { purchase_date: purchase, warranty_until: until });
      await mutate((k) => typeof k === "string" && k.startsWith(`/api/support/tickets/${ticket.id}`));
      toast.success("Warranty dates saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the warranty dates");
    } finally {
      setSaving(false);
    }
  };

  const extend = (years: number) => {
    if (purchase) setUntil(iso(addYears(parseISO(purchase), years)));
  };

  return (
    <Card title="Warranty Status" icon="solar:shield-check-linear">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <dl>
          <Row label="Product">{warranty.product_name ?? <Empty />}</Row>
          <Row label="Serial No.">{warranty.serial_no ?? <Empty />}</Row>
          <Row label="Order No.">{warranty.order_no ?? <Empty />}</Row>
          <Row label="Order Date">{dateText(warranty.order_date) ?? <Empty />}</Row>
        </dl>

        <div className="space-y-3">
          <div>
            <span className={labelClass}>Purchase Date</span>
            <DatePicker
              id="warranty-purchase"
              value={purchase ? parseISO(purchase) : undefined}
              onChange={(d) => setPurchase(iso(d))}
              maxDate={new Date()}
              disabled={!canEdit}
              placeholder="Not set"
            />
            {canEdit && !purchase && warranty.order_date && (
              <button
                type="button"
                onClick={() => setPurchase(warranty.order_date ?? "")}
                className="mt-1 text-xs font-semibold text-emerald-700 underline underline-offset-2"
              >
                Use the order date ({dateText(warranty.order_date)})
              </button>
            )}
          </div>
          <div>
            <span className={labelClass}>Warranty Until</span>
            <DatePicker
              id="warranty-until"
              value={until ? parseISO(until) : undefined}
              onChange={(d) => setUntil(iso(d))}
              minDate={purchase ? parseISO(purchase) : undefined}
              disabled={!canEdit}
              placeholder="Not set"
            />
            {canEdit && purchase && (
              <span className="mt-1 flex gap-3 text-xs">
                {[1, 2, 3].map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => extend(y)}
                    className="font-semibold text-emerald-700 underline underline-offset-2"
                  >
                    {y} year{y > 1 ? "s" : ""}
                  </button>
                ))}
              </span>
            )}
          </div>
          {canEdit && (
            <div className="flex justify-end">
              <button type="button" onClick={save} disabled={!dirty || saving} className={primaryButtonClass}>
                <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={`text-base ${saving ? "animate-spin" : ""}`} />
                Save Dates
              </button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

function NewClaim({
  ticket,
  defaultAmount,
  onDone,
}: {
  ticket: SupportTicketDetail;
  defaultAmount: number;
  onDone: (claim: SupportWarrantyClaim | null) => void;
}) {
  const [supplier, setSupplier] = useState<SupportTicketSupplierOption | null>(null);
  const [type, setType] = useState<ClaimType>("Parts Replacement");
  const [amount, setAmount] = useState(defaultAmount ? defaultAmount.toFixed(2) : "");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (status: "Draft" | "Submitted") => {
    if (!supplier) {
      toast.error("Choose the supplier");
      return;
    }
    setSaving(true);
    try {
      const claim = await postJson<SupportWarrantyClaim>(`/api/support/tickets/${ticket.id}/warranty/claims`, {
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        claim_type: type,
        status,
        amount: amount || "0",
        reference,
        notes,
      });
      toast.success(`Claim ${claim.claim_no} ${status === "Submitted" ? "submitted" : "saved as draft"}`);
      onDone(claim);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create the claim");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 border-b border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Supplier *</span>
          <SystemPicker<SupportTicketSupplierOption>
            id="claim-supplier"
            icon="solar:buildings-2-linear"
            label={supplier?.name ?? ""}
            linked
            placeholder="Search suppliers"
            emptyText="No supplier matches. Suppliers come from Purchases > Suppliers."
            searchUrl={(term) => `/api/support/tickets/suppliers?search=${encodeURIComponent(term)}`}
            renderOption={(s) => (
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {s.name}
                {s.code && <span className="ml-1.5 text-xs font-medium text-slate-500">{s.code}</span>}
              </span>
            )}
            onPick={setSupplier}
            onClear={() => setSupplier(null)}
          />
        </label>
        <label className="block">
          <span className={labelClass}>Claim Type</span>
          <select value={type} onChange={(e) => setType(e.target.value as ClaimType)} className={selectClass}>
            {CLAIM_TYPES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>Amount (GBP)</span>
          <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Supplier Reference</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} className={inputClass} placeholder="Optional" />
        </label>
      </div>
      <label className="block">
        <span className={labelClass}>Notes</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} className={inputClass} placeholder="What is being claimed and why" />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => onDone(null)} className={secondaryButtonClass}>
          Cancel
        </button>
        <button type="button" onClick={() => void save("Draft")} disabled={saving} className={outlineButtonClass}>
          Save as Draft
        </button>
        <button type="button" onClick={() => void save("Submitted")} disabled={saving} className={primaryButtonClass}>
          <Icon icon="tabler:send" className="text-base" />
          Submit Claim
        </button>
      </div>
    </div>
  );
}

export default function WarrantyTab({
  ticket,
  canEdit,
  history,
}: {
  ticket: SupportTicketDetail;
  canEdit: boolean;
  history: UndoRedo;
}) {
  const { mutate } = useSWRConfig();
  const [adding, setAdding] = useState(false);
  const key = `/api/support/tickets/${ticket.id}/warranty`;
  const { data, error } = useSWR<SupportTicketWarranty, Error>(key, fetchData<SupportTicketWarranty>);

  const refresh = () => mutate((k) => typeof k === "string" && k.startsWith(`/api/support/tickets/${ticket.id}`));

  if (error && !data) return <TabError message={error.message} />;
  if (!data) return <TabSkeleton />;

  const setClaimStatus = async (claim: SupportWarrantyClaim, status: ClaimStatus) => {
    if (claim.status === status) return;
    const url = `/api/support/tickets/${ticket.id}/warranty/claims/${claim.id}`;
    try {
      const result = await sendJson<{ claim_no: string; previous: ClaimStatus }>(url, "PATCH", { status });
      await refresh();
      const label = `${result.claim_no} set to ${status}`;
      history.push({
        label,
        undo: async () => {
          await sendJson(url, "PATCH", { status: result.previous });
          await refresh();
        },
        redo: async () => {
          await sendJson(url, "PATCH", { status });
          await refresh();
        },
      });
      toast.success(label, {
        action: { label: "Undo", onClick: () => void history.undo() },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change the claim");
    }
  };

  const until = data.warranty_until;
  const daysLeft = until ? differenceInCalendarDays(parseISO(until), new Date()) : null;
  const active = until ? until >= todayIso() : null;
  const claimed = data.claims.filter((c) => c.status !== "Draft" && c.status !== "Rejected").reduce((s, c) => s + c.amount, 0);
  const recovered = data.claims.filter((c) => c.status === "Approved" || c.status === "Credited").reduce((s, c) => s + c.amount, 0);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <div className="space-y-4 xl:col-span-8">
        <Dates key={`${data.purchase_date}-${data.warranty_until}`} ticket={ticket} warranty={data} canEdit={canEdit} />

        <Card
          title="Warranty Claims"
          icon="solar:clipboard-check-linear"
          bodyClassName="p-0"
          action={
            canEdit &&
            !adding && (
              <button type="button" onClick={() => setAdding(true)} className={`${outlineButtonClass} h-9 py-1.5`}>
                <Icon icon="tabler:plus" className="text-base" />
                New Claim
              </button>
            )
          }
        >
          {adding && (
            <NewClaim
              ticket={ticket}
              defaultAmount={data.warranty_cost}
              onDone={(claim) => {
                setAdding(false);
                if (claim) void refresh();
              }}
            />
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-xs font-bold text-slate-700 dark:bg-slate-900 dark:text-slate-300">
                <tr>
                  {["Claim No.", "Supplier", "Type", "Amount", "Status", "Submitted", "Reference"].map((h) => (
                    <th key={h} className={`whitespace-nowrap px-4 py-2.5 text-left ${h === "Amount" ? "text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.claims.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      No warranty claims yet.
                    </td>
                  </tr>
                )}
                {data.claims.map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-emerald-700">{c.claim_no}</td>
                    <td className="px-4 py-2.5" title={c.notes ?? undefined}>
                      {c.supplier_name}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600 dark:text-slate-400">{c.claim_type}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums">{money(c.amount)}</td>
                    <td className="px-4 py-2.5">
                      {canEdit ? (
                        <select
                          value={c.status}
                          onChange={(e) => void setClaimStatus(c, e.target.value as ClaimStatus)}
                          aria-label={`Status of ${c.claim_no}`}
                          className={`h-8 min-w-28 rounded-md border-0 pl-2 pr-7 text-xs font-semibold ${CLAIM_BADGE[c.status]}`}
                        >
                          {CLAIM_STATUSES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`rounded-md px-2 py-1 text-xs font-semibold ${CLAIM_BADGE[c.status]}`}>{c.status}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600 dark:text-slate-400">{dateText(c.submitted_date) ?? "—"}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{c.reference ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="space-y-4 xl:col-span-4">
        <Card title="Warranty Summary" icon="solar:shield-check-linear" bodyClassName="p-0">
          <div
            className={`flex items-center gap-3 px-5 py-4 ${
              active === null ? "bg-slate-50 dark:bg-slate-800/40" : active ? "bg-emerald-50 dark:bg-emerald-950/30" : "bg-rose-50 dark:bg-rose-950/30"
            }`}
          >
            <Icon
              icon={active === null ? "tabler:help-circle" : active ? "tabler:shield-check" : "tabler:shield-x"}
              className={`text-3xl ${active === null ? "text-slate-400" : active ? "text-emerald-700" : "text-rose-600"}`}
            />
            <div>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {active === null ? "Not set" : active ? "In Warranty" : "Out of Warranty"}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {until
                  ? active
                    ? `Until ${dateText(until)} · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`
                    : `Ended ${dateText(until)}`
                  : "Add the purchase date and warranty end."}
              </p>
            </div>
          </div>
          <dl className="space-y-2.5 px-5 py-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-600 dark:text-slate-400">On warranty (this ticket)</dt>
              <dd className="font-medium tabular-nums">{money(data.warranty_cost)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600 dark:text-slate-400">Claimed</dt>
              <dd className="font-medium tabular-nums">{money(claimed)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2.5 font-semibold dark:border-slate-800">
              <dt>Approved / Credited</dt>
              <dd className="tabular-nums">{money(recovered)}</dd>
            </div>
          </dl>
          <p className="px-5 pb-4 text-xs text-slate-500">
            &ldquo;On warranty&rdquo; is the parts and services set to Warranty on Parts &amp; Service, before VAT.
          </p>
        </Card>
      </div>
    </div>
  );
}
