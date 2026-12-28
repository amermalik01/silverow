// app/components/expenses/form/claimDraft.ts
// The claim as it is typed in the form, before it is saved.

import { format } from "date-fns";

import { limitNotes, needsReceipt, roundMoney } from "@/lib/hr/expense-policy";
import type { ExpenseClaimInput } from "@/lib/validations/hr/expense.schema";
import type { ExpenseCategory, ExpenseClaimDetail, ExpenseOptions, ExpenseReceipt, PayBy } from "@/types/hr/expense";

/** Amounts stay as typed text until the claim is saved. */
export interface DraftLine {
  id: string;
  expense_date: string;
  category_id: string;
  merchant: string;
  details: string;
  nights: string;
  miles: string;
  net: string;
  vat: string;
}

export interface DraftClaim {
  employee_id: string;
  title: string;
  purpose: string;
  reference: string;
  pay_by: PayBy;
  lines: DraftLine[];
}

/** A receipt chosen in the form and not uploaded yet. */
export interface NewReceipt {
  key: string;
  file: File;
  /** Empty until it is matched to a line. */
  line_id: string;
}

export interface PricedDraftLine extends DraftLine {
  category: ExpenseCategory | undefined;
  netAmount: number;
  vatAmount: number;
  total: number;
  overLimit: string | null;
  receipts: number;
  receipt: "attached" | "missing" | "not_needed";
}

export const today = (): string => format(new Date(), "yyyy-MM-dd");

export function newLine(category: ExpenseCategory | undefined, date = today()): DraftLine {
  return {
    id: crypto.randomUUID(),
    expense_date: date,
    category_id: category?.id ?? "",
    merchant: category?.kind === "mileage" ? "Own car" : "",
    details: "",
    nights: "1",
    miles: "",
    net: "",
    vat: "",
  };
}

const text = (n: number | null): string => (n === null ? "" : String(n));

export function toDraft(claim: ExpenseClaimDetail | undefined, options: ExpenseOptions): DraftClaim {
  if (!claim) {
    return {
      employee_id: options.myEmployeeId ?? "",
      title: "",
      purpose: "",
      reference: "",
      pay_by: "bank_transfer",
      lines: [newLine(options.categories.find((c) => c.status === "active" && c.kind === "standard"))],
    };
  }

  return {
    employee_id: claim.employee_id,
    title: claim.title,
    purpose: claim.purpose ?? "",
    reference: claim.reference ?? "",
    pay_by: claim.pay_by,
    lines: claim.lines.map((l) => ({
      id: l.id,
      expense_date: l.expense_date,
      category_id: l.category_id,
      merchant: l.merchant,
      details: l.details ?? "",
      nights: text(l.nights) || "1",
      miles: text(l.miles),
      net: l.net.toFixed(2),
      vat: l.vat ? l.vat.toFixed(2) : "",
    })),
  };
}

export const isBlank = (l: DraftLine): boolean =>
  !l.details.trim() && !l.net.trim() && !l.vat.trim() && !l.miles.trim() && (!l.merchant.trim() || l.merchant === "Own car");

const amount = (value: string): number => {
  const n = Number(value.trim() || 0);
  return Number.isFinite(n) ? n : 0;
};

export function priceDraft(
  lines: DraftLine[],
  options: ExpenseOptions,
  saved: ExpenseReceipt[],
  added: NewReceipt[],
): PricedDraftLine[] {
  const byId = new Map(options.categories.map((c) => [c.id, c]));

  const priced = lines.map((line) => {
    const category = byId.get(line.category_id);
    const mileage = category?.kind === "mileage";
    const netAmount = mileage ? roundMoney(amount(line.miles) * (category.mileage_rate ?? 0)) : roundMoney(amount(line.net));
    const vatAmount = mileage ? 0 : roundMoney(amount(line.vat));
    return { ...line, category, netAmount, vatAmount, total: roundMoney(netAmount + vatAmount) };
  });
  const notes = limitNotes(
    priced.map((l) => ({ ...l, nights: amount(l.nights) || 1 })),
    options.categories,
    options.currency,
  );

  return priced.map((line, i) => {
    const receipts = saved.filter((r) => r.line_id === line.id).length + added.filter((r) => r.line_id === line.id).length;
    const needed = needsReceipt(line.total, line.category?.kind, options.settings.receipt_over);
    return { ...line, overLimit: notes[i], receipts, receipt: receipts > 0 ? "attached" : needed ? "missing" : "not_needed" };
  });
}

/** What has to be sorted out before the claim can be saved, or null. */
export function draftProblem(draft: DraftClaim, lines: PricedDraftLine[], added: NewReceipt[]): string | null {
  if (!draft.employee_id) return "Choose who the claim is for.";
  if (!draft.title.trim()) return "Give the claim a title.";

  for (const [i, line] of lines.entries()) {
    if (isBlank(line)) continue;
    const at = `Line ${i + 1}`;
    if (!line.expense_date) return `${at}: pick a date.`;
    if (!line.category) return `${at}: choose a category.`;
    if (!line.merchant.trim()) return `${at}: say who was paid.`;
    if (line.total <= 0) return line.category.kind === "mileage" ? `${at}: enter the miles driven.` : `${at}: enter what it cost.`;
  }

  const loose = added.find((r) => !lines.some((l) => l.id === r.line_id && !isBlank(l)));
  return loose ? `Choose which line ${loose.file.name} belongs to.` : null;
}

export function toInput(draft: DraftClaim, lines: PricedDraftLine[]): ExpenseClaimInput {
  return {
    employee_id: draft.employee_id,
    title: draft.title,
    purpose: draft.purpose,
    reference: draft.reference,
    pay_by: draft.pay_by,
    lines: lines
      .filter((l) => !isBlank(l))
      .map((l) => ({
        id: l.id,
        expense_date: l.expense_date,
        category_id: l.category_id,
        merchant: l.merchant,
        details: l.details,
        nights: l.category?.limit_period === "night" ? Math.max(1, Math.round(amount(l.nights))) : null,
        miles: l.category?.kind === "mileage" ? amount(l.miles) : null,
        net: l.netAmount,
        vat: l.vatAmount,
      })),
  };
}
