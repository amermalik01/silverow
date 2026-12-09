// app/components/parties/dashboard/PartyDashboard.tsx

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import QuickActionsCard from "@/app/components/shared/QuickActionsCard";

export type PartyRoleFlag =
  | "is_crm_lead"
  | "is_srm_vendor"
  | "is_customer"
  | "is_supplier";

/* ------------------------------------------------------------------ */
/* Types (response of GET /api/parties/dashboard)                      */
/* ------------------------------------------------------------------ */

type Activity = {
  kind: "invoice" | "payment" | "credit" | "order" | "new_party" | "other";
  title: string;
  partyId: string | null;
  partyName: string;
  amount: number | null;
  at: string;
  documentId?: string | null;
};

type DashboardData = {
  period: { from: string; to: string };
  currencyCode: string;
  isPurchase: boolean;
  kpis: {
    total: number;
    totalChange: number | null;
    active: number;
    activeChange: number | null;
    newInPeriod: number;
    orders: number;
    ordersChange: number | null;
    sales: number;
    salesChange: number | null;
    creditNotes?: number;
    creditNotesChange?: number | null;
    creditNotesAmount?: number;
  };
  /** "day" for short periods such as This Month, otherwise "month". */
  granularity?: "day" | "month";
  monthly: { month: string; amount: number }[];
  segments: { basis: "sales" | "count"; rows: { name: string; value: number }[] };
  recentParties: {
    id: string;
    name: string;
    code: string | null;
    status: string;
    segment: string | null;
    createdAt: string | null;
  }[];
  recentActivity: Activity[];
};

/* ------------------------------------------------------------------ */
/* Period presets                                                      */
/* ------------------------------------------------------------------ */

export type PeriodKey =
  | "this_month"
  | "last_30"
  | "this_quarter"
  | "this_year"
  | "last_year";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function periodRange(key: PeriodKey): { from: string; to: string; label: string } {
  const now = new Date();
  const y = now.getFullYear();
  switch (key) {
    case "this_month": {
      const from = new Date(y, now.getMonth(), 1);
      const to = new Date(y, now.getMonth() + 1, 0);
      return { from: ymd(from), to: ymd(to), label: `This Month (${MONTHS[now.getMonth()]} ${y})` };
    }
    case "last_30": {
      const from = new Date(now);
      from.setDate(from.getDate() - 29);
      return { from: ymd(from), to: ymd(now), label: "Last 30 Days" };
    }
    case "this_quarter": {
      const q = Math.floor(now.getMonth() / 3);
      const from = new Date(y, q * 3, 1);
      const to = new Date(y, q * 3 + 3, 0);
      return {
        from: ymd(from),
        to: ymd(to),
        label: `This Quarter (${MONTHS[q * 3]} – ${MONTHS[q * 3 + 2]} ${y})`,
      };
    }
    case "last_year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `Last Year (${y - 1})` };
    case "this_year":
      return { from: `${y}-01-01`, to: `${y}-12-31`, label: `This Year (Jan – Dec ${y})` };
    default:
      {
      const from = new Date(y, now.getMonth(), 1);
      const to = new Date(y, now.getMonth() + 1, 0);
      return { from: ymd(from), to: ymd(to), label: `This Month (${MONTHS[now.getMonth()]} ${y})` };
    };
  }
}

const PERIOD_KEYS: PeriodKey[] = ["this_month", "last_30", "this_quarter", "this_year", "last_year"];

