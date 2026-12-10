// lib/services/email/email.service.ts
// Company email settings (senders + templates), previews, sending and the sent log.

import type { AuthContext } from "@/lib/auth/authorize";
import { pool } from "@/lib/db";
import { fillPlaceholders, TEMPLATE_INFO } from "@/lib/email/defaults";
import { listEmailDocuments, loadEmailDocument, loadProspectOfferDocument, sampleEmailDocument } from "@/lib/email/documents";
import { emailFieldGroups, emailFieldValues } from "@/lib/email/fields";
import { deliver, formatFrom, sendingAddress } from "@/lib/email/mailer";
import { documentPdfName, renderDocumentPdf } from "@/lib/email/pdf";
import { formatFileSize, renderDocumentEmail, type AttachmentLine, type CompanyBrand, type SenderBrand } from "@/lib/email/render";
import type { EmailSendInput, EmailSenderInput, EmailTemplateInput } from "@/lib/validations/email.schema";
import {
  EMAIL_PURPOSES,
  EMAIL_TEMPLATE_KEYS,
  type EmailAttachmentInfo,
  type EmailDocument,
  type EmailDocumentOption,
  type EmailExtraFile,
  type EmailFieldGroup,
  type EmailLogEntry,
  type EmailPreview,
  type EmailPurpose,
  type EmailSender,
  type EmailSource,
  type EmailTemplate,
  type EmailTemplateKey,
} from "@/types/email";

export class EmailError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409 | 502,
  ) {
    super(message);
  }
}

type Ctx = Pick<AuthContext, "userId" | "companyId">;

const PURPOSE_FALLBACK_NAME: Record<EmailPurpose, string> = {
  general: "",
  sales: "Sales",
  purchases: "Purchasing",
  accounts: "Accounts",
  support: "Support",
  hr: "HR",
};

/* ---------------------------------------------------------------- company */

async function companyBrand(companyId: string): Promise<CompanyBrand & { base_currency: string }> {
  const { rows } = await pool.query<{
    name: string;
    legal_name: string | null;
    logo_url: string | null;
    email: string | null;
    phone: string | null;
    website: string | null;
    address_line1: string | null;
    address_line2: string | null;
    city: string | null;
    state_province: string | null;
    postal_code: string | null;
    country_code: string | null;
    vat_reg_no: string | null;
    company_reg_no: string | null;
    base_currency: string | null;
  }>(
    `SELECT name, legal_name, logo_url, email, phone, website, address_line1, address_line2, city,
            state_province, postal_code, country_code, vat_reg_no, company_reg_no, base_currency
     FROM companies WHERE id = $1`,
    [companyId],
  );
  const c = rows[0];
  if (!c) throw new EmailError("Company not found", 404);

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const logo = c.logo_url && c.logo_url.startsWith("/") && appUrl ? `${appUrl}${c.logo_url}` : c.logo_url;

  return {
    name: c.name,
    legal_name: c.legal_name,
    logo_url: logo,
    email: c.email,
    phone: c.phone,
    website: c.website,
    address: [
      [c.address_line1, c.address_line2].filter(Boolean).join(", "),
      [c.city, c.state_province, c.postal_code].filter(Boolean).join(", "),
      c.country_code ?? "",
    ].filter(Boolean),
    vat_reg_no: c.vat_reg_no,
    company_reg_no: c.company_reg_no,
    base_currency: c.base_currency || "GBP",
  };
}

/* ---------------------------------------------------------------- senders */

const SENDER_SELECT = `SELECT purpose, from_name, email, cc, bcc, signature, updated_at FROM company_email_senders`;

async function ensureDefaults(companyId: string): Promise<void> {
  const company = await companyBrand(companyId);

  await pool.query(
    `INSERT INTO company_email_senders (company_id, purpose, from_name, email)
     SELECT $1, p.purpose, p.from_name, ''
     FROM unnest($2::text[], $3::text[]) AS p(purpose, from_name)
     ON CONFLICT (company_id, purpose) DO NOTHING`,
    [
      companyId,
      [...EMAIL_PURPOSES],
      EMAIL_PURPOSES.map((p) => (PURPOSE_FALLBACK_NAME[p] ? `${company.name} ${PURPOSE_FALLBACK_NAME[p]}` : company.name)),
    ],
  );

  const keys = [...EMAIL_TEMPLATE_KEYS];
  await pool.query(
    `INSERT INTO company_email_templates (company_id, template_key, sender_purpose, subject, heading, intro, closing)
     SELECT $1, t.key, t.sender, t.subject, t.heading, t.intro, t.closing
     FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
          AS t(key, sender, subject, heading, intro, closing)
     ON CONFLICT (company_id, template_key) DO NOTHING`,
    [
      companyId,
      keys,
      keys.map((k) => TEMPLATE_INFO[k].defaults.sender_purpose),
      keys.map((k) => TEMPLATE_INFO[k].defaults.subject),
      keys.map((k) => TEMPLATE_INFO[k].defaults.heading),
      keys.map((k) => TEMPLATE_INFO[k].defaults.intro),
      keys.map((k) => TEMPLATE_INFO[k].defaults.closing),
    ],
  );
}

