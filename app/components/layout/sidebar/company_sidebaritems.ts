// app/components/layout/sidebar/company_sidebaritems.ts

"use client";

export interface ChildItem {
  id?: number | string;
  name?: string;
  icon?: string;
  children?: ChildItem[];
  item?: unknown;
  url?: string;
  color?: string;
  disabled?: boolean;
  subtitle?: string;
  badge?: boolean;
  badgeType?: string;
  isPro?: boolean;
  /** Only for logins linked to an employee record. */
  employeesOnly?: boolean;
}

export interface MenuItem {
  heading?: string;
  name?: string;
  icon?: string;
  id?: number | string;
  to?: string;
  items?: MenuItem[];
  children?: ChildItem[];
  url?: string;
  disabled?: boolean;
  subtitle?: string;
  badgeType?: string;
  badge?: boolean;
  isPro?: boolean;
}

export const getCompanySidebarItems = (slug: string): MenuItem[] => [
  // ==================== NON-PRO SECTIONS ====================
  {
    heading: "Home",
    children: [
      {
        name: "Dashboard",
        // icon: "solar:widget-2-linear",
        icon: "ant-design:home-outlined",
        // icon: "/images/side-bar/dashboard.svg",
        id: "Dashboard",
        url: `/${slug}/dashboard`,
        isPro: false,
      },

      // Everyone's own records; no permission needed, just a login linked to an employee.
      {
        id: "Employee Portal",
        employeesOnly: true,
        name: "Employee Portal",
        icon: "tabler:users",
        children: [
          {
            id: "My Attendance",
            name: "My Attendance",
            // icon: "tabler:calendar-event",
            url: `/${slug}/portal/attendance`,
          },
          {
            id: "My Leave",
            name: "My Leave",
            // icon: "tabler:calendar-plus",
            url: `/${slug}/portal/leave`,
          },
          {
            id: "My Benefits",
            name: "My Benefits",
            // icon: "tabler:gift",
            url: `/${slug}/portal/benefits`,
          },
          {
            id: "My Expenses",
            name: "My Expenses",
            // icon: "tabler:receipt",
            url: `/${slug}/portal/expenses`,
          },
          {
            id: "My Payslips",
            name: "My Payslips",
            url: `/${slug}/portal/payslips`,
          },
          {
            id: "My Documents",
            name: "My Documents",
            // icon: "tabler:file-text",
            url: `/${slug}/portal/documents`,
          },
          {
            id: "My Profile",
            name: "My Profile",
            // icon: "tabler:user",
            url: `/${slug}/profile`,
          },
        ],
      },

      {
        name: "Finance",
        id: "Finance",
        // icon: "solar:wallet-money-linear",
        icon:"iconmind:data-warehouse-outline-thin",
        // icon: "/images/side-bar/finance.svg",
        children: [
          {
            id: "Chart of Accounts",
            name: "Chart of Accounts",
            // icon: "solar:book-2-linear",
            url: `/${slug}/finance/chart-of-accounts`,
          },
          {
            id: "General Journals",
            name: "General Journals",
            // icon: "solar:notebook-linear",
            url: `/${slug}/finance/general-journal`,
          },
          {
            id: "Customer Journals",
            name: "Customer Journals",
            // icon: "solar:users-group-rounded-linear",
            url: `/${slug}/finance/customer-journal`,
          },
          {
            id: "Supplier Journals",
            name: "Supplier Journals",
            // icon: "solar:buildings-2-linear",
            url: `/${slug}/finance/supplier-journal`,
          },
          {
            id: "Item Journals",
            name: "Item Journals",
            // icon: "solar:box-linear",
            url: `/${slug}/finance/item-journal`,
          },
          {
            id: "Bank Feed",
            name: "Bank Feed",
            children: [
              { id: "Bank Feed Dashboard", name: "Dashboard", url: `/${slug}/finance/bank-feed` },
              { id: "Bank Feed Transactions", name: "Transactions", url: `/${slug}/finance/bank-feed/transactions` },
              { id: "Bank Feed Approvals", name: "Approvals", url: `/${slug}/finance/bank-feed/approvals` },
              { id: "Bank Feed Imports", name: "Statement Imports", url: `/${slug}/finance/bank-feed/imports` },
              { id: "Bank Feed Reconciliations", name: "Reconciliations", url: `/${slug}/finance/bank-feed/reconciliations` },
              { id: "Bank Feed Accounts", name: "Accounts", url: `/${slug}/finance/bank-feed/accounts` },
              { id: "Bank Feed Settings", name: "Settings", url: `/${slug}/finance/bank-feed/settings` },
            ],
          },
        ],
      },

      {
        id: "Sales",
        name: "Sales",
        // icon: "solar:chart-square-2-linear",
        icon: "solar:chart-square-2-linear",
        // icon: "/images/side-bar/sales.svg",
        children: [
          {
            id: "Prospects",// CRM
            name: "Prospects",
            // icon: "solar:users-group-rounded-linear",
            url: `/${slug}/sales/prospects`,
          },
          {
            id: "Customers",
            name: "Customers",
            // icon: "solar:user-rounded-linear",
            url: `/${slug}/sales/customer`,
          },
          // {
          //   id: "OpportunityCycle",
          //   name: "Opportunity Cycle",
          //   icon: "solar:user-rounded-linear",
          //   url: `/${slug}/sales/customer`,
          // },

          {
            id: "Sales Quotes",
            name: "Sales Quotes",
            // icon: "solar:document-text-linear",
            url: `/${slug}/sales/quotes`,
          },
          {
            id: "Sales Orders",
            name: "Sales Orders",
            // icon: "solar:clipboard-list-linear",
            url: `/${slug}/sales/orders`,
          },
          {
            id: "Posted Sales Invoices",
            name: "Posted Sales Invoices",
            // icon: "solar:bill-list-linear",
            url: `/${slug}/sales/invoices`,
          },
          {
            id: "Credit Notes",
            name: "Credit Notes",
            // icon: "solar:bill-cross-linear",
            url: `/${slug}/sales/returns`,
          },
          {
            id: "Posted Credit Notes",
            name: "Posted Credit Notes",
            // icon: "solar:bill-check-linear",
            url: `/${slug}/sales/posted-credit-notes`,
          },
          // {
          //   id: "Support Tickets",
          //   name: "Support Tickets",
          //   // icon: "solar:chat-round-dots-linear",
          //   url: `/${slug}/sales/support-ticket`,
          // },
        ],
      },

      {
        id: "Purchases",
        name: "Purchases",
        // icon: "solar:shield-keyhole-minimalistic-linear",        
        icon: "ant-design:shopping-cart-outlined",        
        // icon: "/images/side-bar/purchases.svg",
        children: [
          {
            id: "SRM",
            name: "SRM",
            // icon: "solar:buildings-linear",
            url: `/${slug}/purchases/srm`,
          },
          {
            id: "Suppliers",
            name: "Suppliers",
            // icon: "solar:buildings-2-linear",
            url: `/${slug}/purchases/supplier`,
          },

          {
            id: "Purchase Orders",
            name: "Purchase Orders",
            // icon: "solar:clipboard-list-linear",
            url: `/${slug}/purchases/purchase-orders`,
          },
          {
            id: "Posted Purchase Invoices",
            name: "Posted Purchase Invoices",
            // icon: "solar:bill-list-linear",
            url: `/${slug}/purchases/purchase-invoices`,
          },
          {
            id: "Debit Notes",
            name: "Debit Notes",
            // icon: "solar:bill-cross-linear",
            url: `/${slug}/purchases/debit-notes`,
          },
          {
            id: "Posted Debit Notes",
            name: "Posted Debit Notes",
            // icon: "solar:bill-check-linear",
            url: `/${slug}/purchases/posted-debit-notes`,
          },
        ],
      },

      {
        id: "Inventory",
        name: "Inventory",
        icon: "solar:box-minimalistic-linear",        
        // icon: "/images/side-bar/inventory.svg",
        children: [
          {
            id: "Items",
            name: "Items",
            // icon: "solar:box-linear",
            url: `/${slug}/inventory/items`,
          },
          {
            id: "Transfer Stock",
            name: "Stock Transfer",
            // icon: "solar:transfer-horizontal-linear",
            url: `/${slug}/inventory/transfer-stock`,
          },
        ],
      },

      {
        id: "Fixed Assets",
        name: "Fixed Assets",
        icon: "solar:buildings-2-linear",
        children: [
          {
            id: "Fixed Assets Dashboard",
            name: "Dashboard",
            url: `/${slug}/fixed-assets`,
          },
          {
            id: "Asset Register",
            name: "Assets",
            url: `/${slug}/fixed-assets/assets`,
          },
          {
            id: "Asset Depreciation",
            name: "Depreciation",
            url: `/${slug}/fixed-assets/depreciation`,
          },
          {
            id: "Asset Revaluation",
            name: "Revaluation",
            url: `/${slug}/fixed-assets/revaluations`,
          },
          {
            id: "Asset Transfer",
            name: "Asset Transfer",
            url: `/${slug}/fixed-assets/transfers`,
          },
          {
            id: "Asset Disposal",
            name: "Disposal",
            url: `/${slug}/fixed-assets/disposals`,
          },
        ],
      },

      {
        id: "Support",
        name: "Support",
        icon: "solar:headphones-round-linear",
        children: [
          {
            id: "Tickets",
            name: "Tickets",
            url: `/${slug}/support/tickets`,
          },
        ],
      },

      {
        id: "Reports",
        name: "Reports",
        // icon: "solar:chart-2-linear",   
        icon: "uix-solid:sales-up",   
        // icon: "/images/side-bar/reports.svg",
        children: [
          {
            id: "All Reports",
            name: "All Reports",
            // icon: "solar:chart-square-linear",
            url: `/${slug}/reports`,
          },
        ],
      },

      // {
      //   id: "Human Resources",
      //   name: "HR",
      //   icon: "bi:people",
      //   children: [
      //     {
      //       id: "Employees",
      //       name: "Employees",
      //       url: `/${slug}/hr/employees`,
      //     },
      //     {
      //       id: "Leaves",
      //       name: "Leaves",
      //       // icon: "solar:calendar-mark-linear",
      //       url: `/${slug}/hr/leaves`,
      //     },
      //     {
      //       id: "Attendance",
      //       name: "Attendance",
      //       // icon: "solar:clock-circle-linear",
      //       url: `/${slug}/hr/attendance`,
      //     },
      //   ],
      // },

      {
        id: "Human Resources",
        name: "HR",
        // icon: "/images/side-bar/finance.svg",
        // icon: "tabler:calendar-user",
        icon: "bi:people",
        children: [
          {
            id: "HR Dashboard",
            name: "HR Dashboard",
            // icon: "tabler:layout-dashboard",
            url: `/${slug}/hr/dashboard`,
          },
          {
            id: "Employees",
            name: "Employees",
            // icon: "tabler:users",
            url: `/${slug}/hr/employees`,
          },
          {
            id: "Leaves",
            name: "Leaves",
            // icon: "tabler:calendar-plus",
            url: `/${slug}/hr/leaves`,
          },
          {
            id: "Attendance",
            name: "Attendance",
            // icon: "tabler:calendar-event",
            url: `/${slug}/hr/attendance`,
          },
          {
            id: "Expenses",
            name: "Expenses",
            // icon: "tabler:receipt",
            url: `/${slug}/hr/expenses`,
          },
          {
            id: "Payroll",
            name: "Payroll",
            children: [
              { id: "Payroll Dashboard", name: "Dashboard", url: `/${slug}/hr/payroll` },
              { id: "Pay Runs", name: "Pay Runs", url: `/${slug}/hr/payroll/runs` },
              { id: "Payroll Employees", name: "Employees", url: `/${slug}/hr/payroll/employees` },
              { id: "Pay Elements", name: "Pay Elements", url: `/${slug}/hr/payroll/elements` },
              { id: "Payroll Settings", name: "Settings", url: `/${slug}/hr/payroll/settings` },
            ],
          },
        ],
      },

      {
        id: "Energy",
        name: "Energy",
        // icon: "griddy-icons:solar-energy-alt-filled",
        icon: "arcticons:homewizard-energy",
        // icon: "/images/side-bar/energy.svg",
        children: [
          {
            id: "Sites",
            name: "Sites",
            // icon: "griddy-icons:sustainable-energy",
            url: `/${slug}/energy/sites`,
          },
        ],
      },
    ],
  },

  {
    heading: "Management",
    children: [
      {
        id: "Settings",
        name: "Settings",
        // icon: "solar:shield-keyhole-minimalistic-linear",
        icon: "solar:settings-linear",
        children: [
          {
            id: "General",
            name: "General",
            icon: "solar:buildings-linear",
            url: `/${slug}/setup/system/company`,
          },
          {
            id: "Finance",
            name: "Finance",
            icon: "solar:wallet-money-linear",
            url: `/${slug}/setup/finance`,
          },
          {
            id: "Sales",
            name: "Sales",
            icon: "solar:cart-large-2-linear",
            url: `/${slug}/setup/sales`,
          },
          {
            id: "Purchases",
            name: "Purchases",
            icon: "solar:cart-large-minimalistic-linear",
            url: `/${slug}/setup/purchases`,
          },
          {
            id: "Warehouse",
            name: "Warehouse",
            icon: "solar:warehouse-linear",
            url: `/${slug}/setup/inventory/warehouses`,
          },

          {
            id: "Inventory",
            name: "Inventory",
            icon: "solar:box-minimalistic-linear",
            url: `/${slug}/setup/inventory`,
          },

          {
            id: "Energy",
            name: "Energy",
            icon: "solar:bolt-circle-linear",
            url: `/${slug}/setup/energy`,
          },

          {
            id: "Fixed Assets Setup",
            name: "Fixed Assets",
            icon: "solar:buildings-2-linear",
            url: `/${slug}/setup/fixed-assets`,
          },

          {
            id: "Human Resources",
            name: "Human Resources",
            icon: "solar:users-group-two-rounded-linear",
            url: `/${slug}/setup/hr`,
          },

          {
            id: "Data Migration",
            name: "Data Migration",
            icon: "solar:transfer-vertical-linear",
            url: `/${slug}/setup/data-migration`,
          },
        ],
      },
    ],
  },
];