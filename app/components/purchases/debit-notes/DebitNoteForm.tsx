// app/components/purchases/debit-notes/DebitNoteForm.tsx

"use client";

import React, { memo, useState, useMemo, useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import { useLoader } from "@/app/context/LoaderContext";

import {
  DebitNote,
  DebitNoteAddress,
  DebitNoteLine,
  DebitNoteLineUI,
  DebitNoteMasterData,
  StockDeAllocationRecord,
} from "@/types/debit-note";

type FetchLinesAPIResponse = {
  lines?: DebitNoteLineUI[];
  success?: boolean;
  error?: string;
};

import DebitNoteLines from "./DebitNoteLines";
import { OrderFormTabs } from "./OrderFormTabs";
import { cachedJson } from "../purchase-orders/utils/poCache";
import { useStableCallback } from "../purchase-orders/utils/useStableCallback";

// Tabs re-render only when their own props change (not on every line edit)
const MemoOrderFormTabs = memo(OrderFormTabs);

import SupplierLookupModal, {
  SupplierLookupItem,
} from "../purchase-orders/SupplierLookupModal";

import {
  PurchaseInvoiceLookupModal,
  PurchaseInvoiceLookupItem,
} from "./PurchaseInvoiceLookupModal";

import SupplierShippingLocationsModal from "../purchase-orders/SupplierShippingLocationsModal";
import { StockReceiveConfirmModal } from "../../shared/modals/StockReceiveConfirmModal";
import NumericTextInput from "@/components/ui/NumericTextInput";
import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import SalespersonLookupModal, {
  Employee,
} from "../../shared/modals/SalespersonLookupModal";

interface Props {
  slug: string;
  id?: string;
  isReadOnly?: boolean;
}

type TabType = "general" | "invoicing" | "shipping" | "attachments";

type SupplierSelectionSource = "general" | "invoicing" | "shipping_agent";

export const DebitNoteForm: React.FC<Props> = ({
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

  // Manage view/edit state locally
  const [isEditMode, setIsEditMode] = useState<boolean>(!isReadOnly);

  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);

  const [piModalOpen, setPiModalOpen] = useState(false);

  const [PurchaserModalOpen, setPurchaserModalOpen] = useState(false);
  // Add states for modal control
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);

  const [showDispatchAndPostModal, setShowDispatchAndPostModal] =
    useState(false);

  const [isPosting, setIsPosting] = useState(false);

  const { show, hide } = useLoader();

  const [masterData, setMasterData] = useState<DebitNoteMasterData | null>(
    null,
  );

  const isLoadingStages = !masterData;
  const stages = masterData?.stages ?? [];

  const isUpdateMode = !!id;

  const [note, setNote] = useState<Partial<DebitNote>>({
    debit_note_no: id ? "" : "", // [Auto-Generated]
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
    is_dispatched: false,
    is_posted: false,
  });

  const [primaryAddress, setPrimaryAddress] = useState<
    Partial<DebitNoteAddress>
  >({ address_type: "primary" });

  const [billingAddress, setBillingAddress] = useState<
    Partial<DebitNoteAddress>
  >({
    address_type: "billing",
  });
  const [shippingAddress, setShippingAddress] = useState<
    Partial<DebitNoteAddress>
  >({
    address_type: "shipping",
  });

  const createEmptyDebitNoteLine = (): DebitNoteLineUI => ({
    // _key: `temp-${Date.now()}-${Math.random()}`,
    _stableKey: `temp-line-${crypto.randomUUID()}`,
    line_type: "ITEM",

    item_id: undefined,
    item_code: undefined,
    item_name: undefined,

    description: "",
    quantity: 1,

    unit_cost: 0,
    discount_type: "PERCENT",
    discount_value: 0,

    vat_percent: 0,
    original_amount: 0,
    discount_amount: 0,
    net_amount: 0,
    vat_amount: 0,
    gross_amount: 0,

    warehouse_id: undefined,
    warehouse_code: undefined,
    warehouse_name: undefined,

    is_allocated: false,
    reserved_quantity: 0,

    allocations: [],
    initialAllocations: [],
  });

  // const [lines, setLines] = useState<DebitNoteLine[]>([]);
  const [lines, setLines] = useState<DebitNoteLineUI[]>(
    id ? [] : [createEmptyDebitNoteLine()],
  );

  const [currencyConfig, setCurrencyConfig] = useState({
    currency_id: "",
    exchange_rate: 1,
  });

  const isCompleted = note.status === "completed" || note.status === "POSTED";

  const isFormDisabled = !isEditMode || isCompleted;

  useEffect(() => {
    if (!id) return;
    show("Fetching Record...");
    fetch(`/api/debit-notes/${id}`)
      .then((r) => r.json())
      .then((payload) => {
        hide();
        if (payload && payload.success && payload.data) {
          const actualData = payload.data;

          console.log("API payload parsed successfully:", actualData);

          setNote(actualData.debitNote || actualData.note || {});
          // setLines(actualData.lines || []);

          const hydratedLines: DebitNoteLineUI[] = (actualData.lines || []).map(
            (line: DebitNoteLineUI) => {
              const allocations = line.allocations ?? [];

              const returnedQuantity = allocations.reduce(
                (sum, allocation) =>
                  sum +
                  Number(
                    allocation.return_quantity ??
                      allocation.allocated_quantity ??
                      0,
                  ),
                0,
              );

              const quantity = Number(line.quantity || 0);

              return {
                ...line,

                _stableKey:
                  line._stableKey || line.id || `line-${crypto.randomUUID()}`,

                allocations,
                initialAllocations: allocations,

                is_allocated: quantity > 0 && returnedQuantity >= quantity,
              };
            },
          );

          setLines(hydratedLines);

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
            currency_id:
              actualData.debitNote?.currency_id ||
              actualData.note?.currency_id ||
              "",
            exchange_rate:
              actualData.debitNote?.exchange_rate ||
              actualData.note?.exchange_rate ||
              1,
          });
        }
      })
      .catch((err) =>
        console.error(
          "Error hydrating historical debit document payload matrix:",
          err,
        ),
      );
  }, [id]);

  useEffect(() => {
    let alive = true;
    // Cached for 5 minutes in this tab: reopening notes doesn't reload it
    cachedJson<DebitNoteMasterData>("/api/debit-notes/master-data")
      .then((data) => {
        if (alive) setMasterData(data);
      })
      .catch((err) => console.error(err));
    return () => {
      alive = false;
    };
  }, []);

  const refreshLines = async () => {
    if (!note.id) return;

    try {
      const response = await fetch(`/api/debit-notes/${note.id}/lines`);

      if (!response.ok) {
        throw new Error(`Failed to fetch lines: ${response.statusText}`);
      }

      const data: FetchLinesAPIResponse = await response.json();

      const formattedLines: DebitNoteLineUI[] = (data.lines ?? []).map(
        (line) => {
          const allocations = line.allocations ?? [];

          const returnedQuantity = allocations.reduce(
            (sum, allocation) =>
              sum +
              Number(
                allocation.return_quantity ??
                  allocation.allocated_quantity ??
                  0,
              ),
            0,
          );

          const quantity = Number(line.quantity || 0);

          return {
            ...line,

            _stableKey:
              line._stableKey || line.id || `line-${crypto.randomUUID()}`,

            allocations,

            initialAllocations: allocations,

            is_allocated: quantity > 0 && returnedQuantity >= quantity,
          };
        },
      );

      /* const formattedLines: DebitNoteLineUI[] = (data.lines ?? []).map(
        (line) => {
          const resolvedAllocations: StockDeAllocationRecord[] =
            line.allocations ??
            line.stock_allocations ??
            line.po_line_allocations ??
            [];

          const totalReturned = resolvedAllocations.reduce(
            (sum, allocation) =>
              sum +
              Number(
                allocation.return_quantity ??
                  allocation.allocated_quantity ??
                  0,
              ),
            0,
          );

          const quantity = Number(line.quantity || 0);

          return {
            ...line,

            _stableKey:
              line._stableKey || line.id || `line-${crypto.randomUUID()}`,

            allocations: resolvedAllocations,
            initialAllocations: resolvedAllocations,

            is_allocated: quantity > 0 && totalReturned >= quantity,
          };
        },
      ); */

      setLines(formattedLines);
    } catch (err) {
      console.error("Error refreshing Debit Note lines:", err);
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to refresh Debit Note lines.",
      );
    }
  };

  const getReturnAllocationQuantity = (
    allocation: StockDeAllocationRecord,
  ): number => {
    return Number(
      allocation.return_quantity ?? allocation.allocated_quantity ?? 0,
    );
  };

  const getLineAllocatedReturnQuantity = (line: DebitNoteLineUI): number => {
    return (line.allocations ?? []).reduce(
      (sum, allocation) => sum + getReturnAllocationQuantity(allocation),
      0,
    );
  };

  const getLineDispatchedQuantity = (line: DebitNoteLineUI): number => {
    return Number(
      line.dispatched_quantity ??
        line.qty_dispatched ??
        line.returned_quantity ??
        0,
    );
  };

  // Check if all line items with quantity > 0 have been received
  const isFullyDispatched = useMemo(() => {
    if (note.is_dispatched) return true;
    if (lines.length === 0) return false;

    const itemLines = lines.filter((l) => (l.line_type || "ITEM") === "ITEM");
    if (itemLines.length === 0) return false;

    return itemLines.every((line) => {
      const quantity = Number(line.quantity || 0);
      const dispatched = getLineDispatchedQuantity(line);

      return quantity > 0 && dispatched >= quantity;

      // const allocated = getLineAllocatedReturnQuantity(line);
      // return quantity > 0 && allocated >= quantity;
    });
  }, [lines, note.is_dispatched]);

  const selectedCurrency = useMemo(() => {
    return (
      masterData?.currencies.find((c) => c.id === currencyConfig.currency_id) ??
      null
    );
  }, [currencyConfig.currency_id, masterData]);

  const financials = useMemo(() => {
    const originalAmount = lines.reduce(
      (sum, l) =>
        sum + Number(Number(l.quantity || 0) * Number(l.unit_cost || 0) || 0),
      0,
    );
    const totalDiscount = lines.reduce(
      (sum, l) => sum + Number(l.discount_amount || 0),
      0,
    );

    const amount = lines.reduce((sum, l) => sum + Number(l.net_amount || 0), 0);
    const vat = lines.reduce((sum, l) => sum + Number(l.vat_amount || 0), 0);
    const amountInclVat = amount + vat;

    const rate =
      Number(currencyConfig.exchange_rate) > 0
        ? Number(currencyConfig.exchange_rate)
        : 1;

    const amountInclVatLCY = Number(amountInclVat) * rate;

    return {
      originalAmount,
      totalDiscount,
      amount,
      vat,
      amountInclVat,
      amountInclVatLCY,
    };
  }, [lines, currencyConfig.exchange_rate]);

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
    // setLines([]);
    setLines([createEmptyDebitNoteLine()]);

    // Close confirmation modal.
    setShowSupplierChangeModal(false);

    // Now allow supplier selection.
    setSupplierModalOpen(true);
    toast.info("Debit Note lines have been cleared. Please select a supplier.");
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
      setNote((prev) => ({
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
      setNote((prev) => ({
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

    setNote((prev) => ({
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

  const handleSelectPurchaseInvoice = async (
    invoice: PurchaseInvoiceLookupItem,
  ) => {
    setNote((prev) => ({
      ...prev,
      apply_to_pi: invoice.invoice_no,
      apply_to_pi_id: invoice.id,
      linked_po: invoice.invoice_no,
    }));
    setPiModalOpen(false);

    // Fetch Lines from selected Purchase Invoice to allocate stock quantities
    try {
      show("Fetching invoice lines...");
      const res = await fetch(`/api/purchase-invoices/${invoice.id}`);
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
          const mappedLines: DebitNoteLineUI[] = fetchedRawLines.map(
            (l: DebitNoteLineUI, idx: number) => ({
              ...l,
              id: undefined,

              _stableKey:
                l._stableKey ||
                l.id ||
                `invoice-line-${invoice.id}-${idx}-${crypto.randomUUID()}`,

              line_no: idx + 1,
              purchase_invoice_line_id: l.id || l.purchase_invoice_line_id,

              line_type: l.line_type || "ITEM",

              item_id: l.item_id,
              item_code: l.item_code || "",
              item_name: l.item_name || l.description || "",

              description: l.description || "",

              warehouse_id: l.warehouse_id || "",
              warehouse_name: l.warehouse_name || "",
              warehouse_location_id: l.warehouse_location_id,

              uom_id: l.uom_id || "",
              uom_name: l.uom_name || "",

              gl_account_id: l.gl_account_id,
              account_code: l.account_code,

              quantity: Number(l.quantity || 0),
              unit_cost: Number(l.unit_cost || 0),

              discount_type: l.discount_type || "PERCENT",
              discount_value: Number(l.discount_value || 0),
              discount_amount: Number(l.discount_amount || 0),

              original_amount: Number(
                l.original_amount ??
                  Number(l.quantity || 0) * Number(l.unit_cost || 0),
              ),

              vat_percent: Number(l.vat_percent || 0),
              vat_amount: Number(l.vat_amount || 0),
              net_amount: Number(l.net_amount || 0),
              gross_amount: Number(l.gross_amount || 0),

              // allocations:
              //   l.allocations ??
              //   l.stock_allocations ??
              //   l.po_line_allocations ??
              //   [],

              // initialAllocations:
              //   l.initialAllocations ??
              //   l.allocations ??
              //   l.stock_allocations ??
              //   l.po_line_allocations ??
              //   [],

              allocations: [],
              initialAllocations: [],
              is_allocated: false,
              reserved_quantity: Number(l.reserved_quantity || 0),
            }),
          );

          setLines(mappedLines);
          toast.success(
            `Imported ${mappedLines.length} line items from Purchase Invoice ${invoice.invoice_no}`,
          );
        }
      }
    } catch (err) {
      hide();
      console.error("Failed to load purchase invoice lines:", err);
      toast.error("Error populating lines from purchase invoice.");
    }
  };

  const handlePurchaserSelection = () => {
    setPurchaserModalOpen(true);
  };

  const handlePurchaserSelect = (emp: Employee) => {
    setNote((prev) => ({
      ...prev,
      purchaser: emp.employee_code + "-" + emp.display_name,
    }));
    setPurchaserModalOpen(false);
  };

  const updateField = <K extends keyof DebitNote>(
    field: K,
    value: DebitNote[K],
  ) => {
    setNote((prev) => ({ ...prev, [field]: value }));
  };

  const validateLines = (): string[] => {
    const errors: string[] = [];

    if (lines.length === 0) {
      errors.push("Debit Note requires at least one line.");

      return errors;
    }

    lines.forEach((line, index) => {
      const lineNo = index + 1;
      const lineType = line.line_type || "ITEM";

      const quantity = Number(line.quantity);

      const unitCost = Number(line.unit_cost);

      if (!Number.isFinite(quantity)) {
        errors.push(`Line ${lineNo}: Quantity must be numeric.`);
      }

      if (!Number.isFinite(unitCost)) {
        errors.push(`Line ${lineNo}: Unit cost must be numeric.`);
      }

      if (lineType === "ITEM") {
        if (!line.item_id) {
          errors.push(`Line ${lineNo}: Please select an item.`);
        }

        if (!line.warehouse_id) {
          errors.push(`Line ${lineNo}: Warehouse is required.`);
        }

        if (!Number.isFinite(quantity) || quantity <= 0) {
          errors.push(`Line ${lineNo}: Quantity must be greater than zero.`);
        }

        if (!Number.isFinite(unitCost) || unitCost < 0) {
          errors.push(`Line ${lineNo}: Unit cost cannot be negative.`);
        }

        const allocations = line.allocations ?? [];

        let totalReturn = 0;

        allocations.forEach((allocation, allocationIndex) => {
          const returnQty = Number(
            allocation.return_quantity ?? allocation.allocated_quantity ?? 0,
          );

          if (!allocation.id && !allocation.source_allocation_id) {
            errors.push(
              `Line ${lineNo}, allocation ${
                allocationIndex + 1
              }: Source stock allocation is required.`,
            );
          }

          if (!Number.isFinite(returnQty) || returnQty <= 0) {
            errors.push(
              `Line ${lineNo}, allocation ${
                allocationIndex + 1
              }: Return quantity must be greater than zero.`,
            );
          }

          totalReturn += returnQty;
        });

        if (Number.isFinite(quantity) && totalReturn > quantity) {
          errors.push(
            `Line ${lineNo}: Allocated return quantity ${totalReturn} exceeds line quantity ${quantity}.`,
          );
        }
      } else if (lineType === "GL_ACCOUNT") {
        if (!line.gl_account_id) {
          errors.push(`Line ${lineNo}: Please select a G/L account.`);
        }

        if (!Number.isFinite(quantity) || quantity <= 0) {
          errors.push(`Line ${lineNo}: Quantity must be greater than zero.`);
        }
      } else {
        errors.push(`Line ${lineNo}: Invalid line type.`);
      }
    });

    return errors;
  };

  const validateDates = (): string[] => {
    const errors: string[] = [];

    const orderDate = note.order_date
      ? new Date(note.order_date).getTime()
      : null;

    const invoiceDate = note.invoice_date
      ? new Date(note.invoice_date).getTime()
      : null;

    const reqReceiptDate = note.req_receipt_date
      ? new Date(note.req_receipt_date).getTime()
      : null;

    const receiptDate = note.receipt_date
      ? new Date(note.receipt_date).getTime()
      : null;

    if (orderDate && invoiceDate && orderDate > invoiceDate) {
      errors.push("Order Date cannot be after Invoice Date.");
    }

    if (orderDate && reqReceiptDate && orderDate > reqReceiptDate) {
      errors.push("Order Date cannot be after Required Receipt Date.");
    }

    if (orderDate && receiptDate && orderDate > receiptDate) {
      errors.push("Order Date cannot be after Receipt Date.");
    }

    if (reqReceiptDate && receiptDate && reqReceiptDate > receiptDate) {
      errors.push("Receipt Date cannot be before Required Receipt Date.");
    }

    return errors;
  };

  const validateForm = (): boolean => {
    const errors: string[] = [];
    if (!note.supplier_id) errors.push("Supplier selection is required.");

    if (
      !note.purchase_posting_group_id &&
      !note.vat_business_posting_group_id
    ) {
      errors.push(
        "Selected supplier does not have a valid Purchase/VAT Posting Group assigned.",
      );
    }

    // if (!note.linked_po && !note.linked_po)
    //   errors.push("Apply to Purchase Invoice (PI) selection is required.");

    if (!note.apply_to_pi_id) {
      errors.push("Apply to Purchase Invoice (PI) selection is required.");
    }

    if (!currencyConfig.currency_id)
      errors.push("Transactional currency token designation required.");

    errors.push(...validateLines());
    errors.push(...validateDates());

    setValidationErrors(errors);
    return errors.length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) {
      toast.error(
        "Please fix layout constraints validation errors before saving.",
      );
      return;
    }

    show("Saving Record...");

    try {
      setSaving(true);
      setValidationErrors([]);

      const normalizedLines = lines.map((line) => ({
        ...line,

        quantity: Number(line.quantity || 0),
        unit_cost: Number(line.unit_cost || 0),

        allocations: (line.allocations ?? []).map((allocation) => ({
          ...allocation,
          id: allocation.source_allocation_id || allocation.id,

          return_quantity: Number(
            allocation.return_quantity ?? allocation.allocated_quantity ?? 0,
          ),
        })),
      }));

      const payload = {
        debitNote: {
          ...note,
          ...currencyConfig,

          subtotal: financials.amount,
          tax_amount: financials.vat,
          total_amount: financials.amountInclVat,
        },
        primary_address: primaryAddress,
        billing_address: billingAddress,
        shipping_address: shippingAddress,

        lines: normalizedLines,
      };

      const res = await fetch(
        id ? `/api/debit-notes/${id}` : "/api/debit-notes",
        {
          method: id ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      const result = await res.json();
      if (!res.ok)
        throw new Error(
          result.error || "Execution error writing debit document records.",
        );

      // toast.success("Debit Document records compiled and updated cleanly");
      toast.success(id ? "Debit Note Updated" : "Debit Note Created");

      const targetId = id || result?.data?.id;

      if (id) {
        // The save response carries the saved lines (ids, names, allocations): no second
        // request needed
        const savedLines: DebitNoteLineUI[] = result?.data?.lines ?? [];
        setLines(
          savedLines.map((line) => ({
            ...line,
            _stableKey: line._stableKey || line.id || `line-${crypto.randomUUID()}`,
            allocations: line.allocations ?? [],
            initialAllocations: line.initialAllocations ?? line.allocations ?? [],
          })),
        );

        // Toggle back to View Mode after saving
        setIsEditMode(false);
      } else if (targetId) {
        // The edit page loads the new note itself
        router.replace(`/${slug}/purchases/debit-notes/${targetId}/edit`);
      }
    } catch (err) {
      if (err instanceof Error) {
        setValidationErrors([err.message]);
        toast.error(err.message);
      }
    } finally {
      setSaving(false);
      hide();
    }
  };

  const handleStageClick = async (targetStage: {
    id: string;
    name: string;
  }) => {
    if (!id || isUpdatingStatus || note.stage_id === targetStage.id) return;

    setIsUpdatingStatus(true);
    try {
      const response = await fetch(`/api/debit-notes/${id}/stage`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage_id: targetStage.id }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to update stage");

      setNote((prev) => ({ ...prev, stage_id: targetStage.id }));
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

  const validateBeforeStockAction = (): boolean => {
    const errors: string[] = [];

    if (lines.length === 0) {
      errors.push("Debit Note has no lines.");
    }

    lines.forEach((line, index) => {
      const lineNo = index + 1;
      const lineType = line.line_type || "ITEM";

      if (lineType === "ITEM") {
        const quantity = Number(line.quantity || 0);

        if (!line.item_id) {
          errors.push(`Line ${lineNo}: Item is required.`);
          return;
        }

        if (!line.warehouse_id) {
          errors.push(`Line ${lineNo}: Warehouse is required.`);
          return;
        }

        if (quantity <= 0) {
          errors.push(`Line ${lineNo}: Quantity must be greater than zero.`);
          return;
        }

        const allocations = line.allocations ?? [];

        const returnedQuantity = getLineAllocatedReturnQuantity(line);

        /*
         * Every ITEM line that is going to be dispatched
         * must have the complete return quantity allocated.
         */
        if (returnedQuantity < quantity) {
          errors.push(
            `Line ${lineNo}: Stock allocation is incomplete. ` +
              `Allocated ${returnedQuantity} of ${quantity}.`,
          );
        }

        /*
         * Do not allow over-allocation.
         */
        if (returnedQuantity > quantity) {
          errors.push(
            `Line ${lineNo}: Stock allocation ${returnedQuantity} ` +
              `exceeds return quantity ${quantity}.`,
          );
        }

        /*
         * Every allocation must identify its source
         * inventory layer.
         */
        allocations.forEach((allocation, allocationIndex) => {
          const qty = getReturnAllocationQuantity(allocation);

          if (qty <= 0) {
            errors.push(
              `Line ${lineNo}, allocation ${
                allocationIndex + 1
              }: Return quantity must be greater than zero.`,
            );
          }

          if (!allocation.id && !allocation.source_allocation_id) {
            errors.push(
              `Line ${lineNo}, allocation ${
                allocationIndex + 1
              }: Source inventory allocation is missing.`,
            );
          }
        });
      }

      if (lineType === "GL_ACCOUNT" && !line.gl_account_id) {
        errors.push(`Line ${lineNo}: G/L account is required.`);
      }
    });

    if (errors.length > 0) {
      setValidationErrors(errors);
      return false;
    }

    setValidationErrors([]);
    return true;
  };

  // 1. Separate Handler for Dispatch Stock
  const handleDispatchStock = async () => {
    if (!id) return;

    if (!validateBeforeStockAction()) {
      return;
    }

    setIsPosting(true);

    show("Dispatching stock return...");

    try {
      toast.loading("Processing physical stock dispatch...", {
        id: "action-toast",
      });

      const payload = {
        dispatch: {
          supplier_id: note.supplier_id,
          warehouse_id: note.warehouse_id || null, // pass if available on header
          dispatch_date:
            note.receipt_date ||
            note.order_date ||
            new Date().toISOString().split("T")[0],
          posting_date:
            note.document_date || new Date().toISOString().split("T")[0],
          reference: note.debit_note_no || note.reference,
          notes: note.notes,
          currency_id: note.currency_id,
          exchange_rate: note.exchange_rate,
        },
      };

      const res = await fetch(`/api/debit-notes/${id}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        // body: JSON.stringify({ note, lines }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to dispatch stock");

      toast.success("Stock dispatched & ledger entries committed!", {
        id: "action-toast",
      });
      setShowDispatchModal(false);
      refreshLines();
      router.refresh();
    } catch (err) {
      if (err instanceof Error)
        toast.error(err.message || "Error dispatching stock", {
          id: "action-toast",
        });
    } finally {
      setIsPosting(false);
      hide();
    }
  };

  // Handler for combined Dispatch + Post Invoice API call
  const handleDispatchAndPost = async () => {
    if (!id) return;

    if (!validateBeforeStockAction()) {
      return;
    }

    setIsPosting(true);

    show("Dispatching Stock & Posting Invoice...");
    try {
      toast.loading("Dispatching stock and posting invoice...", {
        id: "action-toast",
      });

      const res = await fetch(`/api/debit-notes/${id}/dispatch-and-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplier_id: note.supplier_id,
          supplier_invoice_no: note.debit_note_no || note.reference,
          reference: note.debit_note_no || note.reference,
          invoice_date: note.invoice_date,
          posting_date: note.order_date,
          dispatch_date: note.invoice_date,
          financials: financials,
          currency_id: note.currency_id,
          exchange_rate: note.exchange_rate,
          order: note,
        }),
      });

      const data = await res.json();
      if (!res.ok)
        throw new Error(
          data.error || "Failed to Dispatch stock and post invoice.",
        );

      toast.success("Stock Dispatched and invoice posted successfully!", {
        id: "action-toast",
      });
      setShowDispatchAndPostModal(false);

      router.push(`/${slug}/purchases/debit-notes/create`);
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
    if (!validateBeforeStockAction()) {
      return;
    }

    // if (!note.debit_note_no && !note.reference) {
    //   toast.error("Please enter a Supplier Invoice No. before posting.");
    //   return;
    // }

    // If item lines exist and are NOT fully received, prompt to receive & post
    if (!isFullyDispatched) {
      setShowDispatchAndPostModal(true);
    } else {
      setShowInvoiceModal(true);
    }
  };

  // 2. Separate Handler for Posting Invoice (Financial Posting to Accounts Payable)
  const handlePostInvoice = async () => {
    if (!id) return;
    if (!validateBeforeStockAction()) {
      return;
    }
    setIsPosting(true);

    show("Posting Invoice...");
    try {
      toast.loading("Posting Debit note to G/L ledger...", {
        id: "action-toast",
      });

      const res = await fetch(`/api/debit-notes/${id}/post-invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplier_invoice_no: note.reference,
          invoice_date: note.invoice_date,
          posting_date: note.order_date,
          financials: {
            amount: financials.amount,
            discount: financials.totalDiscount || 0,
            vat: financials.vat,
            amountInclVat: financials.amountInclVat,
          },
          // financials: financials, // { amount, vat, amountInclVat }
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to post Debit note");

      toast.success("Debit note posted!", { id: "action-toast" });
      setShowInvoiceModal(false);

      router.push(`/${slug}/purchases/debit-notes/create`);
    } catch (err) {
      if (err instanceof Error)
        // setValidationErrors([err.message]);
        toast.error(err.message || "Error posting debit note", {
          id: "action-toast",
        });
    } finally {
      setIsPosting(false);
      hide();
    }
  };

  const inputNotesStyle =
    "w-full min-h-[64px] rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";

  // Only the header fields the lines use: header typing doesn't re-render the lines table
  const lineContext = useMemo<Partial<DebitNote>>(
    () => ({
      supplier_id: note.supplier_id,
      vat_business_posting_group_id: note.vat_business_posting_group_id,
      purchase_posting_group_id: note.purchase_posting_group_id,
    }),
    [note.supplier_id, note.vat_business_posting_group_id, note.purchase_posting_group_id],
  );

  // Stable handlers for the memoised children (always run the latest version)
  const stableRefreshLines = useStableCallback(refreshLines);
  const stableUpdateField = useStableCallback(updateField) as typeof updateField;
  const stableGeneralSupplierSelect = useStableCallback(handleGeneralSupplierSelection);
  const stableInvoicingSupplierSelect = useStableCallback(handleInvoicingSupplierSelection);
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

  const currentStage = stages.find((s) => s.id === note.stage_id);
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
            label: "Debit Notes",
            href: `/${slug}/purchases/debit-notes`,
          },
          { label: note.debit_note_no || "New" },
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
                Debit Note
              </h1>
              {/* {note.debit_note_no && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-sm font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                  #{note.debit_note_no}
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

            {note.debit_note_no && (
              <span className="text-xs font-semibold text-slate-500">
                {note.debit_note_no}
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
                onClick={() => setShowDispatchModal(true)}
                disabled={isPosting || isFullyDispatched || isCompleted}
                className={`${btnBase} border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`}
              >
                <Icon icon="tabler:package-export" className="h-4.5 w-4.5" />
                Dispatch Stock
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
            onClick={() => router.push(`/${slug}/purchases/debit-notes`)}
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
              This debit note is <strong>completed / fully posted</strong> and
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
              (s) => s.id === note.stage_id,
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
            note={note}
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
            setPiModalOpen={setPiModalOpen}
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
          <DebitNoteLines
            lines={lines}
            setLines={setLines}
            isReadonly={isFormDisabled}
            debitNote={lineContext}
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
                value={note.internal_notes || ""}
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
                value={note.notes || ""}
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
            Stock Dispatched
          </span>
        </div>
      </div>

      {/* Modals */}
      <StockReceiveConfirmModal
        isOpen={showDispatchModal}
        title="Confirmation"
        message="Are you sure you want to Dispatch the stock?"
        onConfirm={handleDispatchStock}
        onCancel={() => setShowDispatchModal(false)}
        loading={isPosting}
      />

      <StockReceiveConfirmModal
        isOpen={showInvoiceModal}
        title="Confirmation"
        message="Are you sure you want to post the invoice for this Debit Note?"
        onConfirm={handlePostInvoice}
        onCancel={() => setShowInvoiceModal(false)}
        loading={isPosting}
      />

      {/* Combined Dispatch & Post Modal */}
      <GeneralConfirmModal
        isOpen={showDispatchAndPostModal}
        title="Stock Dispatch Required"
        message={
          <>
            Stock has not been fully dispatched for this order. Would you like
            to dispatch the remaining stock automatically and{" "}
            <strong>post the debit note now?</strong>
          </>
        }
        onConfirm={handleDispatchAndPost}
        onCancel={() => setShowDispatchAndPostModal(false)}
        loading={isPosting}
      />

      <GeneralConfirmModal
        isOpen={showSupplierChangeModal}
        title="Change Supplier"
        message="This Debit Note contains line items. All line items must be deleted before the supplier can be changed. Do you want to delete the existing line items and continue?"
        onConfirm={handleConfirmSupplierChange}
        onCancel={handleCancelSupplierChange}
        loading={false}
      />

      <SupplierLookupModal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        onSelect={handleSupplierSelect}
      />

      {/* Modal to Select Location */}
      <SupplierShippingLocationsModal
        open={locationModalOpen}
        supplierId={note.supplier_id}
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

      {PurchaserModalOpen && (
        <SalespersonLookupModal
          open={PurchaserModalOpen}
          onClose={() => setPurchaserModalOpen(false)}
          onSelect={handlePurchaserSelect}
        />
      )}

      <PurchaseInvoiceLookupModal
        isOpen={piModalOpen}
        onClose={() => setPiModalOpen(false)}
        supplierId={note.supplier_id}
        supplierCode={note.supplier_no}
        supplierName={note.supplier_name}
        onSelectInvoice={handleSelectPurchaseInvoice}
      />
    </div>
  );
};
