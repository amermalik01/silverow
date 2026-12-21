// app/components/inventory/stock-transfer/TransferStockList.tsx

"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";

import { Icon } from "@iconify/react";
import { DataTable } from "@/app/components/DataTable/DataTable";
import { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";

import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

import {
  getStockTransferCellRenderers,
  StockTransferRecord,
} from "./transferStockCellRenderers";

type StatusFilter = "unposted" | "posted" | "all";

const STATUS_TABS: { key: StatusFilter; label: string; icon: string; hint: string }[] = [
  { key: "unposted", label: "Open", icon: "tabler:file-pencil", hint: "Draft transfers waiting to be posted" },
  { key: "posted", label: "Posted", icon: "tabler:circle-check", hint: "Transfers that have moved the stock" },
  { key: "all", label: "All Transfers", icon: "tabler:list-details", hint: "Every stock transfer" },
];

type Props = {
  slug?: string;
  title: string;
  moduleKey: string;
  sourceType: "STOCK_TRANSFER";
  // sourceType: "stock_transfer";
  createPath: string;
};

export default function StockTransferList({
  slug = "",
  title,
  moduleKey,
  sourceType,
  createPath,
}: Props) {
  const [status, setStatus] = useState<StatusFilter>("unposted");

  /*
   * ------------------------------------------------------------
   * Cell renderers
   * ------------------------------------------------------------
   *
   * These handle:
   * - Transfer No. links
   * - Date formatting
   * - Warehouse display
   * - Freight formatting
   * - Status badges
   */
  const cellRenderers = useMemo(() => {
    return getStockTransferCellRenderers(slug, createPath);
  }, [slug, createPath]);

  const renderRowCell = useCallback(
    (row: StockTransferRecord, columnKey: string) => {
      const renderer = cellRenderers[columnKey as keyof typeof cellRenderers];

      return renderer ? renderer(row) : undefined;
    },
    [cellRenderers],
  );

  /*
   * ------------------------------------------------------------
   * Listing API
   * ------------------------------------------------------------
   *
   * DataTable supplies:
   * - page
   * - pageSize
   * - search
   * - sorting
   * - filters
   *
   * We add the Stock Transfer-specific lifecycle status.
   */
  const fetchTransfers = useCallback(
    async (
      params: FetchParams,
    ): Promise<FetchResponse<StockTransferRecord>> => {
      try {
        const res = await fetch("/api/inventory/transfer-stock/listing", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...params,
            source: sourceType,
            status: status === "all" ? undefined : status,
          }),
        });

        if (!res.ok) {
          throw new Error(
            `Stock transfer listing request failed with status ${res.status}`,
          );
        }

        return (await res.json()) as FetchResponse<StockTransferRecord>;
      } catch (error) {
        console.error("[STOCK_TRANSFER_LIST_ERROR]", error);

        /*
         * Keep DataTable contract intact even when
         * the API fails.
         */
        return {} as FetchResponse<StockTransferRecord>;
        // return {
        //   rows: [],
        //   pagination: {
        //     page: 1,
        //     pageSize: 20,
        //     total: 0,
        //     totalPages: 1,
        //   },
        // };
      }
    },
    [sourceType, status],
  );

  /*
   * ------------------------------------------------------------
   * Table configuration API
   * ------------------------------------------------------------
   */
  const columnsConfigApi = useMemo(
    () => ({
      get: async (key: string): Promise<ColumnConfig[]> => {
        const res = await fetch(
          `/api/table-config?moduleKey=${encodeURIComponent(key)}`,
        );

        if (!res.ok) {
          throw new Error("Failed to load stock transfer table configuration.");
        }

        return (await res.json()) as ColumnConfig[];
      },

      save: async (key: string, configs: ColumnConfig[]): Promise<void> => {
        const res = await fetch("/api/table-config", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            moduleKey: key,
            configs,
          }),
        });

        if (!res.ok) {
          throw new Error("Failed to save stock transfer table configuration.");
        }
      },

      reset: async (key: string): Promise<ColumnConfig[]> => {
        const resetRes = await fetch(
          `/api/table-config/reset?moduleKey=${encodeURIComponent(key)}`,
          {
            method: "POST",
          },
        );

        if (!resetRes.ok) {
          throw new Error(
            "Failed to reset stock transfer table configuration.",
          );
        }

        const res = await fetch(
          `/api/table-config?moduleKey=${encodeURIComponent(key)}`,
        );

        if (!res.ok) {
          throw new Error(
            "Failed to reload stock transfer table configuration.",
          );
        }

        return (await res.json()) as ColumnConfig[];
      },
    }),
    [],
  );

  /*
   * ------------------------------------------------------------
   * Post transfer
   * ------------------------------------------------------------
   *
   * The actual posting action is deliberately kept out of the
   * DataTable cell renderer. The renderer only represents data.
   *
   * If posting is required directly from the listing, it is
   * better to add a dedicated action column later so that the
   * DataTable architecture remains reusable.
   */
  const handleStatusChange = (newStatus: StatusFilter) => {
    setStatus(newStatus);
  };

  const basePath = createPath.replace("/create", "");
  const activeTab = STATUS_TABS.find((tab) => tab.key === status) ?? STATUS_TABS[0];

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: title, href: basePath }]} />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm sm:flex">
            <Icon icon="tabler:transfer" className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">{title}</h1>
            <p className="text-sm text-emerald-800/80 dark:text-emerald-300/80">Move stock between warehouses and locations.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={createPath}
            className="flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:plus" className="text-base" />
            New Transfer
          </Link>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        {/* Lifecycle status tabs */}
        <div className="flex flex-col gap-2 border-b border-slate-200/90 px-4 pt-2 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex gap-1">
            {STATUS_TABS.map((tab) => {
              const active = status === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleStatusChange(tab.key)}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
                    active
                      ? "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon icon={tab.icon} className={`h-4.5 w-4.5 ${active ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`} />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <p className="hidden pb-3 text-xs text-slate-500 dark:text-slate-400 sm:block">{activeTab.hint}</p>
        </div>

        {/* Data table (key resets paging and filters when the tab changes) */}
        <DataTable<StockTransferRecord>
          key={status}
          moduleKey={moduleKey}
          fetchApi={fetchTransfers}
          columnsConfigApi={columnsConfigApi}
          renderRowCell={renderRowCell}
          enableRowSelection={true}
          rowKey="id"
        />
      </div>
    </div>
  );
}

