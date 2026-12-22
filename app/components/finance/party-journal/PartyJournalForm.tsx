// app/components/finance/party-journal/PartyJournalForm.tsx
// Customer / Supplier Journal screen: one payment, refund or adjustment for one
// party, allocated to that party's open documents.
//
//   Customer: Receive Payment · Customer Refund · Customer Adjustment
//   Supplier: Pay Supplier    · Supplier Refund · Supplier Adjustment
//
// Saved as a one-line journal: the party line (debit or credit) with the bank /
// G/L account as its balancing account, plus allocations to open ledger entries.
// Older journals with several lines open in the previous multi-line form.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import AttachmentLinks from "@/app/components/shared/AttachmentLinks";
import { useAttachmentUpload } from "@/app/components/shared/AttachmentPicker";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { PostedTransactionsModal } from "@/app/components/finance/posted-entries/PostedTransactionsModal";
import CustomerLookupModal, { CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import SupplierLookupModal, { SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
import GLAccountLookupModal, { GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import JournalForm from "@/app/components/finance/journals/JournalForm";
import { useFinanceAccess } from "@/app/components/finance/hooks/useFinanceAccess";
import DeleteDraftJournalButton from "@/app/components/finance/journals/DeleteDraftJournalButton";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type PartyType = "customer" | "supplier";
type Mode = "payment" | "refund" | "adjustment";
type Direction = "decrease" | "increase";

type Currency = { id: string; code: string; name?: string; exchange_rate: string | number; is_base: boolean };

type OpenDoc = {
  id: string;
  document_no: string;
  document_type: string;
  posting_date: string;
  currency_code: string;
  /** Full document amount (document currency). */
  original_amount_fcy?: number;
  remaining_amount_fcy: number;
  /** Not in the open list any more (e.g. settled by this posted payment). */
  closed?: boolean;
};

type LoadedAllocation = {
  invoice_ledger_id?: string;
  amount?: number | string;
  allocated_amount?: number | string;
  document_no?: string | null;
  document_type?: string | null;
  posting_date?: string | null;
  original_amount_fcy?: number | string | null;
};

type LoadedLine = {
  party_id?: string | null;
  party_type?: string | null;
  party_name?: string | null;
  customer_code?: string | null;
  supplier_code?: string | null;
  document_type?: string | null;
  document_no?: string | null;
  description?: string | null;
  currency_id?: string | null;
  exchange_rate?: number | string | null;
  debit?: number | string | null;
  credit?: number | string | null;
  reference_id?: string | null;
  balancing_account_code?: string | null;
  balancing_account_name?: string | null;
  allocations?: LoadedAllocation[] | null;
};

type LoadedJournal = {
  entry_no?: string | null;
  entry_date?: string | null;
  reference?: string | null;
  notes?: string | null;
  payment_method?: string | null;
  is_posted?: boolean;
};

type Party = { id: string; code: string; name: string };
type Account = { id: string; code: string; name: string };

/* ------------------------------------------------------------------ */
/* Per-party wording and posting rules                                 */
/* ------------------------------------------------------------------ */

const CONFIG = {
  customer: {
    title: "Customer Journal",
    listLabel: "Customer Journals",
    subtitle: "Record money received from customers and allocate it to invoices.",
    icon: "tabler:users",
    partyLabel: "Customer",
    apiBase: "/api/finance/customer-journal",
    route: "customer-journal",
    module: "customer_journal",
    tabs: {
      payment: { label: "Receive Payment", icon: "tabler:arrow-down-left", amount: "Amount Received", post: "Post Payment" },
      refund: { label: "Customer Refund", icon: "tabler:arrow-up-right", amount: "Amount Refunded", post: "Post Refund" },
      adjustment: { label: "Customer Adjustment", icon: "tabler:list-details", amount: "Adjustment Amount", post: "Post Adjustment" },
    },
  },
  supplier: {
    title: "Supplier Journal",
    listLabel: "Supplier Journals",
    subtitle: "Record payments to suppliers and allocate them to open invoices.",
    icon: "tabler:truck",
    partyLabel: "Supplier",
    apiBase: "/api/finance/supplier-journal",
    route: "supplier-journal",
    module: "supplier_journal",
    tabs: {
      payment: { label: "Pay Supplier", icon: "tabler:arrow-up-right", amount: "Amount Paid", post: "Post Payment" },
      refund: { label: "Supplier Refund", icon: "tabler:arrow-down-left", amount: "Amount Refunded", post: "Post Refund" },
      adjustment: { label: "Supplier Adjustment", icon: "tabler:list-details", amount: "Adjustment Amount", post: "Post Adjustment" },
    },
  },
} as const;

const MODES: Mode[] = ["payment", "refund", "adjustment"];
const PAYMENT_METHODS = ["Bank Transfer", "BACS", "Cheque", "Cash", "Card", "Direct Debit", "Other"];

/**
 * Line document type. Payments and refunds use Payment / Refund. Adjustments use the
 * ledger document that moves the balance the same way: a credit note (customer) or
 * debit note (supplier) lowers it, an invoice raises it.
 */
function documentTypeFor(party: PartyType, mode: Mode, direction: Direction): string {
  if (mode === "payment") return "Payment";
  if (mode === "refund") return "Refund";
  if (direction === "increase") return "INVOICE";
  return party === "customer" ? "CREDIT_NOTE" : "DEBIT_NOTE";
}

/** Does the party line take the amount as a debit? */
function isDebit(party: PartyType, mode: Mode, direction: Direction): boolean {
  if (party === "customer") {
    if (mode === "payment") return false; // money in: customer credited
    if (mode === "refund") return true; // money out: customer debited
    return direction === "increase";
  }
  if (mode === "payment") return true; // money out: supplier debited
  if (mode === "refund") return false; // money back: supplier credited
  return direction === "decrease";
}

function modeFromDocType(docType: string | null | undefined): { mode: Mode; direction: Direction } {
  const t = (docType || "").toUpperCase();
  if (t.includes("REFUND")) return { mode: "refund", direction: "decrease" };
  if (t.includes("PAYMENT") || !t) return { mode: "payment", direction: "decrease" };
  if (t.includes("INVOICE")) return { mode: "adjustment", direction: "increase" };
  return { mode: "adjustment", direction: "decrease" };
}

function allocationTitle(party: PartyType, mode: Mode, direction: Direction) {
  if (mode === "refund") return party === "customer" ? "Allocate to Credit Notes" : "Allocate to Debit Notes";
  if (mode === "adjustment" && direction === "increase") return "Allocate to Open Payments";
  return "Allocate to Invoices";
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const toNum = (v: string | number | null | undefined) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt2 = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cleanAmount = (raw: string) => raw.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
const ymdLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseYmd = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};
const fmtDate = (s?: string | null) => {
  const d = parseYmd(s);
  return d ? d.toLocaleDateString("en-GB") : "—";
};

function makeMoney(code: string) {
  try {
    const f = new Intl.NumberFormat("en-GB", { style: "currency", currency: code || "GBP" });
    return (n: number) => f.format(n || 0);
  } catch {
    return (n: number) => `${code} ${fmt2(n || 0)}`;
  }
}

const card = "rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]";
const labelCls = "mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-300";
const inputCls =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";

function PickerButton({
  text,
  placeholder,
  onClick,
  disabled,
  invalid,
  icon = "tabler:external-link",
}: {
  text: string;
  placeholder: string;
  onClick: () => void;
  disabled?: boolean;
  invalid?: boolean;
  icon?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={text || undefined}
      className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm text-slate-900 outline-none transition hover:border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900 ${
        invalid ? "border-rose-400" : "border-slate-200 dark:border-slate-700"
      }`}
    >
      <span className={`truncate ${text ? "" : "text-slate-400"}`}>{text || placeholder}</span>
      {!disabled && <Icon icon={icon} className="h-4 w-4 shrink-0 text-slate-400" />}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function PartyJournalForm({
  slug,
  partyType,
  journalId,
}: {
  slug: string;
  partyType: PartyType;
  journalId?: string;
}) {
  const router = useRouter();
  const cfg = CONFIG[partyType];
  const listPath = `/${slug}/finance/${cfg.route}`;

  const [loading, setLoading] = useState(Boolean(journalId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [saving, setSaving] = useState<"draft" | "post" | null>(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [showEntries, setShowEntries] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Lookups
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [partyModal, setPartyModal] = useState(false);
  const [accountModal, setAccountModal] = useState(false);

  // Journal
  const [entryNo, setEntryNo] = useState("");
  const [isPosted, setIsPosted] = useState(false);
  const [mode, setMode] = useState<Mode>("payment");
  const [direction, setDirection] = useState<Direction>("decrease");
  const [party, setParty] = useState<Party | null>(null);
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [method, setMethod] = useState("Bank Transfer");
  const [account, setAccount] = useState<Account | null>(null);
  const [amount, setAmount] = useState("");
  const [amountAuto, setAmountAuto] = useState(true);
  const [currencyId, setCurrencyId] = useState("");
  const [rate, setRate] = useState("1");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");

  // Allocations: ledger entry id → amount text
  const [docs, setDocs] = useState<OpenDoc[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const loadedAllocs = useRef<LoadedAllocation[]>([]);

  // Attachments chosen before the journal exists
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [fileProblem, setFileProblem] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const { upload, isUploading } = useAttachmentUpload();

  // Role permissions (Customer / Supplier Journal): Add / Edit to save, Post to post, Delete for drafts.
  const access = useFinanceAccess(partyType === "customer" ? "customer_journal" : "supplier_journal");
  const canSave = journalId ? access.canEdit : access.canCreate;
  const readOnly = isPosted || !canSave;
  const tab = cfg.tabs[mode];
  const docType = documentTypeFor(partyType, mode, direction);

  const base = currencies.find((c) => c.is_base);
  const baseCode = base?.code || "GBP";
  const currency = currencies.find((c) => c.id === currencyId);
  const payCode = currency?.code || baseCode;
  const foreign = Boolean(currency && !currency.is_base);
  const money = useMemo(() => makeMoney(payCode), [payCode]);
  const baseMoney = useMemo(() => makeMoney(baseCode), [baseCode]);

  /* Load currencies and the journal */
  useEffect(() => {
    let cancelled = false;

    fetch("/api/parties/currencies")
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Currency[]) => !cancelled && setCurrencies(Array.isArray(list) ? list : []))
      .catch(() => undefined);

    if (journalId) {
      fetch(`${cfg.apiBase}/${journalId}`)
        .then(async (r) => {
          const json = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(json.error || "Could not load the journal.");
          return json as { journal: LoadedJournal; lines: LoadedLine[] };
        })
        .then(({ journal, lines }) => {
          if (cancelled) return;
          const partyLines = (lines || []).filter((l) => l.party_id);
          // Several lines, or not a single party line: keep the previous form for it.
          if ((lines || []).length !== 1 || partyLines.length !== 1) {
            setLegacy(true);
            return;
          }
          const l = partyLines[0];
          const m = modeFromDocType(l.document_type);
          setEntryNo(journal.entry_no || "");
          setIsPosted(Boolean(journal.is_posted));
          setMode(m.mode);
          setDirection(m.direction);
          setDate(parseYmd(journal.entry_date) ?? new Date());
          setReference(
            l.document_no && l.document_no !== journal.entry_no
              ? l.document_no
              : journal.reference && journal.reference !== journal.entry_no
                ? journal.reference
                : "",
          );
          setNotes(journal.notes || "");
          if (journal.payment_method) setMethod(journal.payment_method);
          setParty({
            id: l.party_id as string,
            code: (partyType === "customer" ? l.customer_code : l.supplier_code) || "",
            name: l.party_name || "",
          });
          if (l.reference_id) {
            setAccount({ id: l.reference_id, code: l.balancing_account_code || "", name: l.balancing_account_name || "" });
          }
          const amt = toNum(l.debit) || toNum(l.credit);
          setAmount(amt ? amt.toFixed(2) : "");
          setAmountAuto(false);
          setCurrencyId(l.currency_id || "");
          setRate(String(toNum(l.exchange_rate) || 1));

          loadedAllocs.current = l.allocations || [];
          const map: Record<string, string> = {};
          (l.allocations || []).forEach((a) => {
            const v = toNum(a.amount ?? a.allocated_amount);
            if (a.invoice_ledger_id && v > 0) map[a.invoice_ledger_id] = v.toFixed(2);
          });
          setAlloc(map);
        })
        .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load the journal."))
        .finally(() => !cancelled && setLoading(false));
    }

    return () => {
      cancelled = true;
    };
  }, [journalId, cfg.apiBase, partyType]);

  /* Open documents for the party and transaction type */
  useEffect(() => {
    if (!party?.id) {
      setDocs([]);
      return;
    }
    let cancelled = false;
    setDocsLoading(true);
    fetch(`/api/finance/${partyType}s/${party.id}/open-documents?docType=${encodeURIComponent(docType)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: OpenDoc[]) => {
        if (cancelled) return;
        const open: OpenDoc[] = (Array.isArray(rows) ? rows : []).map((d) => ({
          ...d,
          original_amount_fcy: Math.abs(toNum(d.original_amount_fcy)),
          remaining_amount_fcy: Math.abs(toNum(d.remaining_amount_fcy)),
        }));
        // Documents this journal already allocated to that are no longer open (posted view).
        const extra: OpenDoc[] = loadedAllocs.current
          .filter((a) => a.invoice_ledger_id && !open.some((d) => d.id === a.invoice_ledger_id))
          .map((a) => ({
            id: a.invoice_ledger_id as string,
            document_no: a.document_no || "Document",
            document_type: a.document_type || "",
            posting_date: a.posting_date || "",
            currency_code: payCode,
            original_amount_fcy: Math.abs(toNum(a.original_amount_fcy)),
            remaining_amount_fcy: 0,
            closed: true,
          }));
        setDocs([...open, ...extra]);
      })
      .catch(() => !cancelled && setDocs([]))
      .finally(() => !cancelled && setDocsLoading(false));
    return () => {
      cancelled = true;
    };
    // payCode only labels documents that are no longer open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party?.id, partyType, docType]);

  /* Totals */
  const allocated = round2(Object.values(alloc).reduce((s, v) => s + toNum(v), 0));
  const amountNum = round2(toNum(amount));
  const unallocated = round2(amountNum - allocated);
  const outstanding = round2(docs.filter((d) => !d.closed).reduce((s, d) => s + d.remaining_amount_fcy, 0));
  const rateNum = toNum(rate);
  const amountBase = round2(amountNum * (rateNum || 0));

  // While the amount has not been typed, it follows the allocations.
  const syncAmount = (nextAlloc: Record<string, string>) => {
    if (!amountAuto) return;
    const total = round2(Object.values(nextAlloc).reduce((s, v) => s + toNum(v), 0));
    setAmount(total ? total.toFixed(2) : "");
  };

  const updateAlloc = (next: Record<string, string>) => {
    setAlloc(next);
    syncAmount(next);
  };

  const resetAllocations = () => {
    loadedAllocs.current = [];
    setAlloc({});
    if (amountAuto) setAmount("");
  };

  /* Allocation actions */
  const toggleDoc = (d: OpenDoc) => {
    if (readOnly || d.closed) return;
    const next = { ...alloc };
    if (next[d.id] !== undefined) {
      delete next[d.id];
    } else {
      const room = amountAuto ? d.remaining_amount_fcy : Math.max(0, round2(amountNum - allocated));
      const value = round2(Math.min(d.remaining_amount_fcy, room || (amountAuto ? d.remaining_amount_fcy : 0)));
      if (value <= 0) {
        toast.message("Nothing left to allocate: raise the amount first.");
        return;
      }
      next[d.id] = value.toFixed(2);
    }
    updateAlloc(next);
  };

  const toggleAll = () => {
    if (readOnly) return;
    const openDocs = docs.filter((d) => !d.closed);
    const allOn = openDocs.length > 0 && openDocs.every((d) => alloc[d.id] !== undefined);
    if (allOn) {
      updateAlloc({});
      return;
    }
    const next: Record<string, string> = {};
    let pool = amountAuto ? Infinity : amountNum;
    for (const d of openDocs) {
      if (pool <= 0) break;
      const v = round2(Math.min(d.remaining_amount_fcy, pool));
      if (v > 0) {
        next[d.id] = v.toFixed(2);
        pool = round2(pool - v);
      }
    }
    updateAlloc(next);
  };

  const setDocAmount = (d: OpenDoc, raw: string) => {
    const next = { ...alloc };
    const clean = cleanAmount(raw);
    if (!clean) delete next[d.id];
    else next[d.id] = clean;
    updateAlloc(next);
  };

  const tidyDocAmount = (d: OpenDoc) => {
    const v = toNum(alloc[d.id]);
    const next = { ...alloc };
    if (v <= 0) delete next[d.id];
    else next[d.id] = round2(d.closed ? v : Math.min(v, d.remaining_amount_fcy)).toFixed(2);
    updateAlloc(next);
  };

  /* Field changes */
  const chooseMode = (m: Mode) => {
    if (readOnly || m === mode) return;
    setMode(m);
    resetAllocations();
  };

  const chooseDirection = (d: Direction) => {
    if (readOnly || d === direction) return;
    setDirection(d);
    resetAllocations();
  };

  const chooseParty = (rec: CustomerLookupItem | SupplierLookupItem) => {
    const code = partyType === "customer" ? (rec as CustomerLookupItem).customer_code : (rec as SupplierLookupItem).supplier_code;
    if (rec.id !== party?.id) resetAllocations();
    setParty({ id: rec.id, code: code || "", name: rec.name });
    if (rec.currency_id) {
      const c = currencies.find((x) => x.id === rec.currency_id);
      if (c && !c.is_base) {
        setCurrencyId(c.id);
        setRate(String(toNum(c.exchange_rate) || 1));
      } else {
        setCurrencyId("");
        setRate("1");
      }
    }
    setPartyModal(false);
  };

  const chooseCurrency = (id: string) => {
    setCurrencyId(id);
    const c = currencies.find((x) => x.id === id);
    setRate(!c || c.is_base ? "1" : String(toNum(c.exchange_rate) || 1));
  };

  /* Validation */
  const problems = {
    party: !party,
    date: !date,
    account: !account,
    amount: amountNum <= 0,
    rate: rateNum <= 0,
  };

  const validate = (): string | null => {
    if (problems.party) return `Please choose the ${cfg.partyLabel.toLowerCase()}.`;
    if (problems.date) return "Please choose the date.";
    if (problems.account) return mode === "adjustment" ? "Please choose the adjustment G/L account." : "Please choose the bank account.";
    if (problems.amount) return `Please enter the ${tab.amount.toLowerCase()}.`;
    if (problems.rate) return "The exchange rate must be greater than zero.";
    if (allocated - amountNum > 0.005) return `You have allocated ${fmt2(allocated)}, more than the ${fmt2(amountNum)} entered.`;
    const over = docs.find((d) => !d.closed && toNum(alloc[d.id]) - d.remaining_amount_fcy > 0.005);
    if (over) return `${over.document_no}: the allocation is more than its outstanding amount.`;
    return null;
  };

  /* Save / post */
  const uploadPending = async (id: string) => {
    if (!pendingFiles.length) return;
    try {
      await upload(cfg.module, id, pendingFiles);
      setPendingFiles([]);
    } catch {
      toast.error("The journal was saved, but the attachment could not be uploaded. Please add it again.");
    }
  };

  const save = async (post: boolean) => {
    setSubmitted(true);
    const problem = validate();
    if (problem) {
      toast.error(problem);
      setConfirmPost(false);
      return;
    }

    setSaving(post ? "post" : "draft");
    try {
      const debitSide = isDebit(partyType, mode, direction);
      const description = `${tab.label} – ${party?.name ?? ""}`.trim();
      const day = ymdLocal(date as Date);
      const payload = {
        entry_date: day,
        reference: reference.trim(),
        description,
        notes,
        payment_method: mode === "adjustment" ? "" : method,
        is_posted: post,
        lines: [
          {
            posting_date: day,
            document_type: docType,
            document_no: reference.trim() || undefined,
            transaction_type: partyType,
            account_id: "",
            party_id: party?.id,
            party_type: partyType,
            currency_id: currencyId || undefined,
            exchange_rate: rateNum,
            debit: debitSide ? amountNum : 0,
            credit: debitSide ? 0 : amountNum,
            description,
            balancing_account_id: account?.id,
            allocations: Object.entries(alloc)
              .map(([id, v]) => ({ invoice_ledger_id: id, amount: round2(toNum(v)) }))
              .filter((a) => a.amount > 0),
          },
        ],
      };

      const res = await fetch(journalId ? `${cfg.apiBase}/${journalId}` : cfg.apiBase, {
        method: journalId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      const savedId: string | undefined = journalId || json?.id;

      if (!res.ok) {
        if (json.saved_as_draft && json.id && !journalId) {
          await uploadPending(json.id);
          toast.error(json.error || "Saved as a draft, but it could not be posted.");
          router.replace(`${listPath}/${json.id}`);
          return;
        }
        throw new Error(json.error || (post ? "Could not post the journal." : "Could not save the journal."));
      }

      if (savedId) await uploadPending(savedId);
      const no = json?.entry_no || entryNo;

      if (post) {
        toast.success(`${tab.label}${no ? ` ${no}` : ""} posted.`);
        router.push(listPath);
        router.refresh();
      } else {
        toast.success(`${tab.label}${no ? ` ${no}` : ""} saved as a draft.`);
        if (!journalId && savedId) router.replace(`${listPath}/${savedId}`);
        else router.refresh();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(null);
      setConfirmPost(false);
    }
  };

  /* Attachments */
  const addFiles = async (picked: FileList | null) => {
    if (!picked?.length) return;
    setFileProblem("");
    const ok: File[] = [];
    for (const file of Array.from(picked)) {
      if (!/^(application\/pdf|image\/(png|jpe?g))$/.test(file.type)) {
        setFileProblem(`${file.name}: only PDF, JPG or PNG files.`);
        continue;
      }
      if (file.size > 8 * 1024 * 1024) {
        setFileProblem(`${file.name} is larger than 8 MB.`);
        continue;
      }
      ok.push(file);
    }
    if (fileInput.current) fileInput.current.value = "";
    if (!ok.length) return;

    if (journalId) {
      try {
        await upload(cfg.module, journalId, ok.slice(0, 5));
        toast.success(ok.length === 1 ? "File attached." : `${ok.length} files attached.`);
      } catch {
        toast.error("The file could not be uploaded. Please try again.");
      }
    } else {
      setPendingFiles((prev) => {
        const next = [...prev];
        ok.forEach((f) => {
          if (next.length < 5 && !next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
        });
        return next;
      });
    }
  };

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  if (legacy && journalId) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          <Icon icon="tabler:info-circle" className="mt-0.5 h-4 w-4 shrink-0" />
          This journal has several lines, so it opens in the multi-line journal form.
        </div>
        <JournalForm slug={slug} journalId={journalId} journalType={partyType} apiBase={cfg.apiBase} redirectPath={listPath} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <Breadcrumbs items={[{ label: cfg.listLabel, href: listPath }, { label: "Journal" }]} />
        <div className={`${card} flex flex-col items-center gap-3 px-6 py-14 text-center`}>
          <Icon icon="tabler:alert-triangle" className="h-8 w-8 text-rose-500" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{loadError}</p>
          <button type="button" onClick={() => router.push(listPath)} className="text-sm font-semibold text-emerald-700 hover:underline">
            Back to {cfg.listLabel}
          </button>
        </div>
      </div>
    );
  }

  const busy = Boolean(saving) || isUploading;
  const openDocs = docs.filter((d) => !d.closed);
  const allChecked = openDocs.length > 0 && openDocs.every((d) => alloc[d.id] !== undefined);
  const visibleDocs = readOnly ? docs.filter((d) => alloc[d.id] !== undefined) : docs;
  const partyText = party ? [party.code, party.name].filter(Boolean).join(" – ") : "";
  const accountText = account ? [account.code, account.name].filter(Boolean).join(" – ") : "";

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-5 pb-6">
        <Breadcrumbs
          items={[
            { label: cfg.listLabel, href: listPath },
            { label: journalId ? `${tab.label}${entryNo ? ` · ${entryNo}` : ""}` : tab.label },
          ]}
        />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
              <Icon icon={cfg.icon} className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">{cfg.title}</h1>
                {journalId && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                      isPosted
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                        : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isPosted ? "bg-emerald-500" : "bg-amber-500"}`} />
                    {isPosted ? "Posted" : "Draft"}
                    {entryNo ? ` · ${entryNo}` : ""}
                  </span>
                )}
              </div>
              <p className="text-sm text-emerald-900/80 dark:text-emerald-300/80">{cfg.subtitle}</p>
            </div>
          </div>
          {isPosted && journalId && (
            <button
              type="button"
              onClick={() => setShowEntries(true)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-900 dark:bg-slate-900 dark:text-emerald-300"
            >
              <Icon icon="tabler:route" className="h-4.5 w-4.5" />
              Navigate
            </button>
          )}
        </div>

        {/* Transaction type tabs */}
        <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
          {MODES.map((m) => {
            const t = cfg.tabs[m];
            const active = m === mode;
            return (
              <button
                key={m}
                type="button"
                onClick={() => chooseMode(m)}
                disabled={readOnly && !active}
                className={`inline-flex h-11 min-w-[190px] items-center justify-center gap-2.5 rounded-xl px-5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? "bg-gradient-to-r from-emerald-700 to-emerald-800 text-white shadow-sm"
                    : "text-slate-800 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-950/30"
                }`}
              >
                <Icon icon={t.icon} className="h-5 w-5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className={`${card} flex items-center justify-center gap-2 py-20 text-sm text-slate-500`}>
            <Icon icon="tabler:loader-2" className="h-5 w-5 animate-spin text-emerald-600" />
            Loading journal...
          </div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
            {/* Main column */}
            <div className="min-w-0 space-y-5">
              {/* Details */}
              <section className={`${card} p-5`}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {mode === "adjustment" ? "Adjustment Details" : mode === "refund" ? "Refund Details" : "Payment Details"}
                  </h2>
                  {mode === "adjustment" && (
                    <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900">
                      {(["decrease", "increase"] as Direction[]).map((d) => (
                        <button
                          key={d}
                          type="button"
                          disabled={readOnly}
                          onClick={() => chooseDirection(d)}
                          className={`rounded-lg px-3 py-1.5 transition ${
                            direction === d ? "bg-emerald-700 text-white shadow-sm" : "text-slate-600 hover:text-emerald-800 dark:text-slate-300"
                          }`}
                        >
                          {d === "decrease" ? "Reduce balance" : "Increase balance"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label className={labelCls}>
                      {cfg.partyLabel} <span className="text-rose-500">*</span>
                    </label>
                    <PickerButton
                      text={partyText}
                      placeholder={`Select ${cfg.partyLabel.toLowerCase()}`}
                      onClick={() => setPartyModal(true)}
                      disabled={readOnly}
                      invalid={submitted && problems.party}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>
                      {mode === "adjustment" ? "Adjustment Date" : mode === "refund" ? "Refund Date" : "Payment Date"}{" "}
                      <span className="text-rose-500">*</span>
                    </label>
                    <DatePicker
                      id="pj-date"
                      value={date}
                      onChange={setDate}
                      disabled={readOnly}
                      className={`${inputCls} ${submitted && problems.date ? "border-rose-400" : ""}`}
                    />
                  </div>
                  {mode === "adjustment" ? (
                    <div>
                      <label className={labelCls}>Effect</label>
                      <p className="flex h-10 items-center rounded-lg border border-dashed border-slate-200 px-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        {direction === "decrease"
                          ? `Lowers what the ${cfg.partyLabel.toLowerCase()} ${partyType === "customer" ? "owes you" : "is owed"}`
                          : `Raises what the ${cfg.partyLabel.toLowerCase()} ${partyType === "customer" ? "owes you" : "is owed"}`}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="pj-method" className={labelCls}>
                        Payment Method
                      </label>
                      <select
                        id="pj-method"
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                        disabled={readOnly}
                        className={inputCls}
                      >
                        {[...new Set([method, ...PAYMENT_METHODS])].filter(Boolean).map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className={labelCls}>
                      {mode === "adjustment" ? "Adjustment Account (G/L)" : "Bank Account"} <span className="text-rose-500">*</span>
                    </label>
                    <PickerButton
                      text={accountText}
                      placeholder={mode === "adjustment" ? "Select G/L account" : "Select bank account"}
                      onClick={() => setAccountModal(true)}
                      disabled={readOnly}
                      invalid={submitted && problems.account}
                    />
                  </div>
                  <div>
                    <label htmlFor="pj-amount" className={labelCls}>
                      {tab.amount} <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-emerald-900/70 dark:text-emerald-200/70">
                        {payCode}
                      </span>
                      <input
                        id="pj-amount"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => {
                          setAmountAuto(false);
                          setAmount(cleanAmount(e.target.value));
                        }}
                        onBlur={() => amount && setAmount(round2(toNum(amount)).toFixed(2))}
                        disabled={readOnly}
                        placeholder="0.00"
                        className={`h-10 w-full rounded-lg border bg-emerald-50 pl-14 pr-3 text-lg font-bold tabular-nums text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed dark:bg-emerald-950/30 dark:text-white ${
                          submitted && problems.amount ? "border-rose-400" : "border-emerald-100 dark:border-emerald-900"
                        }`}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pj-reference" className={labelCls}>
                      Reference
                    </label>
                    <input
                      id="pj-reference"
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      disabled={readOnly}
                      maxLength={100}
                      placeholder={entryNo || "e.g. PAY-002349"}
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label htmlFor="pj-currency" className={labelCls}>
                      Currency
                    </label>
                    <select
                      id="pj-currency"
                      value={currencyId}
                      onChange={(e) => chooseCurrency(e.target.value)}
                      disabled={readOnly}
                      className={inputCls}
                    >
                      <option value="">{baseCode} (base)</option>
                      {currencies
                        .filter((c) => !c.is_base)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code}
                            {c.name ? ` – ${c.name}` : ""}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pj-rate" className={labelCls}>
                      Exchange Rate {foreign ? `(${baseCode} per 1 ${payCode})` : ""}
                    </label>
                    <input
                      id="pj-rate"
                      inputMode="decimal"
                      value={foreign ? rate : "1"}
                      onChange={(e) => setRate(cleanAmount(e.target.value))}
                      onBlur={() => setRate(String(toNum(rate) || ""))}
                      disabled={readOnly || !foreign}
                      className={`${inputCls} tabular-nums ${submitted && problems.rate ? "border-rose-400" : ""}`}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Amount in {baseCode}</label>
                    <p className="flex h-10 items-center rounded-lg border border-slate-100 bg-slate-50 px-3 text-sm font-semibold tabular-nums text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                      {baseMoney(amountBase)}
                    </p>
                  </div>
                </div>
              </section>

              {/* Allocation */}
              <section className={`${card} p-5`}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{allocationTitle(partyType, mode, direction)}</h2>
                  {party && (
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-slate-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                      Outstanding: <span className="font-bold">{money(outstanding)}</span>
                    </span>
                  )}
                </div>

                {!party ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">
                    Choose a {cfg.partyLabel.toLowerCase()} to see their open documents.
                  </p>
                ) : docsLoading ? (
                  <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
                    <Icon icon="tabler:loader-2" className="h-4 w-4 animate-spin text-emerald-600" />
                    Loading open documents...
                  </p>
                ) : visibleDocs.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">
                    {readOnly ? "Nothing was allocated." : "No open documents to allocate to. The amount will stay unallocated on the account."}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr className="bg-emerald-800 text-left text-[13px] font-semibold text-white dark:bg-emerald-900">
                          <th className="w-12 rounded-l-lg px-3 py-3 text-center">
                            {!readOnly && (
                              <input
                                type="checkbox"
                                checked={allChecked}
                                onChange={toggleAll}
                                aria-label="Allocate to all"
                                className="h-4.5 w-4.5 cursor-pointer rounded border-white accent-white"
                              />
                            )}
                          </th>
                          <th className="px-3 py-3">Document No.</th>
                          <th className="px-3 py-3">Date</th>
                          <th className="px-3 py-3 text-right">Total Amount</th>
                          <th className="px-3 py-3 text-right">Outstanding</th>
                          <th className="w-48 rounded-r-lg px-3 py-3 text-right">{mode === "payment" ? "Payment Amount" : "Allocated Amount"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleDocs.map((d) => {
                          const checked = alloc[d.id] !== undefined;
                          const fmtDoc = makeMoney(d.currency_code || payCode);
                          return (
                            <tr key={d.id} className="border-b border-slate-100 dark:border-slate-800">
                              <td className="border-b border-slate-100 px-3 py-2.5 text-center dark:border-slate-800">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={readOnly || d.closed}
                                  onChange={() => toggleDoc(d)}
                                  aria-label={`Allocate to ${d.document_no}`}
                                  className="h-4.5 w-4.5 cursor-pointer rounded accent-emerald-700"
                                />
                              </td>
                              <td className="border-b border-slate-100 px-3 py-2.5 font-bold text-slate-900 dark:border-slate-800 dark:text-white">
                                {d.document_no}
                              </td>
                              <td className="border-b border-slate-100 px-3 py-2.5 text-slate-700 dark:border-slate-800 dark:text-slate-300">
                                {fmtDate(d.posting_date)}
                              </td>
                              <td className="border-b border-slate-100 px-3 py-2.5 text-right tabular-nums text-slate-700 dark:border-slate-800 dark:text-slate-300">
                                {d.original_amount_fcy ? fmtDoc(d.original_amount_fcy) : <span className="text-xs text-slate-400">—</span>}
                              </td>
                              <td className="border-b border-slate-100 px-3 py-2.5 text-right tabular-nums text-slate-700 dark:border-slate-800 dark:text-slate-300">
                                {d.closed ? <span className="text-xs text-slate-400">Settled</span> : fmtDoc(d.remaining_amount_fcy)}
                              </td>
                              <td className="border-b border-slate-100 px-3 py-2 text-right dark:border-slate-800">
                                <input
                                  inputMode="decimal"
                                  value={alloc[d.id] ?? ""}
                                  onChange={(e) => setDocAmount(d, e.target.value)}
                                  onBlur={() => tidyDocAmount(d)}
                                  disabled={readOnly || d.closed}
                                  placeholder="0.00"
                                  className={`h-10 w-full rounded-lg border bg-white px-3 text-right text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 dark:bg-slate-950 dark:text-white ${
                                    !d.closed && toNum(alloc[d.id]) - d.remaining_amount_fcy > 0.005
                                      ? "border-rose-400"
                                      : "border-slate-200 dark:border-slate-700"
                                  }`}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-emerald-50 text-[15px] font-bold text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                          <td colSpan={4} className="rounded-l-lg px-3 py-3.5" />
                          <td className="px-3 py-3.5 text-right">Total Allocation</td>
                          <td className="rounded-r-lg px-3 py-3.5 text-right tabular-nums">{money(allocated)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </section>
            </div>

            {/* Side column */}
            <aside className="space-y-5">
              <section className={`${card} p-5`}>
                <div className="mb-4 flex items-center gap-2.5">
                  <Icon icon="tabler:file-analytics" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Summary</h2>
                </div>
                <dl className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between px-2">
                    <dt className="text-emerald-900/80 dark:text-emerald-300/80">
                      {mode === "adjustment" ? "Adjustment Amount" : mode === "refund" ? "Refund Amount" : "Payment Amount"}
                    </dt>
                    <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{money(amountNum)}</dd>
                  </div>
                  <div className="flex items-center justify-between px-2">
                    <dt className="text-emerald-900/80 dark:text-emerald-300/80">Allocated Amount</dt>
                    <dd className="font-bold tabular-nums text-slate-900 dark:text-white">{money(allocated)}</dd>
                  </div>
                  <div
                    className={`flex items-center justify-between rounded-lg px-2 py-2 ${
                      unallocated < -0.005 ? "bg-rose-50 dark:bg-rose-950/30" : "bg-emerald-50 dark:bg-emerald-950/30"
                    }`}
                  >
                    <dt className="font-semibold text-slate-900 dark:text-white">Unallocated Amount</dt>
                    <dd className={`font-bold tabular-nums ${unallocated < -0.005 ? "text-rose-600" : "text-slate-900 dark:text-white"}`}>
                      {money(unallocated)}
                    </dd>
                  </div>
                  {foreign && (
                    <div className="flex items-center justify-between px-2 pt-1 text-xs text-slate-500">
                      <dt>In {baseCode} at {rateNum || 0}</dt>
                      <dd className="font-semibold tabular-nums">{baseMoney(amountBase)}</dd>
                    </div>
                  )}
                </dl>
              </section>

              <section className={`${card} p-5`}>
                <div className="mb-3 flex items-center gap-2.5">
                  <Icon icon="tabler:paperclip" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Attachment <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    void addFiles(e.dataTransfer.files);
                  }}
                  className={`flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed px-4 py-6 text-center transition disabled:cursor-wait disabled:opacity-60 ${
                    dragging
                      ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30"
                      : "border-slate-300 hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
                  }`}
                >
                  <Icon
                    icon={isUploading ? "tabler:loader-2" : "tabler:upload"}
                    className={`h-6 w-6 text-slate-700 dark:text-slate-300 ${isUploading ? "animate-spin" : ""}`}
                  />
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {isUploading ? "Uploading..." : "Drop file here or click to upload"}
                  </span>
                  <span className="text-xs text-emerald-700 dark:text-emerald-400">PDF, JPG, PNG (Max 8 MB)</span>
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept="application/pdf,image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => void addFiles(e.target.files)}
                />
                {fileProblem && <p className="mt-2 text-xs text-rose-600">{fileProblem}</p>}
                {pendingFiles.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {pendingFiles.map((f) => (
                      <li
                        key={`${f.name}-${f.size}`}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700"
                      >
                        <Icon icon={f.type === "application/pdf" ? "tabler:file-type-pdf" : "tabler:photo"} className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={() => setPendingFiles((prev) => prev.filter((x) => x !== f))}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Icon icon="tabler:x" className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                    <li className="text-[11px] text-slate-500">Uploaded when you save.</li>
                  </ul>
                )}
                {journalId && (
                  <div className="mt-3">
                    <AttachmentLinks module={cfg.module} recordId={journalId} title="Attached files" emptyText="No files attached yet." />
                  </div>
                )}
              </section>

              <section className={`${card} p-5`}>
                <div className="mb-3 flex items-center gap-2.5">
                  <Icon icon="tabler:notes" className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Notes <span className="text-sm font-normal text-emerald-700 dark:text-emerald-400">(Optional)</span>
                  </h2>
                </div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={readOnly}
                  rows={3}
                  maxLength={2000}
                  placeholder={readOnly ? "No notes." : "Add a note..."}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
                />
              </section>
            </aside>
          </div>
        )}
      </div>

      {/* Footer actions */}
      <div className="sticky bottom-0 z-20 mt-auto rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.15)] backdrop-blur dark:border-slate-800 dark:bg-[#0d1117]/95">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => router.push(listPath)}
            disabled={busy}
            className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {readOnly ? "Back" : "Cancel"}
          </button>
          {journalId && !isPosted && !legacy && access.canDelete && (
            <DeleteDraftJournalButton
              endpoint={`${cfg.apiBase}/${journalId}`}
              entryNo={entryNo}
              disabled={busy || loading}
              onDeleted={() => router.push(listPath)}
            />
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={() => void save(false)}
                disabled={busy || loading}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-600 bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon
                  icon={saving === "draft" ? "tabler:loader-2" : "tabler:device-floppy"}
                  className={`h-5 w-5 ${saving === "draft" ? "animate-spin" : ""}`}
                />
                Save Draft
              </button>
              {access.canPost && (
              <button
                type="button"
                onClick={() => {
                  setSubmitted(true);
                  const problem = validate();
                  if (problem) {
                    toast.error(problem);
                    return;
                  }
                  setConfirmPost(true);
                }}
                disabled={busy || loading}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-emerald-800 px-6 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-800 hover:to-emerald-900 disabled:opacity-50"
              >
                <Icon icon={saving === "post" ? "tabler:loader-2" : "tabler:check"} className={`h-5 w-5 ${saving === "post" ? "animate-spin" : ""}`} />
                {tab.post}
              </button>
              )}
            </>
          )}
        </div>
      </div>

      <GeneralConfirmModal
        isOpen={confirmPost}
        title={tab.post}
        // message={
        //   <span>
        //     Post <strong>{money(amountNum)}</strong> ({tab.label.toLowerCase()}) for <strong>{party?.name}</strong> on{" "}
        //     <strong>{date ? date.toLocaleDateString("en-GB") : ""}</strong>
        //     {allocated > 0 ? `, with ${money(allocated)} allocated` : ""}? Posted journals can&apos;t be edited.
        //   </span>
        // }

        message={
          <span>
            ({tab.label}) {money(amountNum)} for {party?.name} on{" "}
            {date ? date.toLocaleDateString("en-GB") : ""}. Posted journals can&apos;t be edited.
          </span>
        }
        onConfirm={() => void save(true)}
        onCancel={() => setConfirmPost(false)}
        loading={saving === "post"}
      />

      {partyModal &&
        (partyType === "customer" ? (
          <CustomerLookupModal open={partyModal} onClose={() => setPartyModal(false)} onSelect={chooseParty} />
        ) : (
          <SupplierLookupModal open={partyModal} onClose={() => setPartyModal(false)} onSelect={chooseParty} />
        ))}

      {accountModal && (
        <GLAccountLookupModal
          open={accountModal}
          onClose={() => setAccountModal(false)}
          onSelect={(a: GLAccountLookupRecord) => {
            setAccount({ id: a.id, code: a.code, name: a.name });
            setAccountModal(false);
          }}
        />
      )}

      {isPosted && journalId && (
        <PostedTransactionsModal
          isOpen={showEntries}
          onClose={() => setShowEntries(false)}
          documentNo={entryNo}
          documentTitle={tab.label}
          fetchEndpoint={`/api/finance/general-journal/${journalId}/posted-entries`}
        />
      )}
    </div>
  );
}
