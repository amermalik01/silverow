// app/admin/layout.tsx

import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import CompanyShell from "../components/layout/CompanyShell";
import AdminHeader from "../components/layout/header/AdminHeader";
import { adminSidebarItems } from "../components/layout/sidebar/admin_sidebaritems";

/* Super admin area: same shell (themed sidebar, logo, header bar) as the
   company workspace, with the platform menu instead of the company menu. */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);

  if (!session || !session.user.is_platform_admin) {
    redirect("/login");
  }

  return (
    <CompanyShell sidebarSections={adminSidebarItems} header={<AdminHeader />}>
      <div className="py-4">{children}</div>
    </CompanyShell>
  );
}
