// app/components/setup/finance/FinanceSetupForm.tsx

"use client";

import React, { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import VatRatesList from "@/app/components/setup/VatRatesList";
import VatPostingSetupList from "@/app/components/setup/VatPostingSetupList";
import PostingDateRangeSetup from "@/app/components/setup/posting/PostingDateRangeSetup";
import VatBusinessPostingGroupsList from "@/app/components/setup/VatBusinessPostingGroupsList";
// import VatProductPostingGroupsList from "@/app/components/setup/VatProductPostingGroupsList";

import SalesPostingGroups from "../posting/SalesPostingGroups";
import InventorySystemSetup from "../posting/InventorySystemSetup";
import PurchasePostingGroups from "../posting/PurchasePostingGroups";
import InventoryPostingGroups from "../posting/InventoryPostingGroups";

// Opening balances: one listing + entry pattern for all five (see ../opening-balances/shared).
import BankOpeningBalances from "../opening-balances/bank/BankOpeningBalances";
import PartyOpeningBalances from "../opening-balances/party/PartyOpeningBalances";
import StockOpeningBalances from "../opening-balances/stock/StockOpeningBalances";
import GLOpeningBalances from "../opening-balances/gl/GLOpeningBalances";
import GlobalFinanceSetupForm from "./GlobalFinanceSetupForm";
import RebateSetupCard from "./RebateSetupCard";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";

type TabType =
  | "global_finance_setup"
  | "posting_setup"
  | "matrix"
  | "business"
  | "rates"
  | "posting_date_range"
  | "bank_opening_balance"
  | "supplier_opening_balance"
  | "customer_opening_balance"
  | "stock_opening_balance"
  | "gl_account_opening_balance";

const tabs: {
  id: TabType;
  label: string;
  icon: string;
}[] = [
  {
    id: "global_finance_setup",
    label: "Global Finance Setup",
    icon: "solar:table-linear",
  },
  {
    id: "posting_setup",
    label: "Finance Posting Setup",
    icon: "solar:table-linear",
  },
  {
    id: "matrix",
    label: "Posting Setup",
    icon: "solar:table-linear",
  },
  {
    id: "business",
    label: "Business Groups",
    icon: "solar:buildings-2-linear",
  },
  {
    id: "rates",
    label: "VAT Rates",
    icon: "solar:record-circle-linear",
  },
  {
    id: "posting_date_range",
    label: "Posting Date Range",
    icon: "solar:calendar-date-linear",
  },
  {
    id: "bank_opening_balance",
    label: "Bank Opening Balance",
    icon: "tabler:building-bank",
  },
  {
    id: "customer_opening_balance",
    label: "Customer Opening Balance",
    icon: "tabler:user-dollar",
  },
  {
    id: "supplier_opening_balance",
    label: "Supplier Opening Balance",
    icon: "tabler:truck-delivery",
  },
  {
    id: "stock_opening_balance",
    label: "Stock Opening Balance",
    icon: "tabler:packages",
  },
  {
    id: "gl_account_opening_balance",
    label: "G/L Account Opening Balance",
    icon: "tabler:scale",
  },
];

// Users who aren't company admins see only the opening balance tabs, with
// Setup › Roles › Finance › Opening Balances → View (or Finance → View).
const OPENING_BALANCE_TABS = new Set<TabType>([
  "bank_opening_balance",
  "customer_opening_balance",
  "supplier_opening_balance",
  "stock_opening_balance",
  "gl_account_opening_balance",
]);

export default function FinanceSetupForm() {
  const openingAccess = useFinanceAccess("opening_balance");
  const visibleTabs = openingAccess.isAdmin
    ? tabs
    : tabs.filter((tab) => OPENING_BALANCE_TABS.has(tab.id) && openingAccess.canView);
  const [activeTab, setActiveTab] = useState<TabType>("global_finance_setup");

  useEffect(() => {
    if (!openingAccess.ready || !visibleTabs.length) return;
    if (!visibleTabs.some((tab) => tab.id === activeTab)) setActiveTab(visibleTabs[0].id);
  }, [openingAccess.ready, visibleTabs, activeTab]);

  const activeTabInfo = visibleTabs.find((tab) => tab.id === activeTab);
  // Nothing renders until the tab is one the user may open.
  const shownTab: TabType | null = activeTabInfo ? activeTab : null;

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 bg-slate-50/70 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5">
          {visibleTabs.map((tab) => {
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
                      ? `
                        border-emerald-200
                        bg-white
                        text-emerald-700
                        shadow-sm
                        dark:border-emerald-800
                        dark:bg-slate-900
                        dark:text-emerald-400
                      `
                      : `
                        border-transparent
                        bg-transparent
                        text-slate-500
                        hover:border-slate-200
                        hover:bg-white
                        hover:text-slate-800
                        dark:text-slate-400
                        dark:hover:border-slate-700
                        dark:hover:bg-slate-900
                        dark:hover:text-slate-200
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
        {shownTab === "global_finance_setup" && (
          <>
            <GlobalFinanceSetupForm />
            <RebateSetupCard />
          </>
        )}

        {shownTab === "posting_setup" && (
          <>
            <div className="space-y-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm p-4">
              <InventorySystemSetup />

              <div className="border p-6 rounded-xl bg-white dark:bg-slate-900 text-black dark:text-white space-x-6 shadow-sm">
                <h2 className="font-semibold text-lg">Sales Posting Setup</h2>
                <SalesPostingGroups />
              </div>

              <div className="border p-6 rounded-xl bg-white dark:bg-slate-900 text-black dark:text-white space-x-6 shadow-sm">
                <h2 className="font-semibold text-lg">
                  Purchase Posting Setup
                </h2>
                <PurchasePostingGroups />
              </div>

              <div className="border p-6 rounded-xl bg-white dark:bg-slate-900 text-black dark:text-white space-x-6 shadow-sm">
                <h2 className="font-semibold text-lg">
                  Inventory Posting Setup
                </h2>
                <InventoryPostingGroups />
              </div>
            </div>
          </>
        )}
        {shownTab === "matrix" && <VatPostingSetupList />}

        {shownTab === "business" && <VatBusinessPostingGroupsList />}

        {shownTab === "rates" && <VatRatesList />}

        {shownTab === "posting_date_range" && <PostingDateRangeSetup />}

        {shownTab === "bank_opening_balance" && <BankOpeningBalances />}

        {shownTab === "customer_opening_balance" && <PartyOpeningBalances key="customer" partyType="customer" />}

        {shownTab === "supplier_opening_balance" && <PartyOpeningBalances key="supplier" partyType="supplier" />}

        {shownTab === "stock_opening_balance" && <StockOpeningBalances />}

        {shownTab === "gl_account_opening_balance" && <GLOpeningBalances />}
      </div>
    </div>
  );
}
