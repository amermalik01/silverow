// types/email.ts
// Company emails: senders (who an email comes from), document templates and the sent log.

export const EMAIL_PURPOSES = ["general", "sales", "purchases", "accounts", "support", "hr"] as const;
export type EmailPurpose = (typeof EMAIL_PURPOSES)[number];

export const EMAIL_TEMPLATE_KEYS = [
  "sales_quote",
  "sales_order",
  "sales_invoice",
  "purchase_order",
  "purchase_invoice",
] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

/** Who an email goes out as, for one purpose (sales, purchases, …). */
export interface EmailSender {
  purpose: EmailPurpose;
  from_name: string;
  /** Replies come here. */
  email: string;
  /** Comma-separated copies added to every email from this sender. */
  cc: string;
  bcc: string;
  /** Sign-off shown at the end of the email (plain text, new lines kept). */
  signature: string;
  updated_at: string;
}

/** Editable wording for one kind of document email. */
export interface EmailTemplate {
  template_key: EmailTemplateKey;
  sender_purpose: EmailPurpose;
  subject: string;
  heading: string;
  intro: string;
  closing: string;
  updated_at: string;
  /** True while the wording is still the built-in default. */
  is_default: boolean;
}

export interface EmailAddressBlock {
  label: string;
  name: string;
  lines: string[];
}

export interface EmailDocumentLine {
  code: string | null;
  name: string;
  description: string | null;
  quantity: number;
  uom: string | null;
  unit_price: number;
  discount: number;
  vat_percent: number;
  amount: number;
}

/** A quote, order or invoice, shaped for an email. */
export interface EmailDocument {
  template_key: EmailTemplateKey;
  record_id: string | null;
  document_no: string;
  /** Customer or supplier. */
  party_name: string;
  party_email: string | null;
  contact_name: string | null;
  currency: string;
  facts: { label: string; value: string }[];
  addresses: EmailAddressBlock[];
  lines: EmailDocumentLine[];
  totals: { label: string; amount: number; strong?: boolean }[];
  total: number;
  notes: string | null;
  /** Values for {{placeholders}} in the template wording. */
  values: Record<string, string>;
}

/** One document that can be emailed, for pick lists. */
export interface EmailDocumentOption {
  id: string;
  document_no: string;
  party_name: string;
  date: string | null;
  total: number;
  currency: string;
  party_email: string | null;
}

export interface EmailPreview {
  subject: string;
  html: string;
  from: string;
  reply_to: string | null;
  to: string[];
  cc: string[];
  document_no: string;
  is_sample: boolean;
  /** What goes with the email: the document PDF first, then files the sender added. */
  attachments: EmailAttachmentInfo[];
}

export interface EmailAttachmentInfo {
  name: string;
  /** e.g. "PDF · 24 KB". */
  detail: string;
  /** True for the document's own PDF (always attached). */
  is_document: boolean;
}

/** A file the sender added, already uploaded. */
export interface EmailExtraFile {
  name: string;
  url: string;
  size: number;
  type: string;
}

export interface EmailLogEntry {
  id: string;
  template_key: EmailTemplateKey;
  record_id: string | null;
  record_no: string | null;
  recipients: string[];
  cc: string[];
  subject: string;
  attachments: string[];
  status: "sent" | "failed";
  is_test: boolean;
  error: string | null;
  sent_by_name: string | null;
  created_at: string;
}

/** Where the document behind an email comes from: the module's own record, or a prospect's price offer (sent as a quote). */
export const EMAIL_SOURCES = ["document", "prospect_offer"] as const;
export type EmailSource = (typeof EMAIL_SOURCES)[number];

/** A column that can go into an email as a fill-in, e.g. {{party.phone}}. */
export interface EmailField {
  /** e.g. "party.phone". */
  key: string;
  /** e.g. "Customer: Phone", as shown on the chip. */
  label: string;
  /** e.g. "Phone", as shown in the picker. */
  name: string;
}

export interface EmailFieldGroup {
  group: "doc" | "party" | "company";
  /** e.g. "Sales quote", "Customer", "Your company". */
  label: string;
  /** The table it comes from, shown as a hint. */
  table: string;
  fields: EmailField[];
}
