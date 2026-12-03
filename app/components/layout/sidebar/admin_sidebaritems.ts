// app/components/layout/sidebar/admin_sidebaritems.ts
//
// Sidebar menu for the super admin (platform) area. Rendered by the same
// CompanySidebar as company users, so it shares the theme and logo.

import type { SidebarSection } from "./CompanySidebar";

export const adminSidebarItems: SidebarSection[] = [
  {
    heading: "Platform",
    children: [
      {
        id: "AdminDashboard",
        name: "Dashboard",
        icon: "ant-design:home-outlined",
        url: "/admin/dashboard",
      },
      {
        id: "AdminCompanies",
        name: "Companies",
        icon: "tabler:building-skyscraper",
        url: "/admin/companies",
        /* stay highlighted on the new / edit company pages */
        activePrefix: "/admin/companies",
      },
    ],
  },
];
