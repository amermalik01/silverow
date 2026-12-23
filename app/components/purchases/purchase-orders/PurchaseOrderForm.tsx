// app/components/purchases/purchase-orders/PurchaseOrderForm.tsx
"use client";

import React, { memo, useState, useMemo, useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import { useLoader } from "@/app/context/LoaderContext";

import {
  PurchaseOrder,
  PurchaseOrderAddress,
  PurchaseOrderLine,
  PurchaseOrderLineUI,
  PurchaseOrderMasterData,
  PO_StockAllocationRecord,
} from "@/types/purchase-order";

type FetchLinesAPIResponse = {
  lines?: PurchaseOrderLineUI[];
  success?: boolean;
  error?: string;
};

import PurchaseOrderLines from "./PurchaseOrderLines";
import { OrderFormTabs } from "./OrderFormTabs";
import { cachedJson } from "./utils/poCache";
import { useStableCallback } from "./utils/useStableCallback";

// Tabs re-render only when their own props change (not on every line edit)
const MemoOrderFormTabs = memo(OrderFormTabs);
import { StockReceiveConfirmModal } from "@/app/components/shared/modals/StockReceiveConfirmModal";
import SupplierLookupModal, { SupplierLookupItem } from "./SupplierLookupModal";
import SupplierShippingLocationsModal from "./SupplierShippingLocationsModal";
import NumericTextInput from "@/components/ui/NumericTextInput";
import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import CustomerLookupModal, {
  CustomerLookupItem,
} from "../../sales/orders/CustomerLookupModal";
import {
  PurchaseOrderLookupItem,
  PurchaseOrderMultiLookupModal,
} from "../../shared/modals/PurchaseOrderMultiLookupModal";
import {
  SalesOrderLookupItem,
  SalesOrderLookupModal,
} from "../../shared/modals/SalesOrderLookupModal";

import SalespersonLookupModal, {
  Employee,
} from "../../shared/modals/SalespersonLookupModal";

import MigrationUploadModal from "@/app/components/migration/MigrationUploadModal";
import {
  validatePurchaseOrder,
  validatePurchaseOrderForStockAction,
} from "./utils/purchaseOrder.validation";

import {
  calculatePurchaseOrderFinancials,
  isPurchaseOrderFullyReceived,
} from "./utils/purchaseOrder.calculations";

import {
  validateReceiptScope,
  type ReceiptScope,
} from "./utils/purchaseOrder.stock-validation";

interface Props {
  slug: string;
  id?: string;
  isReadOnly?: boolean;
}

type TabType = "general" | "invoicing" | "shipping" | "attachments";

type SupplierSelectionSource = "general" | "invoicing" | "shipping_agent";

export const PurchaseOrderForm: React.FC<Props> = ({
  slug,
  id,
  isReadOnly = false,
}) => {
  const router = useRouter();
  const { data: session } = useSession();

  const baseCurrencyCode = session?.user?.base_currency_code || "GBP";
  const [activeTab, setActiveTab] = useState<TabType>("general");
  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const [supplierSelectionSource, setSupplierSelectionSource] =
    useState<SupplierSelectionSource>("general");
  const [showSupplierChangeModal, setShowSupplierChangeModal] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);

  const [customerModalOpen, setCustomerModalOpen] = useState<boolean>(false);

  const [POModalOpen, setPOModalOpen] = useState(false);
  const [SOModalOpen, setSOModalOpen] = useState(false);

  const [PurchaserModalOpen, setPurchaserModalOpen] = useState(false);

  const [showMigrationModal, setShowMigrationModal] = useState(false);
  const [migrationPurchaseOrderId, setMigrationPurchaseOrderId] = useState<
    string | null
  >(null);

  const [selectedReceiptLineIds, setSelectedReceiptLineIds] = useState<
    string[]
  >([]);

  // Manage view/edit state locally
  const [isEditMode, setIsEditMode] = useState<boolean>(!isReadOnly);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);

  // Add states for modal control
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);

  const [showReceiveAndPostModal, setShowReceiveAndPostModal] = useState(false);

  const [isPosting, setIsPosting] = useState(false);

  const { show, hide } = useLoader();

  const [masterData, setMasterData] = useState<PurchaseOrderMasterData | null>(
    null,
  );

  const isLoadingStages = !masterData;
  const stages = masterData?.stages ?? [];

  const isUpdateMode = !!id;

  const [order, setOrder] = useState<Partial<PurchaseOrder>>({
    order_no: id ? "" : "", // [Auto-Generated]
    supplier_id: "",
    supplier_no: "",
    supplier_name: "",

    pay_to_supplier_id: "",
    pay_to_supplier_no: "",
    pay_to_supplier_name: "",

    order_date: new Date().toISOString().split("T")[0],
    expected_date: "",
    invoice_date: new Date().toISOString().split("T")[0],
    receipt_date: new Date().toISOString().split("T")[0],
    due_date: new Date().toISOString().split("T")[0],
    status: "draft",
    reference: "",
    notes: "",
  });

  const [primaryAddress, setPrimaryAddress] = useState<
    Partial<PurchaseOrderAddress>
  >({ address_type: "primary" });

  const [billingAddress, setBillingAddress] = useState<
    Partial<PurchaseOrderAddress>
  >({ address_type: "billing" });

  const [shippingAddress, setShippingAddress] = useState<
    Partial<PurchaseOrderAddress>
  >({ address_type: "shipping" });

  const [lines, setLines] = useState<PurchaseOrderLineUI[]>([]);

  const [currencyConfig, setCurrencyConfig] = useState({
    currency_id: "",
    exchange_rate: 1,
  });

  // Bumped when the user changes the posting date or supplier: the lines re-price then
  // (never on load or save).
  const [repriceToken, setRepriceToken] = useState(0);

  const isCompleted = order.status === "completed" || order.status === "POSTED";
  const isFormDisabled = !isEditMode || isCompleted;

  // Check if all line items with quantity > 0 have been received

  const isFullyReceived = useMemo(
    () => isPurchaseOrderFullyReceived(lines),
    [lines],
  );

  useEffect(() => {
    if (!id) return;

    show("Fetching Record...");
    fetch(`/api/purchase-orders/${id}`)
      .then((r) => r.json())
      .then((payload) => {
        hide();
        if (payload && payload.success && payload.data) {
          const actualData = payload.data;

          setOrder(actualData.order || {});
          setLines(actualData.lines || []);

          setPrimaryAddress(
            actualData.primary_address || { address_type: "primary" },
          );

          setBillingAddress(
            actualData.billing_address || { address_type: "billing" },
          );
          setShippingAddress(
            actualData.shipping_address || { address_type: "shipping" },
          );
          setCurrencyConfig({
            currency_id: actualData.order?.currency_id || "",
            exchange_rate: actualData.order?.exchange_rate || 1,
          });
        }
      })
      .catch((err) =>
        console.error("Error hydrating historical document matrix:", err),
      );
  }, [id]);

  useEffect(() => {
    let alive = true;
    // Cached for 5 minutes in this tab: reopening orders doesn't reload it
    cachedJson<PurchaseOrderMasterData>("/api/purchase-orders/master-data")
      .then((data) => {
        if (alive) setMasterData(data);
      })
      .catch((err) => console.error(err));
    return () => {
      alive = false;
    };
  }, []);

  const getReceiptScope = (): ReceiptScope => {
    if (selectedReceiptLineIds.length > 0) {
      return {
        type: "SELECTED_LINES",
        lineIds: selectedReceiptLineIds,
      };
    }

    return { type: "ALL_LINES" };
  };

  const refreshLines = async () => {
    if (!order.id) return;

    try {
      const response = await fetch(`/api/purchase-orders/${order.id}/lines`);

      if (!response.ok) {
        throw new Error(`Failed to fetch lines: ${response.statusText}`);
      }

      const data: FetchLinesAPIResponse = await response.json();

      // const data = await response.json();
      // setLines(data.lines ?? []);

      const formattedLines: PurchaseOrderLineUI[] = (data.lines ?? []).map(
        (line) => {
          const resolvedAllocations: PO_StockAllocationRecord[] =
            line.allocations ??
            line.stock_allocations ??
            line.po_line_allocations ??
            [];

          return {
            ...line,
            // Maintain UI state keys for table iteration
            _stableKey: line._stableKey || line.id || `line-${line.line_no}`,
            allocations: resolvedAllocations,
            initialAllocations: resolvedAllocations,
            // is_allocated: resolvedAllocations.length > 0,
            is_allocated:
              Number(line.quantity) > 0 &&
              Math.abs(
                resolvedAllocations.reduce(
                  (sum, allocation) => sum + Number(allocation.quantity ?? 0),
                  0,
                ) - Number(line.quantity),
              ) < 0.000001,
          };
        },
      );

      setLines(formattedLines);
    } catch (err) {
      console.error("Error refreshing purchase order lines:", err);
    }
  };

  // Only the header fields the lines use: header typing doesn't re-render the lines table
  const lineContext = useMemo<Partial<PurchaseOrder>>(
    () =>
      ({
        supplier_id: order.supplier_id,
        invoice_date: order.invoice_date,
        currency_id: order.currency_id,
        vat_business_posting_group_id: (order as Record<string, unknown>).vat_business_posting_group_id,
        purchase_posting_group_id: (order as Record<string, unknown>).purchase_posting_group_id,
      }) as Partial<PurchaseOrder>,
    [
      order.supplier_id,
      order.invoice_date,
      order.currency_id,
      (order as Record<string, unknown>).vat_business_posting_group_id,
      (order as Record<string, unknown>).purchase_posting_group_id,
    ],
  );

  const selectedCurrency = useMemo(() => {
    return (
      masterData?.currencies.find((c) => c.id === currencyConfig.currency_id) ??
      null
    );
  }, [currencyConfig.currency_id, masterData]);

  const financials = useMemo(
    () =>
      calculatePurchaseOrderFinancials(
        lines,
        Number(currencyConfig.exchange_rate),
      ),
    [lines, currencyConfig.exchange_rate],
  );

  const hasSelectedLineItem = useMemo(() => {
    return lines.some((line) => {
      return !!line.item_id || !!line.gl_account_id;
    });
  }, [lines]);

  const handleGeneralSupplierSelection = () => {
    setSupplierSelectionSource("general");

    if (hasSelectedLineItem) {
      setShowSupplierChangeModal(true);
      return;
    }
    setSupplierModalOpen(true);
  };

  const handleInvoicingSupplierSelection = () => {
    setSupplierSelectionSource("invoicing");

    if (hasSelectedLineItem) {
      setShowSupplierChangeModal(true);
      return;
    }
    setSupplierModalOpen(true);
  };

  const handleConfirmSupplierChange = () => {
    // Remove all existing PO lines.
    setLines([]);
    // setLines([createEmptyPurchaseOrderLine()]);

    // Close confirmation modal.
    setShowSupplierChangeModal(false);

    // Now allow supplier selection.
    setSupplierModalOpen(true);
    toast.info(
      "Purchase order lines have been cleared. Please select a supplier.",
    );
  };

  const handleCancelSupplierChange = () => {
    setShowSupplierChangeModal(false);
  };

  const handleSupplierSelect = (supplier: SupplierLookupItem) => {
    if (supplierSelectionSource === "invoicing") {
      // --------------------------------------------
      // INVOICING TAB
      // Only update Pay To Supplier + Billing Address
      // --------------------------------------------
      setOrder((prev) => ({
        ...prev,
        pay_to_supplier_id: supplier.id,
        pay_to_supplier_no: supplier.supplier_code,
        pay_to_supplier_name: supplier.name,
      }));

      if (supplier.billing_address) setBillingAddress(supplier.billing_address);

      setSupplierModalOpen(false);
      return;
    }

    // Shipping Agent
    if (supplierSelectionSource === "shipping_agent") {
      setOrder((prev) => ({
        ...prev,
        shipping_agent: `${supplier.supplier_code} - ${supplier.name}`,
      }));

      setSupplierModalOpen(false);
      return;
    }

    // --------------------------------------------
    // GENERAL TAB
    // Full supplier selection
    // --------------------------------------------

    if (supplier.id !== order.supplier_id) setRepriceToken((t) => t + 1);

    setOrder((prev) => ({
      ...prev,
      supplier_id: supplier.id,
      supplier_no: supplier.supplier_code,
      supplier_name: supplier.name,

      pay_to_supplier_id: supplier.id,
      pay_to_supplier_no: supplier.supplier_code,
      pay_to_supplier_name: supplier.name,

      // 💥 FIX: Capture the VAT Business / Purchase Posting Group from supplier
      purchase_posting_group_id: supplier.posting_group || "", // supplier.purchase_posting_group_id ||
      vat_business_posting_group_id: supplier.posting_group || "", //  supplier.purchase_posting_group_id ||

      // Supplier Settings & Financial defaults
      anonymous_supplier: supplier.anonymous_supplier ?? false,
      purchaser: supplier.purchaser_code || "",
      contact_person: supplier.finance_contact_person || "",
      email: supplier.email || "",
      phone: supplier.phone || "",
      payable_bank: supplier.payable_bank || "",
      payment_terms_id: supplier.payment_terms || "",
      payment_method_id: supplier.payment_method || "",
    }));

    if (supplier.primary_address) setPrimaryAddress(supplier.primary_address);

    if (supplier.billing_address) setBillingAddress(supplier.billing_address);

    if (supplier.shipping_address)
      setShippingAddress(supplier.shipping_address);

    // Sync currency from supplier profile if provided
    if (supplier.currency_id) {
      const matchedCurr = masterData?.currencies.find(
        (c) => c.id === supplier.currency_id,
      );
      setCurrencyConfig({
        currency_id: supplier.currency_id,
        exchange_rate: matchedCurr?.exchange_rate || 1,
      });
    }

    setSupplierModalOpen(false);
  };

  const handleShippingAgentSelection = () => {
    setSupplierSelectionSource("shipping_agent");
    setSupplierModalOpen(true);
  };

  const handleCustomerSelection = () => {
    setCustomerModalOpen(true);
  };

  const handleCustomerSelect = (customer: CustomerLookupItem) => {
    setOrder((prev) => ({
      ...prev,
      link_to_cust: `${customer.customer_code} - ${customer.name}`,
    }));

    setCustomerModalOpen(false);
  };

  const handlePurchaseOrderSelection = () => {
    setPOModalOpen(true);
  };

  const handleSelectPurchaseOrders = (
    selectedOrders: PurchaseOrderLookupItem[],
  ) => {
    const codes = selectedOrders.map((o) => o.order_no).join(", ");
    setOrder((prev) => ({
      ...prev,
      linked_po: codes,
    }));
    setPOModalOpen(false);
  };

  const handleSalesOrderSelection = () => {
    setSOModalOpen(true);
  };

  const handleSelectSalesOrder = async (order: SalesOrderLookupItem) => {
    setOrder((prev) => ({
      ...prev,
      link_to_so_no: `${order.order_no}`,
    }));
    setPOModalOpen(false);
  };

  const handlePurchaserSelection = () => {
    setPurchaserModalOpen(true);
  };

  const handlePurchaserSelect = (emp: Employee) => {
    setOrder((prev) => ({
      ...prev,
      purchaser: emp.employee_code + "-" + emp.display_name,
    }));
    setPurchaserModalOpen(false);
  };

  const updateField = <K extends keyof PurchaseOrder>(
    field: K,
    value: PurchaseOrder[K],
  ) => {
    if (field === "invoice_date" && String(value ?? "") !== String(order.invoice_date ?? "")) {
      setRepriceToken((t) => t + 1);
    }
    setOrder((prev) => ({ ...prev, [field]: value }));
  };

  const validateForm = (includeLines = true): boolean => {
    const errors = validatePurchaseOrder(
      order,
      lines,
      currencyConfig.currency_id,
      includeLines,
    );

    setValidationErrors(errors);

    return errors.length === 0;
  };

  const savePurchaseOrder = async (
    requireLines = false,
  ): Promise<string | null> => {
    if (!validateForm(!requireLines)) {
      return null;
    }

    show("Saving...");

    try {
      setSaving(true);
      setValidationErrors([]);

      const payload = {
        order: {
          ...order,
          ...currencyConfig,
          subtotal: financials.amount,
          tax_amount: financials.vat,
          total_amount: financials.amountInclVat,
        },

        primary_address: primaryAddress,
        billing_address: billingAddress,
        shipping_address: shippingAddress,

        lines,
        allow_empty_lines: requireLines,
      };

      const res = await fetch(
        id ? `/api/purchase-orders/${id}` : "/api/purchase-orders",
        {
          method: id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      const result = await res.json();

      if (!res.ok) {
        throw new Error(
          result.error || "Execution error writing back purchase records.",
        );
      }

      const targetId = id || result?.data?.id;

      if (!targetId) {
        throw new Error("Purchase Order was saved but no ID was returned.");
      }

      toast.success(id ? "Purchase Order Updated" : "Purchase Order Created");

      // IMPORTANT:
      // Keep the newly created ID in local state.
      setOrder((prev) => ({
        ...prev,
        ...(result?.data || {}),
        id: targetId,
      }));

      // Re-fetch persisted lines so newly created line IDs are available.
      await fetchLatestLines(targetId);

      return targetId;
    } catch (err) {
      if (err instanceof Error) {
        setValidationErrors([err.message]);
        toast.error(err.message);
      }

      return null;
    } finally {
      setSaving(false);
      hide();
    }
  };

  const fetchLatestLines = async (targetId: string) => {
    try {
      const linesRes = await fetch(`/api/purchase-orders/${targetId}/lines`);
      if (linesRes.ok) {
        const linesData = await linesRes.json();
        if (linesData.lines) {
          setLines(linesData.lines);
        }
      }
    } catch (err) {
      console.error("Failed to re-fetch PO lines:", err);
    }
  };

  const handleSave = async () => {
    const targetId = await savePurchaseOrder(false);

    if (!targetId) return;

    if (id) {
      setIsEditMode(false);
      router.refresh();
    } else {
      router.replace(`/${slug}/purchases/purchase-orders/${targetId}/edit`);
    }
  };

  const handleImportItems = async () => {
    let targetId = order.id;

    // If this is a new draft PO, persist it first to acquire an ID
    if (!targetId) {
      const savedId = await savePurchaseOrder(true);
      if (!savedId) return;

      targetId = savedId;
      setOrder((prev) => ({ ...prev, id: savedId }));
      setIsEditMode(true);
      router.replace(`/${slug}/purchases/purchase-orders/${savedId}/edit`);
    }

    setMigrationPurchaseOrderId(targetId);
    setShowMigrationModal(true);
  };

  const handleStageClick = async (targetStage: {
    id: string;
    name: string;
  }) => {
    if (!id || isUpdatingStatus || order.stage_id === targetStage.id) return;

    setIsUpdatingStatus(true);
    try {
      const response = await fetch(`/api/purchase-orders/${id}/stage`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage_id: targetStage.id }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to update stage");

      setOrder((prev) => ({ ...prev, stage_id: targetStage.id }));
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

  // const validateBeforeStockAction = (): boolean => {
  //   const errors = validatePurchaseOrderForStockAction(lines);

  //   setValidationErrors(errors);

  //   return errors.length === 0;
  // };

  const validateBeforeStockAction = (scope: ReceiptScope): boolean => {
    const errors = validateReceiptScope(lines, scope);

    setValidationErrors(errors);

    if (errors.length > 0) {
      toast.error(errors[0]);
      return false;
    }

    return true;
  };

  const toDateOnly = (value: string | null | undefined): string | undefined => {
    if (!value) return undefined;

    return value.slice(0, 10);
  };

  // 1. Separate Handler for Receiving Stock (Physical Intake)
  const handleReceiveStock = async () => {
    // if (!id) return;

    // if (!validateBeforeStockAction()) {
    //   return;
    // }

    if (!id || isPosting) return;

    const scope = getReceiptScope();

    if (!validateBeforeStockAction(scope)) {
      return;
    }

    setIsPosting(true);
    show("Receiving Stock...");
    // show("Saving and Receiving Record...");

    try {
      toast.loading("Processing physical stock receipt...", {
        id: "action-toast",
      });

      const res = await fetch(`/api/purchase-orders/${id}/receive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({
          scope,
          order: {
            // receipt_date:
            //   order.receipt_date || new Date().toISOString().slice(0, 10),
            // posting_date:
            //   order.order_date || new Date().toISOString().slice(0, 10),

            receipt_date: toDateOnly(order.receipt_date),
            posting_date: toDateOnly(order.order_date),
            reference: order.reference,
            notes: order.notes,
          },
        }),
        // body: JSON.stringify({ order }), // , lines
      });

      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || "Failed to receive stock.");
      }

      toast.success("Selected purchase order lines received successfully.", {
        id: "action-toast",
      });
      // setShowReceiveModal(false);
      // refreshLines();
      // router.refresh();

      setSelectedReceiptLineIds([]);
      setShowReceiveModal(false);

      await refreshLines();
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Stock receiving failed.",
        { id: "action-toast" },
      );
    } finally {
      setIsPosting(false);
      hide();
    }
  };

  // Handler for combined Receive + Post Invoice API call
  const handleReceiveAndPost = async () => {
    if (!id) return;

    const scope: ReceiptScope = {
      type: "ALL_LINES",
    };

    if (!validateBeforeStockAction(scope)) {
      return;
    }

    // if (!validateBeforeStockAction()) {
    //   return;
    // }

    setIsPosting(true);

    show("Receiving Stock & Posting Invoice...");
    try {
      toast.loading("Receiving stock and posting purchase invoice...", {
        id: "action-toast",
      });

      const res = await fetch(`/api/purchase-orders/${id}/receive-and-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          supplier_invoice_no: order.reference,
          invoice_date: order.invoice_date,
          posting_date: order.order_date,
          financials,
          order,
        }),
      });

      const data = await res.json();
      if (!res.ok)
        throw new Error(
          data.error || "Failed to receive stock and post invoice.",
        );

      toast.success("Stock received and invoice posted successfully!", {
        id: "action-toast",
      });
      setShowReceiveAndPostModal(false);

      router.push(`/${slug}/purchases/purchase-orders/create`);
    } catch (err) {
      if (err instanceof Error) {
        toast.error(err.message || "Error processing operation.", {
          id: "action-toast",
        });
      }
    } finally {
      setIsPosting(false);
      hide();
    }
  };

  // Handler when user clicks the "Post Invoice" button
  const handlePostInvoiceClick = () => {
    if (!order.reference?.trim()) {
      toast.error("Please enter a Supplier Invoice No. before posting.");
      return;
    }

    if (isFullyReceived) {
      setShowInvoiceModal(true);
      return;
    }

    // The existing combined action invoices the whole PO.
    // Therefore it must receive ALL outstanding lines,
    // not merely the currently selected lines.
    const scope: ReceiptScope = {
      type: "ALL_LINES",
    };

    if (!validateBeforeStockAction(scope)) {
      return;
    }

    // if (!validateBeforeStockAction()) {
    //   return;
    // }

    const allGLAccountLines = lines.every(
      (line) => (line.line_type || "ITEM") === "GL_ACCOUNT",
    );

    // If item lines exist and are NOT fully received, prompt to receive & post
    if (!isFullyReceived && !allGLAccountLines) {
      setShowReceiveAndPostModal(true);
    } else {
      setShowInvoiceModal(true);
    }
  };

  // 2. Separate Handler for Posting Invoice (Financial Posting to Accounts Payable)
  const handlePostInvoice = async () => {
    if (!id || isPosting) return;

    if (!order.reference?.trim()) {
      toast.error("Supplier invoice number is required.");
      return;
    }

    if (!isFullyReceived) {
      toast.error(
        "All purchase order item lines must be received before posting the invoice.",
      );
      return;
    }
    setIsPosting(true);

    show("Posting Invoice...");
    try {
      toast.loading("Posting purchase invoice..", {
        id: "action-toast",
      }); //  to G/L ledger.

      const res = await fetch(`/api/purchase-orders/${id}/post-invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplier_invoice_no: order.reference,
          invoice_date: order.invoice_date,
          posting_date: order.order_date,
          financials: financials, // { amount, vat, amountInclVat }
        }),
      });

      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to post purchase invoice");

      toast.success("Purchase invoice posted!", { id: "action-toast" });
      setShowInvoiceModal(false);

      router.push(`/${slug}/purchases/purchase-orders/create`);
      // router.refresh();
    } catch (err) {
      if (err instanceof Error)
        // setValidationErrors([err.message]);
        toast.error(err.message || "Error posting invoice", {
          id: "action-toast",
        });
    } finally {
      setIsPosting(false);
      hide();
    }
  };

  const inputNotesStyle =
    "w-full min-h-[64px] rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  // Stable handlers for the memoised children (always run the latest version)
  const stableRefreshLines = useStableCallback(refreshLines);
  const stableImportItems = useStableCallback(handleImportItems);
  const stableUpdateField = useStableCallback(updateField) as typeof updateField;
  const stableGeneralSupplierSelect = useStableCallback(handleGeneralSupplierSelection);
  const stableInvoicingSupplierSelect = useStableCallback(handleInvoicingSupplierSelection);
  const stablePurchaseOrderSelect = useStableCallback(handlePurchaseOrderSelection);
  const stableSalesOrderSelect = useStableCallback(handleSalesOrderSelection);
  const stableCustomerSelect = useStableCallback(handleCustomerSelection);
  const stableShippingAgentSelect = useStableCallback(handleShippingAgentSelection);
  const stablePurchaserSelect = useStableCallback(handlePurchaserSelection);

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

  const TAB_META: Record<TabType, { label: string; icon: string }> = {
    general: { label: "General", icon: "tabler:info-circle" },
    invoicing: { label: "Invoicing", icon: "tabler:file-invoice" },
    shipping: { label: "Shipping", icon: "tabler:truck-delivery" },
    attachments: { label: "Attachments", icon: "tabler:paperclip" },
  };

  const currentStage = stages.find((s) => s.id === order.stage_id);
  const currencyCode = selectedCurrency?.code || baseCurrencyCode;
  const money = (n: number) =>
    n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          {
            label: "Purchase Orders",
            href: `/${slug}/purchases/purchase-orders`,
          },
          { label: order.order_no || order.invoice_no || "New" },
        ]}
      />
      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
            <Icon icon="tabler:shopping-cart" className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Purchase Order
              </h1>
              {/* {(order.order_no || order.invoice_no) && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                  #{order.order_no || order.invoice_no}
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
                {isCompleted
                  ? "Posted"
                  : isUpdateMode
                    ? currentStage?.name || "Open"
                    : "New"}
              </span> */}
              {isUpdateMode && isEditMode && !isCompleted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-400">
                  <Icon icon="tabler:pencil" className="h-3.5 w-3.5" />
                  Editing
                </span>
              )}
            </div>

            {(order.order_no || order.invoice_no) && (
              <span className="text-xs font-semibold text-slate-500">
                {order.order_no || order.invoice_no}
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
                  const scope = getReceiptScope();

                  if (!validateBeforeStockAction(scope)) return;

                  setShowReceiveModal(true);
                }}
                disabled={isPosting || isFullyReceived || isCompleted}
                className={`${btnBase} border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`}
                title={
                  selectedReceiptLineIds.length > 0
                    ? `Receive ${selectedReceiptLineIds.length} selected line(s)`
                    : "Receive all outstanding lines"
                }
              >
                <Icon icon="tabler:package-import" className="h-4.5 w-4.5" />
                Receive Stock
                {selectedReceiptLineIds.length > 0 && (
                  <span className="rounded-full bg-amber-600 px-1.5 text-[11px] font-bold text-white">
                    {selectedReceiptLineIds.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handlePostInvoiceClick}
                disabled={isPosting || isCompleted}
                className={`${btnBase} border border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}
              >
                <Icon icon="tabler:send" className="h-4.5 w-4.5" />
                Post Invoice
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
            onClick={() => router.push(`/${slug}/purchases/purchase-orders`)}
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
              This purchase order is <strong>completed / fully posted</strong>{" "}
              and can&apos;t be edited.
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
              (s) => s.id === order.stage_id,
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
          <MemoOrderFormTabs
            activeTab={activeTab}
            order={order}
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
            onGeneralSupplierSelect={stableGeneralSupplierSelect}
            onInvoicingSupplierSelect={stableInvoicingSupplierSelect}
            setLocationModalOpen={setLocationModalOpen}
            onPurchaseOrderSelect={stablePurchaseOrderSelect}
            onSalesOrderSelect={stableSalesOrderSelect}
            onCustomerSelect={stableCustomerSelect}
            onShippingAgentSelect={stableShippingAgentSelect}
            setPurchaserModalOpen={stablePurchaserSelect}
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
          <PurchaseOrderLines
            lines={lines}
            setLines={setLines}
            isReadonly={isFormDisabled}
            purchaseOrder={lineContext}
            repriceToken={repriceToken}
            refreshLines={stableRefreshLines}
            onImportItems={stableImportItems}
            selectedReceiptLineIds={selectedReceiptLineIds}
            onReceiptLineSelectionChange={setSelectedReceiptLineIds}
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
                value={order.internal_notes || ""}
                onChange={(e) => updateField("internal_notes", e.target.value)}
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
                placeholder="Notes shown to the supplier"
                disabled={isFormDisabled}
                className={`${inputNotesStyle} border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30`}
                value={order.notes || ""}
                onChange={(e) => updateField("notes", e.target.value)}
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
                    exchange_rate: val,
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

      <StockReceiveConfirmModal
        isOpen={showReceiveModal}
        title="Confirmation"
        // message="Are you sure you want to receive the stock?"

        message={
          selectedReceiptLineIds.length > 0
            ? `Receive ${selectedReceiptLineIds.length} selected item line(s) in full?`
            : "Receive all outstanding item lines in full?"
        }
        onConfirm={handleReceiveStock}
        onCancel={() => setShowReceiveModal(false)}
        loading={isPosting}
      />

      <GeneralConfirmModal
        isOpen={showInvoiceModal}
        title="Confirmation"
        message="Are you sure you want to post this purchase order?"
        onConfirm={handlePostInvoice}
        onCancel={() => setShowInvoiceModal(false)}
        loading={isPosting}
      />

      <GeneralConfirmModal
        isOpen={showReceiveAndPostModal}
        title="Stock Receipt Required"
        // message="Stock has not been fully received for this order. Would you like to receive the remaining stock automatically and <b>post the purchase invoice now?</b>"
        // <strong></strong>
        message={
          <>
            Stock has not been received for this order. Would you like to
            receive the stock automatically and post the purchase order now?
          </>
        }
        onConfirm={handleReceiveAndPost}
        onCancel={() => setShowReceiveAndPostModal(false)}
        loading={isPosting}
      />

      <GeneralConfirmModal
        isOpen={showSupplierChangeModal}
        title="Change Supplier"
        message="This purchase order contains line items. All line items must be deleted before the supplier can be changed. Do you want to delete the existing line items and continue?"
        onConfirm={handleConfirmSupplierChange}
        onCancel={handleCancelSupplierChange}
        loading={false}
      />

      {supplierModalOpen && (
        <SupplierLookupModal
          open={supplierModalOpen}
          onClose={() => setSupplierModalOpen(false)}
          onSelect={handleSupplierSelect}
        />
      )}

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
            order.linked_po
              ? order.linked_po.split(",").map((s) => s.trim())
              : []
          }
        />
      )}

      {SOModalOpen && (
        <SalesOrderLookupModal
          isOpen={SOModalOpen}
          onClose={() => setSOModalOpen(false)}
          onSelectOrder={handleSelectSalesOrder}
        />
      )}

      {PurchaserModalOpen && (
        <SalespersonLookupModal
          open={PurchaserModalOpen}
          onClose={() => setPurchaserModalOpen(false)}
          onSelect={handlePurchaserSelect}
        />
      )}

      <SupplierShippingLocationsModal
        open={locationModalOpen}
        supplierId={order.supplier_id}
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

      {showMigrationModal && (
        <>
          <MigrationUploadModal
            open={showMigrationModal}
            onClose={() => {
              setShowMigrationModal(false);
              setMigrationPurchaseOrderId(null);
            }}
            purchaseOrder={{
              ...order,
              id: migrationPurchaseOrderId || order.id,
            }}
            onCompleted={async () => {
              const activeId = migrationPurchaseOrderId || order.id;
              if (activeId) {
                await fetchLatestLines(activeId);
              }
              setShowMigrationModal(false);
              setMigrationPurchaseOrderId(null);
            }}
          />
        </>
      )}
    </div>
  );
};
