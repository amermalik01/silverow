// app/components/setup/hr/HRSetupForm.tsx

"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";

import RoleManagement from "../system/roles/RoleManagement";
import UserManagement from "../system/users/UserManagement";

import ApprovalsTab from "./ApprovalsTab";
import DepartmentsTab from "./departments";
import DesignationsTab from "./designations";
import EmployeeTypeTab from "./employee_type";

type TabType =
  | "roles"
  | "users"
  | "departments"
  | "designations"
  | "employee_type"
  | "approvals"
  | "";

const tabs: {
  id: TabType;
  label: string;
  icon: string;
}[] = [
  {
    id: "roles",
    label: "Roles",
    icon: "solar:table-linear",
  },
  {
    id: "users",
    label: "Users & Access",
    icon: "solar:users-group-two-rounded-linear",
  },
  {
    id: "departments",
    label: "Departments",
    icon: "solar:table-linear",
  },
  {
    id: "designations",
    label: "Designations",
    icon: "solar:table-linear",
  },
  {
    id: "employee_type",
    label: "Employment Type",
    icon: "solar:table-linear",
  },
  {
    id: "approvals",
    label: "Approvals",
    icon: "solar:shield-check-linear",
  },
];

export default function HRSetupForm() {
  // Deep link: /setup/hr?tab=users (e.g. "Users & Access" on an employee's Login card).
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");
  const initialTab: TabType = tabs.some((t) => t.id === urlTab)
    ? (urlTab as TabType)
    : "roles";

  const [activeTab, setActiveTab] = useState<TabType>(initialTab);

  const activeTabInfo = tabs.find((tab) => tab.id === activeTab);

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 bg-slate-50/70 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-selected={isActive}
                role="tab"
                className={`
                  group inline-flex items-center gap-1.5 rounded-lg border px-3 py-2
                  text-xs font-semibold transition-all duration-200
                  focus:outline-none focus:ring-2 focus:ring-emerald-500/30
                  ${
                    isActive
                      ? `border-emerald-200 bg-white text-emerald-700 shadow-sm dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-400`
                      : `border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-white hover:text-slate-800 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-900 dark:hover:text-slate-200
                      `
                  }
                `}
              >
                <Icon
                  icon={tab.icon}
                  width={16}
                  height={16}
                  className={`
                    shrink-0 transition-colors
                    ${
                      isActive
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"
                    }
                  `}
                />

                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800/80">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Icon
            icon={activeTabInfo?.icon || "solar:settings-linear"}
            width={17}
            height={17}
          />
        </div>

        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {activeTabInfo?.label}
          </h3>

          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Configure {activeTabInfo?.label?.toLowerCase()}.
          </p>
        </div>
      </div>

      <div className="p-3 sm:p-4">
        {activeTab === "roles" && <RoleManagement />}

        {activeTab === "users" && <UserManagement />}

        {activeTab === "departments" && <DepartmentsTab />}

        {activeTab === "designations" && <DesignationsTab />}

        {activeTab === "employee_type" && <EmployeeTypeTab />}

        {activeTab === "approvals" && <ApprovalsTab />}
      </div>
    </div>
  );
}

/* "use client";

import React, { useState } from "react";
import { Icon } from "@iconify/react";

import RoleManagement from "../system/roles/RoleManagement";

import DepartmentsTab from "./departments";
import DesignationsTab from "./designations";
import EmployeeTypeTab from "./employee_type";

type TabType = "roles" | "departments" | "designations" | "employee_type" | "";

const tabs: {
  id: TabType;
  label: string;
  icon: string;
}[] = [
  {
    id: "roles",
    label: "Roles",
    icon: "solar:table-linear",
  },
  {
    id: "departments",
    label: "Departments",
    icon: "solar:table-linear",
  },
  {
    id: "designations",
    label: "Designations",
    icon: "solar:table-linear",
  },
  {
    id: "employee_type",
    label: "Employment Type",
    icon: "solar:table-linear",
  },
];



export default function HRSetupForm() {
  const [activeTab, setActiveTab] = useState<TabType>("roles");

  const activeTabInfo = tabs.find((tab) => tab.id === activeTab);

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 bg-slate-50/70 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-selected={isActive}
                role="tab"
                className={`
                  group inline-flex items-center gap-1.5 rounded-lg border px-3 py-2
                  text-xs font-semibold transition-all duration-200
                  focus:outline-none focus:ring-2 focus:ring-emerald-500/30
                  ${
                    isActive
                      ? `border-emerald-200 bg-white text-emerald-700 shadow-sm dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-400`
                      : `border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-white hover:text-slate-800 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-900 dark:hover:text-slate-200
                      `
                  }
                `}
              >
                <Icon
                  icon={tab.icon}
                  width={16}
                  height={16}
                  className={`
                    shrink-0 transition-colors
                    ${
                      isActive
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"
                    }
                  `}
                />

                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800/80">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Icon
            icon={activeTabInfo?.icon || "solar:settings-linear"}
            width={17}
            height={17}
          />
        </div>

        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {activeTabInfo?.label}
          </h3>

          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Configure {activeTabInfo?.label?.toLowerCase()}.
          </p>
        </div>
      </div>

      <div className="p-3 sm:p-4">
        {activeTab === "roles" && <RoleManagement />}

        {activeTab === "departments" && <DepartmentsTab />}

        {activeTab === "designations" && <DesignationsTab />}

        {activeTab === "employee_type" && <EmployeeTypeTab />}

        
      </div>
    </div>
  );
} */
