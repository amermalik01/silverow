// lib/rbac/route-access.ts

import type { PermissionCode } from "@/types/rbac";

export type RouteRequirement = PermissionCode | "admin" | "any-report";

export interface ClientAccess {
  isAdmin: boolean;
  permissions: Set<string>;
}

// Open to everyone signed in. My Profile and the Employee Portal are self-service: only the person's own records.
const OPEN_PATHS = new Set([
  "/",
  "/dashboard",
  "/profile",
  "/portal/approvals",
  "/portal/notifications",
  "/portal/attendance",
  "/portal/leave",
  "/portal/benefits",
  "/portal/documents",
  "/portal/expenses",
]);

/** Pages under an open path that are open too, e.g. a new claim. */
const OPEN_PREFIXES = ["/portal/expenses/"];

const ROUTE_RULES: Record<string, RouteRequirement> = {
  "/finance/chart-of-accounts": "chart_of_accounts.view",
  "/finance/general-journal": "gl_journal.view",
  "/finance/customer-journal": "customer_journal.view",
  "/finance/supplier-journal": "supplier_journal.view",
  "/finance/item-journal": "item_journal.view",
  "/finance/bank-feed": "bank_feed.view",
  "/finance": "finance.view",

  "/sales/prospects": "prospect.view",
  "/sales/customer": "customer.view",
  "/sales/crm": "crm_lead.view",
  "/sales/quotes": "sales_quotation.view",
  "/sales/orders": "sales_order.view",
  "/sales/invoices": "sales_invoice.view",
  "/sales/returns": "sales_return.view",
  "/sales/posted-credit-notes": "posted_sales_return.view",
  "/sales": "sales.view",

  "/purchases/srm": "srm.view",
  "/purchases/supplier": "supplier.view",
  "/purchases/purchase-orders": "purchase_order.view",
  "/purchases/purchase-invoices": "purchase_invoice.view",
  "/purchases/debit-notes": "purchase_return.view",
  "/purchases/posted-debit-notes": "posted_purchase_return.view",
  "/purchases": "purchase.view",

  "/inventory/items": "product.view",
  "/inventory/transfer-stock": "transfer_stock.view",
  "/inventory": "inventory.view",

  "/fixed-assets": "fixed_asset.view",

  "/support/tickets": "support_ticket.view",
  "/support": "support.view",

  "/reports/fa_depreciation": "rpt_fixed_assets.view",
  "/reports/fa_movement": "rpt_fixed_assets.view",
  "/reports/fa_disposal": "rpt_fixed_assets.view",
  "/reports/fa_transfer": "rpt_fixed_assets.view",
  "/reports/fa_summary": "rpt_fixed_assets.view",
  "/reports/fa_revaluation": "rpt_fixed_assets.view",
  "/reports/sales_rebate": "rpt_customer_rebate.view",
  "/reports/pur_supp_rebate": "rpt_supplier_rebate.view",
  "/reports": "any-report",

  "/hr/dashboard": "hr_dashboard.view",
  "/hr/employees": "employees.view",
  "/hr/leaves": "hr_leave.view",
  "/hr/attendance": "hr_attendance.view",
  "/hr/payroll": "hr_payroll.view",
  "/hr/departments": "hr_department.view",
  "/hr/designations": "hr_designation.view",
  "/hr": "hr.view",

  "/setup/hr": "hr_roles.view",
  // Setup › Finance: the opening balance tabs; the other finance setup pages stay admin-only.
  "/setup/finance/posting-date-range": "admin",
  "/setup/finance/posting-groups": "admin",
  "/setup/finance/posting-setup": "admin",
  "/setup/finance/vat-business-posting-groups": "admin",
  "/setup/finance/vat-posting-setup": "admin",
  "/setup/finance/vat-product-posting-groups": "admin",
  "/setup/finance/vat-rates": "admin",
  "/setup/finance": "opening_balance.view",
  "/setup/data-migration": "data_migration.view",
  "/setup": "admin",
};

const FINANCE_AREAS = new Set([
  "chart_of_accounts",
  "gl_journal",
  "customer_journal",
  "supplier_journal",
  "item_journal",
  "opening_balance",
  "bank_feed",
]);

const RULE_PREFIXES = Object.keys(ROUTE_RULES).sort(
  (a, b) => b.length - a.length,
);

export function stripSlug(pathname: string, slug: string): string {
  const prefix = `/${slug}`;

  if (pathname === prefix) return "/";

  return pathname.startsWith(`${prefix}/`)
    ? pathname.slice(prefix.length)
    : pathname;
}

export function requirementForPath(path: string): RouteRequirement | null {
  const match = RULE_PREFIXES.find(
    (p) => path === p || path.startsWith(`${p}/`),
  );

  if (!match) return OPEN_PATHS.has(path) ? null : "admin";

  const rule = ROUTE_RULES[match];

  if (!rule.endsWith(".view")) return rule;

  const moduleName = rule.slice(0, -".view".length);

  if (path.endsWith("/new")) return `${moduleName}.create`;
  if (path.endsWith("/edit")) return `${moduleName}.edit`;
  // Finance pages open new records at /create.
  if (path.startsWith("/finance/") && path.endsWith("/create")) return `${moduleName}.create`;

  return rule;
}

export function meetsRequirement(
  requirement: RouteRequirement | null,
  access: ClientAccess,
): boolean {
  if (requirement === null || access.isAdmin) return true;
  if (requirement === "admin") return false;

  if (requirement === "any-report") {
    for (const code of access.permissions) {
      if (code.startsWith("rpt_") && code.endsWith(".view")) return true;
    }
    return false;
  }

  if (access.permissions.has(requirement)) return true;

  // "Finance (main area)" permissions count for every finance area.
  const [area, action] = String(requirement).split(".");
  if (FINANCE_AREAS.has(area) && access.permissions.has(`finance.${action}`)) return true;

  return false;
}

export function canOpenPath(
  pathname: string,
  slug: string,
  access: ClientAccess,
): boolean {
  return meetsRequirement(
    requirementForPath(stripSlug(pathname, slug)),
    access,
  );
}
