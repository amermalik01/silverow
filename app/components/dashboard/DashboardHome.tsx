// app/components/dashboard/DashboardHome.tsx
// Home page: greeting, then the company overview (admins and roles with
// "Company Dashboard → View") or the person's own customizable dashboard.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

import {
  PeriodSelect,
  type PeriodKey,
} from "@/app/components/parties/dashboard/PartyDashboard";

import CompanyDashboard from "./CompanyDashboard";
import MyDashboard from "./MyDashboard";
import { greeting } from "./dashboardUi";

type View = "company" | "mine";

export default function DashboardHome({
  slug,
  firstName,
  canCompany,
}: {
  slug: string;
  firstName: string;
  canCompany: boolean;
}) {
  const [view, setView] = useState<View>(canCompany ? "company" : "mine");
  const [period, setPeriod] = useState<PeriodKey>("this_month");
  // Amounts on the company overview start hidden every time it is opened
  const [showAmounts, setShowAmounts] = useState(false);
  const showCompany = view === "company" && canCompany;
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="text-[13px] text-slate-500">{today}</p>
        </div>

        {canCompany && (
          <div className="flex flex-wrap items-center gap-2">
            {showCompany && <PeriodSelect value={period} onChange={setPeriod} />}
            {showCompany && (
              <button
                type="button"
                onClick={() => setShowAmounts((v) => !v)}
                aria-pressed={showAmounts}
                aria-label={showAmounts ? "Hide amounts" : "Show amounts"}
                title={showAmounts ? "Hide amounts" : "Show amounts"}
                className={cn(
                  "group relative inline-flex size-10 items-center justify-center overflow-hidden rounded-xl border shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50",
                  showAmounts
                    ? "border-[#d5e2d2] bg-white text-[#36543b] dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-300"
                    : "border-emerald-800 bg-gradient-to-br from-emerald-600 via-emerald-700 to-emerald-900 text-white",
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-xl bg-white/20 transition-opacity duration-300",
                    showAmounts ? "opacity-0" : "opacity-0 group-hover:opacity-100",
                  )}
                />
                <Icon
                  icon="tabler:eye"
                  className={cn(
                    "absolute size-5 transition-all duration-300",
                    showAmounts ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-50 opacity-0",
                  )}
                />
                <Icon
                  icon="tabler:eye-off"
                  className={cn(
                    "absolute size-5 transition-all duration-300",
                    showAmounts ? "rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100",
                  )}
                />
              </button>
            )}
            <div className="flex rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 dark:border-slate-700 dark:bg-slate-900">
              {(
                [
                  { id: "company", label: "Company overview", icon: "tabler:building" },
                  { id: "mine", label: "My dashboard", icon: "tabler:layout-dashboard" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (t.id === "company" && view !== "company") setShowAmounts(false);
                    setView(t.id);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition",
                    view === t.id
                      ? "bg-[#d5e2d2] text-[#36543b] dark:bg-emerald-900/50 dark:text-emerald-200"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400",
                  )}
                >
                  <Icon icon={t.icon} className="size-4" />
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {showCompany ? <CompanyDashboard slug={slug} period={period} hideAmounts={!showAmounts} /> : <MyDashboard slug={slug} />}
    </div>
  );
}
