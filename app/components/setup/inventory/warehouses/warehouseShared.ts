// app/components/setup/inventory/warehouses/warehouseShared.ts
// Small helpers shared by the warehouse list, dashboard and record.

export const WAREHOUSE_TYPE_META: Record<
  string,
  { label: string; icon: string; badge: string; bar: string }
> = {
  DISTRIBUTION: {
    label: "Distribution",
    icon: "tabler:truck-delivery",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900",
    bar: "bg-emerald-600",
  },
  STORE: {
    label: "Store",
    icon: "tabler:building-store",
    badge: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900",
    bar: "bg-sky-500",
  },
  TRANSIT: {
    label: "Transit",
    icon: "tabler:arrows-transfer-up",
    badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900",
    bar: "bg-amber-500",
  },
  VIRTUAL: {
    label: "Virtual",
    icon: "tabler:cloud",
    badge: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-900",
    bar: "bg-violet-500",
  },
  COLD_STORAGE: {
    label: "Cold Storage",
    icon: "tabler:snowflake",
    badge: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-900",
    bar: "bg-cyan-500",
  },
};

export const formatWarehouseType = (type?: string) =>
  (type || "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (l) => l.toUpperCase()) || "—";

export const warehouseTypeMeta = (type?: string) =>
  WAREHOUSE_TYPE_META[(type || "").toUpperCase()] ?? {
    label: formatWarehouseType(type),
    icon: "tabler:building-warehouse",
    badge: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    bar: "bg-slate-500",
  };
