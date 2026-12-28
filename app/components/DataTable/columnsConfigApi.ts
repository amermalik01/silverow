// app/components/DataTable/columnsConfigApi.ts
// The saved columns of a DataTable (/api/table-config), with the page's choices for its drop-down filters.

import type { ColumnConfig, DataTableColumnConfigApi, SelectOption } from "@/types/table";

export function createColumnsConfigApi(options: Record<string, SelectOption[]> = {}): DataTableColumnConfigApi {
  const load = async (moduleKey: string): Promise<ColumnConfig[]> => {
    const res = await fetch(`/api/table-config?moduleKey=${encodeURIComponent(moduleKey)}`, { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load the table columns");
    const columns = (await res.json()) as ColumnConfig[];
    return columns.map((c) => (options[c.columnKey] ? { ...c, options: options[c.columnKey] } : c));
  };

  return {
    get: load,
    save: async (moduleKey, configs) => {
      const res = await fetch("/api/table-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ moduleKey, configs }),
      });
      if (!res.ok) throw new Error("Could not save the table columns");
    },
    reset: async (moduleKey) => {
      const res = await fetch(`/api/table-config/reset?moduleKey=${encodeURIComponent(moduleKey)}`, { method: "POST" });
      if (!res.ok) throw new Error("Could not reset the table columns");
      return load(moduleKey);
    },
  };
}
