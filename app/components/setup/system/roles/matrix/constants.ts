// app/components/setup/system/roles/matrix/constants.ts

import type { PermissionAction } from "@/types/rbac";

export const ACTION_META: Record<
  PermissionAction,
  { label: string; hint: string; icon: string }
> = {
  view: { label: "View", hint: "Open and see it", icon: "solar:eye-linear" },
  create: {
    label: "Add",
    hint: "Create new records",
    icon: "solar:add-circle-linear",
  },
  edit: {
    label: "Edit",
    hint: "Change existing records",
    icon: "solar:pen-linear",
  },
  delete: {
    label: "Delete",
    hint: "Remove records",
    icon: "solar:trash-bin-minimalistic-linear",
  },
  approve: {
    label: "Approve",
    hint: "Approve or reject requests",
    icon: "solar:verified-check-linear",
  },
  convert: {
    label: "Convert",
    hint: "Turn one document into another, e.g. a quote into an order",
    icon: "solar:refresh-square-linear",
  },
  dispatch: {
    label: "Dispatch",
    hint: "Send goods out",
    icon: "solar:delivery-linear",
  },
  receive: {
    label: "Receive",
    hint: "Take goods in",
    icon: "solar:inbox-in-linear",
  },
  post: {
    label: "Post",
    hint: "Finalise into the accounts (cannot be undone)",
    icon: "solar:document-add-linear",
  },
  export: {
    label: "Export",
    hint: "Download, print or export",
    icon: "solar:download-minimalistic-linear",
  },
};

export const MODULE_ICONS: Record<string, string> = {
  finance: "solar:wallet-money-linear",
  sales: "solar:cart-large-2-linear",
  purchase: "solar:bag-4-linear",
  inventory: "solar:box-linear",
  hr: "solar:users-group-rounded-linear",
  reports: "solar:chart-2-linear",
  company_dashboard: "solar:widget-5-linear",
};

export const REPORTS_MODULE = "reports";

export const REPORT_ACTIONS: PermissionAction[] = ["view", "export"];
