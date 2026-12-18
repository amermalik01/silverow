// app/components/support/tickets/page/DetailsTab.tsx

"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";
import {
  TICKET_CATEGORIES,
  TICKET_DEPARTMENTS,
  TICKET_NEXT_ACTIONS,
  TICKET_SOURCES,
  TICKET_TYPES,
  TICKET_PRIORITIES,
  type TicketPageTab,
} from "@/lib/support/ticket-options";
import type { SupportTicketDetail, SupportTicketHistory, SupportTicketOptions } from "@/types/support/ticket";

import {
  fetchData,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  sendJson,
  cardClass,
} from "../ticketUi";
import type { QuickChange, QuickChangeTarget } from "../useTicketQuickChange";
import { Avatar, Card, Empty, ProductImage, Row, dateText, todayIso } from "./pageUi";
import { HistoryIcon } from "./HistoryTab";

/** The fields Details can change in place. */
interface Editable {
  category: string;
  ticket_type: SupportTicketDetail["ticket_type"];
  priority: SupportTicketDetail["priority"];
  assigned_to: string;
  department: string;
  source: string;
  description: string;
  next_action: string;
  due_date: string;
}

const editableOf = (t: SupportTicketDetail): Editable => ({
  category: t.category ?? "",
  ticket_type: t.ticket_type,
  priority: t.priority,
  assigned_to: t.assigned_to_id ?? "",
  department: t.department ?? "",
  source: t.source,
  description: t.description,
  next_action: t.next_action ?? "",
  due_date: t.due_date ?? "",
});

/** The full ticket as the save endpoint takes it, with these changes. */
export function ticketPayload(t: SupportTicketDetail, changes: Partial<Editable> = {}) {
  return {
    subject: t.subject,
    customer_id: t.customer_id ?? "",
    customer_name: t.customer_name,
    email: t.email ?? "",
    phone: t.phone ?? "",
    item_id: t.item_id ?? "",
    product_name: t.product_name ?? "",
    sales_order_id: t.sales_order_id ?? "",
    order_no: t.order_no ?? "",
    serial_no: t.serial_no ?? "",
    status: t.status,
    ...editableOf(t),
    ...changes,
  };
}

/** Warranty status from the warranty end date. */
export function warrantyState(until: string | null): { label: string; tone: "active" | "expired" | "unknown" } {
  if (!until) return { label: "Not set", tone: "unknown" };
  return until >= todayIso()
    ? { label: `Active (until ${dateText(until)})`, tone: "active" }
    : { label: `Expired (${dateText(until)})`, tone: "expired" };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[110px_1fr] items-center gap-3 py-1">
      <span className="text-sm text-slate-500 dark:text-slate-400">{label}</span>
      {children}
    </label>
  );
}

const compactSelect = `${selectClass} h-9 py-1.5 text-sm`;

