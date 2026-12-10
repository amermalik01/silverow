//  app/components/finance/journals/JournalForm.tsx

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";

import GLAccountLookupModal, {
  GLAccountLookupRecord,
} from "@/app/components/shared/modals/GLAccountLookupModal";

import CustomerLookupModal, {
  CustomerLookupItem,
} from "@/app/components/shared/modals/CustomerLookupModal";

import SupplierLookupModal, {
  SupplierLookupItem,
} from "../../shared/modals/SupplierLookupModal";

import AllocateJournalPaymentModal from "./modals/AllocateJournalPaymentModal";
import { useLoader } from "@/app/context/LoaderContext";
// import { PostedTransactionsModal } from "./modals/PostedTransactionsModal";
import { JournalPayload2, JournalSource } from "@/types/journal";
import NumericTextInput from "@/components/ui/NumericTextInput";
import { PostedTransactionsModal } from "../posted-entries/PostedTransactionsModal";
import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";
import { GeneralConfirmModal } from "../../shared/modals/GeneralConfirmModal";

type Currency = {
  id: string;
  code: string;
  name: string;
  exchange_rate: string | number;
  is_base: boolean;
};

export type LineAllocationItem = {
  invoice_ledger_id: string;
  amount: number;
};

type JournalLineRow = {
  posting_date: string;
  document_type: string;
  document_no: string;
  transaction_type: "gl_no" | "customer" | "supplier";
  account_id: string;
  party_id: string;
  currency_id: string;
  exchange_rate: number;
  debit: number;
  credit: number;
  description: string;
  balancing_account_id: string;
  display_code?: string;
  display_name?: string;
  balancing_display_name?: string;
  allocations?: LineAllocationItem[];
};

interface ApiJournalLine {
  posting_date: string;
  document_type: string;
  document_no: string;
  account_id: string;
  party_id: string;
  party_type: string;
  party_name: string;
  customer_id?: string | null;
  supplier_id?: string | null;
  currency_id?: string | null;
  exchange_rate?: string | number | null;
  debit: string | number;
  credit: string | number;
  description?: string | null;
  balancing_account_id?: string | null;
  reference_id?: string | null;
  reference_type?: string | null;
  account_code?: string;
  account_name?: string;
  customer_code?: string;
  customer_name?: string;
  supplier_code?: string;
  supplier_name?: string;
  balancing_account_code?: string;
  balancing_account_name?: string;
  allocations?: LineAllocationItem[];
}

interface ApiResponsePayload {
  journal: {
    entry_date?: string;
    reference?: string | null;
    description?: string | null;
    is_posted?: boolean;
    entry_no?: string;
  };
  lines?: ApiJournalLine[];
}

type Props = {
  slug?: string;
  journalId?: string;
  journalType: "customer" | "supplier" | "item" | "general";
  readOnly?: boolean;
  apiBase: string;
  redirectPath: string;
};

