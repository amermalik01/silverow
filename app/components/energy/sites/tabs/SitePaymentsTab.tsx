// app/components/energy/sites/tabs/SitePaymentsTab.tsx
// Site payments: who the schedule is with (one customer or one supplier), how often it is
// paid and the annual amount. The schedule below is kept per year and its rows link to
// posted sales invoices (customer) or purchase invoices (supplier).

"use client";

import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Icon } from "@iconify/react";
import type { SitesFormData, PaymentFrequency, SitePaymentPartyType } from "@/types/sites";

import NumericTextInput from "@/components/ui/NumericTextInput";
import CustomerLookupModal, { type CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import SupplierLookupModal, { type SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
import SitePaymentSchedule from "../components/SitePaymentSchedule";
import {
  siteCardClass,
  siteInputClass,
  siteLabelClass,
  SiteSectionTitle,
  SiteSwitchPill,
} from "../siteStyles";

interface Props {
  site: SitesFormData;
  setSiteRec: Dispatch<SetStateAction<SitesFormData>>;
  errors: Record<string, string>;
  isReadonly?: boolean;
}

const inputClass = siteInputClass;
const labelClass = siteLabelClass;

const FREQUENCY_HINT: Record<PaymentFrequency, string> = {
  MONTHLY: "12 payments a year",
  QUARTERLY: "4 payments a year",
  ANNUALLY: "1 payment a year",
  CUSTOM: "Add payment rows yourself",
};

function FormField({
  label,
  error,
  children,
  alignStart = false,
}: {
  label: string;
  error?: string;
  children: ReactNode;
  alignStart?: boolean;
}) {
  return (
    <div className={`grid grid-cols-3 gap-2 ${alignStart ? "items-start" : "items-center"}`}>
      <label className={`${labelClass} ${alignStart ? "pt-2" : ""}`}>{label}</label>
      <div className="col-span-2">
        {children}
        {error && <p className="mt-1 text-[11px] text-red-500">{error}</p>}
      </div>
    </div>
  );
}

export default function SitePaymentsTab({ site, setSiteRec, errors, isReadonly = false }: Props) {
  const [partyModal, setPartyModal] = useState(false);
  const [pendingType, setPendingType] = useState<SitePaymentPartyType | null>(null);

  const updateSite = <K extends keyof SitesFormData>(key: K, value: SitesFormData[K]) => {
    setSiteRec((prev) => ({ ...prev, [key]: value }));
  };

  const partyType = site.payment_party_type;
  const linkedRows = site.payment_schedules.filter((p) => p.invoice_id).length;

  /** Changing the party (or its type) drops invoice links: they belong to the old party. */
  const applyParty = (type: SitePaymentPartyType | "", id: string, code: string, name: string) => {
    setSiteRec((prev) => {
      const changed = prev.payment_party_type !== type || prev.payment_party_id !== id;
      return {
        ...prev,
        payment_party_type: type,
        payment_party_id: id,
        payment_party_code: code,
        payment_party_name: name,
        payment_schedules: changed
          ? prev.payment_schedules.map((p) =>
              p.invoice_id
                ? { ...p, invoice_type: "", invoice_id: null, invoice_source: null, invoice_no: null }
                : p,
            )
          : prev.payment_schedules,
      };
    });
  };

  const chooseType = (type: SitePaymentPartyType) => {
    if (type === partyType) return;
    if (linkedRows > 0) {
      setPendingType(type);
      return;
    }
    applyParty(type, "", "", "");
  };

  const partyText = site.payment_party_id
    ? [site.payment_party_code, site.payment_party_name].filter(Boolean).join(" – ")
    : "";

  return (
    <div className="space-y-4">
      {/* Payment Configuration */}
      <section className={siteCardClass}>
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <SiteSectionTitle className="mb-0">Payment Configuration</SiteSectionTitle>
          <SiteSwitchPill
            label="Allow partial payments"
            checked={site.allow_partial_payments}
            disabled={isReadonly}
            onChange={(value) => updateSite("allow_partial_payments", value)}
          />
        </div>

        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-3 lg:grid-cols-2">
          <div className="space-y-3">
            <FormField label="Payment With">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                {(
                  [
                    { id: "CUSTOMER", label: "Customer", icon: "tabler:user-dollar", hint: "We receive · sales invoices" },
                    { id: "SUPPLIER", label: "Supplier", icon: "tabler:truck-delivery", hint: "We pay · purchase invoices" },
                  ] as const
                ).map((opt) => {
                  const active = partyType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isReadonly}
                      onClick={() => chooseType(opt.id)}
                      title={opt.hint}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed ${
                        active
                          ? "bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-200 dark:bg-slate-800 dark:text-emerald-300 dark:ring-emerald-800"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      <Icon icon={opt.icon} className="h-4 w-4" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </FormField>

            <FormField
              label={partyType === "SUPPLIER" ? "Supplier" : partyType === "CUSTOMER" ? "Customer" : "Customer / Supplier"}
              error={errors.payment_party_id}
            >
              <button
                type="button"
                disabled={isReadonly || !partyType}
                onClick={() => setPartyModal(true)}
                title={!partyType ? "Choose Customer or Supplier first" : partyText || undefined}
                className={`${inputClass} flex items-center justify-between gap-2 text-left`}
              >
                <span className={`truncate ${partyText ? "" : "text-slate-400"}`}>
                  {partyText || (partyType ? `Select ${partyType === "SUPPLIER" ? "supplier" : "customer"}` : "Choose Customer or Supplier first")}
                </span>
                {!isReadonly && partyType && <Icon icon="tabler:external-link" className="h-4 w-4 shrink-0 text-slate-400" />}
              </button>
            </FormField>

            <FormField label="Payment Frequency">
              <div className="flex items-center gap-2">
                <select
                  value={site.payment_frequency}
                  disabled={isReadonly}
                  onChange={(e) => updateSite("payment_frequency", e.target.value as PaymentFrequency)}
                  className={inputClass}
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="ANNUALLY">Annually</option>
                  <option value="CUSTOM">Custom</option>
                </select>
                <span className="shrink-0 text-[11px] text-slate-500">{FREQUENCY_HINT[site.payment_frequency]}</span>
              </div>
            </FormField>
          </div>

          <div className="space-y-3">
            <FormField label="Annual Amount" error={errors.contract_amount}>
              <NumericTextInput
                allowDecimals
                decimalScale={2}
                min={0}
                disabled={isReadonly}
                value={site.contract_amount ?? 0}
                onChange={(value) => updateSite("contract_amount", value)}
                className={inputClass}
              />
            </FormField>

            <FormField label="Payment Currency">
              <select
                value={site.payment_currency}
                disabled={isReadonly}
                onChange={(e) => updateSite("payment_currency", e.target.value)}
                className={inputClass}
              >
                <option value="GBP">GBP - British Pound</option>
                <option value="EUR">EUR - Euro</option>
                <option value="USD">USD - US Dollar</option>
              </select>
            </FormField>

            <FormField label="Payment Terms / Notes" alignStart>
              <textarea
                rows={2}
                value={site.payment_notes}
                disabled={isReadonly}
                onChange={(e) => updateSite("payment_notes", e.target.value)}
                placeholder="Payment terms or contract notes..."
                className={inputClass}
              />
            </FormField>
          </div>
        </div>
      </section>

      {/* Payment Schedule (per year) */}
      <SitePaymentSchedule site={site} setSiteRec={setSiteRec} errors={errors} isReadonly={isReadonly} />

      {/* Party lookups */}
      {partyModal && partyType === "CUSTOMER" && (
        <CustomerLookupModal
          open={partyModal}
          onClose={() => setPartyModal(false)}
          onSelect={(c: CustomerLookupItem) => {
            applyParty("CUSTOMER", c.id, c.customer_code || "", c.name);
            setPartyModal(false);
          }}
        />
      )}
      {partyModal && partyType === "SUPPLIER" && (
        <SupplierLookupModal
          open={partyModal}
          onClose={() => setPartyModal(false)}
          onSelect={(s: SupplierLookupItem) => {
            applyParty("SUPPLIER", s.id, s.supplier_code || "", s.name);
            setPartyModal(false);
          }}
        />
      )}

      {/* Switching customer <-> supplier drops the invoice links */}
      {pendingType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3 p-6">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600">
                <Icon icon="tabler:link-off" className="text-xl" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Switch to {pendingType === "SUPPLIER" ? "Supplier" : "Customer"}?
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {linkedRows} payment {linkedRows === 1 ? "row is" : "rows are"} linked to{" "}
                  {partyType === "SUPPLIER" ? "purchase" : "sales"} invoices. Switching removes those links (the rows stay).
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/30">
              <button
                type="button"
                onClick={() => setPendingType(null)}
                className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  applyParty(pendingType, "", "", "");
                  setPendingType(null);
                }}
                className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Switch and remove links
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


/* "use client";

import type { Dispatch, SetStateAction } from "react";
import type { SitesFormData, PaymentFrequency } from "@/types/sites";
import { Icon } from "@iconify/react";
import SitePaymentSchedule from "../components/SitePaymentSchedule";

interface Props {
  site: SitesFormData;
  setSiteRec: Dispatch<SetStateAction<SitesFormData>>;
  errors: Record<string, string>;
  isReadonly?: boolean;
}

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 " +
  "text-xs outline-none focus:border-emerald-500 " +
  "focus:ring-1 focus:ring-emerald-500 " +
  "disabled:bg-slate-50 dark:border-slate-700 " +
  "dark:bg-slate-900 dark:disabled:bg-slate-800/50";

export default function SitePaymentsTab({
  site,
  setSiteRec,
  errors,
  isReadonly = false,
}: Props) {
  const updateSite = <K extends keyof SitesFormData>(
    key: K,
    value: SitesFormData[K],
  ) => {
    setSiteRec((prev) => ({ ...prev, [key]: value }));
  };

  const scheduledTotal = site.payment_schedules.reduce(
    (sum, payment) => sum + payment.amount,
    0,
  );

  const contractAmount = site.contract_amount ?? 0;

  return (
    <div className="space-y-7 py-4">
      <section className="space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Icon icon="lucide:wallet" className="text-lg text-emerald-600" />
          <div>
            <h3 className="text-sm font-semibold">Payment Configuration</h3>
            <p className="text-[11px] text-slate-500">
              Configure payment terms and contractual amounts
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium">
              Payment Frequency
            </label>
            <select
              value={site.payment_frequency}
              disabled={isReadonly}
              onChange={(e) =>
                updateSite(
                  "payment_frequency",
                  e.target.value as PaymentFrequency,
                )
              }
              className={inputClass}
            >
              <option value="MONTHLY">Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="ANNUALLY">Annually</option>
              <option value="CUSTOM">Custom</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium">
              Payment Currency
            </label>
            <select
              value={site.payment_currency}
              disabled={isReadonly}
              onChange={(e) => updateSite("payment_currency", e.target.value)}
              className={inputClass}
            >
              <option value="GBP">GBP - British Pound</option>
              <option value="EUR">EUR - Euro</option>
              <option value="USD">USD - US Dollar</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium">
              Contract Amount
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={site.contract_amount ?? ""}
              disabled={isReadonly}
              onChange={(e) =>
                updateSite(
                  "contract_amount",
                  e.target.value === "" ? null : Number(e.target.value),
                )
              }
              className={inputClass}
            />
            {errors["contract_amount"] && (
              <p className="mt-1 text-[11px] text-rose-500">
                {errors["contract_amount"]}
              </p>
            )}
          </div>

          <div className="flex items-end">
            <label className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <input
                type="checkbox"
                checked={site.allow_partial_payments}
                disabled={isReadonly}
                onChange={(e) =>
                  updateSite("allow_partial_payments", e.target.checked)
                }
                className="h-4 w-4 accent-emerald-600"
              />
              <div>
                <p className="text-xs font-semibold">Allow Partial Payments</p>
                <p className="text-[11px] text-slate-500">
                  Accept payments against outstanding balances
                </p>
              </div>
            </label>
          </div>

          <div className="lg:col-span-2">
            <label className="mb-1.5 block text-xs font-medium">
              Payment Terms / Notes
            </label>
            <textarea
              rows={3}
              value={site.payment_notes}
              disabled={isReadonly}
              onChange={(e) => updateSite("payment_notes", e.target.value)}
              className={inputClass}
              placeholder="Enter payment terms, quarterly arrangements or contractual notes..."
            />
          </div>
        </div>
      </section>

      {contractAmount > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium">Contract Schedule Coverage</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Total scheduled amount against contract value
              </p>
            </div>

            <p className="text-sm font-bold tabular-nums">
              {((scheduledTotal / contractAmount) * 100).toFixed(1)}%
            </p>
          </div>

          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div
              className="h-full rounded-full bg-emerald-600"
              style={{
                width: `${Math.min(
                  100,
                  (scheduledTotal / contractAmount) * 100,
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      <SitePaymentSchedule
        site={site}
        setSiteRec={setSiteRec}
        errors={errors}
        isReadonly={isReadonly}
      />
    </div>
  );
}
 */