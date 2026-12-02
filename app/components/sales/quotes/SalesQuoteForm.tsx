// app/components/sales/quotes/SalesQuoteForm.tsx

"use client";

import React, { useMemo } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import { useLoader } from "@/app/context/LoaderContext";

import { SalesQuote } from "@/types/sales-quote";

import SalesQuoteLines from "./SalesQuoteLines";
import { OrderFormTabs } from "./OrderFormTabs";

import NumericTextInput from "@/components/ui/NumericTextInput";
import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { PurchaseOrderLookupItem } from "../../shared/modals/PurchaseOrderLookupModal";
import SalespersonLookupModal, {
  Employee,
} from "../../shared/modals/SalespersonLookupModal";

import CustomerLookupModal, {
  CustomerLookupItem,
} from "../orders/CustomerLookupModal";
import CustomerDeliveryLocationModal from "../orders/CustomerDeliveryLocationModal";

import { validateSalesQuote } from "./utils/salesQuote.validation";

import { calculateSalesQuoteFinancials } from "./utils/salesQuote.calculations";

import { useSalesQuoteState, TabType } from "./hooks/useSalesQuoteState";
import { useSalesQuoteData } from "./hooks/useSalesQuoteData";

type Props = {
  slug: string;
  id?: string;
  isReadOnly?: boolean;
};

