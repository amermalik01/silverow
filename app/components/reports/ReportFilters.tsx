// components/reports/ReportFilters.tsx

"use client";

import React from "react";
import { Icon } from "@iconify/react";
import { DatePicker } from "@/components/ui/date-picker";
import { format } from "date-fns";
import {
  ReportFilterTitle,
  reportFilterCardClass,
  reportInputClass,
  reportLabelClass,
  reportOutlineButton,
  reportPrimaryButton,
} from "./ReportTheme";

export interface AccountOption {
  id: string;
  code: string;
  name: string;
}

interface ReportFiltersProps {
  fromDate: string;
  setFromDate: (date: string) => void;
  toDate: string;
  setToDate: (date: string) => void;
  fromAccount?: string;
  setFromAccount?: (id: string) => void;
  toAccount?: string;
  setToAccount?: (id: string) => void;
  showBalances?: boolean;
  setShowBalances?: (show: boolean) => void;
  accountsList?: AccountOption[];
  onGenerate: () => void;
  onClear: () => void;
  children?: React.ReactNode;

  // --- NEW FEATURE FLAGS ---
  showAccountRanges?: boolean; // Control the G/L Code inputs
  showOpeningClosingToggle?: boolean; // Control the Trial Balance checkbox
  hideFromDate?: boolean; // Balance Sheets only need a target cutoff date
}

export const ReportFilters: React.FC<ReportFiltersProps> = ({
  fromDate,
  setFromDate,
  toDate,
  setToDate,
  fromAccount = "",
  setFromAccount,
  toAccount = "",
  setToAccount,
  showBalances = false,
  setShowBalances,
  accountsList = [],
  onGenerate,
  onClear,
  children,
  showAccountRanges = false,
  showOpeningClosingToggle = false,
  hideFromDate = false,
}) => {
  const fromDateValue = fromDate ? new Date(`${fromDate}T00:00:00`) : undefined;
  const toDateValue = toDate ? new Date(`${toDate}T00:00:00`) : undefined;

  return (
    <div className={reportFilterCardClass}>
      <ReportFilterTitle />

      <div className="space-y-4">
        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {/* Date From (hidden on balance sheets) */}
          {!hideFromDate && (
            <div>
              <label className={reportLabelClass}>Date From</label>
              <DatePicker
                value={fromDateValue}
                onChange={(date) => {
                  setFromDate(date ? format(date, "yyyy-MM-dd") : "");
                }}
                maxDate={toDateValue}
                placeholder="Date From"
                className={reportInputClass}
              />
            </div>
          )}

          {/* Date To / As Of */}
          <div>
            <label className={reportLabelClass}>
              {hideFromDate ? "As Of Date" : "Date To"}
            </label>
            <DatePicker
              value={toDateValue}
              onChange={(date) => {
                setToDate(date ? format(date, "yyyy-MM-dd") : "");
              }}
              minDate={!hideFromDate ? fromDateValue : undefined}
              placeholder={hideFromDate ? "As Of Date" : "Date To"}
              className={reportInputClass}
            />
          </div>

          {showAccountRanges && setFromAccount && (
            <div>
              <label className={reportLabelClass}>G/L Account From</label>
              <select
                value={fromAccount}
                onChange={(e) => setFromAccount(e.target.value)}
                className={reportInputClass}
              >
                <option value="">-- Start of Ledger --</option>
                {accountsList.map((acc) => (
                  <option key={acc.id} value={acc.code}>
                    {acc.code} - {acc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {showAccountRanges && setToAccount && (
            <div>
              <label className={reportLabelClass}>G/L Account To</label>
              <select
                value={toAccount}
                onChange={(e) => setToAccount(e.target.value)}
                className={reportInputClass}
              >
                <option value="">-- End of Ledger --</option>
                {accountsList.map((acc) => (
                  <option key={acc.id} value={acc.code}>
                    {acc.code} - {acc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Report-specific fields */}
          {children}
        </div>

        <div className="flex flex-col items-start justify-between gap-4 border-t border-emerald-100 pt-4 dark:border-emerald-900/40 sm:flex-row sm:items-center">
          <div>
            {showOpeningClosingToggle && setShowBalances && (
              <button
                type="button"
                role="switch"
                aria-checked={showBalances}
                onClick={() => setShowBalances(!showBalances)}
                className="inline-flex items-center gap-2 text-sm font-medium"
              >
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                    showBalances
                      ? "border-emerald-600 bg-emerald-600"
                      : "border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-2xs transition-transform ${
                      showBalances ? "translate-x-4.5" : "translate-x-0.5"
                    }`}
                  />
                </span>
                <span className="text-slate-700 dark:text-slate-200">
                  Show opening &amp; closing balance
                </span>
              </button>
            )}
          </div>

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <button type="button" onClick={onClear} className={reportOutlineButton}>
              <Icon icon="tabler:rotate" className="h-4.5 w-4.5" />
              Clear Filters
            </button>
            <button type="button" onClick={onGenerate} className={reportPrimaryButton}>
              <Icon icon="tabler:report-search" className="h-4.5 w-4.5" />
              Generate Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
