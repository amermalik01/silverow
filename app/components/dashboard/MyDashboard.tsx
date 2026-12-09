// app/components/dashboard/MyDashboard.tsx
// "My dashboard": each person picks and orders their own widgets. Only
// widgets their roles allow are offered. Saved per person.

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { usePermissions } from "@/lib/hooks/usePermissions";
import { cn } from "@/lib/utils";

import { CardTitle, StatTile, cardClass, makeMoney } from "./dashboardUi";

/* ------------------------------------------------------------------ */
/* Types                                                                */
/* ------------------------------------------------------------------ */

type PersonalData = {
  currencyCode: string;
  allow: Record<"sales" | "purchases" | "stock" | "tickets" | "returns" | "receivables" | "payables" | "transactions", boolean>;
  sales: { openOrders: number | null; thisMonth: number; change: number | null } | null;
  purchases: { openOrders: number | null } | null;
  stock: { lowStock: number | null } | null;
  tickets: { open: number | null } | null;
  returns: { pending: number | null } | null;
  receivables: { total: number; overdue: number } | null;
  payables: { total: number; overdue: number } | null;
  transactions:
    | { id: string; side: string; kind: string; documentNo: string | null; partyName: string; amount: number; date: string }[]
    | null;
};

type LayoutItem = { id: WidgetId; visible: boolean };
type LayoutData = { widgets: LayoutItem[] | null; notes: string };

type WidgetId =
  | "shortcuts"
  | "my_day"
  | "sales"
  | "purchases"
  | "stock"
  | "tickets"
  | "returns"
  | "balances"
  | "transactions"
  | "notes";

type WidgetDef = {
  id: WidgetId;
  title: string;
  description: string;
  icon: string;
  /** Columns on large screens (of 3). */
  span: 1 | 2 | 3;
  /** Shown when the person's roles allow it. */
  available: (d: PersonalData) => boolean;
};

const WIDGETS: WidgetDef[] = [
  { id: "my_day", title: "My day", description: "Check-in, leave and your profile", icon: "tabler:calendar-user", span: 1, available: () => true },
  { id: "shortcuts", title: "Shortcuts", description: "The screens you can open", icon: "tabler:layout-grid", span: 2, available: () => true },
  { id: "sales", title: "Sales orders", description: "Open orders and orders this month", icon: "tabler:shopping-cart", span: 1, available: (d) => d.allow.sales },
  { id: "purchases", title: "Purchase orders", description: "Open purchase orders", icon: "tabler:package", span: 1, available: (d) => d.allow.purchases },
  { id: "stock", title: "Low stock", description: "Items at or below reorder qty", icon: "tabler:box", span: 1, available: (d) => d.allow.stock },
  { id: "tickets", title: "Service tickets", description: "Tickets not closed yet", icon: "tabler:tool", span: 1, available: (d) => d.allow.tickets },
  { id: "returns", title: "Pending returns", description: "Credit notes not posted yet", icon: "tabler:refresh", span: 1, available: (d) => d.allow.returns },
  {
    id: "balances",
    title: "Receivables & payables",
    description: "What customers owe and what we owe",
    icon: "tabler:coins",
    span: 1,
    available: (d) => d.allow.receivables || d.allow.payables,
  },
  { id: "transactions", title: "Recent transactions", description: "Latest posted documents", icon: "tabler:file-text", span: 2, available: (d) => d.allow.transactions },
  { id: "notes", title: "My notes", description: "A private notepad", icon: "tabler:notes", span: 1, available: () => true },
];

const DEFAULT_ORDER: WidgetId[] = ["my_day", "shortcuts", "sales", "purchases", "stock", "tickets", "returns", "balances", "transactions", "notes"];

