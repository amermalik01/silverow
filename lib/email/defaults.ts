// lib/email/defaults.ts
// Built-in wording for company emails. A company's own edits are saved in the database;
// "Use default wording" puts these back.

import type { EmailPurpose, EmailTemplateKey } from "@/types/email";

export const PURPOSE_INFO: Record<EmailPurpose, { label: string; hint: string; icon: string }> = {
  general: { label: "General", hint: "Anything that has no address of its own.", icon: "solar:letter-linear" },
  sales: { label: "Sales", hint: "Quotes and sales orders to customers.", icon: "solar:cart-large-2-linear" },
  purchases: { label: "Purchases", hint: "Purchase orders to suppliers.", icon: "solar:box-linear" },
  accounts: { label: "Accounts", hint: "Invoices and payment matters.", icon: "solar:wallet-money-linear" },
  support: { label: "Support", hint: "Help and support tickets.", icon: "solar:chat-round-line-linear" },
  hr: { label: "HR", hint: "Staff matters such as leave and attendance.", icon: "solar:users-group-rounded-linear" },
};

export interface TemplateInfo {
  label: string;
  /** Shown as a small tag at the top of the email, e.g. "SALES ORDER". */
  badge: string;
  icon: string;
  /** Who it is sent to. */
  party: "customer" | "supplier";
  /** Permission needed to email one of these documents. */
  permission: "sales_quotation.view" | "sales_order.view" | "sales_invoice.view" | "purchase_order.view" | "purchase_invoice.view";
  defaults: {
    sender_purpose: EmailPurpose;
    subject: string;
    heading: string;
    intro: string;
    closing: string;
  };
}

export const TEMPLATE_INFO: Record<EmailTemplateKey, TemplateInfo> = {
  sales_quote: {
    label: "Sales quote",
    badge: "Quotation",
    icon: "solar:document-text-linear",
    party: "customer",
    permission: "sales_quotation.view",
    defaults: {
      sender_purpose: "sales",
      subject: "Quotation {{document_no}} from {{company_name}}",
      heading: "Your quotation {{document_no}}",
      intro:
        "Dear {{contact_name}},\n\nThank you for your interest. Our quotation is attached as a PDF. It is valid until {{valid_until}}.",
      closing: "If you would like to go ahead, simply reply to this email and we will take care of the rest.",
    },
  },
  sales_order: {
    label: "Sales order",
    badge: "Sales order",
    icon: "solar:cart-large-2-linear",
    party: "customer",
    permission: "sales_order.view",
    defaults: {
      sender_purpose: "sales",
      subject: "Order {{document_no}} confirmed – {{company_name}}",
      heading: "Thank you for your order",
      intro:
        "Dear {{contact_name}},\n\nWe have received your order {{document_no}} and it is now being processed. A copy is attached for your records.",
      closing: "We will let you know as soon as it is on its way. Any questions? Just reply to this email.",
    },
  },
  sales_invoice: {
    label: "Sales invoice",
    badge: "Invoice",
    icon: "solar:bill-list-linear",
    party: "customer",
    permission: "sales_invoice.view",
    defaults: {
      sender_purpose: "accounts",
      subject: "Invoice {{document_no}} from {{company_name}}",
      heading: "Invoice {{document_no}}",
      intro:
        "Dear {{contact_name}},\n\nYour invoice is attached as a PDF. The amount of {{total}} is due by {{due_date}}.",
      closing: "Thank you for your business. If anything looks wrong, reply to this email and we will put it right.",
    },
  },
  purchase_order: {
    label: "Purchase order",
    badge: "Purchase order",
    icon: "solar:box-linear",
    party: "supplier",
    permission: "purchase_order.view",
    defaults: {
      sender_purpose: "purchases",
      subject: "Purchase order {{document_no}} from {{company_name}}",
      heading: "Purchase order {{document_no}}",
      intro:
        "Dear {{contact_name}},\n\nPlease supply the items in the attached order. We would like to receive them by {{expected_date}}.",
      closing: "Please confirm this order and the delivery date by replying to this email.",
    },
  },
  purchase_invoice: {
    label: "Purchase invoice",
    badge: "Supplier invoice",
    icon: "solar:bill-check-linear",
    party: "supplier",
    permission: "purchase_invoice.view",
    defaults: {
      sender_purpose: "accounts",
      subject: "About your invoice {{supplier_invoice_no}} – {{company_name}}",
      heading: "We have your invoice",
      intro:
        "Dear {{contact_name}},\n\nThank you. We have recorded your invoice {{supplier_invoice_no}} as {{document_no}} for {{total}}, due by {{due_date}}. Our record of it is attached.",
      closing: "If any details are different from your records, please reply to this email.",
    },
  },
};

/** Placeholders anyone can use in subject, heading, intro and closing. */
export const PLACEHOLDERS: { key: string; label: string; hint: string }[] = [
  { key: "party_name", label: "Customer / supplier", hint: "Who the document is for, e.g. Acme Ltd" },
  { key: "contact_name", label: "Contact person", hint: "Their contact person (or the company name if none)" },
  { key: "document_no", label: "Document number", hint: "e.g. SO0044" },
  { key: "total", label: "Total amount", hint: "With currency, e.g. £1,250.00" },
  { key: "document_date", label: "Date", hint: "The document date" },
  { key: "due_date", label: "Due date", hint: "When an invoice must be paid" },
  { key: "valid_until", label: "Valid until", hint: "Last day a quote can be accepted" },
  { key: "expected_date", label: "Delivery date", hint: "When the order is expected" },
  { key: "reference", label: "Their reference", hint: "The customer's or supplier's own reference" },
  { key: "supplier_invoice_no", label: "Supplier invoice no.", hint: "The number on the supplier's invoice" },
  { key: "company_name", label: "Your company name", hint: "Your company's name" },
  { key: "sender_name", label: "Your team name", hint: "e.g. Zara Sales Team" },
];

/** Fills {{placeholders}}; unknown or empty ones become a dash so nothing looks broken. */
export function fillPlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
    const value = values[key];
    return value && value.trim() ? value : "–";
  });
}
