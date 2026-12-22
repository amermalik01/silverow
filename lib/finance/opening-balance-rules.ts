// lib/finance/opening-balance-rules.ts
//
// Rules shared by the opening balance screens and APIs (no server imports).

export type ObPartyType = "customer" | "supplier";

export const PARTY_DOC_TYPES = ["Invoice", "Credit Note", "Debit Note", "Payment", "Refund"] as const;
export type PartyDocType = (typeof PARTY_DOC_TYPES)[number];

/** Bank opening balances record money paid in or out of the bank. */
export const BANK_DOC_TYPES = ["Payment", "Refund"] as const;
export type BankDocType = (typeof BANK_DOC_TYPES)[number];

export type ObStatus = "Open" | "Posted";

/**
 * Which side an open customer / supplier document sits on:
 *  customer: Invoice, Debit Note, Refund → debit (they owe us);   Credit Note, Payment → credit
 *  supplier: Invoice, Refund → credit (we owe them);              Credit Note, Debit Note, Payment → debit
 */
export function partyDocSide(partyType: ObPartyType, docType: string): "debit" | "credit" {
  if (partyType === "customer") {
    return docType === "Credit Note" || docType === "Payment" ? "credit" : "debit";
  }
  return docType === "Invoice" || docType === "Refund" ? "credit" : "debit";
}

/** Largest amount accepted on one line. */
export const OB_MAX_AMOUNT = 1e12;

/** Most lines saved or posted in one request. */
export const OB_MAX_LINES = 500;
