// app/components/support/tickets/TicketForm.tsx

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import useSWR from "swr";
import { toast } from "sonner";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { DatePicker } from "@/components/ui/date-picker";
import {
  NEW_TICKET_STATUSES,
  TICKET_CATEGORIES,
  TICKET_NEXT_ACTIONS,
  TICKET_DEPARTMENTS,
  TICKET_PRIORITIES,
  TICKET_SOURCES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type TicketPriority,
  type TicketSource,
  type TicketStatus,
  type TicketType,
} from "@/lib/support/ticket-options";
import type {
  CreatedSupportTicket,
  SupportTicketCustomerOption,
  SupportTicketDetail,
  SupportTicketOptions,
  SupportTicketOrderOption,
  SupportTicketProductOption,
} from "@/types/support/ticket";

import SystemPicker from "./SystemPicker";
import {
  cardClass,
  fetchData,
  inputClass,
  labelClass,
  postJson,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  sendJson,
} from "./ticketUi";

interface FormState {
  subject: string;
  customer_id: string;
  customer_name: string;
  email: string;
  phone: string;
  item_id: string;
  item_code: string;
  product_name: string;
  serial_no: string;
  sales_order_id: string;
  order_no: string;
  ticket_type: TicketType;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  assigned_to: string;
  department: string;
  source: TicketSource;
  description: string;
  next_action: string;
  due_date: string;
}

const EMPTY: FormState = {
  subject: "",
  customer_id: "",
  customer_name: "",
  email: "",
  phone: "",
  item_id: "",
  item_code: "",
  product_name: "",
  serial_no: "",
  sales_order_id: "",
  order_no: "",
  ticket_type: "General",
  category: "",
  priority: "Medium",
  status: "Open",
  assigned_to: "",
  department: "",
  source: "Phone",
  description: "",
  next_action: "",
  due_date: "",
};

const formatOrderDate = (date: string) => format(parseISO(date), "d MMM yyyy");

const isSource = (value: string): value is TicketSource => (TICKET_SOURCES as readonly string[]).includes(value);

/** The form filled in from a saved ticket. */
function fromTicket(t: SupportTicketDetail): FormState {
  return {
    subject: t.subject,
    customer_id: t.customer_id ?? "",
    customer_name: t.customer_name,
    email: t.email ?? "",
    phone: t.phone ?? "",
    item_id: t.item_id ?? "",
    item_code: t.item_code ?? "",
    product_name: t.product_name ?? "",
    serial_no: t.serial_no ?? "",
    sales_order_id: t.sales_order_id ?? "",
    order_no: t.order_no ?? "",
    ticket_type: t.ticket_type,
    category: t.category ?? "",
    priority: t.priority,
    status: t.status,
    assigned_to: t.assigned_to_id ?? "",
    department: t.department ?? "",
    source: isSource(t.source) ? t.source : "Manual",
    description: t.description,
    next_action: t.next_action ?? "",
    due_date: t.due_date ?? "",
  };
}

const TYPE_META: Record<TicketType, { icon: string; hint: string }> = {
  Warranty: { icon: "solar:shield-check-linear", hint: "Covered by warranty" },
  Service: { icon: "solar:settings-linear", hint: "Repair or service" },
  General: { icon: "solar:chat-round-dots-linear", hint: "Question or enquiry" },
};

const PRIORITY_ACTIVE: Record<TicketPriority, string> = {
  High: "border-rose-400 bg-rose-50 text-rose-700 ring-1 ring-rose-400 dark:bg-rose-950/40 dark:text-rose-300",
  Medium: "border-amber-400 bg-amber-50 text-amber-700 ring-1 ring-amber-400 dark:bg-amber-950/40 dark:text-amber-300",
  Low: "border-emerald-500 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300",
};


