// app/components/portal/benefits/MyBenefits.tsx
// Employee Portal → My Benefits: the benefits HR gave me and what they are worth. Read only;
// HR adds and changes them on the employee's Benefits tab.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { format } from "date-fns";
import { toast } from "sonner";
import useSWR from "swr";

import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { formatMoney } from "@/app/components/hr/employees/profile/profileUi";
import { fetchData } from "@/app/components/hr/leaves/leaveUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import type { MyBenefits as MyBenefitsData } from "@/types/hr/employee-profile";

import { PortalCard } from "../PortalCard";
import PortalPage from "../PortalPage";
import { useMyEmployee } from "../useMyEmployee";
import BenefitTable from "./BenefitTable";
import { downloadBenefitPdf } from "./benefitPdf";
import { EXPIRING_DAYS, benefitTotals } from "./benefitSummary";

const linkRow =
  "flex w-full items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-left text-sm font-medium text-slate-800 transition hover:border-emerald-300 hover:bg-emerald-50/50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-emerald-950/20";

export default function MyBenefits() {
  const { profile, linked } = useMyEmployee();
  const { data, error } = useSWR<MyBenefitsData, Error>(
    linked ? "/api/me/benefits" : null,
    fetchData<MyBenefitsData>,
  );
  const [downloading, setDownloading] = useState(false);

  const today = format(new Date(), "yyyy-MM-dd");
  const year = today.slice(0, 4);
  const benefits = data?.benefits ?? [];
  const currency = benefits[0]?.currency ?? "GBP";
  const totals = data && benefitTotals(benefits, today, data.working_days_per_week);

  const download = async () => {
    if (!totals || !profile?.employee) return;
    setDownloading(true);
    try {
      await downloadBenefitPdf({
        employeeName: profile.employee.name,
        employeeCode: profile.employee.employee_code,
        companyName: profile.company_name ?? "",
        benefits,
        totals,
        currency,
        today,
      });
    } catch (err) {
      console.error(err);
      toast.error("The PDF couldn't be made. Try again.");
    } finally {
      setDownloading(false);
    }
  };

  const cards = [
    { label: "Assigned Benefits", value: totals?.assigned, icon: "tabler:gift", hint: "Benefits you have, without ended ones" },
    { label: "Active", value: totals?.active, icon: "tabler:circle-check", hint: "Benefits running now" },
    { label: "Pending", value: totals?.pending, icon: "lucide:circle-pause", hint: "Benefits that haven't started yet" },
    {
      label: "Expiring Soon",
      value: totals?.expiring,
      icon: "tabler:clock",
      hint: `Active benefits ending in the next ${EXPIRING_DAYS} days`,
    },
  ];

  return (
    <PortalPage
      title="My Benefits"
      icon="tabler:gift"
      description="View your assigned company benefits, allowances and entitlements."
      actions={
        <div className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
          <Icon icon="tabler:calendar" className="text-lg text-emerald-700 dark:text-emerald-300" />
          <span className="text-slate-600 dark:text-slate-300">Benefit Year</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            Jan {year} – Dec {year}
          </span>
        </div>
      }
    >
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:alert-triangle" className="text-lg" />
          {error.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c, i) => (
          <KpiCard
            key={c.label}
            tone={KPI_TONE_ORDER[i]}
            icon={c.icon}
            label={c.label}
            value={String(c.value ?? "—")}
            title={c.hint}
            loading={!data && !error}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        <PortalCard icon="tabler:stack-2" title="My Benefits" className="xl:col-span-2">
          {!data ? (
            !error && <div className="h-64 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : benefits.length === 0 ? (
            <div className="py-12 text-center">
              <Icon icon="tabler:gift-off" className="mx-auto mb-2 text-4xl text-slate-300" />
              <p className="font-medium text-slate-700 dark:text-slate-300">No benefits yet</p>
              <p className="mt-0.5 text-sm text-slate-500">Benefits HR gives you will show here.</p>
            </div>
          ) : (
            <BenefitTable benefits={benefits} today={today} />
          )}
        </PortalCard>

        {totals && (
          <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-1">
            <PortalCard icon="tabler:report-money" title="Benefit Summary">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-emerald-50 p-3 dark:bg-emerald-950/30">
                <Icon icon="tabler:coins" className="shrink-0 text-3xl text-emerald-700 dark:text-emerald-400" />
                <div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">Monthly Benefit Value</div>
                  <div className="text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                    {formatMoney(totals.monthly, currency)}
                  </div>
                </div>
                <div className="border-l border-emerald-200 pl-4 dark:border-emerald-900">
                  <div className="text-xs text-slate-600 dark:text-slate-300">Annual Benefit Value</div>
                  <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(totals.annual, currency)}
                  </div>
                </div>
              </div>
              <ul className="mt-3 space-y-1 text-xs text-slate-500">
                <li>What the company pays for your active benefits.</li>
                {totals.hasDaily && (
                  <li>Daily allowances are worked out on {data.working_days_per_week} working days a week.</li>
                )}
                {totals.oneOff > 0 && <li>Plus {formatMoney(totals.oneOff, currency)} one-off, not included above.</li>}
                {totals.ownMonthly > 0 && <li>You pay {formatMoney(totals.ownMonthly, currency)} a month.</li>}
              </ul>
            </PortalCard>

            <PortalCard icon="tabler:calendar" title="Benefit Details">
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={downloading || benefits.length === 0}
                  onClick={() => void download()}
                  className={linkRow}
                >
                  <Icon
                    icon={downloading ? "tabler:loader-2" : "tabler:download"}
                    className={`text-lg text-emerald-700 dark:text-emerald-400 ${downloading ? "animate-spin" : ""}`}
                  />
                  Benefit Summary (PDF)
                  <Icon icon="tabler:chevron-right" className="ml-auto text-slate-400" />
                </button>
                {data.contact_email && (
                  <a href={`mailto:${data.contact_email}?subject=My%20benefits`} className={linkRow}>
                    <Icon icon="tabler:headset" className="text-lg text-emerald-700 dark:text-emerald-400" />
                    Contact HR
                    <Icon icon="tabler:chevron-right" className="ml-auto text-slate-400" />
                  </a>
                )}
              </div>
            </PortalCard>
          </div>
        )}
      </div>
    </PortalPage>
  );
}