async function senders(companyId: string): Promise<EmailSender[]> {
  await ensureDefaults(companyId);
  const { rows } = await pool.query<EmailSender>(`${SENDER_SELECT} WHERE company_id = $1`, [companyId]);
  return EMAIL_PURPOSES.map((p) => rows.find((r) => r.purpose === p)).filter((r): r is EmailSender => Boolean(r));
}

async function updateSenders(ctx: Ctx, input: EmailSenderInput[]): Promise<EmailSender[]> {
  await ensureDefaults(ctx.companyId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const s of input) {
      await client.query(
        `UPDATE company_email_senders
         SET from_name = $3, email = $4, cc = $5, bcc = $6, signature = $7, updated_by = $8, updated_at = now()
         WHERE company_id = $1 AND purpose = $2`,
        [ctx.companyId, s.purpose, s.from_name, s.email, s.cc, s.bcc, s.signature, ctx.userId],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  return senders(ctx.companyId);
}

/* ---------------------------------------------------------------- templates */

function isDefault(t: Omit<EmailTemplate, "is_default">): boolean {
  const d = TEMPLATE_INFO[t.template_key].defaults;
  return (
    t.sender_purpose === d.sender_purpose &&
    t.subject === d.subject &&
    t.heading === d.heading &&
    t.intro === d.intro &&
    t.closing === d.closing
  );
}

async function templates(companyId: string): Promise<EmailTemplate[]> {
  await ensureDefaults(companyId);
  const { rows } = await pool.query<Omit<EmailTemplate, "is_default">>(
    `SELECT template_key, sender_purpose, subject, heading, intro, closing, updated_at
     FROM company_email_templates WHERE company_id = $1`,
    [companyId],
  );
  return EMAIL_TEMPLATE_KEYS.map((k) => rows.find((r) => r.template_key === k))
    .filter((r): r is Omit<EmailTemplate, "is_default"> => Boolean(r))
    .map((r) => ({ ...r, is_default: isDefault(r) }));
}

async function template(companyId: string, key: EmailTemplateKey): Promise<EmailTemplate> {
  const found = (await templates(companyId)).find((t) => t.template_key === key);
  if (!found) throw new EmailError("Template not found", 404);
  return found;
}

async function updateTemplate(ctx: Ctx, key: EmailTemplateKey, input: EmailTemplateInput): Promise<EmailTemplate> {
  await ensureDefaults(ctx.companyId);
  await pool.query(
    `UPDATE company_email_templates
     SET sender_purpose = $3, subject = $4, heading = $5, intro = $6, closing = $7,
         updated_by = $8, updated_at = now()
     WHERE company_id = $1 AND template_key = $2`,
    [ctx.companyId, key, input.sender_purpose, input.subject, input.heading, input.intro, input.closing, ctx.userId],
  );
  return template(ctx.companyId, key);
}

/** Puts the built-in wording back (the row is kept). */
async function resetTemplate(ctx: Ctx, key: EmailTemplateKey): Promise<EmailTemplate> {
  return updateTemplate(ctx, key, TEMPLATE_INFO[key].defaults);
}

/* ---------------------------------------------------------------- compose */

interface Composed {
  subject: string;
  html: string;
  text: string;
  from: string;
  replyTo: string | null;
  cc: string[];
  bcc: string[];
  doc: EmailDocument;
  isSample: boolean;
  attachments: EmailAttachmentInfo[];
  company: CompanyBrand;
}

const splitList = (value: string) =>
  value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

function plainText(intro: string, closing: string, sender: SenderBrand, note: string, files: AttachmentLine[]): string {
  return [
    intro,
    note,
    files.length ? `Attached: ${files.map((f) => f.name).join(", ")}` : "",
    "",
    closing,
    "",
    "Kind regards,",
    sender.signature || sender.name,
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n");
}

const extension = (name: string) => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase() : "File");

/** The document PDF first, then what the sender added. */
function attachmentList(badge: string, doc: EmailDocument, files: { name: string; size: number }[]): EmailAttachmentInfo[] {
  return [
    { name: documentPdfName(badge, doc), detail: `PDF · the full ${badge.toLowerCase()}`, is_document: true },
    ...files.map((f) => ({ name: f.name, detail: `${extension(f.name)} · ${formatFileSize(f.size)}`, is_document: false })),
  ];
}

/** The real document, or a made-up one to show the layout when there is no record. */
async function loadDocument(
  ctx: Ctx,
  key: EmailTemplateKey,
  recordId: string | null | undefined,
  source: EmailSource,
  baseCurrency: string,
): Promise<{ doc: EmailDocument; isSample: boolean }> {
  if (!recordId) return { doc: sampleEmailDocument(key, baseCurrency), isSample: true };
  if (source === "prospect_offer") {
    if (key !== "sales_quote") throw new EmailError("A price offer is emailed as a sales quote", 400);
    const offer = await loadProspectOfferDocument(ctx.companyId, recordId);
    if (!offer) throw new EmailError("That price offer no longer exists", 404);
    return { doc: offer, isSample: false };
  }
  const found = await loadEmailDocument(key, ctx.companyId, recordId);
  if (!found) throw new EmailError(`That ${TEMPLATE_INFO[key].label.toLowerCase()} no longer exists`, 404);
  return { doc: found, isSample: false };
}

type ComposeOptions = {
  draft?: EmailTemplateInput;
  note?: string;
  files?: { name: string; size: number }[];
  source?: EmailSource;
};

async function compose(
  ctx: Ctx,
  key: EmailTemplateKey,
  recordId: string | null | undefined,
  options: ComposeOptions = {},
): Promise<Composed> {
  const company = await companyBrand(ctx.companyId);
  const saved = await template(ctx.companyId, key);
  const wording = options.draft ?? saved;
  const source = options.source ?? "document";
  const { doc, isSample } = await loadDocument(ctx, key, recordId, source, company.base_currency);
  const fieldValues = await emailFieldValues({
    key,
    source,
    companyId: ctx.companyId,
    recordId: isSample ? null : (recordId ?? null),
    currency: doc.currency,
    text: [wording.subject, wording.heading, wording.intro, wording.closing].join("\n"),
  });

  const allSenders = await senders(ctx.companyId);
  const s = allSenders.find((x) => x.purpose === wording.sender_purpose);
  const general = allSenders.find((x) => x.purpose === "general");
  const senderName = s?.from_name || general?.from_name || company.name;
  const replyTo = s?.email || general?.email || company.email || null;
  const sender: SenderBrand = { name: senderName, reply_to: replyTo, signature: s?.signature || general?.signature || "" };

  const address = sendingAddress(s?.email || null);

  const values = { ...fieldValues, ...doc.values, company_name: company.name, sender_name: senderName };
  const fill = (text: string) => fillPlaceholders(text, values);
  const info = TEMPLATE_INFO[key];
  const note = options.note ?? "";

  const intro = fill(wording.intro);
  const closing = fill(wording.closing);
  const attachments = attachmentList(info.badge, doc, options.files ?? []);
  const html = renderDocumentEmail({
    company,
    sender,
    badge: info.badge,
    heading: fill(wording.heading),
    intro,
    closing,
    note,
    doc,
    attachments,
  });

  return {
    subject: fill(wording.subject),
    html,
    text: plainText(intro, closing, sender, note, attachments),
    from: formatFrom(senderName, address),
    replyTo,
    cc: splitList(s?.cc ?? ""),
    bcc: splitList(s?.bcc ?? ""),
    doc,
    isSample,
    attachments,
    company,
  };
}

async function preview(
  ctx: Ctx,
  key: EmailTemplateKey,
  recordId: string | null | undefined,
  options: ComposeOptions = {},
): Promise<EmailPreview> {
  const c = await compose(ctx, key, recordId, options);
  return {
    subject: c.subject,
    html: c.html,
    from: c.from,
    reply_to: c.replyTo,
    to: c.doc.party_email ? [c.doc.party_email] : [],
    cc: c.cc,
    document_no: c.doc.document_no,
    is_sample: c.isSample,
    attachments: c.attachments,
  };
}

/* ---------------------------------------------------------------- send */

async function log(
  ctx: Ctx,
  entry: {
    key: EmailTemplateKey;
    recordId: string | null;
    recordNo: string;
    to: string[];
    cc: string[];
    subject: string;
    attachments: string[];
    status: "sent" | "failed";
    isTest: boolean;
    providerId: string | null;
    error: string | null;
  },
): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO email_logs (company_id, template_key, record_id, record_no, recipients, cc, subject, status, is_test,
                             provider_message_id, error, sent_by, attachments)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [
      ctx.companyId,
      entry.key,
      entry.recordId,
      entry.recordNo,
      entry.to,
      entry.cc,
      entry.subject.slice(0, 250),
      entry.status,
      entry.isTest,
      entry.providerId,
      entry.error,
      ctx.userId,
      entry.attachments,
    ],
  );
  return rows[0].id;
}

