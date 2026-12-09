// app/[slug]/dashboard/page.tsx
// Company admins and roles with "Company Dashboard → View" see the company
// overview; everyone else gets their own customizable dashboard.

import { getServerSession } from "next-auth";

import DashboardHome from "@/app/components/dashboard/DashboardHome";
import { authOptions } from "@/lib/auth";
import { can } from "@/lib/auth/authorize";
import { COMPANY_DASHBOARD_PERMISSION, ensureDashboardSetup } from "@/lib/services/dashboard/dashboard-setup";

export const dynamic = "force-dynamic";

export default async function CompanyDashboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  await ensureDashboardSetup();

  const [session, canCompany] = await Promise.all([
    getServerSession(authOptions),
    can(COMPANY_DASHBOARD_PERMISSION),
  ]);

  const fullName = session?.user?.employee_name || session?.user?.name || "";
  const firstName = String(fullName).trim().split(/\s+/)[0] ?? "";

  return <DashboardHome slug={slug} firstName={firstName} canCompany={canCompany} />;
}
