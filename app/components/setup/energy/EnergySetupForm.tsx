// app/components/setup/energy/EnergySetupForm.tsx
// Setup › Energy: lists used by the energy site form (same layout as Purchases / Sales setup).

"use client";

import React, { useState } from "react";
import { Icon } from "@iconify/react";

import SetupDataGrid from "@/app/components/setup/SetupDataGrid";
import { setupConfig } from "@/app/config/setupConfig";

type TabType = "gsp" | "gsp_codes" | "dno" | "segments" | "lease_types" | "occupation_basis" | "optimizers" | "bess_functions";

const tabs: { id: TabType; label: string; icon: string; hint: string }[] = [
  {
    id: "gsp",
    label: "Grid Supply Point (GSP)",
    icon: "solar:plug-circle-linear",
    hint: "Grid supply points offered on the site form.",
  },
  {
    id: "gsp_codes",
    label: "GSP Code",
    icon: "solar:code-square-linear",
    hint: "GSP codes offered on the site form.",
  },
  {
    id: "dno",
    label: "Distribution Network Operator",
    icon: "solar:routing-2-linear",
    hint: "Distribution network operators offered on the site form.",
  },
  {
    id: "segments",
    label: "Segment / Classification",
    icon: "solar:layers-linear",
    hint: "Segments / classifications offered on the site form.",
  },
  {
    id: "lease_types",
    label: "Lease Site Type",
    icon: "solar:home-2-linear",
    hint: "Lease site types offered on the site form.",
  },
  {
    id: "occupation_basis",
    label: "Basis of Occupation (Agreement)",
    icon: "solar:document-text-linear",
    hint: "Bases of occupation (agreements) offered on the site form.",
  },
  {
    id: "optimizers",
    label: "Optimizer",
    icon: "solar:tuning-2-linear",
    hint: "Optimizers offered on the site form.",
  },
  {
    id: "bess_functions",
    label: "BESS Function",
    icon: "solar:battery-charge-linear",
    hint: "BESS functions offered on the site form.",
  },
];

export default function EnergySetupForm() {
  const [activeTab, setActiveTab] = useState<TabType>("gsp");

  const activeTabInfo = tabs.find((tab) => tab.id === activeTab);

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800" />

      {/* Tabs */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-selected={isActive}
                role="tab"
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
                  className={`shrink-0 transition-colors ${
                    isActive
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"
                  }`}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active section header */}
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800/80">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Icon icon={activeTabInfo?.icon || "solar:settings-linear"} width={17} height={17} />
        </div>

        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">{activeTabInfo?.label}</h3>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">{activeTabInfo?.hint}</p>
        </div>
      </div>

      {/* Content */}
      <div className="p-3 sm:p-4">
        {activeTab === "gsp" && <SetupDataGrid key="gsp" {...setupConfig.energyGsp} />}
        {activeTab === "gsp_codes" && <SetupDataGrid key="gsp_codes" {...setupConfig.energyGspCodes} />}
        {activeTab === "optimizers" && <SetupDataGrid key="optimizers" {...setupConfig.energyOptimizers} />}
        {activeTab === "bess_functions" && <SetupDataGrid key="bess_functions" {...setupConfig.energyBessFunctions} />}
        {activeTab === "dno" && <SetupDataGrid key="dno" {...setupConfig.energyDno} />}
        {activeTab === "segments" && <SetupDataGrid key="segments" {...setupConfig.energySegments} />}
        {activeTab === "lease_types" && <SetupDataGrid key="lease_types" {...setupConfig.energyLeaseTypes} />}
        {activeTab === "occupation_basis" && (
          <SetupDataGrid key="occupation_basis" {...setupConfig.energyOccupationBasis} />
        )}
      </div>
    </div>
  );
}
