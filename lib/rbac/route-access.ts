// lib/rbac/route-access.ts

import type { PermissionCode } from "@/types/rbac";

export type RouteRequirement = PermissionCode | "admin" | "any-report";

export interface ClientAccess {
  isAdmin: boolean;
  permissions: Set<string>;
}

// Open to everyone signed in. My Profile is self-service: own details, check-in and leave.
const OPEN_PATHS = new Set(["/", "/dashboard", "/profile"]);

const ROUTE_RULES: Record<string, RouteRequirement> = {
  "/finance/chart-of-accounts": "finance.view",
  "/finance/general-journal": "gl_journal.view",
  "/finance/customer-journal": "customer_journal.view",
  "/finance/supplier-journal": "supplier_journal.view",
  "/finance/item-journal": "item_journal.view",
  "/finance": "finance.view",

  "/sales/prospects": "prospect.view",
  "/sales/customer": "customer.view",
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

  "/support/tickets": "support_ticket.view",
  "/support": "support.view",

  "/reports/fa_depreciation": "rpt_fixed_assets.view",
  "/reports/fa_movement": "rpt_fixed_assets.view",
  "/reports/fa_disposal": "rpt_fixed_assets.view",
  "/reports/fa_transfer": "rpt_fixed_assets.view",
  "/reports/fa_summary": "rpt_fixed_assets.view",
  "/reports": "any-report",

  "/hr/dashboard": "hr_dashboard.view",
  "/hr/employees": "employees.view",
  "/hr/leaves": "hr_leave.view",
  "/hr/attendance": "hr_attendance.view",
  "/hr/departments": "hr_department.view",
  "/hr/designations": "hr_designation.view",
  "/hr": "hr.view",

  "/setup/hr": "hr_roles.view",
  "/setup/data-migration": "data_migration.view",
  "/setup": "admin",
};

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

  return access.permissions.has(requirement);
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
