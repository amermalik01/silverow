// app/[slug]/dashboard/page.tsx
// Home page dashboards, by permission (Setup › Roles):
//   Company overview   — "Company Dashboard → View"
//   Sales Manager      — "Sales Manager Dashboard → View" (default role "Sales Manager")
//   Purchase Manager   — "Purchase Manager Dashboard → View" (default role "Purchase Manager")
//   My dashboard       — everyone
// Company admins see all four. The first one a person may see opens first.

import { getServerSession } from "next-auth";

import DashboardHome from "@/app/components/dashboard/DashboardHome";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/auth/authorize";
import {
  COMPANY_DASHBOARD_PERMISSION,
  PURCHASE_DASHBOARD_PERMISSION,
  SALES_DASHBOARD_PERMISSION,
  ensureCompanyDefaultRoles,
  ensureDashboardSetup,
} from "@/lib/services/dashboard/dashboard-setup";

export const dynamic = "force-dynamic";

export default async function CompanyDashboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  await ensureDashboardSetup();

  const session = await getServerSession(authOptions);
  // Existing companies get the default Sales Manager / Purchase Manager roles on first visit
  const companyId = session?.user?.company_id;
  if (companyId) await ensureCompanyDefaultRoles(String(companyId));

  const [canCompany, canSales, canPurchase] = await Promise.all([
    can(COMPANY_DASHBOARD_PERMISSION),
    can(SALES_DASHBOARD_PERMISSION),
    can(PURCHASE_DASHBOARD_PERMISSION),
  ]);

  const fullName = session?.user?.employee_name || session?.user?.name || "";
  const firstName = String(fullName).trim().split(/\s+/)[0] ?? "";

  return <DashboardHome slug={slug} firstName={firstName} canCompany={canCompany} canSales={canSales} canPurchase={canPurchase} />;
}