export default function DetailsTab({
  ticket: t,
  slug,
  canEdit,
  onQuickChange,
  onOpenTab,
}: {
  ticket: SupportTicketDetail;
  slug: string;
  canEdit: boolean;
  onQuickChange: (ticket: QuickChangeTarget, to: QuickChange) => Promise<void>;
  onOpenTab: (tab: TicketPageTab, extra?: Record<string, string>) => void;
}) {
  const { mutate } = useSWRConfig();
  const [base, setBase] = useState(t.updated_at);
  const [form, setForm] = useState<Editable>(() => editableOf(t));
  const [saving, setSaving] = useState(false);

  /* A change made elsewhere (status button, another tab) refreshes the form when nothing is being edited. */
  const dirty = JSON.stringify(form) !== JSON.stringify(editableOf(t));
  if (t.updated_at !== base && !saving) {
    setBase(t.updated_at);
    if (!dirty) setForm(editableOf(t));
  }

  const { data: options } = useSWR<SupportTicketOptions>("/api/support/tickets/options", fetchData<SupportTicketOptions>);
  const { data: recent } = useSWR<SupportTicketHistory>(
    `/api/support/tickets/${t.id}/history?limit=3`,
    fetchData<SupportTicketHistory>,
  );

  const set = <K extends keyof Editable>(key: K, value: Editable[K]) => setForm((f) => ({ ...f, [key]: value }));

  const users =
    t.assigned_to_id && options && !options.users.some((u) => u.id === t.assigned_to_id)
      ? [...options.users, { id: t.assigned_to_id, name: t.assigned_to_name ?? "Former user", email: "" }]
      : (options?.users ?? []);

  const save = async () => {
    setSaving(true);
    try {
      await sendJson(`/api/support/tickets/${t.id}`, "PUT", ticketPayload(t, form));
      await mutate((key) => typeof key === "string" && key.startsWith(`/api/support/tickets`));
      toast.success(`Ticket ${t.ticket_no} updated`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the ticket");
    } finally {
      setSaving(false);
    }
  };

  const warranty = warrantyState(t.warranty_until);
  const purchaseDate = t.purchase_date ?? t.order_date;
  const overdue = form.due_date && !["Resolved", "Closed"].includes(t.status) && form.due_date < todayIso();
  const closed = t.status === "Closed";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card title="Ticket Information" icon="solar:document-text-linear" className="xl:col-span-7">
          <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
            <Field label="Category">
              <select
                value={form.category}
                onChange={(e) => set("category", e.target.value)}
                disabled={!canEdit}
                className={compactSelect}
              >
                <option value="">Not set</option>
                {TICKET_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Type">
              <select
                value={form.ticket_type}
                onChange={(e) => set("ticket_type", e.target.value as Editable["ticket_type"])}
                disabled={!canEdit}
                className={compactSelect}
              >
                {TICKET_TYPES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select
                value={form.priority}
                onChange={(e) => set("priority", e.target.value as Editable["priority"])}
                disabled={!canEdit}
                className={compactSelect}
              >
                {TICKET_PRIORITIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Assigned To">
              <span className="relative flex items-center">
                {form.assigned_to && (
                  <span className="pointer-events-none absolute left-2">
                    <Avatar
                      name={users.find((u) => u.id === form.assigned_to)?.name ?? "?"}
                      size="h-6 w-6 text-[10px]"
                    />
                  </span>
                )}
                <select
                  value={form.assigned_to}
                  onChange={(e) => set("assigned_to", e.target.value)}
                  disabled={!canEdit}
                  className={`${compactSelect} ${form.assigned_to ? "pl-10" : ""}`}
                >
                  <option value="">Unassigned</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </span>
            </Field>
            <Field label="Department">
              <select
                value={form.department}
                onChange={(e) => set("department", e.target.value)}
                disabled={!canEdit}
                className={compactSelect}
              >
                <option value="">Not set</option>
                {TICKET_DEPARTMENTS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Source">
              <select
                value={form.source}
                onChange={(e) => set("source", e.target.value)}
                disabled={!canEdit}
                className={compactSelect}
              >
                {TICKET_SOURCES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
        </Card>

        <Card title="Product & Order" icon="solar:box-linear" className="xl:col-span-5">
          <div className="flex gap-4">
            <dl className="min-w-0 flex-1">
              <Row label="Model">{t.product_name ?? <Empty />}</Row>
              <Row label="Serial No.">{t.serial_no ?? <Empty />}</Row>
              <Row label="Order No.">{t.order_no ?? <Empty />}</Row>
              <Row label="Purchase Date">{dateText(purchaseDate) ?? <Empty />}</Row>
              <Row label="Warranty Status">
                <button
                  type="button"
                  onClick={() => onOpenTab("warranty")}
                  className={`inline-flex items-center gap-1.5 text-left hover:underline ${
                    warranty.tone === "active"
                      ? "text-slate-800 dark:text-slate-100"
                      : warranty.tone === "expired"
                        ? "text-rose-600"
                        : "font-normal text-slate-400"
                  }`}
                >
                  {warranty.tone === "active" && <Icon icon="tabler:circle-check-filled" className="text-lg text-emerald-600" />}
                  {warranty.tone === "expired" && <Icon icon="tabler:alert-circle" className="text-lg" />}
                  {warranty.label}
                </button>
              </Row>
            </dl>
            <ProductImage
              src={t.item_image}
              alt={t.product_name ?? "Product"}
              className="hidden h-28 w-28 bg-slate-50 text-slate-400 sm:flex dark:bg-slate-800/60"
              iconClass="text-6xl"
            />
          </div>
        </Card>

        <Card title="Description" icon="solar:notes-linear" className="xl:col-span-7">
          <textarea
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            readOnly={!canEdit}
            rows={4}
            maxLength={5000}
            placeholder="No description."
            className={`${inputClass} min-h-24 resize-y leading-relaxed`}
          />
        </Card>

        <Card title="Next Action" icon="solar:flag-linear" className="xl:col-span-5">
          <div className="space-y-3">
            <input
              value={form.next_action}
              onChange={(e) => set("next_action", e.target.value)}
              readOnly={!canEdit}
              list="ticket-next-actions"
              maxLength={255}
              placeholder="What happens next?"
              className={`${inputClass} h-9 py-1.5`}
            />
            <datalist id="ticket-next-actions">
              {TICKET_NEXT_ACTIONS.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            <div className="grid grid-cols-[110px_1fr] items-center gap-3">
              <span className="flex items-center gap-1.5 text-sm text-slate-500">
                <Icon icon="solar:calendar-linear" className="text-base" />
                Due Date
              </span>
              <span>
                <DatePicker
                  id="ticket-details-due"
                  value={form.due_date ? parseISO(form.due_date) : undefined}
                  onChange={(date) => set("due_date", date ? format(date, "yyyy-MM-dd") : "")}
                  disabled={!canEdit}
                  placeholder="No due date"
                />
                {overdue && <span className="mt-1 block text-xs font-semibold text-rose-600">Overdue</span>}
              </span>
            </div>
          </div>
        </Card>

        <Card
          title="Recent Activity"
          icon="solar:history-linear"
          className="xl:col-span-12"
          action={
            <button
              type="button"
              onClick={() => onOpenTab("history")}
              className="text-sm font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
            >
              View All Activity
            </button>
          }
        >
          {!recent ? (
            <div className="h-20 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : recent.entries.length === 0 ? (
            <p className="text-sm text-slate-400">No activity yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {recent.entries.map((a, i) => (
                <li key={a.id} className="grid grid-cols-[16px_220px_1fr_auto] items-center gap-3 py-2.5 text-sm">
                  <span className={`h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-600"}`} />
                  <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                    <HistoryIcon kind={a.kind} className="text-base text-slate-400" />
                    {a.title}
                  </span>
                  <span className="truncate text-slate-600 dark:text-slate-400" title={a.detail ?? undefined}>
                    {a.detail}
                  </span>
                  <span className="whitespace-nowrap text-xs text-slate-500">
                    {a.user_name ?? "System"} · {format(parseISO(a.at), "d MMM, HH:mm")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ACTIONS */}
      <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3 p-4`}>
        {canEdit && !closed ? (
          <button type="button" onClick={() => void onQuickChange(t, { status: "Closed" })} className={secondaryButtonClass}>
            <Icon icon="tabler:lock" className="text-base" />
            Close Ticket
          </button>
        ) : (
          <Link href={`/${slug}/support/tickets`} className={secondaryButtonClass}>
            <Icon icon="tabler:arrow-left" className="text-base" />
            Back
          </Link>
        )}

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => onOpenTab("communication", { compose: "note" })} className={secondaryButtonClass}>
              <Icon icon="solar:notes-linear" className="text-base" />
              Add Note
            </button>
            <Link href={`/${slug}/support/tickets/${t.id}/edit`} className={secondaryButtonClass}>
              <Icon icon="solar:pen-linear" className="text-base" />
              Edit All Details
            </Link>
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