/* "use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Icon } from "@iconify/react";
import { format } from "date-fns";

export interface StockTransferListItem {
  id: string;
  transfer_no: string;
  transfer_date: string;
  warehouse_from_id: string;
  warehouse_to_id: string;
  in_transit_code: string;
  shipping_charge: number | string;
  is_posted: boolean;
}

type Props = {
  slug: string;
  title: string;
  apiBase: string;
  createPath: string;
};

type StatusFilter = "all" | "posted" | "unposted";

export default function StockTransferList({
  title,
  apiBase,
  createPath,
}: Props) {
  const [data, setData] = useState<StockTransferListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusFilter>("unposted");

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      // Query filters append matching status and server-side page indices
      const res = await fetch(
        `${apiBase}?status=${status}&page=${page}&limit=20`,
      );
      const result = await res.json();

      setData(result.rows || []);
      setTotalPages(result.pagination?.totalPages || 1);
    } catch (err) {
      console.error("[LOAD_STOCK_TRANSFER_LIST_ERROR]", err);
    } finally {
      setLoading(false);
    }
  }, [apiBase, status, page]);

  const handleStatusChange = (newStatus: StatusFilter) => {
    setStatus(newStatus);
    setPage(1);
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePost = async (id: string) => {
    if (
      !confirm(
        "Are you sure you want to lock and finalize this stock transfer? This will move physical quantities across warehouses.",
      )
    )
      return;

    try {
      const res = await fetch(`${apiBase}/${id}/post`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Posting runtime calculations aborted.");
      await loadData();
    } catch (err) {
      console.error(err);
      alert("Error posting transactional stock transfer document.");
    }
  };

  return (
    <div className="p-6 rounded border bg-white dark:bg-zinc-900 shadow-sm space-y-6">
   
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-xl p-4 shadow-sm">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {title}
          </h2>
          <p className="text-xs text-zinc-500">
            Monitor, track and verify multi-warehouse stock fulfillment
            movements and drafts.
          </p>
        </div>


        <Button
          asChild
          size="sm"
          className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold shadow-sm gap-1.5"
        >
          <Link href={createPath}>

            + Create
          </Link>
        </Button>
      </div>


      <div className="flex border-b border-zinc-200 dark:border-zinc-700 text-xs">
        {(["unposted", "posted", "all"] as StatusFilter[]).map((tab) => (
          <button
            key={tab}
            onClick={() => handleStatusChange(tab)}
            className={`px-4 py-2 font-medium border-b-2 -mb-[2px] transition capitalize ${
              status === tab
                ? "border-emerald-600 text-emerald-600 font-semibold"
                : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300"
            }`}
          >
            {tab === "unposted"
              ? "Drafts"
              : tab === "posted"
                ? "Posted"
                : "All Transfers"}
          </button>
        ))}
      </div>


      {loading ? (
        <div className="py-12 text-center text-xs text-zinc-500 font-medium">
          Loading general inventory distribution records...
        </div>
      ) : data.length === 0 ? (
        <div className="py-12 text-center text-xs text-zinc-400 border border-dashed rounded">
          No records located matching current filter scope.
        </div>
      ) : (
        <div className="overflow-x-auto rounded border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-left table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-medium">
                <th className="p-3 w-32">Transfer No</th>
                <th className="p-3 w-32">Date</th>
                <th className="p-3">Source Warehouse</th>
                <th className="p-3">Dest Warehouse</th>
                <th className="p-3 w-28">Transit Method</th>
                <th className="p-3 w-32 text-right">Freight Cost</th>
                <th className="p-3 w-28 text-center">Status</th>
                <th className="p-3 w-28 text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30 transition content-center"
                >
                  <td className="p-3 font-medium">
                    <Link
                      href={`${createPath.replace("/create", "")}/${row.id}`}
                      className="text-emerald-600 dark:text-emerald-400 hover:underline font-mono"
                    >
                      {row.transfer_no}
                    </Link>
                  </td>
                  <td className="p-3 text-zinc-600 dark:text-zinc-400">
                    {row.transfer_date
                      ? format(row.transfer_date, "dd/MM/yyyy")
                      : "—"}
                  </td>
                  <td className="p-3 text-zinc-700 dark:text-zinc-300 font-medium">
                    {row.warehouse_from_id}
                  </td>
                  <td className="p-3 text-zinc-700 dark:text-zinc-300 font-medium">
                    {row.warehouse_to_id}
                  </td>
                  <td className="p-3 text-zinc-500 font-mono text-xs">
                    {row.in_transit_code || "Direct"}
                  </td>
                  <td className="p-3 text-right font-mono text-zinc-600 dark:text-zinc-400">
                    $
                    {Number(row.shipping_charge || 0).toLocaleString(
                      undefined,
                      {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      },
                    )}
                  </td>
                  <td className="p-3 text-center">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        row.is_posted
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
                      }`}
                    >
                      {row.is_posted ? "Posted" : "Draft"}
                    </span>
                  </td>
                  <td className="p-3 text-center">
                    {!row.is_posted ? (
                      <Button
                        onClick={() => handlePost(row.id)}
                        className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline text-xs bg-emerald-50 dark:bg-emerald-900/20 px-2 py-1 rounded border border-emerald-200 dark:border-emerald-800/40"
                      >
                        Post Stock
                      </Button>
                    ) : (
                      <span className="text-xs text-zinc-400 italic">
                        Locked
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>


          <div className="flex justify-between items-center p-4 border-t border-zinc-200 dark:border-zinc-800 text-xs">
            <Button
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 border rounded disabled:opacity-40 text-xs font-medium bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
            >
              ← Previous
            </Button>
            <span className="text-xs text-zinc-500">
              Page {page} of {totalPages}
            </span>
            <Button
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 border rounded disabled:opacity-40 text-xs font-medium bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
            >
              Next →
            </Button>
          </div>
        </div>
      )}
    </div>
  );
} */