export function PeriodSelect({
  value,
  onChange,
}: {
  value: PeriodKey;
  onChange: (value: PeriodKey) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Icon icon="tabler:calendar" className="h-4.5 w-4.5 text-slate-600 dark:text-slate-300" />
        <span className="whitespace-nowrap">{periodRange(value).label}</span>
        <Icon icon="tabler:chevron-down" className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close period menu"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <ul className="absolute right-0 z-20 mt-1.5 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {PERIOD_KEYS.map((key) => (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-sm hover:bg-emerald-50 dark:hover:bg-emerald-950/30 ${
                    key === value
                      ? "font-semibold text-emerald-800 dark:text-emerald-300"
                      : "text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {periodRange(key).label}
                  {key === value && <Icon icon="tabler:check" className="h-4 w-4" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const cardClass =
  "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";

const SEGMENT_COLORS = ["#14532d", "#4ade80", "#bbf7d0", "#e7f8ec", "#166534", "#86efac"];

export function useMoney(currencyCode: string) {
  return useMemo(() => {
    const full = (value: number) => {
      try {
        return new Intl.NumberFormat("en-GB", {
          style: "currency",
          currency: currencyCode || "GBP",
          currencyDisplay: "narrowSymbol",
          maximumFractionDigits: 0,
        }).format(value || 0);
      } catch {
        return `${currencyCode} ${Math.round(value || 0).toLocaleString("en-GB")}`;
      }
    };
    const precise = (value: number) => {
      try {
        return new Intl.NumberFormat("en-GB", {
          style: "currency",
          currency: currencyCode || "GBP",
          currencyDisplay: "narrowSymbol",
          minimumFractionDigits: 2,
        }).format(value || 0);
      } catch {
        return `${currencyCode} ${(value || 0).toFixed(2)}`;
      }
    };
    const compact = (value: number) => {
      const symbol = full(0).replace(/[\d.,\s]/g, "") || "";
      const abs = Math.abs(value);
      if (abs >= 1_000_000) return `${symbol}${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
      if (abs >= 1_000) return `${symbol}${Math.round(value / 1_000)}K`;
      return `${symbol}${Math.round(value)}`;
    };
    return { full, precise, compact };
  }, [currencyCode]);
}

const shortDate = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const relativeDay = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

export function Change({ value, suffix }: { value: number | null; suffix?: string }) {
  if (value === null) {
    return <span className="text-xs font-medium text-slate-400">New this period</span>;
  }
  const up = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 text-sm font-semibold ${
        up ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
      }`}
    >
      <Icon icon={up ? "tabler:arrow-up" : "tabler:arrow-down"} className="h-4 w-4" />
      {up ? "+" : ""}
      {value}%{suffix ? <span className="font-medium">{suffix}</span> : null}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Charts (plain SVG)                                                  */
/* ------------------------------------------------------------------ */

export function Donut({
  rows,
  centerValue,
  centerLabel,
}: {
  rows: { name: string; value: number; color: string }[];
  centerValue: string;
  centerLabel: string;
}) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="relative h-52 w-52 shrink-0">
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
        <circle cx="100" cy="100" r={r} fill="none" stroke="#f1f5f9" strokeWidth="34" />
        {total > 0 &&
          rows.map((row) => {
            const len = (row.value / total) * c;
            const el = (
              <circle
                key={row.name}
                cx="100"
                cy="100"
                r={r}
                fill="none"
                stroke={row.color}
                strokeWidth="34"
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
              >
                <title>{`${row.name}: ${Math.round((row.value / total) * 100)}%`}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-lg font-bold text-slate-950 dark:text-white">{centerValue}</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">{centerLabel}</span>
      </div>
    </div>
  );
}

export function AreaChart({
  points,
  format,
}: {
  points: { label: string; value: number }[];
  format: (value: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const padL = 52;
  const padR = 16;
  const padT = 12;
  const padB = 28;

  const max = Math.max(0, ...points.map((p) => p.value));
  const min = Math.min(0, ...points.map((p) => p.value));
  /* Nice rounded top value */
  const niceMax = (() => {
    if (max <= 0) return 100;
    const pow = 10 ** Math.floor(Math.log10(max));
    const step = [1, 2, 2.5, 5, 10].find((s) => s * pow * 5 >= max) ?? 10;
    return step * pow * 5;
  })();
  const range = niceMax - min || 1;
  const ticks = [0, 1, 2, 3, 4, 5].map((i) => min + (range / 5) * i);

  const x = (i: number) =>
    padL + (points.length <= 1 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (points.length - 1));
  const y = (v: number) => padT + (1 - (v - min) / range) * (H - padT - padB);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.value)}`).join(" ");
  const area =
    points.length > 0
      ? `${line} L${x(points.length - 1)},${y(min)} L${x(0)},${y(min)} Z`
      : "";

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="partySalesFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#22c55e" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeDasharray="3 4" />
            <text x={padL - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
              {format(t)}
            </text>
          </g>
        ))}

        {area && <path d={area} fill="url(#partySalesFill)" />}
        {line && <path d={line} fill="none" stroke="#15803d" strokeWidth="2.5" strokeLinejoin="round" />}

        {points.map((p, i) => (
          <g key={p.label}>
            <circle
              cx={x(i)}
              cy={y(p.value)}
              r={hover === i ? 5.5 : points.length > 16 ? 2.5 : 4}
              fill="#15803d"
              stroke="white"
              strokeWidth="1.5"
            />
            {(points.length <= 12 ||
              i % Math.ceil(points.length / 11) === 0 ||
              i === points.length - 1) && (
              <text x={x(i)} y={H - 8} textAnchor="middle" className="fill-slate-600 text-[11px]">
                {p.label}
              </text>
            )}
            <rect
              x={x(i) - (W - padL - padR) / Math.max(points.length, 1) / 2}
              y={padT}
              width={(W - padL - padR) / Math.max(points.length, 1)}
              height={H - padT - padB}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            />
          </g>
        ))}
      </svg>

      {hover !== null && points[hover] && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg"
          style={{
            left: `${(x(hover) / W) * 100}%`,
            top: `${(y(points[hover].value) / H) * 100}%`,
          }}
        >
          {points[hover].label}: {format(points[hover].value)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

const ROLE_TEXT: Record<
  PartyRoleFlag,
  { one: string; many: string; sales: string; orders: string }
> = {
  is_customer: { one: "Customer", many: "Customers", sales: "Total Sales", orders: "Total Orders" },
  is_crm_lead: { one: "Lead", many: "Leads", sales: "Total Sales", orders: "Total Orders" },
  is_supplier: { one: "Supplier", many: "Suppliers", sales: "Total Purchases", orders: "Purchase Orders" },
  is_srm_vendor: { one: "SRM", many: "SRM", sales: "Total Purchases", orders: "Purchase Orders" },
};

const ACTIVITY_ICONS: Record<Activity["kind"], string> = {
  order: "tabler:shopping-cart",
  payment: "tabler:credit-card",
  credit: "tabler:file-invoice",
  invoice: "tabler:file-dollar",
  new_party: "tabler:user-plus",
  other: "tabler:activity",
};

type Props = {
  slug: string;
  basePath: string;
  roleFlag: PartyRoleFlag;
  period: PeriodKey;
  onViewAll: () => void;
};

export default function PartyDashboard({ slug, basePath, roleFlag, period, onViewAll }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");

  const text = ROLE_TEXT[roleFlag];
  const range = periodRange(period);
  const requestKey = `${roleFlag}|${range.from}|${range.to}`;
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ role: roleFlag, from: range.from, to: range.to });

    fetch(`/api/parties/dashboard?${params.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load dashboard.");
        setData(body as DashboardData);
        setError("");
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load dashboard.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(requestKey);
      });

    return () => controller.abort();
  }, [roleFlag, range.from, range.to, requestKey]);

  const money = useMoney(data?.currencyCode || "GBP");

  const purchase = roleFlag === "is_supplier" || roleFlag === "is_srm_vendor";
  const recordHref = (id: string) => `/${slug}/${basePath}/${id}/edit`;
  const orderHref = (id: string) =>
    purchase ? `/${slug}/purchases/purchase-orders/${id}` : `/${slug}/sales/orders/${id}`;

  const quickActions: { label: string; icon: string; href: string }[] = purchase
    ? [
        { label: "Create Purchase Order", icon: "tabler:plus", href: `/${slug}/purchases/purchase-orders/create` },
        { label: "Create Debit Note", icon: "tabler:file-text", href: `/${slug}/purchases/debit-notes/create` },
        { label: "Purchase Invoices", icon: "tabler:file-invoice", href: `/${slug}/purchases/purchase-invoices` },
        // { label: `Add New ${text.one}`, icon: "tabler:user-plus", href: `/${slug}/${basePath}/new` },
      ]
    : [
        { label: "Create Sales Order", icon: "tabler:plus", href: `/${slug}/sales/orders/new` },
        { label: "Create Sales Quote", icon: "tabler:file-text", href: `/${slug}/sales/quotes/create` },
        { label: "Create Sales Return", icon: "tabler:receipt-refund", href: `/${slug}/sales/returns/new` },
        // { label: `Add New ${text.one}`, icon: "tabler:user-plus", href: `/${slug}/${basePath}/new` },
      ];

  const kpis = data?.kpis;
  const kpiCards: {
    label: string;
    value: string;
    change: number | null;
    suffix?: string;
    icon: string;
    sub?: string;
    /** Where the card leads: a listing page, or the list view of this screen. */
    href?: string;
    onClick?: () => void;
    hint: string;
  }[] = [
    {
      label: `Active ${text.many}`,
      onClick: onViewAll,
      hint: `Open the ${text.many.toLowerCase()} list`,
      value: kpis ? kpis.active.toLocaleString("en-GB") : "—",
      change: kpis?.activeChange ?? null,
      icon: "tabler:heart-handshake",
    },
    {
      label: text.orders,
      value: kpis ? kpis.orders.toLocaleString("en-GB") : "—",
      change: kpis?.ordersChange ?? null,
      suffix: " vs. prev.",
      icon: "tabler:file-text",
      href: purchase ? `/${slug}/purchases/purchase-orders` : `/${slug}/sales/orders`,
      hint: purchase ? "Open purchase orders" : "Open sales orders",
    },
    {
      label: text.sales,
      value: kpis ? money.full(kpis.sales) : "—",
      change: kpis?.salesChange ?? null,
      suffix: " vs. prev.",
      icon: "tabler:coins",
      href: purchase ? `/${slug}/purchases/purchase-invoices` : `/${slug}/sales/invoices`,
      hint: purchase ? "Open posted purchase invoices" : "Open posted sales invoices",
    },
    {
      label: purchase ? "Total Debit Notes" : "Total Credit Notes",
      value: kpis ? (kpis.creditNotes ?? 0).toLocaleString("en-GB") : "—",
      change: kpis?.creditNotesChange ?? null,
      suffix: " vs. prev.",
      icon: "tabler:receipt-refund",
      sub: kpis ? money.full(kpis.creditNotesAmount ?? 0) : undefined,
      href: purchase ? `/${slug}/purchases/posted-debit-notes` : `/${slug}/sales/posted-credit-notes`,
      hint: purchase ? "Open posted debit notes" : "Open posted credit notes",
    },
  ];

  /* Segments: top 3 + Other */
  const segmentRows = useMemo(() => {
    const rows = data?.segments.rows ?? [];
    const top = rows.slice(0, 3);
    const otherValue = rows.slice(3).reduce((s, r) => s + r.value, 0);
    const list = otherValue > 0 ? [...top, { name: "Other", value: otherValue }] : top;
    return list.map((r, i) => ({ ...r, color: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }));
  }, [data]);
  const segmentTotal = segmentRows.reduce((s, r) => s + r.value, 0);
  const segmentBySales = data?.segments.basis === "sales";

  const dailyTrend = data?.granularity === "day";
  const chartPoints = (data?.monthly ?? []).map((m) => {
    const [yy, mm, dd] = m.month.split("-").map(Number);
    if (dailyTrend) {
      return { label: `${dd || 1} ${MONTHS[(mm || 1) - 1]}`, value: m.amount };
    }
    const multiYear = new Set((data?.monthly ?? []).map((x) => x.month.slice(0, 4))).size > 1;
    return {
      label: `${MONTHS[(mm || 1) - 1]}${multiYear ? ` ${String(yy).slice(2)}` : ""}`,
      value: m.amount,
    };
  });

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
          <Icon icon="tabler:alert-circle" className="h-5 w-5" />
          {error}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const body = (
            <>
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-emerald-50 transition-colors group-hover:bg-emerald-100 dark:bg-emerald-950/40">
                <Icon icon={card.icon} className="h-8 w-8 text-emerald-800 dark:text-emerald-400" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{card.label}</p>
                <p
                  className={`truncate text-2xl font-bold text-slate-950 dark:text-white ${
                    loading ? "animate-pulse opacity-60" : ""
                  }`}
                >
                  {card.value}
                  {card.sub && (
                    <span className="ml-2 align-middle text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {card.sub}
                    </span>
                  )}
                </p>
                {kpis && <Change value={card.change} suffix={card.suffix} />}
              </div>
              <Icon
                icon="tabler:arrow-up-right"
                className="absolute right-3 top-3 h-4.5 w-4.5 text-emerald-700 opacity-0 transition-opacity group-hover:opacity-100"
              />
            </>
          );
          const cls = `${cardClass} group relative flex w-full items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:hover:border-emerald-800`;

          return card.href ? (
            <Link key={card.label} href={card.href} title={card.hint} className={cls}>
              {body}
            </Link>
          ) : (
            <button key={card.label} type="button" onClick={card.onClick} title={card.hint} className={cls}>
              {body}
            </button>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} p-5 xl:col-span-5`}>
          <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:chart-bar" className="h-6 w-6 text-emerald-700" />
            {segmentBySales ? `${purchase ? "Purchases" : "Sales"} by Segment` : `${text.many} by Segment`}
          </h3>

          {segmentRows.length === 0 ? (
            <div className="flex h-52 flex-col items-center justify-center text-center text-sm text-slate-400">
              <Icon icon="tabler:chart-donut-off" className="mb-2 h-9 w-9 text-slate-300" />
              {loading ? "Loading..." : "No segment data for this period."}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <Donut
                rows={segmentRows}
                centerValue={
                  segmentBySales ? money.full(segmentTotal) : segmentTotal.toLocaleString("en-GB")
                }
                centerLabel={segmentBySales ? text.sales : `Total ${text.many}`}
              />
              <ul className="w-full flex-1 space-y-3">
                {segmentRows.map((row) => (
                  <li key={row.name} className="flex items-center gap-3 text-sm">
                    <span
                      className="h-4 w-4 shrink-0 rounded-md border border-slate-200/60"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="flex-1 truncate font-medium text-slate-800 dark:text-slate-200">
                      {row.name}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-950 dark:text-white">
                      {segmentTotal > 0 ? Math.round((row.value / segmentTotal) * 100) : 0}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className={`${cardClass} p-5 xl:col-span-7`}>
          <h3 className="mb-2 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:trending-up" className="h-6 w-6 text-emerald-700" />
            {dailyTrend ? "Daily" : "Monthly"} {purchase ? "Purchases" : "Sales"}
          </h3>
          {chartPoints.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-sm text-slate-400">
              {loading ? "Loading..." : "No data for this period."}
            </div>
          ) : (
            <AreaChart points={chartPoints} format={money.compact} />
          )}
        </section>
      </div>

      {/* Recent parties / activity / quick actions */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${cardClass} p-5 xl:col-span-5`}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
              <Icon icon="tabler:users" className="h-6 w-6 text-emerald-700" />
              Recent {text.many}
            </h3>
            <button
              type="button"
              onClick={onViewAll}
              className="text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              View All
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700 dark:bg-slate-900/60 dark:text-slate-400">
                  <th className="rounded-l-lg px-3 py-2">{text.one}</th>
                  <th className="px-3 py-2">Segment</th>
                  <th className="px-3 py-2">Joined</th>
                  <th className="rounded-r-lg px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.recentParties ?? []).map((p) => {
                  const active = (p.status || "active").toLowerCase() === "active";
                  return (
                    <tr key={p.id}>
                      <td className="max-w-[180px] px-3 py-2.5">
                        <Link
                          href={recordHref(p.id)}
                          className="block truncate font-medium text-emerald-800 hover:underline dark:text-emerald-400"
                          title={p.name}
                        >
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{p.segment || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-700 dark:text-slate-300">
                        {shortDate(p.createdAt)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-xs font-semibold capitalize ${
                            active
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {p.status || "active"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {!loading && (data?.recentParties ?? []).length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-400">
                      No {text.many.toLowerCase()} yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${cardClass} p-5 xl:col-span-4`}>
          <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
            <Icon icon="tabler:clock" className="h-6 w-6 text-emerald-700" />
            Recent Activity
          </h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.recentActivity ?? []).map((a, i) => {
              const href =
                a.kind === "order" && a.documentId
                  ? orderHref(a.documentId)
                  : a.partyId
                    ? recordHref(a.partyId)
                    : null;
              const body = (
                <div className="flex items-start gap-3 py-2.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                    <Icon icon={ACTIVITY_ICONS[a.kind]} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">{a.title}</p>
                    <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                      {a.partyName}
                      {a.amount != null && a.kind !== "new_party" ? ` – ${money.precise(a.amount)}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500">{relativeDay(a.at)}</span>
                </div>
              );
              return (
                <li key={`${a.kind}-${a.at}-${i}`}>
                  {href ? (
                    <Link href={href} className="block rounded-lg hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
            {!loading && (data?.recentActivity ?? []).length === 0 && (
              <li className="py-8 text-center text-sm text-slate-400">No recent activity.</li>
            )}
          </ul>
        </section>

        <QuickActionsCard actions={quickActions} className="xl:col-span-3" />
      </div>
    </div>
  );
}