async function dispatch(
  ctx: Ctx,
  c: Composed,
  to: string[],
  cc: string[],
  subject: string,
  isTest: boolean,
  files: EmailExtraFile[] = [],
): Promise<{ id: string; log_id: string }> {
  const allCc = [...new Set([...cc, ...(isTest ? [] : c.cc)])].filter((a) => !to.includes(a));
  const bcc = isTest ? [] : c.bcc.filter((a) => !to.includes(a) && !allCc.includes(a));
  const finalSubject = isTest ? `[Test] ${subject}` : subject;
  const fileNames = c.attachments.map((a) => a.name);

  try {
    const pdf = await renderDocumentPdf({ company: c.company, badge: TEMPLATE_INFO[c.doc.template_key].badge, doc: c.doc });
    const providerId = await deliver({
      from: c.from,
      to,
      cc: allCc,
      bcc,
      replyTo: c.replyTo,
      subject: finalSubject,
      html: c.html,
      text: c.text,
      attachments: [
        { filename: fileNames[0], content: Buffer.from(pdf) },
        ...files.map((f) => ({ filename: f.name, path: f.url })),
      ],
    });
    const logId = await log(ctx, {
      key: c.doc.template_key,
      recordId: c.doc.record_id,
      recordNo: c.doc.document_no,
      to,
      cc: allCc,
      subject: finalSubject,
      attachments: fileNames,
      status: "sent",
      isTest,
      providerId,
      error: null,
    });
    return { id: providerId, log_id: logId };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    await log(ctx, {
      key: c.doc.template_key,
      recordId: c.doc.record_id,
      recordNo: c.doc.document_no,
      to,
      cc: allCc,
      subject: finalSubject,
      attachments: fileNames,
      status: "failed",
      isTest,
      providerId: null,
      error: message.slice(0, 1000),
    });
    throw new EmailError(`The email could not be sent: ${message}`, 502);
  }
}