const SHORTCUTS: { label: string; icon: string; path: string }[] = [
  { label: "Prospects", icon: "tabler:target-arrow", path: "/sales/prospects" },
  { label: "Customers", icon: "tabler:users", path: "/sales/customer" },
  { label: "Sales Quotes", icon: "tabler:file-description", path: "/sales/quotes" },
  { label: "Sales Orders", icon: "tabler:shopping-cart", path: "/sales/orders" },
  { label: "Sales Invoices", icon: "tabler:file-invoice", path: "/sales/invoices" },
  { label: "Support Tickets", icon: "tabler:tool", path: "/sales/support-ticket" },
  { label: "Suppliers", icon: "tabler:truck-delivery", path: "/purchases/supplier" },
  { label: "Purchase Orders", icon: "tabler:package", path: "/purchases/purchase-orders" },
  { label: "Items", icon: "tabler:box", path: "/inventory/items" },
  { label: "Employees", icon: "tabler:id-badge-2", path: "/hr/employees" },
  { label: "Leaves", icon: "tabler:beach", path: "/hr/leaves" },
  { label: "Reports", icon: "tabler:report-analytics", path: "/reports" },
];

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || "Could not load");
  return json as T;
}

/** Saved layout + any widgets added since, in a stable order. */
function mergeLayout(saved: LayoutItem[] | null | undefined): LayoutItem[] {
  const known = new Set(DEFAULT_ORDER);
  const items = (saved ?? []).filter((w) => known.has(w.id));
  const seen = new Set(items.map((w) => w.id));
  return [...items, ...DEFAULT_ORDER.filter((id) => !seen.has(id)).map((id) => ({ id, visible: true }))];
}

/* ------------------------------------------------------------------ */
/* Widgets                                                              */
/* ------------------------------------------------------------------ */

function NotesWidget({ initial, onSave }: { initial: string; onSave: (notes: string) => Promise<void> }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = text !== initial;

  return (
    <div className="flex h-full flex-col gap-2">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={5000}
        rows={6}
        placeholder="Jot down reminders, numbers to call, things to follow up…"
        className="min-h-[140px] w-full flex-1 resize-none rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-amber-400 focus:ring-2 focus:ring-amber-300/30 dark:border-amber-900/50 dark:bg-amber-950/10 dark:text-slate-200"
      />
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-slate-400">Only you can see this.</span>
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(text);
            } finally {
              setSaving(false);
            }
          }}
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-800 px-3 text-xs font-semibold text-white transition hover:bg-emerald-900 disabled:opacity-40"
        >
          <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={cn("size-3.5", saving && "animate-spin")} />
          Save note
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                  */
/* ------------------------------------------------------------------ */

