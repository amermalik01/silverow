// lib/reports/vat-boxes.ts
//
// VAT Report maths, shared by the API and the page (no server imports).
//
// The API reads posted G/L entries and gives one row per posted document (journal) with:
//   vat_dr       debit − credit on VAT accounts (output VAT is a credit, input VAT a debit)
//   control_dr   debit − credit on receivable / payable control accounts (the document total)
//   other_debit / other_credit   the remaining lines (revenue, expense, stock …)
// This file turns those into signed net and VAT amounts and the nine UK VAT return boxes.

export type VatStatusFilter = "open" | "closed" | "all";
export type VatSide = "sales" | "purchases";

/** A posted document as the API reads it from the G/L. */
export type VatSourceRow = {
  journal_id: string;
  posting_date: string;
  document_no: string | null;
  journal_type: string | null;
  source_type: string | null;
  party_code: string | null;
  party_name: string | null;
  business_group: string | null;
  entry_no: number | null;
  closed: boolean;
  vat_dr: number;
  vat_lines: number;
  hits_sales_vat: boolean;
  hits_purchase_vat: boolean;
  control_dr: number;
  control_lines: number;
  other_debit: number;
  other_credit: number;
};

/** A row of the detailed report. Amounts are positive for invoices, negative for credit / debit notes. */
export type VatEntry = {
  id: string;
  posting_date: string;
  document_no: string;
  document_type: string;
  side: VatSide;
  party_code: string | null;
  party_name: string | null;
  business_group: string;
  rate_group: string;
  net: number;
  vat: number;
  entry_no: number | null;
  status: "Open" | "Closed";
  eu: boolean;
};

export type VatBox = { box: number; description: string; amount: number };

export type VatReportResult = {
  from: string;
  to: string;
  status: VatStatusFilter;
  include_open_before: boolean;
  boxes: VatBox[];
  entries: VatEntry[];
  /** Open documents dated before "from" (shown by "Open Entries Before Date From"). */
  open_before: VatEntry[];
  /** VAT accounts found in the posting setup; none means VAT can't be reported. */
  vat_accounts: number;
  currency: string;
};

const SALES_TYPES = new Set(["SALES_INVOICE", "SALES_CREDIT_NOTE"]);
const PURCHASE_TYPES = new Set(["PURCHASE_INVOICE", "DEBIT_NOTE"]);
export const VAT_DOCUMENT_TYPES = [...SALES_TYPES, ...PURCHASE_TYPES];

const TYPE_LABEL: Record<string, string> = {
  SALES_INVOICE: "Sales Invoice",
  SALES_CREDIT_NOTE: "Sales Credit Note",
  PURCHASE_INVOICE: "Purchase Invoice",
  DEBIT_NOTE: "Purchase Debit Note",
  GENERAL: "General Journal",
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const title = (s: string) =>
  s
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");

function sideOf(r: VatSourceRow): VatSide {
  const t = (r.journal_type ?? "").toUpperCase();
  if (SALES_TYPES.has(t)) return "sales";
  if (PURCHASE_TYPES.has(t)) return "purchases";
  const src = (r.source_type ?? "").toUpperCase();
  if (src === "SALES" || src === "CUSTOMER_JOURNAL" || src === "RECEIPT") return "sales";
  if (src === "PURCHASE" || src === "SUPPLIER_JOURNAL" || src === "PAYMENT") return "purchases";
  // A journal: by the VAT account it used, else by the side of the VAT
  if (r.hits_purchase_vat && !r.hits_sales_vat) return "purchases";
  if (r.hits_sales_vat && !r.hits_purchase_vat) return "sales";
  return r.vat_dr > 0 ? "purchases" : "sales";
}

/** The VAT rate a document works out at, as a group label (20%, 5%, 0%, or the actual rate). */
export function rateGroup(net: number, vat: number): string {
  if (Math.abs(vat) < 0.005) return "0% VAT (zero-rated / exempt)";
  if (Math.abs(net) < 0.005) return "VAT only";
  const rate = (vat / net) * 100;
  for (const std of [20, 5]) if (Math.abs(rate - std) <= 0.6) return `${std}% VAT`;
  return `${Math.round(rate * 10) / 10}% VAT`;
}

/** One detailed row from a posted document. */
export function toEntry(r: VatSourceRow, euGroup: (name: string | null) => boolean): VatEntry {
  const side = sideOf(r);
  // Output VAT is a credit, input VAT a debit
  let vat = side === "sales" ? -r.vat_dr : r.vat_dr;
  let net: number;
  if (r.control_lines > 0) {
    // Document total on the receivable / payable account, less its VAT
    net = side === "sales" ? r.control_dr + r.vat_dr : -(r.control_dr + r.vat_dr);
  } else {
    // A journal: the other lines on the same side as the VAT (revenue, or the expense)
    net = side === "sales" ? (vat >= 0 ? r.other_credit : -r.other_debit) : vat >= 0 ? r.other_debit : -r.other_credit;
  }
  net = r2(net);
  vat = r2(vat);
  const t = (r.journal_type ?? "").toUpperCase();
  return {
    id: r.journal_id,
    posting_date: r.posting_date,
    document_no: r.document_no ?? "—",
    document_type: TYPE_LABEL[t] ?? (r.journal_type ? title(r.journal_type) : r.source_type ? `${title(r.source_type)} Journal` : "Journal"),
    side,
    party_code: r.party_code,
    party_name: r.party_name,
    business_group: r.business_group || "Domestic",
    rate_group: rateGroup(net, vat),
    net,
    vat,
    entry_no: r.entry_no,
    status: r.closed ? "Closed" : "Open",
    eu: euGroup(r.business_group),
  };
}

/** The nine boxes of a UK VAT return from the detailed rows. */
export function vatBoxes(entries: VatEntry[]): VatBox[] {
  const sum = (f: (e: VatEntry) => number) => r2(entries.reduce((s, e) => s + f(e), 0));
  const box1 = sum((e) => (e.side === "sales" ? e.vat : 0));
  // Acquisition VAT (reverse charge on goods from the EU, Northern Ireland only) isn't posted separately
  const box2 = 0;
  const box3 = r2(box1 + box2);
  const box4 = sum((e) => (e.side === "purchases" ? e.vat : 0));
  const box5 = r2(box3 - box4);
  const box6 = sum((e) => (e.side === "sales" ? e.net : 0));
  const box7 = sum((e) => (e.side === "purchases" ? e.net : 0));
  const box8 = sum((e) => (e.side === "sales" && e.eu ? e.net : 0));
  const box9 = sum((e) => (e.side === "purchases" && e.eu ? e.net : 0));
  return [
    { box: 1, description: "VAT due on sales and other outputs", amount: box1 },
    { box: 2, description: "VAT due on acquisition from other EU Member States", amount: box2 },
    { box: 3, description: "Total VAT due (Box 1 + Box 2)", amount: box3 },
    { box: 4, description: "VAT reclaimed on purchases (incl. EU acquisitions)", amount: box4 },
    { box: 5, description: "Net VAT to be paid (+) or to be reclaimed (−)", amount: box5 },
    { box: 6, description: "Total value of sales excl. VAT, incl. Box 8", amount: box6 },
    { box: 7, description: "Total value of purchases excl. VAT, incl. Box 9", amount: box7 },
    { box: 8, description: "Total value of EU sales (goods, excl. VAT)", amount: box8 },
    { box: 9, description: "Total value of EU purchases (goods, excl. VAT)", amount: box9 },
  ];
}
