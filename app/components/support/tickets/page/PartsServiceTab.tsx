// app/components/support/tickets/page/PartsServiceTab.tsx
// Parts (from Inventory items) and services / labour used on a ticket, who pays for each line,
// and the cost summary. Changes stay on screen (with undo / redo) until Update Ticket saves them.

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";

import { UndoRedoButtons } from "@/components/ui/undo-redo";
import { useUndoRedo } from "@/lib/hooks/useUndoRedo";
import { COST_ALLOCATIONS, type CostAllocation } from "@/lib/support/ticket-options";
import type { SupportTicketCosts, SupportTicketDetail, SupportTicketProductOption } from "@/types/support/ticket";

import SystemPicker from "../SystemPicker";
import {
  cardClass,
  fetchData,
  inputClass,
  outlineButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  sendJson,
} from "../ticketUi";
import { Card, TabError, TabSkeleton, money } from "./pageUi";

interface PartRow {
  key: string;
  item_id: string;
  item_code: string;
  description: string;
  quantity: string;
  unit_cost: string;
  allocation: CostAllocation;
}

interface ServiceRow {
  key: string;
  service_name: string;
  description: string;
  hours: string;
  rate: string;
  allocation: CostAllocation;
}

interface Sheet {
  parts: PartRow[];
  services: ServiceRow[];
  notes: string;
}

const SERVICE_SUGGESTIONS = ["Diagnosis", "Labour", "Controller Replacement", "Battery Check", "Testing", "Road Test", "Collection"];

const num = (value: string) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()));

const sheetOf = (c: SupportTicketCosts): Sheet => ({
  parts: c.parts.map((p) => ({
    key: p.id,
    item_id: p.item_id ?? "",
    item_code: p.item_code,
    description: p.description,
    quantity: String(p.quantity),
    unit_cost: p.unit_cost.toFixed(2),
    allocation: p.allocation,
  })),
  services: c.services.map((s) => ({
    key: s.id,
    service_name: s.service_name,
    description: s.description ?? "",
    hours: String(s.hours),
    rate: s.rate.toFixed(2),
    allocation: s.allocation,
  })),
  notes: c.notes,
});

const th = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-bold text-slate-700 dark:text-slate-300";
const td = "px-3 py-2 align-middle";
const cellInput = `${inputClass} h-9 py-1.5 text-sm`;

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled: boolean }) {
  if (disabled) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={`${label} (can be undone)`}
      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
    >
      <Icon icon="tabler:trash" className="text-lg" />
    </button>
  );
}

function AllocationSelect({
  value,
  onChange,
  disabled,
}: {
  value: CostAllocation;
  onChange: (value: CostAllocation) => void;
  disabled: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as CostAllocation)}
      disabled={disabled}
      aria-label="Allocation"
      className={`${selectClass} h-9 min-w-36 py-1.5 text-sm`}
    >
      {COST_ALLOCATIONS.map((a) => (
        <option key={a}>{a}</option>
      ))}
    </select>
  );
}