async function send(ctx: Ctx, input: EmailSendInput): Promise<{ id: string; log_id: string }> {
  const c = await compose(ctx, input.template_key, input.record_id, { note: input.note, files: input.files, source: input.source });
  return dispatch(ctx, c, input.to, input.cc, input.subject?.trim() || c.subject, false, input.files);
}

async function sendTest(
  ctx: Ctx,
  key: EmailTemplateKey,
  to: string,
  recordId: string | null | undefined,
  draft?: EmailTemplateInput,
): Promise<{ id: string; log_id: string }> {
  const c = await compose(ctx, key, recordId, { draft });
  return dispatch(ctx, c, [to], [], c.subject, true);
}

/** The document as the PDF that goes with the email (a sample when there is no record). */
async function documentPdf(
  ctx: Ctx,
  key: EmailTemplateKey,
  recordId: string | null | undefined,
  source: EmailSource = "document",
): Promise<{ name: string; bytes: Uint8Array }> {
  const company = await companyBrand(ctx.companyId);
  const { doc } = await loadDocument(ctx, key, recordId, source, company.base_currency);
  const badge = TEMPLATE_INFO[key].badge;
  return { name: documentPdfName(badge, doc), bytes: await renderDocumentPdf({ company, badge, doc }) };
}

/* ---------------------------------------------------------------- lists */

/** Columns that can be added to each template as fill-ins. */
async function fieldGroups(): Promise<Record<EmailTemplateKey, EmailFieldGroup[]>> {
  const entries = await Promise.all(EMAIL_TEMPLATE_KEYS.map(async (k) => [k, await emailFieldGroups(k)] as const));
  return Object.fromEntries(entries) as Record<EmailTemplateKey, EmailFieldGroup[]>;
}

async function documents(ctx: Ctx, key: EmailTemplateKey, search: string): Promise<EmailDocumentOption[]> {
  return listEmailDocuments(key, ctx.companyId, search);
}

async function history(ctx: Ctx, filter: { template_key?: EmailTemplateKey; record_id?: string }): Promise<EmailLogEntry[]> {
  const { rows } = await pool.query<EmailLogEntry>(
    `SELECT l.id, l.template_key, l.record_id, l.record_no, l.recipients, l.cc, l.subject, l.attachments, l.status, l.is_test, l.error,
            COALESCE(u.name, u.email) AS sent_by_name, l.created_at
     FROM email_logs l
     LEFT JOIN users u ON u.id = l.sent_by
     WHERE l.company_id = $1
       AND ($2::text IS NULL OR l.template_key = $2)
       AND ($3::uuid IS NULL OR l.record_id = $3)
     ORDER BY l.created_at DESC
     LIMIT 100`,
    [ctx.companyId, filter.template_key ?? null, filter.record_id ?? null],
  );
  return rows;
}

export const EmailService = {
  senders,
  updateSenders,
  templates,
  template,
  updateTemplate,
  resetTemplate,
  preview,
  send,
  sendTest,
  documents,
  history,
  documentPdf,
  fieldGroups,
};
