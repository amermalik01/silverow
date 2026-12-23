// /app/components/sales/returns/SalesReturnForm.tsx

"use client";

import React, { memo, useState, useMemo, useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import NumericTextInput from "@/components/ui/NumericTextInput";
import { useLoader } from "@/app/context/LoaderContext";

import {
  SalesReturn,
  SalesReturnAddress,
  SalesReturnLineUI,
  SalesReturnMasterData,
} from "@/types/sales-return";

import SalesReturnLines, { calculateCnLine } from "./SalesReturnLines";
import { ReturnFormTabs } from "./ReturnFormTabs";
import { useStableCallback } from "@/app/components/purchases/purchase-orders/utils/useStableCallback";

// Tabs re-render only when their own props change (not on every line edit)
const MemoReturnFormTabs = memo(ReturnFormTabs);

import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

import SalespersonLookupModal, {
  Employee,
} from "../../shared/modals/SalespersonLookupModal";

import {
  PurchaseOrderLookupItem,
  PurchaseOrderMultiLookupModal,
} from "../../shared/modals/PurchaseOrderMultiLookupModal";

import {
  validateSalesReturn,
  validateSalesReturnForPosting,
} from "./utils/salesReturn.validation";

import {
  calculateSalesReturnFinancials,
  isSalesReturnFullyReceived,
} from "./utils/salesReturn.calculations";

import { useSalesReturnState } from "./hooks/useSalesReturnState";
import { useSalesReturnData } from "./hooks/useSalesReturnData";
import CustomerLookupModal, {
  CustomerLookupItem,
} from "../orders/CustomerLookupModal";
import CustomerDeliveryLocationModal from "../orders/CustomerDeliveryLocationModal";
import {
  SalesInvoiceLookupItem,
  SalesInvoiceLookupModal,
} from "./SalesInvoiceLookupModal";
import { StockReceiveConfirmModal } from "../../shared/modals/StockReceiveConfirmModal";

type Props = {
  slug: string;
  id?: string;
  isReadOnly?: boolean;
};

type FetchLinesAPIResponse = {
  lines?: SalesReturnLineUI[];
  success?: boolean;
  error?: string;
};

type CustomerSelectionSource = "general" | "invoicing" | "shipping_agent";

type TabType = "general" | "invoicing" | "shipping" | "attachments";

export const SalesReturnForm: React.FC<Props> = ({
  slug,
  id,
  isReadOnly = false,
}) => {
  const router = useRouter();
  const { data: session } = useSession();
  const { show, hide } = useLoader();

  const baseCurrencyCode = session?.user?.base_currency_code || "GBP";

  const state = useSalesReturnState({
    id,
    isReadOnly,
  });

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

    POModalOpen,
    setPOModalOpen,

    SalespersonModalOpen,
    setSalespersonModalOpen,

    isEditMode,
    setIsEditMode,

    isUpdatingStatus,
    setIsUpdatingStatus,

    showReceiveModal,
    setShowReceiveModal,

    showCreditNoteModal,
    setShowCreditNoteModal,

    showReceiveAndPostModal,
    setShowReceiveAndPostModal,

    isPosting,
    setIsPosting,

    masterData,
    setMasterData,

    returnOrder,
    setReturnOrder,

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
  } = state;

  const isUpdateMode = !!id;

  const [SalesPersonModalOpen, setSalesPersonModalOpen] = useState(false);
  const [SIModalOpen, setSIModalOpen] = useState(false);

  // Add states for modal control
  const [showShipModal, setShowShipModal] = useState(false);
  const [isShipping, setIsShipping] = useState(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const stages = masterData?.stages ?? [];

  const isLoadingStages = !masterData;

  const isCompleted =
    returnOrder.status === "completed" || returnOrder.status === "POSTED";

  const isFormDisabled = !isEditMode || isCompleted;

  useSalesReturnData({
    id,
    setReturnOrder,
    setLines,
    setPrimaryAddress,
    setBillingAddress,
    setShippingAddress,
    setCurrencyConfig,
    setMasterData,
    show,
    hide,
  });

  const selectedCurrency = useMemo(() => {
    return (
      masterData?.currencies.find(
        (currency) => currency.id === currencyConfig.currency_id,
      ) ?? null
    );
  }, [masterData, currencyConfig.currency_id]);

  const financials = useMemo(
    () =>
      calculateSalesReturnFinancials(
        lines,
        Number(currencyConfig.exchange_rate),
      ),
    [lines, currencyConfig.exchange_rate],
  );

  const hasSelectedLineItem = useMemo(
    () => lines.some((line) => !!line.item_id || !!line.gl_account_id),
    [lines],
  );

  const isFullyReceived = useMemo(
    () => isSalesReturnFullyReceived(lines),
    [lines],
  );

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
      "Credit note lines have been cleared. Please select a customer.",
    );
  };

  const handleCancelCustomerChange = () => {
    setShowCustomerChangeModal(false);
  };

  const handleCustomerSelect = (customer: CustomerLookupItem) => {
    if (customerSelectionSource === "invoicing") {
      setReturnOrder((prev) => ({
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
      setReturnOrder((prev) => ({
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
      returnOrder.credit_note_date && selectedPaymentTerm
        ? calculateDueDate(
            returnOrder.credit_note_date,
            selectedPaymentTerm.days,
          )
        : returnOrder.due_date;

    setReturnOrder((prev) => ({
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

      contact: customer.finance_contact_person || "",
      receivable_bank: customer.payable_bank || "",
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

  const handleSelectPurchaseOrders = (
    selectedOrders: PurchaseOrderLookupItem[],
  ) => {
    const codes = selectedOrders.map((o) => o.order_no).join(", ");
    setReturnOrder((prev) => ({
      ...prev,
      link_to_po: codes,
    }));
    setPOModalOpen(false);
  };

  const handleSalesPersonSelect = (emp: Employee) => {
    setReturnOrder((prev) => ({
      ...prev,
      salesperson: `${emp.employee_code}-${emp.display_name}`,
    }));
    setSalespersonModalOpen(false);
  };

  const handlePurchaseOrderSelection = () => {
    setPOModalOpen(true);
  };

  const handleSalesPersonSelection = () => {
    setSalesPersonModalOpen(true);
  };

  const handleSelectSalesInvoice = async (invoice: SalesInvoiceLookupItem) => {
    setReturnOrder((prev) => ({
      ...prev,
      sales_invoice: invoice.sales_invoice_no,
      sales_invoice_id: invoice.id,
    }));
    setSIModalOpen(false);

    // Fetch Lines from selected Sales Invoice to allocate stock quantities
    try {
      show("Fetching invoice lines...");
      // const res = await fetch(`/api/sales/sales-orders/${invoice.id}`);
      // This note's own lines don't count as already credited
      const res = await fetch(
        `/api/sales/sales-returns/sales-invoices/${invoice.id}${returnOrder.id ? `?credit_note_id=${returnOrder.id}` : ""}`,
      );

      const payload = await res.json();
      hide();

      if (payload?.success && payload.data) {
        const {
          lines: fetchedRawLines,
          primary_address,
          billing_address,
          shipping_address,
        } = payload.data;

        // Hydrate header addresses if available from PO
        if (primary_address) setPrimaryAddress(primary_address);
        if (billing_address) setBillingAddress(billing_address);
        if (shipping_address) setShippingAddress(shipping_address);

        if (Array.isArray(fetchedRawLines)) {
          const mappedLines: SalesReturnLineUI[] = fetchedRawLines.map(
            (l: SalesReturnLineUI, idx: number) => {
              // const originalQty = Number(l.quantity || 0);
              // const lineAllocations = Array.isArray(l.allocations)
              //   ? l.allocations
              //   : [];

              const originalQty = Number(l.quantity || 0);

              const remainingQty = Number(l.remaining_quantity ?? originalQty);

              const lineAllocations = Array.isArray(l.allocations)
                ? l.allocations
                : [];

              return {
                ...l,
                id: undefined,
                _stableKey:
                  l._stableKey ||
                  `invoice-line-${invoice.id}-${idx}-${crypto.randomUUID()}`,
                line_no: idx + 1,
                sales_invoice_line_id: l.id || l.sales_invoice_line_id,
                line_type: l.line_type || "ITEM",

                item_id: l.item_id,
                item_code: l.item_code || "",
                item_name: l.item_name || l.description || "",
                description: l.description || "",

                warehouse_id: l.warehouse_id || "",
                warehouse_name: l.warehouse_name || "",
                uom_id: l.uom_id || "",
                uom_name: l.uom_name || "",

                gl_account_id: l.gl_account_id,
                account_code: l.account_code,

                // Quantity Controls
                // quantity: originalQty,
                quantity: remainingQty,
                /**
                 * Most that can still be credited (the server checks it too)
                 */
                max_invoice_qty: remainingQty,

                returned_quantity: Number(l.returned_quantity || 0),

                remaining_quantity: remainingQty,

                unit_price: Number(l.unit_price || 0),

                discount_type: l.discount_type || "PERCENT",
                discount_value: Number(l.discount_value || 0),
                discount_amount: Number(l.discount_amount || 0),

                original_amount: Number(
                  l.original_amount ?? originalQty * Number(l.unit_price || 0),
                ),

                vat_percent: Number(l.vat_percent || 0),
                vat_amount: Number(l.vat_amount || 0),
                net_amount: Number(l.net_amount || 0),
                gross_amount: Number(l.gross_amount || 0),

                /**
                 * Keep the original invoice allocations
                 * separately for reference.
                 */
                original_invoice_allocations:
                  l.original_invoice_allocations || [],

                // Tracking & Allocation hydration
                // original_invoice_allocations: lineAllocations,
                allocations: lineAllocations,
                initialAllocations: lineAllocations,
                is_allocated: remainingQty > 0 && lineAllocations.length > 0,
                // returned_quantity: 0,
              };
            },
          );

          // Amounts for the quantity being credited (the invoice's amounts are for its full
          // quantity, so a partly credited invoice was credited too much)
          setLines(
            mappedLines.map((line) => {
              const fullQty = Number(line.max_invoice_qty ?? line.quantity ?? 0);
              const invoiceQty = Number(
                (fetchedRawLines.find((r: SalesReturnLineUI) => r.id === line.sales_invoice_line_id)?.quantity as number) ??
                  fullQty,
              );
              const fixedDiscount =
                line.discount_type === "PERCENT" || !invoiceQty
                  ? line.discount_value
                  : (Number(line.discount_value || 0) * Number(line.quantity || 0)) / invoiceQty;
              return calculateCnLine({ ...line, discount_value: fixedDiscount });
            }),
          );
          toast.success(
            `Imported ${mappedLines.length} line items with batch tracking from Invoice ${invoice.sales_invoice_no}`,
          );
        }
      }
    } catch (err) {
      hide();
      console.error("Failed to load Sales invoice lines:", err);
      toast.error("Error populating lines from Sales invoice.");
    }
  };

  const updateReturnField = <K extends keyof SalesReturn>(
    field: K,
    value: SalesReturn[K],
  ) => {
    setReturnOrder((prev) => ({ ...prev, [field]: value }));
  };

  const validateForm = (includeLines = true): boolean => {
    const errors = validateSalesReturn(
      returnOrder,
      lines,
      currencyConfig.currency_id,
      includeLines,
    );

    setValidationErrors(errors);
    return errors.length === 0;
  };

  const validateBeforePosting = (): boolean => {
    const errors = validateSalesReturnForPosting(lines);

    setValidationErrors(errors);
    return errors.length === 0;
  };

  const refreshLines = async () => {
    if (!returnOrder.id) return;

    try {
      const response = await fetch(
        `/api/sales/sales-returns/${returnOrder.id}/lines`,
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch lines: ${response.statusText}`);
      }

      const data: FetchLinesAPIResponse = await response.json();
      setLines(data.lines ?? []);
    } catch (error) {
      console.error("Error refreshing sales return lines:", error);
    }
  };

  const saveSalesReturn = async (
    requireLines = false,
  ): Promise<string | null> => {
    if (!validateForm(!requireLines)) {
      return null;
    }

    show("Saving Return...");

    try {
      setSaving(true);
      setValidationErrors([]);

      const payload = {
        returnOrder: {
          ...returnOrder,
          ...currencyConfig,
          subtotal: financials.amount,
          vat_amount: financials.vat,
          total_amount: financials.amountInclVat,
        },
        primary_address: primaryAddress,
        billing_address: billingAddress,
        shipping_address: shippingAddress,
        lines,
        allow_empty_lines: requireLines,
      };

      const response = await fetch(
        id ? `/api/sales/sales-returns/${id}` : "/api/sales/sales-returns",
        {
          method: id ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Error saving Credit Note.");
      }

      const targetId = id || result?.data?.id;

      if (!targetId) {
        throw new Error("Credit Note saved, but no ID was returned.");
      }

      toast.success(id ? "Credit Note Updated" : "Credit Note Created");

      setReturnOrder((prev) => ({
        ...prev,
        ...(result?.data || {}),
        id: targetId,
      }));

      if (id && Array.isArray(result?.data?.lines)) {
        // The save response carries the saved lines (ids, names, allocations)
        setLines(result.data.lines);
      } else if (id) {
        await fetchLatestLines(targetId);
      }
      // A new note: the edit page loads it

      return targetId;
    } catch (error) {
      if (error instanceof Error) {
        setValidationErrors([error.message]);
        toast.error(error.message);
      }
      return null;
    } finally {
      setSaving(false);
      hide();
    }
  };

  const fetchLatestLines = async (targetId: string) => {
    try {
      const response = await fetch(
        `/api/sales/sales-returns/${targetId}/lines`,
      );
      if (!response.ok) return;

      const data = await response.json();
      if (data.lines) {
        setLines(data.lines);
      }
    } catch (error) {
      console.error("Failed to re-fetch Credit Note lines:", error);
    }
  };

  const validateBeforeStockAction = (): boolean => {
    const errors = validateSalesReturnForPosting(lines);

    setValidationErrors(errors);

    return errors.length === 0;
  };

  const handleSave = async () => {
    const targetId = await saveSalesReturn(false);

    if (!targetId) return;

    if (id) {
      setIsEditMode(false);
    } else {
      router.replace(`/${slug}/sales/returns/${targetId}/edit`);
    }
  };

  const handleStageClick = async (targetStage: {
    id: string;
    name: string;
  }) => {
    if (!id || isUpdatingStatus || returnOrder.stage_id === targetStage.id)
      return;

    setIsUpdatingStatus(true);
    try {
      const response = await fetch(`/api/sales/sales-returns/${id}/stage`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage_id: targetStage.id }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to update stage");

      setReturnOrder((prev) => ({ ...prev, stage_id: targetStage.id }));
      toast.success(`Moved to stage: ${targetStage.name}`);
      router.refresh();
    } catch (error) {
      console.error("Error updating stage:", error);
      toast.error(
        error instanceof Error ? error.message : "Error updating stage",
      );
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handlePostCreditNoteClick = () => {
    if (!validateBeforePosting()) return;
    setShowCreditNoteModal(true);
  };

  const handlePostCreditNote = async () => {
    if (!id) return;

    if (!validateBeforePosting()) return;

    setIsPosting(true);
    show("Posting Credit Note...");

    try {
      toast.loading("Posting credit note...", {
        id: "action-toast",
      });

      const response = await fetch(
        `/api/sales/sales-returns/${id}/post-invoice`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            customer_id: returnOrder.customer_id,
            reference: returnOrder.reference,
            posting_date:
              returnOrder.posting_date ||
              new Date().toISOString().split("T")[0],
            credit_note_date: returnOrder.credit_note_date,
            financials: financials,
            currency_id: returnOrder.currency_id,
            exchange_rate: returnOrder.exchange_rate,
            returnOrder: returnOrder,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to post Credit Note");
      }

      toast.success("Credit Note posted successfully!", {
        id: "action-toast",
      });

      setShowCreditNoteModal(false);
      router.push(`/${slug}/sales/returns/new`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Error posting credit note",
        {
          id: "action-toast",
        },
      );
    } finally {
      setIsPosting(false);
      hide();
    }
  };

  const handleReceiveStock = async () => {
    if (!id) return;

    if (!validateBeforeStockAction()) {
      return;
    }

    setIsPosting(true);

    show("Saving and Receiving Record...");

    try {
      toast.loading("Processing stock receive...", {
        id: "action-toast",
      });

      const payload = {
        receive: {
          customer_id: returnOrder.customer_id,
          warehouse_id: null, // pass if available on header
          dispatch_date:
            returnOrder.order_date || new Date().toISOString().split("T")[0],
          posting_date:
            returnOrder.posting_date || new Date().toISOString().split("T")[0],
          reference: returnOrder.reference,
          notes: returnOrder.notes,
          currency_id: returnOrder.currency_id,
          exchange_rate: returnOrder.exchange_rate,
        },
      };

      const response = await fetch(`/api/sales/sales-returns/${id}/receive`, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to receive stock");
      }

      toast.success("Stock received successfully!", {
        id: "action-toast",
      });

      setShowReceiveModal(false);

      await refreshLines();

      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Error receiving stock",
        {
          id: "action-toast",
        },
      );
    } finally {
      setIsPosting(false);

      hide();
    }
  };

  /*
   * ------------------------------------------------------------
   * Receive + Post Invoice
   * ------------------------------------------------------------
   */

  const handleReceiveAndPost = async () => {
    if (!id) return;

    if (!validateBeforeStockAction()) {
      return;
    }

    setIsPosting(true);

    show("Receiving Stock & Posting Invoice...");

    try {
      toast.loading("Receiving stock and posting sales invoice...", {
        id: "action-toast",
      });

      const response = await fetch(
        `/api/sales/sales-returns/${id}/receive-and-post`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            customer_id: returnOrder.customer_id,
            customer_invoice_no: returnOrder.reference,
            reference: returnOrder.reference,
            invoice_date: returnOrder.posting_date,
            posting_date: returnOrder.dispatch_date,
            order_date: returnOrder.order_date,
            dispatch_date: returnOrder.dispatch_date,
            financials: financials,
            currency_id: returnOrder.currency_id,
            exchange_rate: returnOrder.exchange_rate,
            order: returnOrder,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Failed to receive stock and post invoice.",
        );
      }

      toast.success("Stock received and invoice posted successfully!", {
        id: "action-toast",
      });

      setShowReceiveAndPostModal(false);
      router.push(`/${slug}/sales/returns/new`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Error processing operation.",
        {
          id: "action-toast",
        },
      );
    } finally {
      setIsPosting(false);

      hide();
    }
  };

  const handlePostInvoiceClick = () => {
    if (!validateBeforeStockAction()) {
      return;
    }

    const allGLAccountLines = lines.every(
      (line) => (line.line_type || "ITEM") === "GL_ACCOUNT",
    );

    if (!isFullyReceived && !allGLAccountLines) {
      setShowReceiveAndPostModal(true);
    } else {
      setShowCreditNoteModal(true);
    }
  };

  const handlePostInvoice = async () => {
    if (!id) return;

    if (!validateBeforeStockAction()) {
      return;
    }

    setIsPosting(true);

    show("Posting Invoice...");

    try {
      toast.loading("Posting sales invoice...", {
        id: "action-toast",
      });

      const response = await fetch(
        `/api/sales/sales-returns/${id}/post-invoice`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            customer_id: returnOrder.customer_id,
            customer_invoice_no: returnOrder.reference,
            reference: returnOrder.reference,
            invoice_date: returnOrder.posting_date,
            posting_date: returnOrder.dispatch_date,
            order_date: returnOrder.order_date,
            dispatch_date: returnOrder.dispatch_date,
            financials: financials,
            currency_id: returnOrder.currency_id,
            exchange_rate: returnOrder.exchange_rate,
            order: returnOrder,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to post sales invoice");
      }

      toast.success("Sales invoice posted!", {
        id: "action-toast",
      });

      setShowCreditNoteModal(false);

      router.push(`/${slug}/sales/returns/new`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Error posting invoice",
        {
          id: "action-toast",
        },
      );
    } finally {
      setIsPosting(false);

      hide();
    }
  };

  // Only the header fields the lines use: header typing doesn't re-render the lines table
  const lineContext = useMemo<Partial<SalesReturn>>(
    () => ({
      id: returnOrder.id,
      customer_id: returnOrder.customer_id,
      sales_invoice_id: returnOrder.sales_invoice_id,
      vat_business_posting_group_id: returnOrder.vat_business_posting_group_id,
    }),
    [returnOrder.id, returnOrder.customer_id, returnOrder.sales_invoice_id, returnOrder.vat_business_posting_group_id],
  );

  // Stable handlers for the memoised children (always run the latest version)
  const stableRefreshLines = useStableCallback(refreshLines);
  const stableUpdateField = useStableCallback(updateReturnField) as typeof updateReturnField;
  const stableGeneralCustomerSelect = useStableCallback(handleGeneralCustomerSelection);
  const stableInvoicingCustomerSelect = useStableCallback(handleInvoicingCustomerSelection);
  const stableShippingAgentSelect = useStableCallback(handleShippingAgentSelection);
  const stableSalesPersonSelect = useStableCallback(handleSalesPersonSelection);

  const inputNotesStyle =
    "w-full min-h-[64px] rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  const inputStyle =
    "w-full col-span-8 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";
  const inputDateStyle =
    "w-full col-span-8 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none transition focus:border-emerald-500 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  const labelStyle =
    "block col-span-4 truncate text-xs font-medium text-slate-600 dark:text-slate-400";

  const btnBase =
    "flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-semibold shadow-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const btnPrimary = `${btnBase} bg-emerald-800 text-white hover:bg-emerald-900`;
  const btnOutline = `${btnBase} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

  const TAB_META: Record<
    "general" | "invoicing" | "shipping" | "attachments",
    { label: string; icon: string }
  > = {
    general: { label: "General", icon: "tabler:info-circle" },
    invoicing: { label: "Invoicing", icon: "tabler:file-invoice" },
    shipping: { label: "Shipping", icon: "tabler:truck-delivery" },
    attachments: { label: "Attachments", icon: "tabler:paperclip" },
  };

  const docNo = returnOrder.credit_note_no;
  const currencyCode = selectedCurrency?.code || baseCurrencyCode;
  const money = (n: number) =>
    n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const currentStage = stages.find((s) => s.id === returnOrder.stage_id);

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          {
            label: "Credit Notes",
            href: `/${slug}/sales/returns`,
          },
          { label: docNo || "New" },
        ]}
      />
      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
            <Icon icon="tabler:receipt-refund" className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Credit Note
              </h1>
              {/* {docNo && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                  #{docNo}
                </span>
              )} */}
              {/* <span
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
                {isCompleted ? "Completed" : isUpdateMode ? currentStage?.name || "Open" : "New"}
              </span> */}
              {isUpdateMode && isEditMode && !isCompleted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-400">
                  <Icon icon="tabler:pencil" className="h-3.5 w-3.5" />
                  Editing
                </span>
              )}
            </div>

            {docNo && (
              <span className="text-xs font-semibold text-slate-500">
                {docNo}
              </span>
            )}
          </div>
        </div>

        {/* Header actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isUpdateMode && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!validateBeforeStockAction()) {
                    return;
                  }

                  setShowReceiveModal(true);
                }}
                disabled={isPosting || isFullyReceived || isCompleted}
                className={`${btnBase} border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`}
              >
                <Icon icon="tabler:package-import" className="h-4.5 w-4.5" />
                Receive Stock
              </button>

              <button
                type="button"
                onClick={handlePostInvoiceClick}
                disabled={isPosting || isCompleted}
                className={`${btnBase} border border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}
              >
                <Icon icon="tabler:send" className="h-4.5 w-4.5" />
                Post Credit Note
              </button>
            </>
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
                disabled={saving}
                className={btnPrimary}
              >
                <Icon icon="tabler:device-floppy" className="h-4.5 w-4.5" />
                {saving ? "Saving..." : "Save"}
              </button>
            ))}

          <button
            type="button"
            onClick={() => router.push(`/${slug}/sales/returns`)}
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
              This credit note is <strong>completed / fully posted</strong> and
              can&apos;t be edited.
            </span>
          </span>
          <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[12px] font-bold tracking-wider text-white">
            Read only
          </span>
        </div>
      )}

      {/* Header tabs card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        {/* Compact stage tracker (secondary, top right) */}
        {isUpdateMode &&
          !isLoadingStages &&
          stages.length > 0 &&
          (() => {
            const currentStageIndex = stages.findIndex(
              (s) => s.id === returnOrder.stage_id,
            );

            return (
              <div className="flex items-center justify-end gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-1 dark:border-slate-800 dark:bg-slate-900/40">
                <span className="hidden shrink-0 items-center gap-1 text-[12px] font-semibold tracking-wider text-slate-400 sm:flex">
                  <Icon
                    icon={
                      isUpdatingStatus ? "tabler:loader-2" : "tabler:route-2"
                    }
                    className={`h-3.5 w-3.5 ${isUpdatingStatus ? "animate-spin" : ""}`}
                  />
                  Stage
                </span>

                <div className="bg-sky-50 text-sky-600 rounded-xl p-1">
                  <ol
                    className={`flex flex-wrap select-none items-center justify-end gap-0.5 text-[11px] font-medium ${
                      isUpdatingStatus ? "pointer-events-none opacity-60" : ""
                    }`}
                  >
                    {stages.map((stage, index) => {
                      const isLast = index === stages.length - 1;
                      const isActive = index === currentStageIndex;
                      const isPassed =
                        currentStageIndex !== -1 && index < currentStageIndex;

                      const chip = isActive
                        ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
                        : isPassed
                          ? "text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
                          : "text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300";

                      const dot = isActive
                        ? "bg-emerald-600 text-white"
                        : isPassed
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"
                          : "border border-slate-500 text-slate-500 dark:border-slate-600";

                      return (
                        <li
                          key={stage.id}
                          className="flex items-center gap-0.5"
                        >
                          <button
                            type="button"
                            onClick={() => handleStageClick(stage)}
                            disabled={isActive}
                            title={
                              isActive
                                ? `Current stage: ${stage.name}`
                                : `Move to ${stage.name}`
                            }
                            aria-current={isActive ? "step" : undefined}
                            className={`flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 transition-colors disabled:cursor-default ${chip}`}
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold tabular-nums ${dot}`}
                            >
                              {isPassed ? (
                                <Icon
                                  icon="tabler:check"
                                  className="h-2.5 w-2.5"
                                />
                              ) : (
                                index + 1
                              )}
                            </span>
                            <span
                              className={`whitespace-nowrap ${isActive ? "font-semibold" : ""}`}
                            >
                              {stage.name}
                            </span>
                          </button>

                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className={`h-px w-3 ${
                                isPassed
                                  ? "bg-emerald-300 dark:bg-emerald-700"
                                  : "bg-slate-500 dark:bg-slate-700"
                              }`}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            );
          })()}

        {/* Main tabs (primary navigation) */}
        <div className="border-b border-slate-200/90 bg-white px-3 pt-2 dark:border-slate-800 dark:bg-[#11161D]">
          <div className="flex flex-wrap gap-1">
            {(
              ["general", "invoicing", "shipping", "attachments"] as TabType[]
            ).map((tab) => {
              const active = activeTab === tab;
              const meta = TAB_META[tab as keyof typeof TAB_META];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-selected={active}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap rounded-t-xl border-b-[3px] px-3.5 py-2 text-sm transition-colors ${
                    active
                      ? "border-emerald-600 bg-emerald-50/80 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-300"
                      : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-lg transition-colors ${
                      active
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    <Icon icon={meta.icon} className="h-4 w-4" />
                  </span>
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4">
          <MemoReturnFormTabs
            activeTab={activeTab}
            returnOrder={returnOrder}
            primaryAddress={primaryAddress}
            setPrimaryAddress={setPrimaryAddress}
            billingAddress={billingAddress}
            setBillingAddress={setBillingAddress}
            shippingAddress={shippingAddress}
            setShippingAddress={setShippingAddress}
            currencyConfig={currencyConfig}
            setCurrencyConfig={setCurrencyConfig}
            masterData={masterData}
            updateField={stableUpdateField}
            onGeneralCustomerSelect={stableGeneralCustomerSelect}
            onInvoicingCustomerSelect={stableInvoicingCustomerSelect}
            setLocationModalOpen={setLocationModalOpen}
            setSIModalOpen={setSIModalOpen}
            onShippingAgentSelect={stableShippingAgentSelect}
            setSalesPersonModalOpen={stableSalesPersonSelect}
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
          <SalesReturnLines
            lines={lines}
            setLines={setLines}
            isReadonly={isFormDisabled}
            salesReturn={lineContext}
            refreshLines={stableRefreshLines}
          />
        </div>

        {/* Notes + totals */}
        <div className="grid grid-cols-1 gap-4 border-t border-slate-200/90 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/30 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-5">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon
                  icon="tabler:lock"
                  className="h-3.5 w-3.5 text-slate-400"
                />
                Internal Notes
              </label>
              <textarea
                placeholder="Notes for your team only"
                disabled={isFormDisabled}
                className={`${inputNotesStyle} font-mono`}
                value={returnOrder.internal_notes || ""}
                onChange={(e) =>
                  updateReturnField("internal_notes", e.target.value)
                }
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon
                  icon="tabler:world"
                  className="h-3.5 w-3.5 text-sky-500"
                />
                External Notes
              </label>
              <textarea
                placeholder="Notes shown to the customer"
                disabled={isFormDisabled}
                className={`${inputNotesStyle} border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30`}
                value={returnOrder.notes || ""}
                onChange={(e) => updateReturnField("notes", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-[#11161D] lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Icon
                  icon="tabler:arrows-exchange"
                  className="h-4 w-4 text-emerald-600"
                />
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
                    <span className="font-sans font-semibold">
                      Original Amount
                    </span>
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
            Pending Allocation
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Allocated Stock
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
            Stock Received
          </span>
        </div>
      </div>

      {/* Modals */}

      <GeneralConfirmModal
        isOpen={showCustomerChangeModal}
        title="Change Customer"
        message="This sales order contains line items. All line items must be deleted before the customer can be changed. Do you want to delete the existing line items and continue?"
        onConfirm={handleConfirmCustomerChange}
        onCancel={handleCancelCustomerChange}
        loading={false}
      />

      {customerModalOpen && (
        <CustomerLookupModal
          open={customerModalOpen}
          onClose={() => setCustomerModalOpen(false)}
          onSelect={handleCustomerSelect}
        />
      )}

      {POModalOpen && (
        <PurchaseOrderMultiLookupModal
          isOpen={POModalOpen}
          onClose={() => setPOModalOpen(false)}
          onSelectOrders={handleSelectPurchaseOrders}
          selectedOrderNos={
            returnOrder.link_to_po
              ? returnOrder.link_to_po.split(",").map((s) => s.trim())
              : []
          }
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
          customerId={returnOrder.customer_id}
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

      <SalesInvoiceLookupModal
        isOpen={SIModalOpen}
        onClose={() => setSIModalOpen(false)}
        customerId={returnOrder.customer_id}
        customerCode={returnOrder.customer_no}
        customerName={returnOrder.customer_name}
        onSelectInvoice={handleSelectSalesInvoice}
      />

      {/* ======================================================
          Receive CONFIRMATION
          ====================================================== */}

      <StockReceiveConfirmModal
        isOpen={showReceiveModal}
        title="Confirmation"
        message="Are you sure you want to receive the stock?"
        onConfirm={handleReceiveStock}
        onCancel={() => setShowReceiveModal(false)}
        loading={isPosting}
      />

      {/* ======================================================
          POST INVOICE CONFIRMATION
          ====================================================== */}

      <GeneralConfirmModal
        isOpen={showCreditNoteModal}
        title="Confirmation"
        message="Are you sure you want to post this Credit Note?"
        onConfirm={handlePostCreditNote}
        onCancel={() => setShowCreditNoteModal(false)}
        loading={isPosting}
      />

      {/* ======================================================
          Receive + POST
          ====================================================== */}

      <GeneralConfirmModal
        isOpen={showReceiveAndPostModal}
        title="Stock Receipt Required"
        message={
          <>
            Stock has not been received for this order. Would you like to
            receive the stock automatically and post the Credit Note?
          </>
        }
        onConfirm={handleReceiveAndPost}
        onCancel={() => setShowReceiveAndPostModal(false)}
        loading={isPosting}
      />
    </div>
  );
};

export default SalesReturnForm;

// if (Array.isArray(fetchedRawLines)) {
//   const mappedLines: SalesReturnLineUI[] = fetchedRawLines.map(
//     (l: SalesReturnLineUI, idx: number) => ({
//       ...l,
//       id: undefined,

//       _stableKey:
//         l._stableKey ||
//         l.id ||
//         `invoice-line-${invoice.id}-${idx}-${crypto.randomUUID()}`,

//       line_no: idx + 1,
//       sales_invoice_line_id: l.id || l.sales_invoice_line_id,

//       line_type: l.line_type || "ITEM",

//       item_id: l.item_id,
//       item_code: l.item_code || "",
//       item_name: l.item_name || l.description || "",
//       description: l.description || "",

//       warehouse_id: l.warehouse_id || "",
//       warehouse_name: l.warehouse_name || "",
//       uom_id: l.uom_id || "",
//       uom_name: l.uom_name || "",

//       gl_account_id: l.gl_account_id,
//       account_code: l.account_code,

//       quantity: Number(l.quantity || 0),
//       unit_price: Number(l.unit_price || 0),

//       discount_type: l.discount_type || "PERCENT",
//       discount_value: Number(l.discount_value || 0),
//       discount_amount: Number(l.discount_amount || 0),

//       original_amount: Number(
//         l.original_amount ??
//           Number(l.quantity || 0) * Number(l.unit_price || 0),
//       ),

//       vat_percent: Number(l.vat_percent || 0),
//       vat_amount: Number(l.vat_amount || 0),
//       net_amount: Number(l.net_amount || 0),
//       gross_amount: Number(l.gross_amount || 0),

//       allocations: [],
//       initialAllocations: [],
//       is_allocated: false,
//       returned_quantity: Number(l.returned_quantity || 0),
//     }),
//   );

//   setLines(mappedLines);
//   toast.success(
//     `Imported ${mappedLines.length} line items from Sales Invoice ${invoice.sales_invoice_no}`,
//   );
// }
