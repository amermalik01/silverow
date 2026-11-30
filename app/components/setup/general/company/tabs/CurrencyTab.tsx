// app/components/setup/general/company/tabs/CurrencyTab.tsx

"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import CurrencyDropdown from "@/app/components/common/CurrencyDropdown";
import { CompanyCurrency, CurrencyRateHistoryItem } from "@/types/currency";
import { format } from "date-fns";
import { DatePicker } from "@/components/ui/date-picker";
import { Icon } from "@iconify/react";
import {
  EmptyState,
  FieldRow,
  ListToolbar,
  SectionTitle,
  cardClass,
  iconButtonClass,
  inputClass,
  outlineButtonClass,
  primaryButtonClass,
  tableHeadRowClass,
  tableRowClass,
  tableWrapClass,
} from "./setupKit";
import NumericTextInput from "@/components/ui/NumericTextInput";
type FormMode = "list" | "form";

type ApiError = {
  error?: string;

  errors?: Array<{
    message?: string;
  }>;
};

function formatNumber(
  value: number | string | null | undefined,
  decimals = 6,
): string {
  if (value === null || value === undefined) {
    return "";
  }

  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return "";
  }

  return numericValue.toFixed(decimals);
}

function dateToISO(date: Date | undefined): string {
  if (!date) {
    return "";
  }

  const year = date.getFullYear();

  const month = String(date.getMonth() + 1).padStart(2, "0");

  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function isoToDate(value: string | null | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }

  const cleanValue = value.slice(0, 10);

  const parts = cleanValue.split("-").map(Number);

  if (parts.length !== 3) {
    return undefined;
  }

  const [year, month, day] = parts;

  if (!year || !month || !day) {
    return undefined;
  }

  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined;
  }

  return date;
}

function formatDisplayDate(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const date = isoToDate(value);

  if (!date) {
    return value;
  }

  return format(date, "dd/MM/yyyy");
}