export const SalesQuoteForm: React.FC<Props> = ({
  slug,
  id,
  isReadOnly = false,
}) => {
  const router = useRouter();
  const { data: session } = useSession();
  const { show, hide } = useLoader();

  const baseCurrencyCode = session?.user?.base_currency_code || "GBP";
  const [converting, setConverting] = React.useState(false);
  const [showConvertModal, setShowConvertModal] = React.useState(false);

  const {
    activeTab,
    setActiveTab,
    saving,
    setSaving,
    validationErrors,
    setValidationErrors,
    customerSelectionSource,
    setCustomerSelectionSource,
    showCustomerChangeModal,
    setShowCustomerChangeModal,
    customerModalOpen,
    setCustomerModalOpen,
    locationModalOpen,
    setLocationModalOpen,
    SalesPersonModalOpen,
    setSalesPersonModalOpen,
    POModalOpen,
    setPOModalOpen,
    isEditMode,
    setIsEditMode,
    masterData,
    setMasterData,
    quote,
    setQuote,
    primaryAddress,
    setPrimaryAddress,
    billingAddress,
    setBillingAddress,
    shippingAddress,
    setShippingAddress,
    lines,
    setLines,
    currencyConfig,
    setCurrencyConfig,
  } = useSalesQuoteState({ id, isReadOnly, baseCurrencyCode });

  const isUpdateMode = !!id;

  const { refreshLines } = useSalesQuoteData({
    id,
    showLoader: show,
    hideLoader: hide,
    setQuote,
    setLines,
    setPrimaryAddress,
    setBillingAddress,
    setShippingAddress,
    setCurrencyConfig,
    setMasterData,
  });

  const isCompleted =
    quote.status === "expired" || quote.status === "converted";
  const isFormDisabled = !isEditMode || isCompleted;

  const selectedCurrency = useMemo(() => {
    return (
      masterData?.currencies.find((c) => c.id === currencyConfig.currency_id) ??
      null
    );
  }, [currencyConfig.currency_id, masterData]);

  const financials = useMemo(() => {
    return calculateSalesQuoteFinancials(lines, currencyConfig.exchange_rate);
  }, [lines, currencyConfig.exchange_rate]);

  const hasSelectedLineItem = useMemo(() => {
    return lines.some((line) => !!line.item_id || !!line.gl_account_id);
  }, [lines]);

  const handleGeneralCustomerSelection = () => {
    setCustomerSelectionSource("general");
    if (hasSelectedLineItem) {
      setShowCustomerChangeModal(true);
      return;
    }
    setCustomerModalOpen(true);
  };

  const handleInvoicingCustomerSelection = () => {
    setCustomerSelectionSource("invoicing");
    if (hasSelectedLineItem) {
      setShowCustomerChangeModal(true);
      return;
    }
    setCustomerModalOpen(true);
  };

  const handleShippingAgentSelection = () => {
    setCustomerSelectionSource("shipping_agent");
    setCustomerModalOpen(true);
  };

  const handleConfirmCustomerChange = () => {
    setLines([]);
    setShowCustomerChangeModal(false);
    setCustomerModalOpen(true);
    toast.info(
      "Sales Quote lines have been cleared. Please select a customer.",
    );
  };

  const handleCancelCustomerChange = () => {
    setShowCustomerChangeModal(false);
  };

  const handleCustomerSelect = (customer: CustomerLookupItem) => {
    if (customerSelectionSource === "invoicing") {
      setQuote((prev) => ({
        ...prev,
        bill_to_customer_id: customer.id,
        bill_to_customer_no: customer.customer_code,
        bill_to_customer_name: customer.name,
      }));

      if (customer.billing_address) setBillingAddress(customer.billing_address);
      setCustomerModalOpen(false);
      return;
    }

    if (customerSelectionSource === "shipping_agent") {
      setQuote((prev) => ({
        ...prev,
        shipping_agent: `${customer.customer_code} - ${customer.name}`,
      }));
      setCustomerModalOpen(false);
      return;
    }

    const customerPostingGroup = customer.posting_group?.trim();

    if (!customerPostingGroup) {
      const errorMessage = `Posting group does not exist for customer "${customer.name}". Please assign a posting group to the customer.`;

      setValidationErrors([errorMessage]);
      toast.error(errorMessage);

      return;
    }

    // Find customer's payment terms in master data
    const selectedPaymentTerm = masterData?.paymentTerms.find(
      (term) => String(term.id) === String(customer.payment_terms),
    );

    const calculateDueDate = (orderDate: string, days = 0) => {
      if (!orderDate) return "";

      const date = new Date(orderDate);
      date.setDate(date.getDate() + Number(days));

      return date.toISOString().split("T")[0];
    };

    // Calculate due date based on order date + payment term days
    const calculatedDueDate =
      quote.order_date && selectedPaymentTerm
        ? calculateDueDate(quote.order_date, selectedPaymentTerm.days)
        : quote.due_date;

    setQuote((prev) => ({
      ...prev,
      customer_id: customer.id,
      customer_no: customer.customer_code,
      customer_name: customer.name,
      bill_to_customer_id: customer.id,
      bill_to_customer_no: customer.customer_code,
      bill_to_customer_name: customer.name,
      email: customer.email || prev.email,
      customer_posting_group_id: customer.posting_group || "",
      vat_business_posting_group_id: customer.posting_group || "",
      anonymous_customer: customer.anonymous_customer ?? false,
      salesperson: customer.salesperson_code || "",
      contact_person: customer.finance_contact_person || "",
      phone: customer.phone || "",
      payable_bank: customer.payable_bank || "",
      payment_terms_id: customer.payment_terms || "",
      due_date: calculatedDueDate,
      payment_method_id: customer.payment_method || "",
    }));

    if (customer.primary_address) setPrimaryAddress(customer.primary_address);
    if (customer.billing_address) setBillingAddress(customer.billing_address);
    if (customer.shipping_address)
      setShippingAddress(customer.shipping_address);

    if (customer.currency_id) {
      const matchedCurr = masterData?.currencies.find(
        (c) => c.id === customer.currency_id,
      );
      setCurrencyConfig({
        currency_id: customer.currency_id,
        exchange_rate: matchedCurr?.exchange_rate || 1,
      });
    }

    setCustomerModalOpen(false);
  };

  const handlePurchaseOrderSelection = () => {
    setPOModalOpen(true);
  };

  const handleSalesPersonSelection = () => {
    setSalesPersonModalOpen(true);
  };

  const handleSalesPersonSelect = (emp: Employee) => {
    setQuote((prev) => ({
      ...prev,
      salesperson: `${emp.employee_code}-${emp.display_name}`,
    }));
    setSalesPersonModalOpen(false);
  };

  const updateOrderField = <K extends keyof SalesQuote>(
    field: K,
    value: SalesQuote[K],
  ) => {
    setQuote((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    const errors = validateSalesQuote(quote, lines, currencyConfig.currency_id);
    setValidationErrors(errors);

    if (errors.length > 0) {
      toast.error("Please resolve validation errors before saving.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    show("Saving Record...");

    try {
      setSaving(true);
      setValidationErrors([]);

      const isNew = !id || id === "new";

      const payload = {
        quote: {
          ...quote,
          ...currencyConfig,
          subtotal: financials.amount,
          vat_amount: financials.vat,
          total_amount: financials.amountInclVat,
        },
        primary_address: primaryAddress,
        billing_address: billingAddress,
        shipping_address: shippingAddress,
        lines,
      };

      const res = await fetch(
        isNew ? "/api/sales/sales-quotes" : `/api/sales/sales-quotes/${id}`,
        {
          method: isNew ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      const result = await res.json();
      if (!res.ok) {
        throw new Error(
          result.error || "Execution error writing back sales records.",
        );
      }

      toast.success(!isNew ? "Sales Quote Updated" : "Sales Quote Created");
      const targetId = !isNew ? id : result?.data?.id;

      if (targetId) {
        await refreshLines(targetId);
      }

      if (!isNew) {
        setIsEditMode(false);
        router.refresh();
      } else if (result?.data?.id) {
        router.replace(`/${slug}/sales/quotes/${result.data.id}/edit`);
      }
    } catch (err) {
      console.error(err);
      if (err instanceof Error) setValidationErrors([err.message]);
    } finally {
      setSaving(false);
      hide();
    }
  };

  /* const handleConvertToSalesOrder = async () => {
    // 1. Check if record exists in DB
    if (!id || id === "new") {
      toast.error("Please save the sales quote first before converting.");
      return;
    }

    // 2. Validate quote fields and lines
    const errors = validateSalesQuote(quote, lines, currencyConfig.currency_id);
    setValidationErrors(errors);

    if (errors.length > 0) {
      toast.error("Please resolve validation errors before converting.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    show("Converting to Sales Order...");

    try {
      setConverting(true);
      setValidationErrors([]);

      const res = await fetch(`/api/sales/sales-quotes/${id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const result = await res.json();

      if (!res.ok) {
        throw new Error(
          result.error || "Failed to convert quote to sales order.",
        );
      }

      toast.success(
        result.message || "Quote successfully converted to Sales Order!",
      );

      // Redirect to the newly created Sales Order edit/view screen or order list
      const createdOrderId = result.data?.id;
      if (createdOrderId) {
        router.push(`/${slug}/sales/orders/${createdOrderId}/edit`);
      } else {
        router.push(`/${slug}/sales/orders`);
      }
    } catch (err) {
      console.error("Conversion Error:", err);
      if (err instanceof Error) {
        setValidationErrors([err.message]);
        toast.error(err.message);
      }
    } finally {
      setConverting(false);
      hide();
    }
  }; */

  // 1. Validates requirements and triggers confirmation modal
  const handleInitiateConversion = () => {
    if (!id || id === "new") {
      toast.error("Please save the sales quote first before converting.");
      return;
    }

    const errors = validateSalesQuote(quote, lines, currencyConfig.currency_id);
    setValidationErrors(errors);

    if (errors.length > 0) {
      toast.error("Please resolve validation errors before converting.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    setShowConvertModal(true);
  };

  // 2. Executes API request after user confirmation
  const handleConfirmConversion = async () => {
    setShowConvertModal(false);
    show("Converting to Sales Order...");

    try {
      setConverting(true);
      setValidationErrors([]);

      const res = await fetch(`/api/sales/sales-quotes/${id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const result = await res.json();

      if (!res.ok) {
        throw new Error(
          result.error || "Failed to convert quote to sales order.",
        );
      }

      toast.success(
        result.message || "Quote successfully converted to Sales Order!",
      );

      const createdOrderId = result.data?.id;
      if (createdOrderId) {
        router.push(`/${slug}/sales/orders/${createdOrderId}/edit`);
      } else {
        router.push(`/${slug}/sales/orders`);
      }
    } catch (err) {
      console.error("Conversion Error:", err);
      if (err instanceof Error) {
        setValidationErrors([err.message]);
        toast.error(err.message);
      }
    } finally {
      setConverting(false);
      hide();
    }
  };

  const inputNotesStyle =
    "w-full min-h-[64px] rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  const inputStyle =
    "w-full col-span-8 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";
  const inputDateStyle =
    "w-full col-span-8 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  const labelStyle =
    "block col-span-4 truncate text-xs font-medium text-slate-600 dark:text-slate-400";

  const btnBase =
    "flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const btnPrimary = `${btnBase} bg-emerald-800 text-white hover:bg-emerald-900`;
  const btnOutline = `${btnBase} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

  const TAB_META: Record<"general" | "invoicing" | "shipping", { label: string; icon: string }> = {
    general: { label: "General", icon: "tabler:info-circle" },
    invoicing: { label: "Invoicing", icon: "tabler:file-invoice" },
    shipping: { label: "Shipping", icon: "tabler:truck-delivery" },
  };

  const docNo = quote.quote_no;
  const currencyCode = selectedCurrency?.code || baseCurrencyCode;
  const money = (n: number) =>
    n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
            <Icon icon="tabler:file-dollar" className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <Breadcrumbs
              items={[
                {
                  label: "Sales Quotes",
                  href: `/${slug}/sales/quotes`,
                },
                { label: docNo || "New" },
              ]}
            />
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Sales Quote
              </h1>
              {docNo && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                  #{docNo}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                  isCompleted
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                    : isUpdateMode
                      ? "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                      : "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isCompleted
                      ? "bg-emerald-500"
                      : isUpdateMode
                        ? "bg-amber-500"
                        : "bg-sky-500"
                  }`}
                />
                {isCompleted ? (quote.status === "converted" ? "Converted" : "Expired") : isUpdateMode ? "Open" : "New"}
              </span>
              {isUpdateMode && isEditMode && !isCompleted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-400">
                  <Icon icon="tabler:pencil" className="h-3.5 w-3.5" />
                  Editing
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Header actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!isCompleted && id && (
            <button
              type="button"
              onClick={handleInitiateConversion}
              disabled={saving || converting}
              className={`${btnBase} border border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}
            >
              <Icon icon="tabler:transform" className="h-4.5 w-4.5" />
              {converting ? "Converting..." : "Convert to Sales Order"}
            </button>
          )}

          {!isCompleted &&
            (!isEditMode ? (
              <button
                type="button"
                onClick={() => setIsEditMode(true)}
                className={btnPrimary}
              >
                <Icon icon="tabler:edit" className="h-4.5 w-4.5" />
                Edit
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || converting}
                className={btnPrimary}
              >
                <Icon icon="tabler:device-floppy" className="h-4.5 w-4.5" />
                {saving ? "Saving..." : "Save"}
              </button>
            ))}

          <button
            type="button"
            onClick={() => router.push(`/${slug}/sales/quotes`)}
            disabled={converting}
            className={btnOutline}
          >
            <Icon icon="tabler:x" className="h-4.5 w-4.5" />
            {isEditMode && !isCompleted ? "Cancel" : "Close"}
          </button>
        </div>
      </div>

      {validationErrors.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/40">
          <Icon
            icon="tabler:alert-triangle"
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400"
          />
          <div className="flex-1 space-y-1">
            {validationErrors.map((err, idx) => (
              <p
                key={idx}
                className="text-xs font-medium text-red-700 dark:text-red-300"
              >
                {err}
              </p>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setValidationErrors([])}
            className="rounded-md p-0.5 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/40"
            title="Dismiss"
          >
            <Icon icon="tabler:x" className="h-4 w-4" />
          </button>
        </div>
      )}

      {isCompleted && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:from-emerald-950/40 dark:to-transparent dark:text-emerald-200">
          <span className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Icon icon="tabler:lock" className="h-4.5 w-4.5" />
            </span>
            <span>
              This sales quote is{" "}
              <strong>
                {quote.status === "converted" ? "converted to a sales order" : "expired"}
              </strong>{" "}
              and can&apos;t be edited.
            </span>
          </span>
          <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
            Read only
          </span>
        </div>
      )}

      {/* Header tabs card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-col gap-2 border-b border-slate-200/90 px-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div className="no-scrollbar flex gap-1 overflow-x-auto">
            {(["general", "invoicing", "shipping"] as TabType[]).map((tab) => {
              const active = activeTab === tab;
              const meta = TAB_META[tab as keyof typeof TAB_META];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
                    active
                      ? "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon
                    icon={meta.icon}
                    className={`h-4.5 w-4.5 ${
                      active
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400"
                    }`}
                  />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4">
          <OrderFormTabs
            activeTab={activeTab}
            quote={quote}
            primaryAddress={primaryAddress}
            setPrimaryAddress={setPrimaryAddress}
            billingAddress={billingAddress}
            setBillingAddress={setBillingAddress}
            shippingAddress={shippingAddress}
            setShippingAddress={setShippingAddress}
            currencyConfig={currencyConfig}
            setCurrencyConfig={setCurrencyConfig}
            masterData={masterData}
            updateField={updateOrderField}
            onGeneralCustomerSelect={handleGeneralCustomerSelection}
            onInvoicingCustomerSelect={handleInvoicingCustomerSelection}
            setLocationModalOpen={setLocationModalOpen}
            onPurchaseOrderSelect={handlePurchaseOrderSelection}
            onShippingAgentSelect={handleShippingAgentSelection}
            setSalesPersonModalOpen={handleSalesPersonSelection}
            labelStyle={labelStyle}
            inputStyle={inputStyle}
            inputDateStyle={inputDateStyle}
            isReadOnly={isFormDisabled}
          />
        </div>
      </div>

      {/* Lines card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="p-4">
          <SalesQuoteLines
            lines={lines}
            setLines={setLines}
            isReadonly={isFormDisabled}
            salesQuote={quote}
            refreshLines={() => refreshLines(quote.id)}
          />
        </div>

        {/* Notes + totals */}
        <div className="grid grid-cols-1 gap-4 border-t border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/30 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-5">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon icon="tabler:lock" className="h-3.5 w-3.5 text-slate-400" />
                Internal Notes
              </label>
              <textarea
                placeholder="Notes for your team only"
                disabled={isFormDisabled}
                className={`${inputNotesStyle} font-mono`}
                value={quote.internal_notes || ""}
                onChange={(e) =>
                  updateOrderField("internal_notes", e.target.value)
                }
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon icon="tabler:world" className="h-3.5 w-3.5 text-sky-500" />
                External Notes
              </label>
              <textarea
                placeholder="Notes shown to the customer"
                disabled={isFormDisabled}
                className={`${inputNotesStyle} border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30`}
                value={quote.notes || ""}
                onChange={(e) => updateOrderField("notes", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-[#11161D] lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon icon="tabler:arrows-exchange" className="h-4 w-4 text-emerald-600" />
                Conversion Rate
              </span>
              <NumericTextInput
                value={Number(currencyConfig.exchange_rate) || 1}
                allowDecimals={true}
                decimalScale={6}
                disabled={isFormDisabled}
                className={`${inputStyle} max-w-[110px] text-end font-mono`}
                onChange={(val) =>
                  setCurrencyConfig({
                    ...currencyConfig,
                    exchange_rate: Number(val) || 1,
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Incl. VAT (LCY: {baseCurrencyCode})
              </span>
              <span className="min-w-[110px] rounded-md bg-emerald-50 px-2 py-1.5 text-end font-mono text-xs font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                {money(financials.amountInclVatLCY)}
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white font-mono text-xs dark:border-emerald-900 dark:bg-[#11161D] lg:col-span-4">
            <div className="space-y-1.5 p-3">
              {financials.totalDiscount > 0 && (
                <>
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span className="font-sans font-semibold">Original Amount</span>
                    <span>
                      {money(financials.originalAmount)} {currencyCode}
                    </span>
                  </div>
                  <div className="flex justify-between text-amber-600 dark:text-amber-400">
                    <span className="font-sans font-semibold">Discount</span>
                    <span>
                      -{money(financials.totalDiscount)} {currencyCode}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span className="font-sans font-semibold">Amount</span>
                <span>
                  {money(financials.amount)} {currencyCode}
                </span>
              </div>
              <div className="flex justify-between text-slate-700 dark:text-slate-300">
                <span className="font-sans font-semibold">VAT</span>
                <span>
                  {money(financials.vat)} {currencyCode}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between bg-gradient-to-r from-emerald-700 to-emerald-800 px-3 py-2.5 text-white">
              <span className="font-sans text-sm font-semibold">
                Amount Incl. VAT
              </span>
              <span className="text-base font-bold">
                {money(financials.amountInclVat)} {currencyCode}
              </span>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 border-t border-slate-200/90 px-4 py-2.5 text-xs font-medium text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-500" />
            Partially Reserved
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Reserved Stock
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
            Dispatched Stock
          </span>
        </div>
      </div>

      <GeneralConfirmModal
        isOpen={showCustomerChangeModal}
        title="Change Customer"
        message="This sales quote contains line items. All line items must be deleted before the customer can be changed. Do you want to delete the existing line items and continue?"
        onConfirm={handleConfirmCustomerChange}
        onCancel={handleCancelCustomerChange}
        loading={false}
      />

      <GeneralConfirmModal
        isOpen={showConvertModal}
        title="Convert to Sales Order"
        message="Are you sure you want to convert this Sales Quote into an active Sales Order? This action will update the quote status and create a new Sales Order."
        onConfirm={handleConfirmConversion}
        onCancel={() => setShowConvertModal(false)}
        loading={converting}
      />

      {customerModalOpen && (
        <CustomerLookupModal
          open={customerModalOpen}
          onClose={() => setCustomerModalOpen(false)}
          onSelect={handleCustomerSelect}
        />
      )}

      {SalesPersonModalOpen && (
        <SalespersonLookupModal
          open={SalesPersonModalOpen}
          onClose={() => setSalesPersonModalOpen(false)}
          onSelect={handleSalesPersonSelect}
        />
      )}

      {locationModalOpen && (
        <CustomerDeliveryLocationModal
          open={locationModalOpen}
          customerId={quote.customer_id}
          onClose={() => setLocationModalOpen(false)}
          onSelect={(selectedLocation) => {
            setShippingAddress({
              name: selectedLocation.name,
              address_1: selectedLocation.address_1,
              address_2: selectedLocation.address_2,
              city: selectedLocation.city,
              county: selectedLocation.county,
              postcode: selectedLocation.postcode,
              country: selectedLocation.country,
              contact_person: selectedLocation.contact_person,
              phone: selectedLocation.phone,
              email: selectedLocation.email,
            });
          }}
        />
      )}
    </div>
  );
};