function Editor({
  ticket,
  costs,
  listHref,
  canEdit,
}: {
  ticket: SupportTicketDetail;
  costs: SupportTicketCosts;
  listHref: string;
  canEdit: boolean;
}) {
  const { mutate } = useSWRConfig();
  const [saved, setSaved] = useState<Sheet>(() => sheetOf(costs));
  const [sheet, setSheet] = useState<Sheet>(saved);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);

  const history = useUndoRedo({
    onError: (err) => toast.error(err.message),
    onDone: (action, direction) => toast.success(`${direction === "undo" ? "Undone" : "Redone"}: ${action.label}`),
  });

  /** A change that can be undone and redone (removing lines, allocating everything). */
  const change = (label: string, next: Sheet) => {
    const before = sheet;
    setSheet(next);
    history.push({
      label,
      undo: async () => setSheet(before),
      redo: async () => setSheet(next),
    });
  };

  const edit = (next: (s: Sheet) => Sheet) => setSheet((s) => next(s));

  const defaultAllocation: CostAllocation = ticket.ticket_type === "Warranty" ? "Warranty" : "Customer Charge";

  const totals = useMemo(() => {
    const parts = sheet.parts.reduce((sum, p) => sum + num(p.quantity) * num(p.unit_cost), 0);
    const labour = sheet.services.reduce((sum, s) => sum + num(s.hours) * num(s.rate), 0);
    const subtotal = parts + labour;
    const vat = (subtotal * costs.vat_rate) / 100;
    const byAllocation = Object.fromEntries(COST_ALLOCATIONS.map((a) => [a, 0])) as Record<CostAllocation, number>;
    for (const p of sheet.parts) byAllocation[p.allocation] += num(p.quantity) * num(p.unit_cost) * (1 + costs.vat_rate / 100);
    for (const s of sheet.services) byAllocation[s.allocation] += num(s.hours) * num(s.rate) * (1 + costs.vat_rate / 100);
    return { parts, labour, subtotal, vat, total: subtotal + vat, byAllocation };
  }, [sheet, costs.vat_rate]);

  const lines = sheet.parts.length + sheet.services.length;
  const mainAllocation = lines
    ? COST_ALLOCATIONS.reduce((best, a) => (totals.byAllocation[a] > totals.byAllocation[best] ? a : best), COST_ALLOCATIONS[0])
    : null;
  const dirty = JSON.stringify(sheet) !== JSON.stringify(saved);

  const addPart = (item: SupportTicketProductOption) => {
    change(`Added ${item.code}`, {
      ...sheet,
      parts: [
        ...sheet.parts,
        {
          key: newKey(),
          item_id: item.id,
          item_code: item.code,
          description: item.name,
          quantity: "1",
          unit_cost: item.cost.toFixed(2),
          allocation: defaultAllocation,
        },
      ],
    });
    setAdding(false);
  };

  const addService = () =>
    change("Added a service", {
      ...sheet,
      services: [
        ...sheet.services,
        { key: newKey(), service_name: "", description: "", hours: "1", rate: "0.00", allocation: defaultAllocation },
      ],
    });

  const allocateAll = (allocation: CostAllocation) =>
    change(`Allocated everything to ${allocation}`, {
      ...sheet,
      parts: sheet.parts.map((p) => ({ ...p, allocation })),
      services: sheet.services.map((s) => ({ ...s, allocation })),
    });

  const save = async () => {
    setSaving(true);
    try {
      const result = await sendJson<SupportTicketCosts>(`/api/support/tickets/${ticket.id}/costs`, "PUT", {
        parts: sheet.parts.map((p) => ({
          item_id: p.item_id,
          description: p.description,
          quantity: p.quantity,
          unit_cost: p.unit_cost,
          allocation: p.allocation,
        })),
        services: sheet.services.map((s) => ({
          service_name: s.service_name,
          description: s.description,
          hours: s.hours,
          rate: s.rate,
          allocation: s.allocation,
        })),
        notes: sheet.notes,
      });
      const next = sheetOf(result);
      setSaved(next);
      setSheet(next);
      await mutate((k) => typeof k === "string" && k.startsWith(`/api/support/tickets/${ticket.id}`), undefined, {
        revalidate: true,
      });
      toast.success(`Parts & service saved on ${ticket.ticket_no}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save parts and services");
    } finally {
      setSaving(false);
    }
  };

  const readOnly = !canEdit;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          {/* PARTS */}
          <Card
            title="Parts Used"
            icon="solar:box-linear"
            bodyClassName="p-0"
            action={
              canEdit && (
                <button type="button" onClick={() => setAdding((a) => !a)} className={`${outlineButtonClass} h-9 py-1.5`}>
                  <Icon icon="tabler:plus" className="text-base" />
                  Add Part
                </button>
              )
            }
          >
            {adding && (
              <div className="border-b border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                <SystemPicker<SupportTicketProductOption>
                  id="ticket-part"
                  icon="solar:box-linear"
                  label=""
                  linked
                  placeholder="Search Inventory items by name or code"
                  emptyText="No item matches. Parts come from Inventory > Items."
                  searchUrl={(term) => `/api/support/tickets/products?search=${encodeURIComponent(term)}`}
                  renderOption={(p) => (
                    <span className="flex w-full items-center justify-between gap-3 text-sm">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {p.name}
                        <span className="ml-1.5 text-xs font-medium text-slate-500">{p.code}</span>
                      </span>
                      <span className="text-xs text-slate-500">{money(p.cost)}</span>
                    </span>
                  )}
                  onPick={addPart}
                  onClear={() => setAdding(false)}
                />
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900">
                  <tr>
                    <th className={`${th} w-10`}>#</th>
                    <th className={th}>Part / SKU</th>
                    <th className={th}>Description</th>
                    <th className={`${th} w-20`}>Qty</th>
                    <th className={`${th} w-28`}>Unit Cost ({costs.currency})</th>
                    <th className={`${th} w-28 text-right`}>Total ({costs.currency})</th>
                    <th className={th}>Allocation</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sheet.parts.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                        No parts used yet.
                      </td>
                    </tr>
                  )}
                  {sheet.parts.map((p, i) => (
                    <tr key={p.key}>
                      <td className={td}>
                        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-xs font-semibold dark:border-slate-700">
                          {i + 1}
                        </span>
                      </td>
                      <td className={`${td} whitespace-nowrap font-semibold text-slate-800 dark:text-slate-100`}>{p.item_code}</td>
                      <td className={td}>
                        <input
                          value={p.description}
                          readOnly={readOnly}
                          maxLength={255}
                          onChange={(e) =>
                            edit((s) => ({ ...s, parts: s.parts.map((x) => (x.key === p.key ? { ...x, description: e.target.value } : x)) }))
                          }
                          className={cellInput}
                        />
                      </td>
                      <td className={td}>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={p.quantity}
                          readOnly={readOnly}
                          onChange={(e) =>
                            edit((s) => ({ ...s, parts: s.parts.map((x) => (x.key === p.key ? { ...x, quantity: e.target.value } : x)) }))
                          }
                          className={`${cellInput} text-center`}
                        />
                      </td>
                      <td className={td}>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={p.unit_cost}
                          readOnly={readOnly}
                          onChange={(e) =>
                            edit((s) => ({ ...s, parts: s.parts.map((x) => (x.key === p.key ? { ...x, unit_cost: e.target.value } : x)) }))
                          }
                          className={`${cellInput} text-right`}
                        />
                      </td>
                      <td className={`${td} text-right font-semibold tabular-nums`}>{money(num(p.quantity) * num(p.unit_cost))}</td>
                      <td className={td}>
                        <AllocationSelect
                          value={p.allocation}
                          disabled={readOnly}
                          onChange={(allocation) =>
                            edit((s) => ({ ...s, parts: s.parts.map((x) => (x.key === p.key ? { ...x, allocation } : x)) }))
                          }
                        />
                      </td>
                      <td className={td}>
                        <RemoveButton
                          label={`Remove ${p.item_code}`}
                          disabled={readOnly}
                          onClick={() => change(`Removed ${p.item_code}`, { ...sheet, parts: sheet.parts.filter((x) => x.key !== p.key) })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* SERVICES */}
          <Card
            title="Services / Labour"
            icon="solar:settings-minimalistic-linear"
            bodyClassName="p-0"
            action={
              canEdit && (
                <button type="button" onClick={addService} className={`${outlineButtonClass} h-9 py-1.5`}>
                  <Icon icon="tabler:plus" className="text-base" />
                  Add Service
                </button>
              )
            }
          >
            <datalist id="ticket-service-names">
              {SERVICE_SUGGESTIONS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900">
                  <tr>
                    <th className={`${th} w-10`}>#</th>
                    <th className={th}>Service</th>
                    <th className={th}>Description</th>
                    <th className={`${th} w-20`}>Hours</th>
                    <th className={`${th} w-28`}>Rate ({costs.currency})</th>
                    <th className={`${th} w-28 text-right`}>Total ({costs.currency})</th>
                    <th className={th}>Allocation</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sheet.services.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                        No services or labour yet.
                      </td>
                    </tr>
                  )}
                  {sheet.services.map((s, i) => (
                    <tr key={s.key}>
                      <td className={td}>
                        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-xs font-semibold dark:border-slate-700">
                          {i + 1}
                        </span>
                      </td>
                      <td className={td}>
                        <input
                          value={s.service_name}
                          readOnly={readOnly}
                          list="ticket-service-names"
                          maxLength={150}
                          placeholder="e.g. Diagnosis"
                          onChange={(e) =>
                            edit((x) => ({
                              ...x,
                              services: x.services.map((y) => (y.key === s.key ? { ...y, service_name: e.target.value } : y)),
                            }))
                          }
                          className={`${cellInput} font-semibold`}
                        />
                      </td>
                      <td className={td}>
                        <input
                          value={s.description}
                          readOnly={readOnly}
                          maxLength={255}
                          onChange={(e) =>
                            edit((x) => ({
                              ...x,
                              services: x.services.map((y) => (y.key === s.key ? { ...y, description: e.target.value } : y)),
                            }))
                          }
                          className={cellInput}
                        />
                      </td>
                      <td className={td}>
                        <input
                          type="number"
                          min={0.25}
                          step="0.25"
                          value={s.hours}
                          readOnly={readOnly}
                          onChange={(e) =>
                            edit((x) => ({
                              ...x,
                              services: x.services.map((y) => (y.key === s.key ? { ...y, hours: e.target.value } : y)),
                            }))
                          }
                          className={`${cellInput} text-center`}
                        />
                      </td>
                      <td className={td}>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={s.rate}
                          readOnly={readOnly}
                          onChange={(e) =>
                            edit((x) => ({
                              ...x,
                              services: x.services.map((y) => (y.key === s.key ? { ...y, rate: e.target.value } : y)),
                            }))
                          }
                          className={`${cellInput} text-right`}
                        />
                      </td>
                      <td className={`${td} text-right font-semibold tabular-nums`}>{money(num(s.hours) * num(s.rate))}</td>
                      <td className={td}>
                        <AllocationSelect
                          value={s.allocation}
                          disabled={readOnly}
                          onChange={(allocation) =>
                            edit((x) => ({ ...x, services: x.services.map((y) => (y.key === s.key ? { ...y, allocation } : y)) }))
                          }
                        />
                      </td>
                      <td className={td}>
                        <RemoveButton
                          label={`Remove ${s.service_name || "service"}`}
                          disabled={readOnly}
                          onClick={() =>
                            change(`Removed ${s.service_name || "a service"}`, {
                              ...sheet,
                              services: sheet.services.filter((y) => y.key !== s.key),
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Notes (Parts & Service)" icon="solar:notes-linear">
            <textarea
              value={sheet.notes}
              readOnly={readOnly}
              onChange={(e) => edit((s) => ({ ...s, notes: e.target.value }))}
              rows={3}
              maxLength={5000}
              placeholder="What was done, what was replaced, how it was tested…"
              className={`${inputClass} resize-y`}
            />
          </Card>
        </div>

        {/* SUMMARY */}
        <div className="space-y-4 xl:col-span-4">
          <Card title={`Cost Summary (${costs.currency})`} icon="solar:calculator-linear" bodyClassName="p-0">
            <dl className="space-y-2.5 px-5 py-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-600 dark:text-slate-400">Parts Total</dt>
                <dd className="font-medium tabular-nums">{money(totals.parts)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600 dark:text-slate-400">Services (Labour) Total</dt>
                <dd className="font-medium tabular-nums">{money(totals.labour)}</dd>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                <dt className="text-slate-600 dark:text-slate-400">Subtotal</dt>
                <dd className="font-medium tabular-nums">{money(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600 dark:text-slate-400">VAT ({costs.vat_rate}%)</dt>
                <dd className="font-medium tabular-nums">{money(totals.vat)}</dd>
              </div>
            </dl>
            <div className="flex items-center justify-between rounded-b-xl bg-emerald-50 px-5 py-4 dark:bg-emerald-950/30">
              <span className="text-lg font-bold text-slate-900 dark:text-slate-100">Total Cost</span>
              <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{money(totals.total)}</span>
            </div>
          </Card>

          <Card title="Cost Allocation" icon="solar:pie-chart-2-linear" bodyClassName="p-2">
            <p className="px-3 pb-1 pt-1 text-xs text-slate-500">Totals include VAT. Pick one to allocate every line to it.</p>
            <ul>
              {COST_ALLOCATIONS.map((a) => {
                const share = totals.total ? Math.round((totals.byAllocation[a] / totals.total) * 100) : 0;
                return (
                  <li key={a}>
                    <label
                      className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-sm ${
                        canEdit && lines ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60" : ""
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="ticket-allocation"
                          checked={mainAllocation === a}
                          disabled={!canEdit || !lines}
                          onChange={() => allocateAll(a)}
                          aria-label={`Allocate everything to ${a}`}
                          className="h-4 w-4 accent-emerald-700"
                        />
                        <span className="text-slate-800 dark:text-slate-200">
                          {a}
                          {share > 0 && <span className="ml-1.5 text-slate-500">({share}%)</span>}
                        </span>
                      </span>
                      <span className="font-medium tabular-nums">{money(totals.byAllocation[a])}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>

      <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <Link href={listHref} className={secondaryButtonClass}>
          <Icon icon="tabler:arrow-left" className="text-base" />
          Back
        </Link>
        {canEdit && (
          <div className="flex items-center gap-2">
            {dirty && <span className="text-xs font-semibold text-amber-600">Unsaved changes</span>}
            <UndoRedoButtons history={history} />
            <button type="button" onClick={save} disabled={!dirty || saving} className={primaryButtonClass}>
              <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={`text-base ${saving ? "animate-spin" : ""}`} />
              {saving ? "Saving…" : "Update Ticket"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PartsServiceTab({
  ticket,
  listHref,
  canEdit,
}: {
  ticket: SupportTicketDetail;
  listHref: string;
  canEdit: boolean;
}) {
  const { data, error } = useSWR<SupportTicketCosts, Error>(
    `/api/support/tickets/${ticket.id}/costs`,
    fetchData<SupportTicketCosts>,
    { revalidateOnFocus: false },
  );

  if (error && !data) return <TabError message={error.message} />;
  if (!data) return <TabSkeleton />;

  return <Editor ticket={ticket} costs={data} listHref={listHref} canEdit={canEdit} />;
}
