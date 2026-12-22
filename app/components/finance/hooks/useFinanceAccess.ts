// app/components/finance/hooks/useFinanceAccess.ts
// What the signed-in user may do in a finance area (Setup › Roles › Finance).
// "Finance (main area)" permissions count for every area; company admins can do everything.
// The APIs check the same rules; this only hides buttons the user can't use.

"use client";

import { useMemo } from "react";

import { usePermissions } from "@/lib/hooks/usePermissions";
import type { PermissionCode } from "@/types/rbac";

export type FinanceArea =
  | "finance"
  | "chart_of_accounts"
  | "gl_journal"
  | "customer_journal"
  | "supplier_journal"
  | "item_journal"
  | "opening_balance";

export const JOURNAL_SOURCE_AREA: Record<string, FinanceArea> = {
  GENERAL: "gl_journal",
  CUSTOMER_JOURNAL: "customer_journal",
  SUPPLIER_JOURNAL: "supplier_journal",
  ITEM_JOURNAL: "item_journal",
};

export function useFinanceAccess(area: FinanceArea) {
  const { ready, isAdmin, can } = usePermissions();

  return useMemo(() => {
    const has = (action: string) =>
      ready && (can(`${area}.${action}` as PermissionCode) || can(`finance.${action}` as PermissionCode));
    return {
      ready,
      isAdmin,
      canView: has("view"),
      canCreate: has("create"),
      canEdit: has("edit"),
      canDelete: has("delete"),
      canPost: area === "chart_of_accounts" ? false : has("post"),
    };
  }, [ready, isAdmin, can, area]);
}