function Section({ title, icon, children }: { title: string; icon: string; children: ReactNode }) {
  return (
    <section className={`${cardClass} p-5`}>
      <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
        <Icon icon={icon} className="text-xl text-slate-600 dark:text-slate-400" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Field({ label, required, children, className = "" }: { label: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className={labelClass}>
        {label}
        {required && <span className="text-rose-600"> *</span>}
      </span>
      {children}
    </label>
  );
}

function Select({ value, onChange, children }: { value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <span className="relative block">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        {children}
      </select>
      <Icon icon="tabler:chevron-down" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
    </span>
  );
}

/** Pick a customer from the list (fills email and phone) or type a name that isn't in it. */
function CustomerPicker({
  form,
  onPick,
  onType,
}: {
  form: FormState;
  onPick: (customer: SupportTicketCustomerOption) => void;
  onType: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(form.customer_name.trim()), 250);
    return () => clearTimeout(timer);
  }, [form.customer_name]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const { data: customers, isLoading } = useSWR<SupportTicketCustomerOption[]>(
    open ? `/api/support/tickets/customers?search=${encodeURIComponent(form.customer_id ? "" : term)}` : null,
    fetchData<SupportTicketCustomerOption[]>,
    { keepPreviousData: true },
  );

  return (
    <div ref={boxRef} className="relative">
      <Icon icon="solar:user-linear" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500" />
      <input
        value={form.customer_name}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        placeholder="Search customers or type a name"
        className={`${inputClass} pl-9 pr-9`}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls="ticket-customer-list"
      />
      {form.customer_id && (
        <Icon
          icon="solar:verified-check-bold"
          className="absolute right-3 top-1/2 -translate-y-1/2 text-lg text-emerald-600"
          aria-label="Linked to a customer"
        />
      )}

      {open && (
        <ul
          id="ticket-customer-list"
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {!customers && isLoading && <li className="px-3 py-2 text-xs text-slate-500">Searching…</li>}
          {customers?.length === 0 && (
            <li className="px-3 py-2 text-xs text-slate-500">
              No customer matches. The name will be saved as typed.
            </li>
          )}
          {customers?.map((c) => (
            <li key={c.id} role="option" aria-selected={c.id === form.customer_id}>
              <button
                type="button"
                onClick={() => {
                  onPick(c);
                  setOpen(false);
                }}
                className="flex w-full flex-col px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
              >
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {c.name}
                  {c.code && <span className="ml-1.5 text-xs font-medium text-slate-500">{c.code}</span>}
                </span>
                {(c.email || c.phone) && (
                  <span className="text-xs text-slate-500">{[c.email, c.phone].filter(Boolean).join(" · ")}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Create a ticket, or edit one when `ticket` is given. */
export default function TicketForm({ slug, ticket }: { slug: string; ticket?: SupportTicketDetail }) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => (ticket ? fromTicket(ticket) : EMPTY));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: options } = useSWR<SupportTicketOptions>("/api/support/tickets/options", fetchData<SupportTicketOptions>);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const listHref = `/${slug}/support/tickets`;
  const viewHref = ticket ? `${listHref}/${ticket.id}` : listHref;
  const statuses: readonly TicketStatus[] = ticket ? TICKET_STATUSES : NEW_TICKET_STATUSES;

  /* An assignee who has since left still shows on an old ticket. */
  const users =
    ticket?.assigned_to_id && options && !options.users.some((u) => u.id === ticket.assigned_to_id)
      ? [...options.users, { id: ticket.assigned_to_id, name: ticket.assigned_to_name ?? "Former user", email: "" }]
      : options?.users;

  const save = async () => {
    if (!form.subject.trim()) return setError("Enter a subject");
    if (!form.customer_name.trim()) return setError("Enter the customer");

    setError(null);
    setSaving(true);
    try {
      if (ticket) {
        await sendJson<SupportTicketDetail>(`/api/support/tickets/${ticket.id}`, "PUT", form);
        toast.success(`Ticket ${ticket.ticket_no} saved`);
        router.push(viewHref);
        router.refresh();
        return;
      }

      const created = await postJson<CreatedSupportTicket>("/api/support/tickets", form);
      toast.success(`Ticket ${created.ticket_no} created`);
      router.push(`${listHref}?created=${encodeURIComponent(created.ticket_no)}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save the ticket";
      setError(message);
      toast.error(message);
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Breadcrumbs
        items={
          ticket
            ? [
                { label: "Support" },
                { label: "Tickets", href: listHref },
                { label: ticket.ticket_no, href: viewHref },
                { label: "Edit" },
              ]
            : [{ label: "Support" }, { label: "Tickets", href: listHref }, { label: "Create Ticket" }]
        }
      />

      {/* HEADER */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon={ticket ? "solar:pen-linear" : "solar:ticket-linear"} className="text-3xl" />
          </span>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {ticket && (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-base font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {ticket.ticket_no}
                </span>
              )}
              {ticket ? "Edit Ticket" : "Create Ticket"}
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {ticket
                ? "Change the ticket's details. Status changes are kept in the ticket's activity."
                : "Log a customer enquiry, warranty case or service request. The ticket number is given when you save."}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT */}
        <div className="space-y-4 xl:col-span-8">
          <Section title="Ticket Information" icon="solar:document-text-linear">
            <div className="space-y-4">
              <Field label="Subject" required>
                <input
                  value={form.subject}
                  onChange={(e) => set("subject", e.target.value)}
                  placeholder="e.g. Vester – Error Code 30"
                  maxLength={255}
                  className={inputClass}
                  autoFocus={!ticket}
                />
              </Field>

              <div>
                <span className={labelClass}>Ticket Type</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Ticket type">
                  {TICKET_TYPES.map((t) => {
                    const active = form.ticket_type === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => set("ticket_type", t)}
                        className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition ${
                          active
                            ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600 dark:bg-emerald-950/30"
                            : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
                        }`}
                      >
                        <Icon icon={TYPE_META[t].icon} className={`text-xl ${active ? "text-emerald-700" : "text-slate-500"}`} />
                        <span>
                          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{t}</span>
                          <span className="block text-[11px] text-slate-500">{TYPE_META[t].hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="Category">
                  <Select value={form.category} onChange={(v) => set("category", v)}>
                    <option value="">Choose a category</option>
                    {TICKET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>

                <div>
                  <span className={labelClass}>Priority</span>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Priority">
                    {TICKET_PRIORITIES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={form.priority === p}
                        onClick={() => set("priority", p)}
                        className={`h-10 rounded-lg border text-sm font-semibold transition ${
                          form.priority === p
                            ? PRIORITY_ACTIVE[p]
                            : "border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <Field label="Status">
                  <Select value={form.status} onChange={(v) => set("status", v as TicketStatus)}>
                    {statuses.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Assigned To">
                  <Select value={form.assigned_to} onChange={(v) => set("assigned_to", v)}>
                    <option value="">Not assigned</option>
                    {users?.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.id === options?.myUserId ? `${u.name} (me)` : u.name}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Department">
                  <Select value={form.department} onChange={(v) => set("department", v)}>
                    <option value="">Choose a department</option>
                    {TICKET_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Source">
                  <Select value={form.source} onChange={(v) => set("source", v as TicketSource)}>
                    {TICKET_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          </Section>

          <Section title="Description" icon="solar:notes-linear">
            <textarea
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="What is the customer reporting? Include error codes, when it started and anything already tried."
              rows={6}
              maxLength={5000}
              className={`${inputClass} h-auto resize-y py-2.5`}
            />
          </Section>
        </div>

        {/* RIGHT */}
        <div className="space-y-4 xl:col-span-4">
          <Section title="Customer" icon="solar:user-rounded-linear">
            <div className="space-y-4">
              <Field label="Customer" required>
                <CustomerPicker
                  form={form}
                  onType={(name) => setForm((f) => ({ ...f, customer_name: name, customer_id: "" }))}
                  onPick={(c) =>
                    setForm((f) => ({
                      ...f,
                      customer_id: c.id,
                      customer_name: c.name,
                      email: c.email ?? f.email,
                      phone: c.phone ?? f.phone,
                      /* An order belongs to one customer: choosing another customer clears it. */
                      ...(c.id !== f.customer_id ? { sales_order_id: "", order_no: "" } : {}),
                    }))
                  }
                />
              </Field>
              <Field label="Email">
                <span className="relative block">
                  <Icon icon="solar:letter-linear" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500" />
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                    placeholder="name@email.com"
                    className={`${inputClass} pl-9`}
                  />
                </span>
              </Field>
              <Field label="Phone">
                <span className="relative block">
                  <Icon icon="solar:phone-linear" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-500" />
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => set("phone", e.target.value)}
                    placeholder="+44 7700 900123"
                    maxLength={50}
                    className={`${inputClass} pl-9`}
                  />
                </span>
              </Field>
            </div>
          </Section>

          <Section title="Product & Order" icon="solar:box-linear">
            <div className="space-y-4">
              <Field label="Product / Model">
                <SystemPicker<SupportTicketProductOption>
                  id="ticket-product"
                  icon="solar:box-linear"
                  label={form.item_code ? `${form.item_code} · ${form.product_name}` : form.product_name}
                  linked={Boolean(form.item_id)}
                  placeholder="Search products by name or code"
                  emptyText="No product matches. Products come from Inventory > Items."
                  searchUrl={(term) => `/api/support/tickets/products?search=${encodeURIComponent(term)}`}
                  renderOption={(p) => (
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {p.name}
                      <span className="ml-1.5 text-xs font-medium text-slate-500">{p.code}</span>
                    </span>
                  )}
                  onPick={(p) => setForm((f) => ({ ...f, item_id: p.id, item_code: p.code, product_name: p.name }))}
                  onClear={() => setForm((f) => ({ ...f, item_id: "", item_code: "", product_name: "" }))}
                />
              </Field>
              <Field label="Order No.">
                <SystemPicker<SupportTicketOrderOption>
                  id="ticket-order"
                  icon="solar:cart-large-minimalistic-linear"
                  label={form.order_no}
                  linked={Boolean(form.sales_order_id)}
                  placeholder={form.customer_id ? "Search this customer's sales orders" : "Search sales orders"}
                  emptyText={
                    form.customer_id ? "This customer has no matching sales order." : "No sales order matches."
                  }
                  searchUrl={(term) =>
                    `/api/support/tickets/orders?search=${encodeURIComponent(term)}&customer_id=${form.customer_id}`
                  }
                  renderOption={(o) => (
                    <>
                      <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {o.order_no}
                        <span className="ml-1.5 text-xs font-medium capitalize text-slate-500">{o.status}</span>
                      </span>
                      <span className="text-xs text-slate-500">
                        {[o.customer_name, formatOrderDate(o.order_date)].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  )}
                  onPick={(o) => setForm((f) => ({ ...f, sales_order_id: o.id, order_no: o.order_no }))}
                  onClear={() => setForm((f) => ({ ...f, sales_order_id: "", order_no: "" }))}
                />
              </Field>
              <Field label="Serial No.">
                <input
                  value={form.serial_no}
                  onChange={(e) => set("serial_no", e.target.value)}
                  placeholder="e.g. HB2190E"
                  maxLength={100}
                  className={inputClass}
                />
              </Field>
            </div>
          </Section>

          <Section title="Next Action" icon="solar:flag-linear">
            <div className="space-y-4">
              <Field label="Next Action">
                <input
                  value={form.next_action}
                  onChange={(e) => set("next_action", e.target.value)}
                  list="ticket-next-actions"
                  placeholder="Choose or type the next step"
                  maxLength={255}
                  className={inputClass}
                />
                <datalist id="ticket-next-actions">
                  {TICKET_NEXT_ACTIONS.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </Field>
              <div className="block">
                <span className={labelClass}>Due Date</span>
                <DatePicker
                  id="ticket-due-date"
                  value={form.due_date ? parseISO(form.due_date) : undefined}
                  onChange={(date) => set("due_date", date ? format(date, "yyyy-MM-dd") : "")}
                  minDate={ticket ? undefined : new Date(new Date().setHours(0, 0, 0, 0))}
                  placeholder="Pick a date"
                  className={inputClass}
                />
              </div>
            </div>
          </Section>
        </div>
      </div>

      {/* ACTIONS */}
      <div className={`${cardClass} flex flex-col-reverse gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
        <Link href={viewHref} className={secondaryButtonClass}>
          <Icon icon="tabler:arrow-left" className="text-base" />
          Back
        </Link>
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {error && (
            <p className="flex items-center gap-1.5 text-sm text-rose-600" role="alert">
              <Icon icon="tabler:alert-circle" className="text-base" />
              {error}
            </p>
          )}
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            <Icon icon={saving ? "svg-spinners:180-ring" : "tabler:check"} className="text-base" />
            {ticket ? (saving ? "Saving…" : "Save Changes") : saving ? "Creating…" : "Create Ticket"}
          </button>
        </div>
      </div>
    </form>
  );
}