export default function MyDashboard({ slug }: { slug: string }) {
  const { canOpen } = usePermissions();
  const data = useSWR<PersonalData>("/api/dashboard/personal", fetcher);
  const layout = useSWR<LayoutData>("/api/me/dashboard", fetcher);

  const [draft, setDraft] = useState<LayoutItem[] | null>(null);
  const [saving, setSaving] = useState(false);

  const money = useMemo(() => makeMoney(data.data?.currencyCode || "GBP"), [data.data?.currencyCode]);
  const current = useMemo(() => mergeLayout(layout.data?.widgets), [layout.data?.widgets]);

  const editing = draft !== null;
  const items = draft ?? current;
  const d = data.data;
  const available = (id: WidgetId) => {
    const def = WIDGETS.find((w) => w.id === id);
    return Boolean(def && d && def.available(d));
  };

  const link = (path: string) => (canOpen(`/${slug}${path}`, slug) ? `/${slug}${path}` : undefined);

  const save = async (widgets: LayoutItem[], notes?: string) => {
    const res = await fetch("/api/me/dashboard", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets, ...(notes !== undefined ? { notes } : {}) }),
    });
    if (!res.ok) throw new Error("Could not save your dashboard");
    await layout.mutate();
  };

  const saveLayout = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await save(draft);
      toast.success("Your dashboard has been saved");
      setDraft(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save your dashboard");
    } finally {
      setSaving(false);
    }
  };

  const move = (index: number, dir: -1 | 1) =>
    setDraft((cur) => {
      if (!cur) return cur;
      const next = [...cur];
      const target = index + dir;
      if (target < 0 || target >= next.length) return cur;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const toggle = (id: WidgetId) =>
    setDraft((cur) => cur && cur.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));

  if (!d || !layout.data) {
    if (data.error || layout.error) {
      return (
        <div className={cn(cardClass, "px-6 py-14 text-center text-sm text-slate-600")}>
          {(data.error || layout.error)?.message}
        </div>
      );
    }
    return (
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/50" />
        ))}
      </div>
    );
  }

  const offered = items.filter((w) => available(w.id));
  const visible = offered.filter((w) => w.visible);

  const renderWidget = (id: WidgetId) => {
    switch (id) {
      case "my_day":
        return (
          <div className="grid gap-2">
            {[
              { label: "Check in / out", icon: "tabler:clock-check", hint: "Record your attendance" },
              { label: "Request leave", icon: "tabler:beach", hint: "See your balance and apply" },
              { label: "My profile", icon: "tabler:user-circle", hint: "Your details and password" },
            ].map((a) => (
              <Link
                key={a.label}
                href={`/${slug}/profile`}
                className="group flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 transition hover:border-emerald-300 hover:bg-emerald-50/40 dark:border-slate-700"
              >
                <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <Icon icon={a.icon} className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-800 dark:text-slate-100">{a.label}</span>
                  <span className="block text-[11px] text-slate-500">{a.hint}</span>
                </span>
                <Icon icon="tabler:chevron-right" className="size-4 text-slate-300 group-hover:text-emerald-600" />
              </Link>
            ))}
          </div>
        );
      case "shortcuts": {
        const open = SHORTCUTS.filter((s) => link(s.path));
        return open.length ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {open.map((s) => (
              <Link
                key={s.path}
                href={`/${slug}${s.path}`}
                className="group flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 px-2 py-3 text-center transition hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50/50 dark:border-slate-700"
              >
                <Icon icon={s.icon} className="size-6 text-emerald-700 dark:text-emerald-400" />
                <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-200">{s.label}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-slate-500">
            Your roles don&apos;t open any module yet. Ask your admin for access.
          </p>
        );
      }
      case "sales":
        return (
          <div className="grid gap-2.5">
            <StatTile icon="tabler:truck" label="Open orders" value={d.sales?.openOrders ?? null} href={link("/sales/orders")} />
            <StatTile icon="tabler:calendar-stats" label="Orders this month" value={d.sales?.thisMonth ?? 0} tone="sky" href={link("/sales/orders")} />
          </div>
        );
      case "purchases":
        return <StatTile icon="tabler:package" label="Open purchase orders" value={d.purchases?.openOrders ?? null} href={link("/purchases/purchase-orders")} />;
      case "stock":
        return (
          <StatTile
            icon="tabler:package"
            label="Low stock items"
            value={d.stock?.lowStock ?? null}
            tone="amber"
            hint="At or below reorder qty"
            href={link("/reports/stock_availability")}
          />
        );
      case "tickets":
        return <StatTile icon="tabler:tool" label="Open tickets" value={d.tickets?.open ?? null} href={link("/sales/support-ticket")} />;
      case "returns":
        return <StatTile icon="tabler:refresh" label="Pending returns" value={d.returns?.pending ?? null} tone="rose" href={link("/sales/returns")} />;
      case "balances":
        return (
          <div className="grid gap-2.5">
            {d.receivables && (
              <div className="rounded-xl bg-emerald-50 p-3.5 dark:bg-emerald-950/30">
                <p className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">Receivables</p>
                <p className="text-lg font-extrabold text-slate-900 dark:text-white">{money.whole(d.receivables.total)}</p>
                <p className="text-[10px] text-slate-500">
                  {d.receivables.overdue > 0 ? `${money.whole(d.receivables.overdue)} overdue` : "Nothing overdue"}
                </p>
              </div>
            )}
            {d.payables && (
              <div className="rounded-xl bg-rose-50 p-3.5 dark:bg-rose-950/30">
                <p className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">Payables</p>
                <p className="text-lg font-extrabold text-slate-900 dark:text-white">{money.whole(d.payables.total)}</p>
                <p className="text-[10px] text-slate-500">
                  {d.payables.overdue > 0 ? `${money.whole(d.payables.overdue)} overdue` : "Nothing overdue"}
                </p>
              </div>
            )}
          </div>
        );
      case "transactions":
        return d.transactions?.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {d.transactions.map((tx) => (
              <li key={`${tx.side}-${tx.id}`} className="flex items-center gap-3 py-2">
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-lg",
                    tx.side === "supplier" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-700",
                  )}
                >
                  <Icon icon={tx.kind === "payment" ? "tabler:building-bank" : "tabler:file-invoice"} className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-slate-900 dark:text-white">{tx.documentNo || "—"}</p>
                  <p className="truncate text-[11px] text-slate-500">{tx.partyName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[13px] font-bold text-slate-900 dark:text-white">{money.exact(tx.amount)}</p>
                  <p className="text-[11px] text-slate-500">
                    {new Date(tx.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">No posted transactions yet.</p>
        );
      case "notes":
        return (
          <NotesWidget
            key={layout.data?.notes ?? ""}
            initial={layout.data?.notes ?? ""}
            onSave={async (notes) => {
              try {
                await save(current, notes);
                toast.success("Note saved");
              } catch {
                toast.error("Could not save your note");
              }
            }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500">
          {editing ? "Tick the widgets you want and use the arrows to order them." : "Your own dashboard. Only you see this layout."}
        </p>
        {editing ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDraft(mergeLayout(null))}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Icon icon="tabler:restore" className="size-4" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveLayout()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-4 text-[13px] font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              <Icon icon={saving ? "tabler:loader-2" : "tabler:check"} className={cn("size-4", saving && "animate-spin")} />
              Save layout
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDraft(current)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-700 shadow-2xs transition hover:border-emerald-300 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Icon icon="tabler:adjustments-horizontal" className="size-4" />
            Customize
          </button>
        )}
      </div>

      {/* Customize panel */}
      {editing && (
        <section className={cn(cardClass, "p-4")}>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {offered.map((w, index) => {
              const def = WIDGETS.find((x) => x.id === w.id)!;
              const realIndex = items.findIndex((x) => x.id === w.id);
              return (
                <div
                  key={w.id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-3 py-2.5 transition",
                    w.visible
                      ? "border-emerald-400 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/20"
                      : "border-slate-200 bg-white opacity-70 dark:border-slate-700 dark:bg-slate-900",
                  )}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={w.visible}
                    aria-label={`Show ${def.title}`}
                    onClick={() => toggle(w.id)}
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border",
                      w.visible ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 bg-white",
                    )}
                  >
                    {w.visible && <Icon icon="tabler:check" className="size-3.5" />}
                  </button>
                  <Icon icon={def.icon} className="size-5 shrink-0 text-emerald-700" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-100">{def.title}</p>
                    <p className="truncate text-[11px] text-slate-500">{def.description}</p>
                  </div>
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      aria-label="Move up"
                      disabled={index === 0}
                      onClick={() => move(realIndex, -1)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                    >
                      <Icon icon="tabler:chevron-up" className="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move down"
                      disabled={index === offered.length - 1}
                      onClick={() => move(realIndex, 1)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                    >
                      <Icon icon="tabler:chevron-down" className="size-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Widgets */}
      {visible.length ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {visible.map((w) => {
            const def = WIDGETS.find((x) => x.id === w.id)!;
            return (
              <section
                key={w.id}
                className={cn(
                  cardClass,
                  "p-5",
                  def.span === 2 && "lg:col-span-2",
                  def.span === 3 && "lg:col-span-3",
                  editing && "ring-2 ring-emerald-500/20",
                )}
              >
                <CardTitle icon={def.icon} title={def.title} subtitle={def.description} />
                {renderWidget(w.id)}
              </section>
            );
          })}
        </div>
      ) : (
        <div className={cn(cardClass, "flex flex-col items-center gap-2 px-6 py-14 text-center")}>
          <Icon icon="tabler:layout-dashboard" className="size-9 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Your dashboard is empty</p>
          <p className="text-xs text-slate-500">Use Customize to add widgets.</p>
        </div>
      )}
    </div>
  );
}
