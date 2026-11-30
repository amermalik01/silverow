// app/components/setup/general/company/tabs/FinancialSettingsTab.tsx

"use client";

import React, { useState, useEffect } from "react";
import { DatePicker } from "@/components/ui/date-picker";
import { format, parseISO } from "date-fns";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import {
  FieldRow,
  SectionTitle,
  cardClass,
  errorInputClass,
  inputClass,
  outlineButtonClass,
  primaryButtonClass,
} from "./setupKit";

export interface FinancialSettingsData {
  business_type: string;
  is_wholesaler: boolean;
  financial_year_start_date: string;
  financial_year_end_date: string;
  date_of_incorporation: string;
  company_reg_no: string;
  vat_scheme: string;
  vat_reg_no: string;
  vat_submission_freq: string;
}

interface FinancialSettingsTabProps {
  initialData?: Partial<FinancialSettingsData>;
  onSave?: (data: FinancialSettingsData) => void;
  onCancel?: () => void;
}

export default function FinancialSettingsTab({
  initialData,
  onSave,
  onCancel,
}: FinancialSettingsTabProps) {
  const [formData, setFormData] = useState<FinancialSettingsData>({
    business_type: initialData?.business_type || "limited_company",
    is_wholesaler: initialData?.is_wholesaler ?? false,
    financial_year_start_date: initialData?.financial_year_start_date || "",
    financial_year_end_date: initialData?.financial_year_end_date || "",
    date_of_incorporation: initialData?.date_of_incorporation || "",
    company_reg_no: initialData?.company_reg_no || "",
    vat_scheme: initialData?.vat_scheme || "no_vat",
    vat_reg_no: initialData?.vat_reg_no || "",
    vat_submission_freq: initialData?.vat_submission_freq || "",
  });

  const [loading, setLoading] = useState(!initialData);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /* Last saved values, for Reset */
  const [savedData, setSavedData] = useState<FinancialSettingsData | null>(null);

  // Sync props or fetch default financial settings if missing
  useEffect(() => {
    if (initialData) {
      setFormData((prev) => ({ ...prev, ...initialData }));
      setLoading(false);
    } else {
      fetch("/api/setup/general/financial")
        .then((res) => {
          if (!res.ok) throw new Error("Failed to load financial settings.");
          return res.json();
        })
        .then((data) => {
          if (data) {
            setFormData(data);
            setSavedData(data);
          }
        })
        .catch(() => {
          // Fallback or ignore if endpoint isn't ready
        })
        .finally(() => setLoading(false));
    }
  }, [initialData]);

  const handleChange = <K extends keyof FinancialSettingsData>(
    field: K,
    value: FinancialSettingsData[K],
  ) => {
    setFormData((prev) => {
      const updated = { ...prev, [field]: value };

      // Clear VAT details when switching to "no_vat"
      if (field === "vat_scheme" && value === "no_vat") {
        updated.vat_reg_no = "";
        updated.vat_submission_freq = "";
      }

      return updated;
    });

    // Clear inline error on field change
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: "" }));
    }
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.business_type) {
      newErrors.business_type = "Business Type is required.";
    }

    // Financial Year Dates Validation
    if (!formData.financial_year_start_date) {
      newErrors.financial_year_start_date = "Start date is required.";
    }

    if (!formData.financial_year_end_date) {
      newErrors.financial_year_end_date = "End date is required.";
    }

    if (
      formData.financial_year_start_date &&
      formData.financial_year_end_date
    ) {
      const start = new Date(formData.financial_year_start_date);
      const end = new Date(formData.financial_year_end_date);

      if (end <= start) {
        newErrors.financial_year_end_date =
          "End date must be after start date.";
      }
    }

    // Date of Incorporation Validation (Cannot be in the future)
    if (formData.date_of_incorporation) {
      const incDate = new Date(formData.date_of_incorporation);
      const today = new Date();

      if (incDate > today) {
        newErrors.date_of_incorporation =
          "Incorporation date cannot be in the future.";
      }
    }

    // VAT Registration Number check if VAT scheme is active
    if (formData.vat_scheme === "standard" && !formData.vat_reg_no.trim()) {
      newErrors.vat_reg_no = "VAT Reg. No. is required for Standard scheme.";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setSaving(true);

    try {
      if (onSave) {
        await onSave(formData);
      } else {
        const res = await fetch("/api/setup/general/financial", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(formData),
        });

        if (!res.ok) throw new Error("Failed to save financial settings.");
      }

      toast.success("Financial settings saved successfully.");
      setSavedData(formData);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSaving(false);
    }
  };

  const isVatDisabled =
    formData.vat_scheme === "no_vat" || !formData.vat_scheme;

  const handleReset = () => {
    if (savedData) setFormData(savedData);
    setErrors({});
    onCancel?.();
  };

  /* Length of the financial year in months (for the badge) */
  const yearMonths = (() => {
    if (!formData.financial_year_start_date || !formData.financial_year_end_date) return null;
    const s = parseISO(formData.financial_year_start_date);
    const e = parseISO(formData.financial_year_end_date);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return null;
    return Math.round((e.getTime() - s.getTime()) / (86_400_000 * 30.44));
  })();

  const dateField = (
    key: "financial_year_start_date" | "financial_year_end_date" | "date_of_incorporation",
    maxDate?: Date,
  ) => (
    <DatePicker
      value={formData[key] ? parseISO(formData[key]) : undefined}
      onChange={(date) => handleChange(key, date ? format(date, "yyyy-MM-dd") : "")}
      maxDate={maxDate}
      className={`${inputClass} ${errors[key] ? errorInputClass : ""}`}
    />
  );

  if (loading) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-40 rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-32 rounded-xl bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500 dark:text-slate-400">
          Legal and tax details used for accounting periods and VAT returns.
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleReset} disabled={saving} className={outlineButtonClass}>
            <Icon icon="tabler:arrow-back-up" className="h-4 w-4" />
            Reset
          </button>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            <Icon icon={saving ? "svg-spinners:180-ring-with-bg" : "lucide:save"} className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Business */}
        <section className={cardClass}>
          <SectionTitle icon="tabler:briefcase" title="Business" />
          <div className="space-y-3">
            <FieldRow label="Business Type" required error={errors.business_type}>
              <select
                value={formData.business_type}
                onChange={(e) => handleChange("business_type", e.target.value)}
                className={`${inputClass} ${errors.business_type ? errorInputClass : ""}`}
              >
                <option value="">Select Business Type</option>
                <option value="sole_trader">Sole Trader</option>
                <option value="partnership">Partnership</option>
                <option value="limited_company">Limited Company (Ltd)</option>
                <option value="public_limited_company">Public Limited Company (PLC)</option>
                <option value="limited_liability_partnership">Limited Liability Partnership (LLP)</option>
              </select>
            </FieldRow>

            <FieldRow label="Wholesaler">
              <button
                type="button"
                role="switch"
                aria-checked={formData.is_wholesaler}
                onClick={() => handleChange("is_wholesaler", !formData.is_wholesaler)}
                className="inline-flex items-center gap-2 text-sm font-medium"
              >
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                    formData.is_wholesaler
                      ? "border-emerald-600 bg-emerald-600"
                      : "border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-2xs transition-transform ${
                      formData.is_wholesaler ? "translate-x-4.5" : "translate-x-0.5"
                    }`}
                  />
                </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {formData.is_wholesaler ? "Yes" : "No"}
                </span>
              </button>
            </FieldRow>

            <FieldRow label="Company Reg. No.">
              <input
                type="text"
                value={formData.company_reg_no}
                onChange={(e) => handleChange("company_reg_no", e.target.value)}
                placeholder="e.g. 12907830 (if applicable)"
                className={inputClass}
              />
            </FieldRow>

            <FieldRow label="Date of Incorporation" error={errors.date_of_incorporation}>
              {dateField("date_of_incorporation", new Date())}
            </FieldRow>
          </div>
        </section>

        <div className="space-y-4">
          {/* Financial year */}
          <section className={cardClass}>
            <SectionTitle
              icon="tabler:calendar-stats"
              title="Financial Year"
              extra={
                yearMonths ? (
                  <span className="rounded-full border border-emerald-200/70 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-400">
                    {yearMonths} months
                  </span>
                ) : null
              }
            />
            <div className="space-y-3">
              <FieldRow label="Start Date" required error={errors.financial_year_start_date}>
                {dateField("financial_year_start_date")}
              </FieldRow>
              <FieldRow label="End Date" required error={errors.financial_year_end_date}>
                {dateField("financial_year_end_date")}
              </FieldRow>
            </div>
          </section>

          {/* VAT */}
          <section className={cardClass}>
            <SectionTitle icon="tabler:receipt-tax" title="VAT" />
            <div className="space-y-3">
              <FieldRow label="VAT Scheme">
                <select
                  value={formData.vat_scheme}
                  onChange={(e) => handleChange("vat_scheme", e.target.value)}
                  className={inputClass}
                >
                  <option value="no_vat">No VAT</option>
                  <option value="standard">Standard</option>
                </select>
              </FieldRow>
              <FieldRow label="VAT Reg. No." required={!isVatDisabled} error={errors.vat_reg_no}>
                <input
                  type="text"
                  value={formData.vat_reg_no}
                  onChange={(e) => handleChange("vat_reg_no", e.target.value)}
                  disabled={isVatDisabled}
                  placeholder={isVatDisabled ? "Not VAT registered" : "e.g. GB123456789"}
                  className={`${inputClass} ${errors.vat_reg_no ? errorInputClass : ""}`}
                />
              </FieldRow>
              <FieldRow label="Submission Freq.">
                <select
                  value={formData.vat_submission_freq}
                  onChange={(e) => handleChange("vat_submission_freq", e.target.value)}
                  disabled={isVatDisabled}
                  className={inputClass}
                >
                  <option value="">Select frequency</option>
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Annually">Annually</option>
                </select>
              </FieldRow>
            </div>
          </section>
        </div>
      </div>
    </form>
  );
}
