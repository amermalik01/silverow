// lib/email/render.ts
// Branded HTML for every company email, in the panel's look (emerald, slate, DM Sans).
// Built from tables with inline styles so it shows the same in Gmail, Outlook and phone mail apps.
// renderEmailLayout is the shared frame for any service; renderDocumentEmail is the message that goes with
// a quote/order/invoice, which itself is attached as a PDF (see pdf.ts).

import { format, isValid, parseISO } from "date-fns";

import type { EmailDocument } from "@/types/email";

export interface CompanyBrand {
  name: string;
  legal_name: string | null;
  logo_url: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string[];
  vat_reg_no: string | null;
  company_reg_no: string | null;
}

export interface SenderBrand {
  name: string;
  reply_to: string | null;
  signature: string;
}

const C = {
  page: "#eef2f0",
  card: "#ffffff",
  ink: "#0f172a",
  body: "#334155",
  muted: "#64748b",
  faint: "#94a3b8",
  line: "#e2e8f0",
  soft: "#f8fafc",
  brandDark: "#064e3b",
  brand: "#065f46",
  brandMid: "#047857",
  brandBright: "#10b981",
  mint: "#ecfdf5",
  mintLine: "#a7f3d0",
};

const FONT = "'DM Sans','Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain text to HTML paragraphs: blank lines split paragraphs, single new lines become <br>. */
export function textToHtml(text: string, style = `margin:0 0 14px;font-size:15px;line-height:24px;color:${C.body};`): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p) => `<p style="${style}">${escapeHtml(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? parseISO(value) : value;
  return isValid(d) ? format(d, "d MMM yyyy") : "";
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "•"
  );
}

function logoBlock(company: CompanyBrand): string {
  if (company.logo_url && /^https:\/\//i.test(company.logo_url)) {
    return `<img src="${escapeHtml(company.logo_url)}" alt="${escapeHtml(company.name)}" height="40" style="display:block;height:40px;max-width:180px;border:0;outline:none;">`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td width="42" height="42" align="center" valign="middle" style="width:42px;height:42px;border-radius:12px;background-color:#ffffff;color:${C.brand};font-family:${FONT};font-size:16px;font-weight:700;letter-spacing:0.5px;">${escapeHtml(initials(company.name))}</td>
    <td style="padding-left:12px;font-family:${FONT};font-size:18px;line-height:22px;font-weight:700;color:#ffffff;">${escapeHtml(company.name)}</td>
  </tr></table>`;
}

export interface LayoutInput {
  company: CompanyBrand;
  sender: SenderBrand;
  /** Small tag in the header, e.g. "Sales order". */
  badge: string;
  heading: string;
  /** Hidden preview line shown next to the subject in the inbox. */
  preheader: string;
  /** Already-safe HTML for the main area. */
  bodyHtml: string;
  closing: string;
}

