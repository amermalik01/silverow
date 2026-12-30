// app/components/setup/fixed-assets/FixedAssetSetupForm.tsx
// Setup › Fixed Assets: categories (with G/L accounts), sub-categories, locations, departments and settings.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import SetupDataGrid from "@/app/components/setup/SetupDataGrid";
import { setupConfig } from "@/app/config/setupConfig";

import FaCategorySetup from "./FaCategorySetup";
import FaSettingsSetup from "./FaSettingsSetup";
import FaSubCategorySetup from "./FaSubCategorySetup";

type TabType = "categories" | "sub_categories" | "locations" | "departments" | "settings";

const tabs: { id: TabType; label: string; icon: string; hint: string }[] = [
  {
    id: "categories",
    label: "Categories",
    icon: "solar:widget-4-linear",
    hint: "Asset categories with their depreciation defaults and G/L accounts.",
  },
  {
    id: "sub_categories",
    label: "Sub Categories",
    icon: "solar:layers-linear",
    hint: "Optional sub-categories under each category.",
  },
  {
    id: "locations",
    label: "Locations",
    icon: "solar:map-point-linear",
    hint: "Where assets are kept; used on the asset form and transfers.",
  },
  {
    id: "departments",
    label: "Departments",
    icon: "solar:users-group-rounded-linear",
    hint: "Departments responsible for assets; used on the asset form and transfers.",
  },
  {
    id: "settings",
    label: "Settings",
    icon: "solar:settings-linear",
    hint: "Company-wide Fixed Assets rules, such as when depreciation starts.",
  },
];

export default function FixedAssetSetupForm() {
  const [activeTab, setActiveTab] = useState<TabType>("categories");
  const active = tabs.find((t) => t.id === activeTab);

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 bg-slate-50/70 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`group inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 ${
                  isActive
                    ? "border-emerald-200 bg-white text-emerald-700 shadow-sm dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-400"
                    : "border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-white hover:text-slate-800 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-900 dark:hover:text-slate-200"
                }`}
              >
                <Icon
                  icon={tab.icon}
                  width={16}
                  height={16}
                  className={`shrink-0 ${isActive ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400 group-hover:text-slate-600"}`}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800/80">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Icon icon={active?.icon || "solar:settings-linear"} width={17} height={17} />
        </div>
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">{active?.label}</h3>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">{active?.hint}</p>
        </div>
      </div>

      <div className="p-3 sm:p-4">
        {activeTab === "categories" && <FaCategorySetup />}
        {activeTab === "sub_categories" && <FaSubCategorySetup />}
        {activeTab === "locations" && <SetupDataGrid key="locations" {...setupConfig.faLocations} />}
        {activeTab === "departments" && <SetupDataGrid key="departments" {...setupConfig.faDepartments} />}
        {activeTab === "settings" && <FaSettingsSetup />}
      </div>
    </div>
  );
}