export default function CurrencyTab() {
  /**
   * ----------------------------------------------------------
   * List
   * ----------------------------------------------------------
   */

  const [data, setData] = useState<CompanyCurrency[]>([]);

  const [mode, setMode] = useState<FormMode>("list");

  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);

  /**
   * ----------------------------------------------------------
   * Selected company currency
   * ----------------------------------------------------------
   */

  const [selectedCurrency, setSelectedCurrency] =
    useState<CompanyCurrency | null>(null);

  /**
   * ----------------------------------------------------------
   * FORM IDS
   *
   * masterCurrencyId:
   *     currencies.id
   *
   * companyCurrencyId:
   *     company_currencies.id
   * ----------------------------------------------------------
   */

  const [masterCurrencyId, setMasterCurrencyId] = useState("");

  const [companyCurrencyId, setCompanyCurrencyId] = useState("");

  const [currencyCode, setCurrencyCode] = useState("");

  const [currencyName, setCurrencyName] = useState("");

  const [rate, setRate] = useState<number | "">(1);

  const [startDate, setStartDate] = useState<Date | undefined>(new Date());

  const [isEditMode, setIsEditMode] = useState(false);

  /**
   * ----------------------------------------------------------
   * History
   * ----------------------------------------------------------
   */

  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const [historyLoading, setHistoryLoading] = useState(false);

  const [historyData, setHistoryData] = useState<CurrencyRateHistoryItem[]>([]);

  const [avgPrevYears, setAvgPrevYears] = useState<number | null>(null);

  const [avgCurrentYear, setAvgCurrentYear] = useState<number | null>(null);

  /**
   * ----------------------------------------------------------
   * Fetch currencies
   * ----------------------------------------------------------
   */

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/setup/general/company/currencies", {
        method: "GET",
        cache: "no-store",
      });

      const json = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(json?.error || "Failed to load company currencies.");
      }

      const currencies = Array.isArray(json) ? json : json?.currencies || [];

      setData(currencies);
    } catch (err) {
      console.error("Failed to fetch currencies:", err);

      setError(
        err instanceof Error ? err.message : "Failed to load currencies.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  /**
   * ----------------------------------------------------------
   * Inverted rate
   * ----------------------------------------------------------
   */

  const invertedRate = useMemo(() => {
    const numericRate = Number(rate);

    if (!Number.isFinite(numericRate) || numericRate <= 0) {
      return "";
    }

    return (1 / numericRate).toFixed(6);
  }, [rate]);

  /**
   * ----------------------------------------------------------
   * Search
   * ----------------------------------------------------------
   */

  const filteredData = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return data;
    }

    return data.filter(
      (currency) =>
        currency.code.toLowerCase().includes(query) ||
        currency.name.toLowerCase().includes(query),
    );
  }, [data, search]);

  /**
   * ----------------------------------------------------------
   * Reset form
   * ----------------------------------------------------------
   */

  const resetForm = () => {
    setSelectedCurrency(null);

    setMasterCurrencyId("");

    setCompanyCurrencyId("");

    setCurrencyCode("");

    setCurrencyName("");

    setRate(1);

    setStartDate(new Date());

    setIsEditMode(true);

    setError(null);
  };

  /**
   * ----------------------------------------------------------
   * Add
   * ----------------------------------------------------------
   */

  const handleAdd = () => {
    resetForm();

    setMode("form");
  };

  /**
   * ----------------------------------------------------------
   * Row click
   * ----------------------------------------------------------
   */

  const handleRowClick = (currency: CompanyCurrency) => {
    setSelectedCurrency(currency);

    // IMPORTANT:
    // Existing company currency uses company_currencies.id
    setCompanyCurrencyId(currency.company_currency_id);

    setCurrencyCode(currency.code);
    setCurrencyName(currency.name);

    setRate(Number(currency.exchange_rate || 1));

    setStartDate(isoToDate(currency.effective_date) || new Date());

    setIsEditMode(false);
    setError(null);
    setMode("form");
  };

  const handleSaveCurrency = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);

    const rateNumber = Number(rate);
    if (rate === "" || !Number.isFinite(rateNumber) || rateNumber <= 0) {
      setError("Exchange rate must be greater than 0.");
      return;
    }

    if (!startDate) {
      setError("Please select an effective date.");
      return;
    }

    const dateString = dateToISO(startDate);
    if (!dateString) {
      setError("Invalid effective date.");
      return;
    }

    if (selectedCurrency?.is_base && rateNumber !== 1) {
      setError("Base currency exchange rate must remain 1.000000.");
      return;
    }

    setSaving(true);

    try {
      let response: Response;

      // CASE 1: Adding a new currency to the company
      if (!selectedCurrency) {
        if (!masterCurrencyId) {
          setError("Please select a currency.");
          setSaving(false);
          return;
        }

        response = await fetch("/api/setup/general/company/currencies", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currency_id: masterCurrencyId,
            exchange_rate: rateNumber,
            is_base: false,
          }),
        });
      }
      // CASE 2: Updating exchange rate for an existing company currency
      else {
        if (!companyCurrencyId) {
          setError("Invalid company currency selection.");
          setSaving(false);
          return;
        }

        response = await fetch("/api/setup/general/company/currencies/rates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            company_currency_id: companyCurrencyId,
            exchange_rate: rateNumber,
            start_date: dateString,
          }),
        });
      }

      const json: ApiError | null = await response.json().catch(() => null);

      if (!response.ok) {
        const validationError = json?.errors?.[0]?.message;
        throw new Error(
          validationError || json?.error || "Failed to save currency rate.",
        );
      }

      await fetchData();
      setIsEditMode(false);
      setMode("list");
    } catch (err) {
      console.error("Failed to save currency rate:", err);
      setError(
        err instanceof Error ? err.message : "Failed to save currency rate.",
      );
    } finally {
      setSaving(false);
    }
  };

  /**
   * ----------------------------------------------------------
   * History
   * ----------------------------------------------------------
   */

  const openConversionHistory = async () => {
    if (!selectedCurrency) {
      return;
    }

    setShowHistoryModal(true);
    setHistoryLoading(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/setup/general/company/currencies/rates?company_currency_id=${encodeURIComponent(
          selectedCurrency.company_currency_id,
        )}`,
        {
          method: "GET",
          cache: "no-store",
        },
      );

      const json = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(json?.error || "Failed to fetch conversion history.");
      }

      setHistoryData(Array.isArray(json?.rates) ? json.rates : []);

      setAvgPrevYears(json?.avgPrevYears ?? null);

      setAvgCurrentYear(json?.avgCurrentYear ?? null);
    } catch (err) {
      console.error("Failed to fetch history:", err);

      setHistoryData([]);

      setAvgPrevYears(null);
      setAvgCurrentYear(null);

      setError(
        err instanceof Error
          ? err.message
          : "Failed to fetch conversion history.",
      );
    } finally {
      setHistoryLoading(false);
    }
  };

  /**
   * ----------------------------------------------------------
   * Close history
   * ----------------------------------------------------------
   */

  const closeHistory = () => {
    setShowHistoryModal(false);
  };

  /**
   * ----------------------------------------------------------
   * Render
   * ----------------------------------------------------------
   */

  const baseCurrency = data.find((c) => c.is_base);

  return (
    <div className="space-y-4">
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
          <Icon icon="tabler:alert-circle" className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {mode === "list" ? (
        <>
          <ListToolbar
            search={search}
            onSearch={setSearch}
            placeholder="Search currencies..."
            count={data.length}
            addLabel="Add Currency"
            onAdd={handleAdd}
          />

          {baseCurrency && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[12px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
              <Icon icon="tabler:coins" className="h-4 w-4 shrink-0" />
              Base currency is <strong>{baseCurrency.code}</strong> ({baseCurrency.name}). Exchange
              rates are against this currency. Click a row to view or update its rate.
            </div>
          )}

          {loading ? (
            <div className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          ) : filteredData.length === 0 ? (
            <EmptyState
              icon="tabler:currency-off"
              text={search ? "No currencies match your search." : "No currencies configured for this company."}
            />
          ) : (
            <div className={tableWrapClass}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead>
                    <tr className={tableHeadRowClass}>
                      <th className="px-4 py-2.5">Currency</th>
                      <th className="px-3 py-2.5">Start Date</th>
                      <th className="px-3 py-2.5 text-right">Exchange Rate</th>
                      <th className="px-3 py-2.5 text-right">Inverted Rate</th>
                      <th className="w-12 px-4 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.map((currency) => {
                      const exchangeRate = Number(currency.exchange_rate);
                      return (
                        <tr
                          key={currency.company_currency_id}
                          onClick={() => handleRowClick(currency)}
                          className={`${tableRowClass} cursor-pointer`}
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <span className="flex h-8 w-12 shrink-0 items-center justify-center rounded-lg bg-emerald-50 font-mono text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                                {currency.code}
                              </span>
                              <span className="font-medium text-black dark:text-slate-100">{currency.name}</span>
                              {currency.is_base && (
                                <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-transparent dark:text-emerald-400">
                                  BASE
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-slate-700 dark:text-slate-300">
                            {formatDisplayDate(currency.effective_date) || "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatNumber(exchangeRate)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {exchangeRate > 0 ? formatNumber(1 / exchangeRate) : ""}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Icon icon="tabler:chevron-right" className="ml-auto h-4 w-4 text-slate-400" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        /* FORM */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode("list");
                  setError(null);
                }}
                disabled={saving}
                className={iconButtonClass}
                title="Back to list"
              >
                <Icon icon="tabler:arrow-left" className="h-4.5 w-4.5" />
              </button>
              <div>
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  {selectedCurrency ? `${currencyCode} – ${currencyName}` : "Add Currency"}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {selectedCurrency
                    ? isEditMode
                      ? "Enter a new rate and the date it starts from."
                      : "Current exchange rate."
                    : "Pick a currency and set its exchange rate."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedCurrency && (
                <button type="button" onClick={openConversionHistory} className={outlineButtonClass}>
                  <Icon icon="tabler:history" className="h-4 w-4 text-emerald-700" />
                  Conversion History
                </button>
              )}
              {!isEditMode ? (
                <button type="button" onClick={() => setIsEditMode(true)} className={outlineButtonClass}>
                  <Icon icon="lucide:pencil" className="h-4 w-4 text-emerald-600" />
                  Edit
                </button>
              ) : (
                <button type="button" onClick={handleSaveCurrency} disabled={saving} className={primaryButtonClass}>
                  <Icon icon={saving ? "svg-spinners:180-ring-with-bg" : "lucide:save"} className="h-4 w-4" />
                  {saving ? "Saving..." : "Save"}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode("list");
                  setError(null);
                }}
                disabled={saving}
                className={outlineButtonClass}
              >
                Cancel
              </button>
            </div>
          </div>

          <section className={`${cardClass} max-w-2xl`}>
            <SectionTitle icon="tabler:arrows-exchange" title="Exchange Rate" />
            <div className="space-y-3">
              <FieldRow label="Currency" required>
                {selectedCurrency ? (
                  <div className="flex items-center gap-2">
                    <input type="text" readOnly value={currencyName} className={inputClass} />
                    <span className="flex h-[34px] shrink-0 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 font-mono text-sm font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-400">
                      {currencyCode}
                    </span>
                  </div>
                ) : (
                  <CurrencyDropdown
                    value={masterCurrencyId}
                    onChange={(value) => setMasterCurrencyId(value || "")}
                    className={inputClass}
                  />
                )}
              </FieldRow>

              <FieldRow label="Exchange Rate" required>
                <NumericTextInput
                  allowDecimals
                  decimalScale={6}
                  value={Number(rate)}
                  disabled={!isEditMode || Boolean(selectedCurrency?.is_base)}
                  onChange={(value) => setRate(value === 0 ? "" : Number(value))}
                  className={`${inputClass} font-mono tabular-nums`}
                />
                {selectedCurrency?.is_base && (
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    The base currency rate is always 1.000000.
                  </p>
                )}
              </FieldRow>

              <FieldRow label="Inverted Rate">
                <input
                  type="text"
                  readOnly
                  value={invertedRate}
                  className={`${inputClass} font-mono tabular-nums text-emerald-700 dark:text-emerald-400`}
                />
              </FieldRow>

              <FieldRow label="Start Date" required>
                <DatePicker
                  value={startDate}
                  onChange={setStartDate}
                  disabled={!isEditMode}
                  className={inputClass}
                />
              </FieldRow>
            </div>
          </section>
        </div>
      )}

      {/* HISTORY MODAL */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeHistory();
          }}
        >
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#11161D]">
            <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600/15 dark:bg-emerald-500/20">
                  <Icon icon="tabler:history" className="text-xl text-emerald-800 dark:text-emerald-400" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    {currencyCode} — Exchange Rate History
                  </h3>
                  <p className="text-[11px] text-slate-500">{currencyName}</p>
                </div>
              </div>
              <button type="button" onClick={closeHistory} className={iconButtonClass} aria-label="Close">
                <Icon icon="tabler:x" className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-4">
              {historyLoading ? (
                <p className="animate-pulse py-10 text-center text-sm text-slate-400">
                  Loading conversion history...
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      { label: "Average inverted rate – previous year(s)", value: avgPrevYears },
                      { label: "Average inverted rate – current year", value: avgCurrentYear },
                    ].map((tile) => (
                      <div
                        key={tile.label}
                        className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 px-3.5 py-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                      >
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">{tile.label}</p>
                        <p className="font-mono text-base font-bold text-emerald-800 dark:text-emerald-400">
                          {tile.value !== null ? formatNumber(tile.value) : "N/A"}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className={tableWrapClass}>
                    <div className="max-h-[400px] overflow-auto">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead className="sticky top-0">
                          <tr className={tableHeadRowClass}>
                            <th className="px-4 py-2.5">Start Date</th>
                            <th className="px-3 py-2.5 text-right">Exchange Rate</th>
                            <th className="px-3 py-2.5 text-right">Inverted Rate</th>
                            <th className="px-4 py-2.5">Created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {historyData.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="p-8 text-center text-sm text-slate-400">
                                No exchange rate history found.
                              </td>
                            </tr>
                          ) : (
                            historyData.map((item) => (
                              <tr key={item.id} className={tableRowClass}>
                                <td className="px-4 py-2.5 tabular-nums">{formatDisplayDate(item.effective_date)}</td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(item.rate)}</td>
                                <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                  {formatNumber(item.inverted_exchange_rate)}
                                </td>
                                <td className="px-4 py-2.5 tabular-nums text-slate-600 dark:text-slate-400">
                                  {item.created_at ? format(new Date(item.created_at), "dd/MM/yyyy HH:mm") : ""}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