/** The shared branded frame. Any service can put its own body inside. */
export function renderEmailLayout(input: LayoutInput): string {
  const { company, sender } = input;
  const year = new Date().getFullYear();

  const footerBits = [
    company.legal_name && company.legal_name !== company.name ? company.legal_name : company.name,
    ...company.address,
  ].filter(Boolean) as string[];
  const contactBits = [company.phone, company.email, company.website].filter(Boolean) as string[];
  const regBits = [
    company.company_reg_no ? `Company no. ${company.company_reg_no}` : null,
    company.vat_reg_no ? `VAT no. ${company.vat_reg_no}` : null,
  ].filter(Boolean) as string[];

  const signature = sender.signature.trim()
    ? textToHtml(sender.signature, `margin:0;font-size:14px;line-height:22px;color:${C.body};`)
    : `<p style="margin:0;font-size:14px;line-height:22px;color:${C.body};">${escapeHtml(sender.name)}</p>`;

  const replyButton = sender.reply_to
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 4px;"><tr>
        <td style="border-radius:10px;background-color:${C.brand};">
          <a href="mailto:${escapeHtml(sender.reply_to)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">Reply to ${escapeHtml(sender.name)} &rarr;</a>
        </td></tr></table>`
    : "";

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(input.heading)}</title>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap" rel="stylesheet">
<style>
  body{margin:0;padding:0;background-color:${C.page};-webkit-text-size-adjust:100%;}
  a{color:${C.brandMid};}
  @media only screen and (max-width:620px){
    .container{width:100% !important;}
    .px{padding-left:20px !important;padding-right:20px !important;}
    .stack{display:block !important;width:100% !important;}
    .stack-gap{padding-top:12px !important;padding-left:0 !important;}
    .hide-sm{display:none !important;}
    .h1{font-size:22px !important;line-height:30px !important;}
    .total-big{font-size:26px !important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(input.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.page};">
<tr><td align="center" style="padding:32px 12px;">
  <table role="presentation" class="container" width="640" cellpadding="0" cellspacing="0" border="0" style="width:640px;max-width:640px;">

    <tr><td class="px" style="padding:28px 32px;border-radius:18px 18px 0 0;background-color:${C.brand};background-image:linear-gradient(120deg,${C.brandDark} 0%,${C.brand} 45%,${C.brandMid} 100%);">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td valign="middle">${logoBlock(company)}</td>
        <td valign="middle" align="right">
          <span style="display:inline-block;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.35);background-color:rgba(255,255,255,0.12);font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#ffffff;white-space:nowrap;">${escapeHtml(input.badge)}</span>
        </td>
      </tr></table>
    </td></tr>

    <tr><td style="height:4px;line-height:4px;font-size:0;background-color:${C.brandBright};background-image:linear-gradient(90deg,${C.brandBright},#34d399,${C.brandBright});">&nbsp;</td></tr>

    <tr><td class="px" style="padding:36px 32px 32px;background-color:${C.card};border-radius:0 0 18px 18px;font-family:${FONT};">
      <h1 class="h1" style="margin:0 0 18px;font-family:${FONT};font-size:26px;line-height:34px;font-weight:700;color:${C.ink};letter-spacing:-0.3px;">${escapeHtml(input.heading)}</h1>
      ${input.bodyHtml}
      ${input.closing.trim() ? `<div style="margin-top:28px;">${textToHtml(input.closing)}</div>` : ""}
      ${replyButton}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;border-top:1px solid ${C.line};"><tr><td style="padding-top:20px;font-family:${FONT};">
        <p style="margin:0 0 6px;font-size:13px;color:${C.muted};">Kind regards,</p>
        ${signature}
      </td></tr></table>
    </td></tr>

    <tr><td class="px" align="center" style="padding:26px 32px 8px;font-family:${FONT};font-size:12px;line-height:19px;color:${C.muted};">
      <p style="margin:0 0 4px;font-weight:700;color:${C.body};">${escapeHtml(footerBits[0] ?? company.name)}</p>
      ${footerBits.length > 1 ? `<p style="margin:0 0 4px;">${footerBits.slice(1).map(escapeHtml).join(" &middot; ")}</p>` : ""}
      ${contactBits.length ? `<p style="margin:0 0 4px;">${contactBits.map(escapeHtml).join(" &middot; ")}</p>` : ""}
      ${regBits.length ? `<p style="margin:0 0 4px;">${regBits.map(escapeHtml).join(" &middot; ")}</p>` : ""}
      <p style="margin:14px 0 0;color:${C.faint};">&copy; ${year} ${escapeHtml(company.name)}. Sent with Silvin ERP.</p>
    </td></tr>

  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** "1.2 MB", "340 KB". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface AttachmentLine {
  name: string;
  /** Shown under the name, e.g. "PDF · 24 KB". */
  detail: string;
}

/** The files that come with the email, listed in one tidy box. */
function attachmentsBlock(files: AttachmentLine[]): string {
  if (!files.length) return "";
  const rows = files
    .map(
      (f, i) => `<tr><td style="padding:${i ? "10px" : "0"} 0 0;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="36" height="36" align="center" valign="middle" style="width:36px;height:36px;border-radius:9px;background-color:#ffffff;border:1px solid ${C.mintLine};font-family:${FONT};font-size:10px;font-weight:700;color:${C.brand};">${escapeHtml((f.name.split(".").pop() ?? "FILE").slice(0, 4).toUpperCase())}</td>
          <td style="padding-left:12px;font-family:${FONT};">
            <div style="font-size:14px;font-weight:700;color:${C.ink};word-break:break-all;">${escapeHtml(f.name)}</div>
            <div style="margin-top:2px;font-size:12px;color:${C.muted};">${escapeHtml(f.detail)}</div>
          </td>
        </tr></table>
      </td></tr>`,
    )
    .join("");

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 6px;"><tr>
    <td style="padding:16px 18px;border-radius:14px;background-color:${C.mint};border:1px solid ${C.mintLine};font-family:${FONT};">
      <div style="margin-bottom:12px;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:${C.brandMid};">&#128206; Attached (${files.length})</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
    </td></tr></table>`;
}

export interface DocumentEmailInput {
  company: CompanyBrand;
  sender: SenderBrand;
  badge: string;
  heading: string;
  intro: string;
  closing: string;
  /** Optional personal note typed when sending. */
  note?: string;
  doc: EmailDocument;
  /** The document PDF first, then any files the sender added. */
  attachments: AttachmentLine[];
}

/** The message only: the document itself goes along as a PDF attachment. */
export function renderDocumentEmail(input: DocumentEmailInput): string {
  const { doc } = input;
  const note = input.note?.trim()
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr>
        <td style="padding:14px 16px;border-left:4px solid ${C.brandBright};background-color:${C.soft};border-radius:0 10px 10px 0;font-family:${FONT};">
          ${textToHtml(input.note, `margin:0;font-size:14px;line-height:22px;color:${C.body};font-style:italic;`)}
        </td></tr></table>`
    : "";

  return renderEmailLayout({
    company: input.company,
    sender: input.sender,
    badge: input.badge,
    heading: input.heading,
    preheader: `${input.badge} ${doc.document_no} attached`,
    bodyHtml: [textToHtml(input.intro), note, attachmentsBlock(input.attachments)].join(""),
    closing: input.closing,
  });
}
