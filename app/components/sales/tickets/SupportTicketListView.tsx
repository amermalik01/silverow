// app/components/sales/tickets/SupportTicketListView.tsx

/* "use client";

import { useCallback, useMemo } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

import { DataTable } from "@/app/components/DataTable/DataTable";
import { supportTicketsColumnsConfig } from "@/lib/constants/table-configs/support-tickets";
import { supportTicketCellRenderer } from "./supportTicketCellRenderers";

import type { SupportTicketStage } from "@/lib/validations/support-ticket.schema";

import type { ColumnConfig, FetchParams, FetchResponse } from "@/types/table";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

type Props = {
  slug: string;
};

type SupportTicketListRow = {
  id: string;
  ticket_no: string;
  customer_no: string;
  customer_name: string;
  open_date: string;
  close_date: string | null;
  status: SupportTicketStage;
  apply_to_si: string | null;
  apply_to_item: string | null;
  ref_no: string | null;
  batch_frame_no: string | null;
  cust_order_no: string | null;
  city: string | null;
  docs_attached: number;
};

export default function SupportTicketListView({ slug }: Props) {
  const fetchTickets = useCallback(
    async (
      params: FetchParams,
    ): Promise<FetchResponse<SupportTicketListRow>> => {
      const response = await fetch("/api/sales/support-tickets/listing", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(params),
      });

      if (!response.ok) {
        const result: unknown = await response.json().catch(() => null);

        const message =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Failed to load support tickets.";

        throw new Error(message);
      }

      return (await response.json()) as FetchResponse<SupportTicketListRow>;
    },
    [],
  );

  const columnsConfigApi = useMemo(
    () => ({
      get: async (moduleKey: string): Promise<ColumnConfig[]> => {
        const response = await fetch(
          `/api/table-config?moduleKey=${encodeURIComponent(moduleKey)}`,
          {
            method: "GET",
            cache: "no-store",
          },
        );

        if (!response.ok) {
          throw new Error("Failed to load table configuration.");
        }

        const result: unknown = await response.json();

        if (Array.isArray(result)) {
          return result as ColumnConfig[];
        }

        if (
          typeof result === "object" &&
          result !== null &&
          "columns" in result &&
          Array.isArray(result.columns)
        ) {
          return result.columns as ColumnConfig[];
        }

        return supportTicketsColumnsConfig;
      },

      save: async (
        moduleKey: string,
        columns: ColumnConfig[],
      ): Promise<void> => {
        const response = await fetch("/api/table-config", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            moduleKey,
            columns,
          }),
        });

        if (!response.ok) {
          throw new Error("Failed to save table configuration.");
        }
      },

      reset: async (moduleKey: string): Promise<ColumnConfig[]> => {
        const response = await fetch("/api/table-config/reset", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            moduleKey,
          }),
        });

        if (!response.ok) {
          throw new Error("Failed to reset table configuration.");
        }

        const result: unknown = await response.json();

        if (Array.isArray(result)) {
          return result as ColumnConfig[];
        }

        if (
          typeof result === "object" &&
          result !== null &&
          "columns" in result &&
          Array.isArray(result.columns)
        ) {
          return result.columns as ColumnConfig[];
        }

        return supportTicketsColumnsConfig;
      },
    }),
    [],
  );

  const renderRowCell = useCallback(
    (row: SupportTicketListRow, columnKey: string) =>
      supportTicketCellRenderer({
        ticket: row,
        columnKey,
        slug,
      }),
    [slug],
  );

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          {
            label: `Support Tickets`,
          },
        ]}
      />

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 dark:bg-slate-800/80 border dark:border-slate-800 rounded-xl p-4 shadow-sm">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            Support Tickets
          </h2>
          <p className="text-xs text-slate-500">
            Manage support tickets records.
          </p>
        </div>

        <Button
          asChild
          size="sm"
          className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold shadow-sm gap-1.5"
        >
          <Link href={`/${slug}/sales/support-ticket/new`}>+ Create</Link>
        </Button>
      </div>

      <div className="rounded-xl border dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        <DataTable<SupportTicketListRow>
          moduleKey="support_tickets"
          fetchApi={fetchTickets}
          columnsConfigApi={columnsConfigApi}
          renderRowCell={renderRowCell}
          rowKey="id"
          enableRowSelection
        />
      </div>
    </div>
  );
} */