export default function JournalForm({
  slug,
  journalId,
  journalType,
  readOnly = false,
  apiBase,
  redirectPath,
}: Props) {
  const router = useRouter();

  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [loading, setLoading] = useState(false);
  const [isPosted, setIsPosted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNavigateModal, setShowNavigateModal] = useState(false);
  const [showPostConfirmModal, setShowPostConfirmModal] = useState(false);
  const [isPosting, setIsPosting] = useState(false);

  const [isEditing, setIsEditing] = useState<boolean>(!journalId);

  const [originalMetadata, setOriginalMetadata] = useState<{
    entry_date: string;
    reference: string;
    description: string;
    entry_no: string;
  } | null>(null);
  const [originalLines, setOriginalLines] = useState<JournalLineRow[] | null>(
    null,
  );

  const { show, hide } = useLoader();

  const isGeneral = journalType === "general";
  const formDisabled = readOnly || isPosted || !isEditing;

  const [activeModal, setActiveModal] = useState<{
    index: number;
    type: "main_account" | "balancing_account";
    target: "gl" | "customer" | "supplier";
  } | null>(null);

  const [allocationModalIndex, setAllocationModalIndex] = useState<
    number | null
  >(null);

  const [metadata, setMetadata] = useState({
    entry_date: new Date().toISOString().split("T")[0],
    reference: "",
    description: "",
    entry_no: "",
  });

  const createInitialRow = (): JournalLineRow => {
    return {
      posting_date:
        metadata.entry_date || new Date().toISOString().split("T")[0],
      document_type: isGeneral ? "General Journal" : "Payment",
      document_no: "",
      transaction_type: isGeneral
        ? "gl_no"
        : (journalType as "customer" | "supplier"),
      account_id: "",
      party_id: "",
      currency_id: "",
      exchange_rate: 1.0,
      debit: 0,
      credit: 0,
      description: "",
      balancing_account_id: "",
      balancing_display_name: "",
      display_code: "",
      display_name: "",
      allocations: [],
    };
  };

  const [lines, setLines] = useState<JournalLineRow[]>([createInitialRow()]);

  const isDebitDisabled = (line: JournalLineRow) => {
    if (formDisabled) return true;
    if (journalType === "supplier") {
      return line.document_type === "Refund";
    }
    if (journalType === "customer") {
      return line.document_type === "Payment";
    }
    return false;
  };

  const isCreditDisabled = (line: JournalLineRow) => {
    if (formDisabled) return true;
    if (journalType === "supplier") {
      return line.document_type === "Payment";
    }
    if (journalType === "customer") {
      return line.document_type === "Refund";
    }
    return false;
  };

  const totalDebitConverted = lines.reduce((sum, line) => {
    const rate = Number(line.exchange_rate || 1.0);
    const lineDebit = Number(line.debit || 0);

    if (line.balancing_account_id && line.balancing_account_id.trim() !== "") {
      const balancingDebit = Number(line.credit || 0);
      const activeDebit = lineDebit > 0 ? lineDebit : balancingDebit;
      return sum + Number((activeDebit * rate).toFixed(2));
    }

    return sum + Number((lineDebit * rate).toFixed(2));
  }, 0);

  const totalCreditConverted = lines.reduce((sum, line) => {
    const rate = Number(line.exchange_rate || 1.0);
    const lineCredit = Number(line.credit || 0);

    if (line.balancing_account_id && line.balancing_account_id.trim() !== "") {
      const balancingCredit = Number(line.debit || 0);
      const activeCredit = lineCredit > 0 ? lineCredit : balancingCredit;
      return sum + Number((activeCredit * rate).toFixed(2));
    }

    return sum + Number((lineCredit * rate).toFixed(2));
  }, 0);

  const difference = Number(
    (totalDebitConverted - totalCreditConverted).toFixed(2),
  );

  const isBalanced = Math.abs(difference) < 0.01;

  useEffect(() => {
    const loadLookupsAndData = async () => {
      try {
        show("Fetching Record...");
        const curRes = await fetch(`/api/parties/currencies`);
        if (curRes.ok) setCurrencies((await curRes.json()) || []);

        if (journalId) {
          const res = await fetch(`${apiBase}/${journalId}`);
          const data: ApiResponsePayload = await res.json();

          setIsPosted(!!data.journal.is_posted);

          const loadedMeta = {
            entry_date: data.journal.entry_date?.split("T")[0] || "",
            reference: data.journal.reference || "",
            description: data.journal.description || "",
            entry_no: data.journal.entry_no || "",
          };

          setMetadata(loadedMeta);
          setOriginalMetadata(loadedMeta);

          if (data.lines && data.lines.length > 0) {
            const loadedLines: JournalLineRow[] = data.lines.map((l) => {
              const txType: "gl_no" | "customer" | "supplier" =
                (l.party_type === "customer" || l.customer_code
                  ? "customer"
                  : null) ||
                (l.party_type === "supplier" || l.supplier_code
                  ? "supplier"
                  : null) ||
                "gl_no";

              let dispCode = "";
              let dispName = "";

              if (txType === "customer") {
                dispCode = l.customer_code || "";
                dispName = l.party_name || l.customer_name || "";
              } else if (txType === "supplier") {
                dispCode = l.supplier_code || "";
                dispName = l.party_name || l.supplier_name || "";
              } else {
                dispCode = l.account_code || "";
                dispName = l.account_name || "";
              }

              let finalLineDate = new Date().toISOString().split("T")[0];
              const rawDateValue = l.posting_date || data.journal.entry_date;
              if (rawDateValue) {
                finalLineDate =
                  typeof rawDateValue === "string"
                    ? rawDateValue.split("T")[0]
                    : new Date(rawDateValue).toISOString().split("T")[0];
              }

              return {
                posting_date: finalLineDate,
                document_type:
                  l.document_type ||
                  (isGeneral ? "General Journal" : "Payment"),
                document_no: l.document_no,
                transaction_type: txType,
                account_id: l.account_id || "",
                party_id: l.party_id || l.supplier_id || l.customer_id || "",
                currency_id: l.currency_id || "",
                exchange_rate: Number(l.exchange_rate || 1.0),
                debit: Number(l.debit || 0),
                credit: Number(l.credit || 0),
                description: l.description || "",
                display_code: dispCode,
                display_name: dispName,

                balancing_account_id:
                  l.reference_id || l.balancing_account_id || "",

                balancing_display_name: l.balancing_account_name
                  ? `${l.balancing_account_code || ""} - ${l.balancing_account_name}`
                  : "",
                allocations: l.allocations || [],
              };
            });

            setLines(loadedLines);
            setOriginalLines(loadedLines);
          }
        }
      } catch (err) {
        console.error("Error loading journal configuration data:", err);
      } finally {
        hide();
      }
    };
    loadLookupsAndData();
  }, [journalId, apiBase, isGeneral]);

  const baseCurrencyObj = currencies.find((c) => c.is_base) || { code: "GBP" };
  const baseCurrencyCode = baseCurrencyObj.code;

  const handleLineChange = (
    index: number,
    field: keyof JournalLineRow,
    value: string | number | LineAllocationItem[],
  ) => {
    if (formDisabled) return;
    const updated = [...lines];

    if (field === "transaction_type") {
      updated[index].account_id = "";
      updated[index].party_id = "";
      updated[index].display_code = "";
      updated[index].display_name = "";
      updated[index].allocations = [];
    }

    if (field === "debit" && Number(value) > 0) {
      updated[index].credit = 0;
    } else if (field === "credit" && Number(value) > 0) {
      updated[index].debit = 0;
    }

    if (field === "currency_id") {
      if (value === "") {
        updated[index].exchange_rate = 1.0;
      } else {
        const selectedCurrency = currencies.find((c) => c.id === value);
        updated[index].exchange_rate = selectedCurrency
          ? Number(selectedCurrency.exchange_rate)
          : 1.0;
      }
    }

    updated[index] = { ...updated[index], [field]: value } as JournalLineRow;
    setLines(updated);
  };

  const fetchGLAccountDetails = async (accountId: string) => {
    if (!accountId) return null;

    try {
      const res = await fetch(`/api/finance/accounts/${accountId}`);
      if (!res.ok) return null;
      const data = await res.json();
      return {
        id: data.id,
        code: data.code,
        name: data.name,
        displayName: `${data.code} - ${data.name}`,
      };
    } catch (err) {
      console.error("Failed to fetch GL Account details:", err);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleModalSelection = async (selectedRecord: {
    id: string;
    code?: string;
    name: string;
    currency_id?: string;
    gl_account_receivable?: string;
    gl_account_payable?: string;
  }) => {
    if (!activeModal) return;

    const { index, type, target } = activeModal;
    const updated = [...lines];
    const targetLine = { ...updated[index] };

    if (type === "main_account") {
      if (targetLine.transaction_type === "gl_no") {
        targetLine.account_id = selectedRecord.id;
        targetLine.party_id = "";
      } else {
        targetLine.account_id = "";
        targetLine.party_id = selectedRecord.id;
      }

      targetLine.display_code = selectedRecord.code || "";
      targetLine.display_name = selectedRecord.name;

      if (selectedRecord.currency_id && !targetLine.currency_id) {
        targetLine.currency_id = selectedRecord.currency_id;
        const matchedCurr = currencies.find(
          (c) => c.id === selectedRecord.currency_id,
        );
        if (matchedCurr) {
          targetLine.exchange_rate = Number(matchedCurr.exchange_rate);
        }
      }

      if (target === "customer") {
        targetLine.balancing_account_id =
          selectedRecord.gl_account_receivable || "";

        if (targetLine.balancing_account_id) {
          const glAccount = await fetchGLAccountDetails(
            targetLine.balancing_account_id,
          );
          if (glAccount) {
            targetLine.balancing_display_name = glAccount.displayName;
          }
        }
      } else if (target === "supplier") {
        targetLine.balancing_account_id =
          selectedRecord.gl_account_payable || "";

        if (targetLine.balancing_account_id) {
          const glAccount = await fetchGLAccountDetails(
            targetLine.balancing_account_id,
          );
          if (glAccount) {
            targetLine.balancing_display_name = glAccount.displayName;
          }
        }
      }
    } else if (type === "balancing_account") {
      if (target === "customer") {
        targetLine.balancing_account_id =
          selectedRecord.gl_account_receivable || "";
      } else if (target === "supplier") {
        targetLine.balancing_account_id =
          selectedRecord.gl_account_payable || "";
      } else {
        targetLine.balancing_account_id = selectedRecord.id;
      }

      targetLine.balancing_display_name = selectedRecord.code
        ? `${selectedRecord.code} - ${selectedRecord.name}`
        : selectedRecord.name;
    }

    updated[index] = targetLine;
    setLines(updated);
    setActiveModal(null);
  };

  const addLineRow = () => {
    if (formDisabled) return;
    setLines([...lines, createInitialRow()]);
  };

  const removeLineRow = (index: number) => {
    if (formDisabled || lines.length <= 1) return;
    setLines(lines.filter((_, i) => i !== index));
  };

  const handleCancelEdit = () => {
    if (originalMetadata) {
      setMetadata(originalMetadata);
    }
    if (originalLines) {
      setLines(originalLines);
    }
    setErrorMsg(null);
    setIsEditing(false);
  };

  // Callback function when allocations are applied from modal
  const handleApplyAllocations = (
    index: number,
    newAllocations: LineAllocationItem[],
  ) => {
    handleLineChange(index, "allocations", newAllocations);
  };

  const handlePostJournal = async () => {
    setIsPosting(true);

    try {
      await handlePersistAction(true);
    } finally {
      // Close the confirm box either way so the result (or error) is visible.
      setShowPostConfirmModal(false);
      setIsPosting(false);
    }
  };

  const handlePersistAction = async (
    postToLedger: boolean = false,
  ): Promise<boolean> => {
    setErrorMsg(null);

    // Show problems in the form and, when posting, as a toast too.
    const fail = (message: string) => {
      setErrorMsg(message);
      if (postToLedger) toast.error(message);
    };

    if (!metadata.entry_date) {
      fail(
        "Journal entry header requires a valid Entry Date definition.",
      );
      return false;
    }

    // Validate that the journal contains at least one valid line
    const hasValidLine = lines.some((line) => {
      const hasAccount =
        line.transaction_type === "gl_no" ? !!line.account_id : !!line.party_id;

      const amount =
        Number(line.debit || 0) > 0
          ? Number(line.debit || 0)
          : Number(line.credit || 0);

      return hasAccount && amount > 0;
    });

    if (!hasValidLine) {
      fail(
        "Journal is empty. Please add at least one journal line with an account and amount.",
      );
      return false;
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (line.transaction_type === "gl_no" && !line.account_id) {
        fail(
          `Line ${i + 1}: Missing explicit G/L Account binding target`,
        );
        return false;
      }

      if (line.transaction_type !== "gl_no" && !line.party_id) {
        fail(
          `Line ${i + 1}: Missing sub-ledger party profile reference link`,
        );
        return false;
      }

      const lineAmount =
        Number(line.debit || 0) > 0
          ? Number(line.debit)
          : Number(line.credit || 0);

      if (lineAmount === 0) {
        fail(
          `Line ${i + 1}: Entry legs require an amount value greater than 0 (Debit or Credit)`,
        );
        return false;
      }

      if (Number(line.exchange_rate || 0) <= 0) {
        fail(
          `Line ${i + 1}: Exchange conversion rate cannot be zero or a negative expression`,
        );
        return false;
      }

      // Validate allocations against total line amount
      if (line.allocations && line.allocations.length > 0) {
        const totalAllocated = line.allocations.reduce(
          (sum, item) => sum + Number(item.amount || 0),
          0,
        );

        if (totalAllocated > lineAmount) {
          fail(
            `Line ${i + 1}: Total allocated amount (${totalAllocated.toFixed(
              2,
            )}) exceeds the line total (${lineAmount.toFixed(2)}).`,
          );
          return false;
        }
      }
    }

    if (postToLedger && !isBalanced) {
      fail(
        `Posting blocked: Journal entries must be perfectly balanced. Discrepancy: ${difference.toFixed(2)}`,
      );
      return false;
    }

    try {
      setLoading(true);
      show("Saving...");

      const payload: JournalPayload2 = {
        entry_date: metadata.entry_date,
        is_posted: postToLedger,
        source:
          journalType === "general"
            ? "GENERAL"
            : (journalType.toUpperCase() as JournalSource),
        lines: lines.map((line) => ({
          posting_date: line.posting_date,
          document_type: line.document_type,
          document_no: line.document_no,
          transaction_type: line.transaction_type,
          account_id: line.account_id,
          party_id: line.party_id,
          party_type:
            line.transaction_type !== "gl_no"
              ? line.transaction_type
              : undefined,
          currency_id: line.currency_id || undefined,
          exchange_rate: Number(line.exchange_rate || 1.0),
          debit: line.debit,
          credit: line.credit,
          currency_amount: Number(
            (
              (line.debit > 0 ? line.debit : line.credit) *
              Number(line.exchange_rate || 1.0)
            ).toFixed(2),
          ),
          description: line.description,
          balancing_account_id: line.balancing_account_id || undefined,
          allocations: line.allocations || [],
        })),
      };

      const method = journalId ? "PUT" : "POST";
      const url = journalId ? `${apiBase}/${journalId}` : apiBase;

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));

        // New journal saved as a draft but posting was refused (e.g. closed
        // period): open the draft so it isn't saved twice on the next try.
        if (errData.saved_as_draft && errData.id && !journalId) {
          router.replace(`${redirectPath}/${errData.id}`);
        }

        throw new Error(
          errData.error ||
            (postToLedger ? "Could not post the journal." : "Could not save the journal."),
        );
      }

      const resData = await res.json();

      if (postToLedger) {
        // Posted: say so, then go back to the listing
        toast.success(
          `${journalLabel}${resData?.entry_no ? ` ${resData.entry_no}` : ""} posted to the ledger.`,
        );
        setIsPosted(true);
        router.push(redirectPath);
        router.refresh();
      } else {
        // Saved as draft: Update original state snapshots and switch to View Mode
        setOriginalMetadata(metadata);
        setOriginalLines(lines);
        setIsEditing(false);

        if (!journalId && resData?.id) {
          // If creating a new record, update the URL without triggering full reload
          router.replace(`${redirectPath}/${resData.id}`);
        } else {
          router.refresh();
        }
      }

      return true;
    } catch (err) {
      fail(err instanceof Error ? err.message : "Something went wrong.");
      return false;
    } finally {
      hide();
      setLoading(false);
    }
  };

  const activeAllocationLine =
    allocationModalIndex !== null ? lines[allocationModalIndex] : null;

  const journalLabel =
    journalType === "customer"
      ? "Customer Journal"
      : journalType === "supplier"
        ? "Supplier Journal"
        : journalType === "item"
          ? "Item Journal"
          : "General Journal";

  const journalIcon =
    journalType === "customer"
      ? "tabler:user-dollar"
      : journalType === "supplier"
        ? "tabler:truck-delivery"
        : journalType === "item"
          ? "tabler:package"
          : "tabler:notebook";

  const fmt = (n: number) =>
    n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const postDisabled =
    loading ||
    isPosting ||
    (!isBalanced && lines.every((l) => !l.balancing_account_id));

  const btnBase =
    "flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const btnPrimary = `${btnBase} bg-emerald-800 text-white hover:bg-emerald-900`;
  const btnOutline = `${btnBase} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800`;

  const cellInput =
    "h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-1.5 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:disabled:bg-slate-800/60";
  const lookupDisplay =
    "h-8 w-full min-w-0 truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 font-mono text-[11px] text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200";
  const lookupButton =
    "flex h-8 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400 dark:disabled:border-slate-700 dark:disabled:bg-slate-800";
  const thClass =
    "px-1 py-2.5 text-[12px] font-semibold tracking-wide text-emerald-50";

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: journalLabel, href: `${redirectPath}` },
          { label: metadata.entry_no ? `${metadata.entry_no}` : "New" },
        ]}
      />
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
            <Icon icon={journalIcon} className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                {journalLabel}
              </h1>
              {/* <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                #{metadata.entry_no || "DRAFT"}
              </span> */}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                  isPosted
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                    : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${isPosted ? "bg-emerald-500" : "bg-amber-500"}`}
                />
                {isPosted ? "Posted" : journalId ? "Draft" : "New"}
              </span>
              {!isPosted && isEditing && journalId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-400">
                  <Icon icon="tabler:pencil" className="h-3.5 w-3.5" />
                  Editing
                </span>
              )}
            </div>

            {metadata.entry_no && (
              <span className="text-xs font-semibold text-slate-500">
                {metadata.entry_no || "DRAFT"}
              </span>
            )}
          </div>
        </div>

        {/* Header actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!readOnly && (
            <>
              {isPosted && (
                <button
                  type="button"
                  onClick={() => setShowNavigateModal(true)}
                  className={btnOutline}
                >
                  <Icon
                    icon="tabler:route"
                    className="h-4.5 w-4.5 text-emerald-700"
                  />
                  Navigate
                </button>
              )}

              {!isPosted && (
                <button
                  type="button"
                  disabled={postDisabled}
                  onClick={() => setShowPostConfirmModal(true)}
                  className={`${btnBase} border border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}
                  title={
                    postDisabled && !loading && !isPosting
                      ? "Journal must be balanced before posting"
                      : "Post this journal to the ledger"
                  }
                >
                  <Icon icon="tabler:send" className="h-4.5 w-4.5" />
                  {isPosting ? "Posting..." : "Post Journal"}
                </button>
              )}

              {!isEditing ? (
                /* VIEW MODE BUTTONS */
                <>
                  {!isPosted && (
                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      className={btnPrimary}
                    >
                      <Icon icon="tabler:edit" className="h-4.5 w-4.5" />
                      Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => router.back()}
                    className={btnOutline}
                  >
                    <Icon icon="tabler:x" className="h-4.5 w-4.5" />
                    Close
                  </button>
                </>
              ) : (
                /* EDIT MODE BUTTONS */
                <>
                  <button
                    type="button"
                    onClick={() => handlePersistAction(false)}
                    disabled={loading}
                    className={btnPrimary}
                  >
                    <Icon icon="tabler:device-floppy" className="h-4.5 w-4.5" />
                    {loading ? "Saving..." : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={journalId ? handleCancelEdit : () => router.back()}
                    disabled={loading}
                    className={btnOutline}
                  >
                    <Icon icon="tabler:x" className="h-4.5 w-4.5" />
                    Cancel
                  </button>
                </>
              )}
            </>
          )}
          {readOnly && (
            <button
              type="button"
              onClick={() => router.back()}
              className={btnOutline}
            >
              <Icon icon="tabler:x" className="h-4.5 w-4.5" />
              Close
            </button>
          )}
        </div>
      </div>

      {/* Error banner */}
      {errorMsg && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <Icon
            icon="tabler:alert-triangle"
            className="mt-0.5 h-5 w-5 shrink-0"
          />
          <span className="flex-1 font-medium">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="rounded-md p-0.5 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/40"
            title="Dismiss"
          >
            <Icon icon="tabler:x" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-white p-4 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:to-[#11161D]">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-emerald-700 dark:text-emerald-400">
            <Icon icon="tabler:list-numbers" className="h-4 w-4" />
            Lines
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {lines.length}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-sky-50 to-white p-4 dark:border-sky-900/60 dark:from-sky-950/40 dark:to-[#11161D]">
          <div className="flex items-center gap-2 text-xs font-semibold  tracking-wider text-sky-700 dark:text-sky-400">
            <Icon icon="tabler:arrow-down-left" className="h-4 w-4" />
            Total Debit ({baseCurrencyCode})
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {fmt(totalDebitConverted)}
          </p>
        </div>
        <div className="rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-50 to-white p-4 dark:border-violet-900/60 dark:from-violet-950/40 dark:to-[#11161D]">
          <div className="flex items-center gap-2 text-xs font-semibold  tracking-wider text-violet-700 dark:text-violet-400">
            <Icon icon="tabler:arrow-up-right" className="h-4 w-4" />
            Total Credit ({baseCurrencyCode})
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {fmt(totalCreditConverted)}
          </p>
        </div>
        {/* <div
          className={`rounded-2xl border p-4 ${
            isBalanced
              ? "border-emerald-300 bg-gradient-to-br from-emerald-600 to-emerald-800 text-white dark:border-emerald-700"
              : "border-red-200 bg-gradient-to-br from-red-50 to-white dark:border-red-900/60 dark:from-red-950/40 dark:to-[#11161D]"
          }`}
        > */}
        <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50 to-white p-4 dark:border-orange-900/60 dark:from-orange-950/40 dark:to-[#11161D]">
          {/* <div
            className={`flex items-center gap-2 text-xs font-semibold tracking-wider ${
              isBalanced ? "text-emerald-100" : "text-red-700 dark:text-red-400"
            }`}
          > */}
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-orange-700 dark:text-orange-400">
            <Icon
              icon={isBalanced ? "tabler:scale" : "tabler:scale-off"}
              className="h-4 w-4"
            />
            {isBalanced ? "Balanced" : "Difference"}
          </div>
          {/* <p
            className={`mt-2 font-mono text-2xl font-bold ${
              isBalanced ? "text-white" : "text-red-600 dark:text-red-400"
            }`}
          > */}
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {fmt(difference)}
          </p>
        </div>
      </div>

      {/* Journal lines */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/90 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
              <Icon icon="tabler:table" className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Journal Lines
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {formDisabled
                  ? "Click Edit to change the lines."
                  : "Pick an account, enter a debit or credit, and add a balancing G/L if needed."}
              </p>
            </div>
          </div>
          {!formDisabled && (
            <button type="button" onClick={addLineRow} className={btnPrimary}>
              <Icon icon="tabler:row-insert-bottom" className="h-4.5 w-4.5" />
              Add Line
            </button>
          )}
        </div>

        {/* MATRIX LAYOUT */}
        <div className="overflow-x-auto px-2">
          <table className="w-full min-w-[940px] table-fixed border-collapse text-left text-xs">
            <thead>
              <tr className="select-none bg-emerald-800 dark:bg-emerald-900">
                <th className={`${thClass} w-[114px] pl-2`}>Posting Date</th>
                <th className={`${thClass} w-[124px]`}>Doc. Type</th>
                <th className={`${thClass} w-[68px]`}>Doc. No.</th>
                <th className={`${thClass} w-[96px]`}>Tx Type</th>
                <th className={`${thClass} `}>Account</th>
                <th className={`${thClass} w-[78px]`}>Curr.</th>
                <th className={`${thClass} w-[84px] text-right`}>Debit</th>
                <th className={`${thClass} w-[84px] text-right`}>Credit</th>
                <th className={`${thClass} w-[54px] text-right`}>Rate</th>
                <th className={`${thClass} w-[88px] text-right`}>Converted</th>
                <th className={`${thClass} `}>Balancing G/L</th>
                <th className={`${thClass} w-[64px] text-center`}>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lines.map((line, index) => {
                const localAmount = line.debit > 0 ? line.debit : line.credit;
                const convertedValue = localAmount * line.exchange_rate;

                const debitDisabled = isDebitDisabled(line);
                const creditDisabled = isCreditDisabled(line);

                const isPartyLine =
                  line.transaction_type === "supplier" ||
                  line.transaction_type === "customer";

                const totalLineAllocated = (line.allocations || []).reduce(
                  (s, a) => s + (a.amount || 0),
                  0,
                );

                return (
                  <tr
                    key={index}
                    className={`transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${
                      index % 2 === 1
                        ? "bg-slate-50/60 dark:bg-slate-900/40"
                        : ""
                    }`}
                  >
                    <td className="py-1.5 pl-2 pr-1">
                      <DatePicker
                        id={`posting-date-${index}`}
                        disabled={formDisabled}
                        className="h-8 rounded-md border-slate-200 px-1.5"
                        value={
                          line.posting_date
                            ? new Date(line.posting_date)
                            : undefined
                        }
                        onChange={(selectedDate) => {
                          if (!selectedDate) return;
                          const year = selectedDate.getFullYear();
                          const month = String(
                            selectedDate.getMonth() + 1,
                          ).padStart(2, "0");
                          const day = String(selectedDate.getDate()).padStart(
                            2,
                            "0",
                          );
                          const localIsoString = `${year}-${month}-${day}`;

                          handleLineChange(
                            index,
                            "posting_date",
                            localIsoString,
                          );
                        }}
                      />
                    </td>

                    <td className="px-1 py-1.5">
                      <select
                        disabled={formDisabled}
                        value={line.document_type || "Payment"}
                        onChange={(e) =>
                          handleLineChange(
                            index,
                            "document_type",
                            e.target.value,
                          )
                        }
                        className={cellInput}
                      >
                        {isGeneral ? (
                          <>
                            <option value="General Journal">
                              General Journal
                            </option>
                            <option value="Payment">Payment</option>
                            <option value="Refund">Refund</option>
                          </>
                        ) : (
                          <>
                            <option value="Payment">Payment</option>
                            <option value="Refund">Refund</option>
                          </>
                        )}
                      </select>
                    </td>

                    <td className="px-1 py-1.5">
                      <input
                        type="text"
                        disabled={formDisabled}
                        placeholder="REF"
                        value={line.document_no}
                        onChange={(e) =>
                          handleLineChange(index, "document_no", e.target.value)
                        }
                        className={`${cellInput} text-center font-mono capitalize`}
                      />
                    </td>

                    <td className="px-1 py-1.5">
                      <select
                        disabled={formDisabled || journalType !== "general"}
                        value={line.transaction_type}
                        onChange={(e) =>
                          handleLineChange(
                            index,
                            "transaction_type",
                            e.target.value,
                          )
                        }
                        className={`${cellInput} font-semibold`}
                      >
                        <option value="gl_no">G/L No.</option>
                        <option value="customer">Customer</option>
                        <option value="supplier">Supplier</option>
                      </select>
                    </td>

                    <td className="px-1 py-1.5">
                      <div className="flex gap-0.5">
                        <input
                          type="text"
                          readOnly
                          placeholder={`Select ${line.transaction_type === "gl_no" ? "G/L account" : line.transaction_type}...`}
                          title={
                            line.display_code
                              ? `${line.display_code} - ${line.display_name}`
                              : ""
                          }
                          value={
                            line.display_code
                              ? `${line.display_code} - ${line.display_name}`
                              : ""
                          }
                          className={lookupDisplay}
                        />
                        <button
                          type="button"
                          disabled={formDisabled}
                          title="Look up account"
                          onClick={() =>
                            setActiveModal({
                              index,
                              type: "main_account",
                              target:
                                line.transaction_type === "gl_no"
                                  ? "gl"
                                  : line.transaction_type,
                            })
                          }
                          className={lookupButton}
                        >
                          <Icon
                            icon="tabler:external-link"
                            className="h-4 w-4"
                          />
                        </button>
                      </div>
                    </td>

                    <td className="px-1 py-1.5">
                      <select
                        disabled={formDisabled}
                        value={line.currency_id}
                        onChange={(e) =>
                          handleLineChange(index, "currency_id", e.target.value)
                        }
                        className={`${cellInput} text-center font-bold`}
                      >
                        <option value="">{baseCurrencyCode}</option>
                        {currencies
                          .filter((c) => !c.is_base)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code}
                            </option>
                          ))}
                      </select>
                    </td>

                    <td className="px-1 py-1.5">
                      <NumericTextInput
                        value={Number(line.debit)}
                        allowDecimals
                        decimalScale={2}
                        disabled={debitDisabled}
                        onChange={(val) =>
                          handleLineChange(index, "debit", String(val))
                        }
                        className={`${cellInput} text-right font-mono ${
                          Number(line.debit) > 0
                            ? "font-semibold text-sky-700 dark:text-sky-400"
                            : ""
                        }`}
                      />
                    </td>
                    <td className="px-1 py-1.5">
                      <NumericTextInput
                        value={Number(line.credit)}
                        allowDecimals
                        decimalScale={2}
                        disabled={creditDisabled}
                        onChange={(val) =>
                          handleLineChange(index, "credit", String(val))
                        }
                        className={`${cellInput} text-right font-mono ${
                          Number(line.credit) > 0
                            ? "font-semibold text-violet-700 dark:text-violet-400"
                            : ""
                        }`}
                      />
                    </td>

                    <td className="px-1 py-1.5">
                      <NumericTextInput
                        value={Number(
                          line.currency_id ? line.exchange_rate : 1,
                        )}
                        allowDecimals
                        decimalScale={2}
                        disabled={!line.currency_id || formDisabled}
                        onChange={(val) =>
                          handleLineChange(index, "exchange_rate", String(val))
                        }
                        className={`${cellInput} text-right font-mono`}
                      />
                    </td>

                    <td className="px-1 py-1.5 text-right">
                      <span
                        title={
                          convertedValue > 0 ? fmt(convertedValue) : "0.00"
                        }
                        className="block w-full truncate rounded-md bg-emerald-50 px-1.5 py-1.5 font-mono font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        {convertedValue > 0 ? fmt(convertedValue) : "0.00"}
                      </span>
                    </td>

                    <td className="px-1 py-1.5">
                      <div className="flex gap-0.5">
                        <input
                          type="text"
                          readOnly
                          placeholder="None"
                          title={line.balancing_display_name || ""}
                          value={line.balancing_display_name || ""}
                          className={lookupDisplay}
                        />
                        <button
                          type="button"
                          disabled={formDisabled}
                          title="Look up balancing G/L account"
                          onClick={() =>
                            setActiveModal({
                              index,
                              type: "balancing_account",
                              target: "gl",
                            })
                          }
                          className={lookupButton}
                        >
                          <Icon
                            icon="tabler:external-link"
                            className="h-4 w-4"
                          />
                        </button>
                      </div>
                    </td>

                    <td className="px-1 py-1.5">
                      <div className="flex items-center justify-center gap-1">
                        {isPartyLine && (
                          <button
                            type="button"
                            title={
                              totalLineAllocated > 0
                                ? `Allocated ${fmt(totalLineAllocated)}`
                                : "Allocate to invoices"
                            }
                            disabled={
                              formDisabled || !line.party_id || localAmount <= 0
                            }
                            onClick={() => setAllocationModalIndex(index)}
                            className={`flex h-7 w-7 items-center justify-center rounded-md border transition disabled:cursor-not-allowed disabled:opacity-40 ${
                              totalLineAllocated > 0
                                ? "border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                            }`}
                          >
                            <Icon icon="tabler:box-seam" className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Remove line"
                          disabled={lines.length === 1 || formDisabled}
                          onClick={() => removeLineRow(index)}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-300 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400 dark:disabled:border-slate-700 dark:disabled:bg-slate-800"
                        >
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-emerald-200 bg-emerald-50/70 font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                <td
                  colSpan={9}
                  className="px-3 py-3 text-right text-xs tracking-wider"
                >
                  Converted totals ({baseCurrencyCode}) &middot; Dr{" "}
                  {fmt(totalDebitConverted)} &middot; Cr{" "}
                  {fmt(totalCreditConverted)}
                </td>
                <td colSpan={3} className="px-3 py-3">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                      isBalanced
                        ? "bg-emerald-600 text-white"
                        : "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                    }`}
                  >
                    <Icon
                      icon={
                        isBalanced
                          ? "tabler:circle-check"
                          : "tabler:alert-circle"
                      }
                      className="h-3.5 w-3.5"
                    />
                    {isBalanced ? "Balanced" : `Out by ${fmt(difference)}`}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {activeModal?.target === "gl" && (
        <GLAccountLookupModal
          open={true}
          onClose={() => setActiveModal(null)}
          onSelect={(rec: GLAccountLookupRecord) =>
            handleModalSelection({
              id: rec.id,
              code: rec.code,
              name: rec.name,
            })
          }
        />
      )}

      {activeModal?.target === "customer" && (
        <CustomerLookupModal
          open={true}
          onClose={() => setActiveModal(null)}
          onSelect={(rec: CustomerLookupItem) =>
            handleModalSelection({
              id: rec.id,
              code: rec.customer_code || "CUST",
              name: rec.name,
              currency_id: rec.currency_id,
              gl_account_receivable: rec.gl_account_receivable,
            })
          }
        />
      )}

      {activeModal?.target === "supplier" && (
        <SupplierLookupModal
          open={true}
          onClose={() => setActiveModal(null)}
          onSelect={(rec: SupplierLookupItem) =>
            handleModalSelection({
              id: rec.id,
              code: rec.supplier_code || "SUPP",
              name: rec.name,
              currency_id: rec.currency_id,
              gl_account_payable: rec.gl_account_payable,
            })
          }
        />
      )}

      {/* ALLOCATION MODAL BINDING */}
      {activeAllocationLine && allocationModalIndex !== null && (
        <AllocateJournalPaymentModal
          isOpen={allocationModalIndex !== null}
          onClose={() => setAllocationModalIndex(null)}
          partyId={activeAllocationLine.party_id}
          partyType={
            activeAllocationLine.transaction_type as "supplier" | "customer"
          }
          documentType={activeAllocationLine.document_type}
          paymentAmount={
            activeAllocationLine.debit > 0
              ? activeAllocationLine.debit
              : activeAllocationLine.credit
          }
          currencyIsoCode={
            currencies.find((c) => c.id === activeAllocationLine.currency_id)
              ?.code || baseCurrencyCode
          }
          initialAllocations={activeAllocationLine.allocations || []}
          onApplyAllocations={(allocations) =>
            handleApplyAllocations(allocationModalIndex, allocations)
          }
        />
      )}

      {isPosted && journalId && (
        <PostedTransactionsModal
          isOpen={showNavigateModal}
          onClose={() => setShowNavigateModal(false)}
          documentNo={metadata.entry_no}
          documentTitle="Journal"
          fetchEndpoint={`/api/finance/general-journal/${journalId}/posted-entries`}
        />
      )}

      <GeneralConfirmModal
        isOpen={showPostConfirmModal}
        title="Post Journal"
        message="Are you sure you want to post this journal? Posted journals can't be edited."
        onConfirm={handlePostJournal}
        onCancel={() => setShowPostConfirmModal(false)}
        loading={isPosting}
      />
    </div>
  );
}
