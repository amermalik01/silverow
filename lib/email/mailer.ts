// lib/email/mailer.ts
// Sends email through Resend. The "from" address must be on a domain verified in Resend: set
// EMAIL_FROM_ADDRESS once one is, and list domains companies may send from directly in
// EMAIL_VERIFIED_DOMAINS (comma-separated). Until then emails go out from Resend's shared address,
// named after the company; replies still reach the company's own address.

import { Resend } from "resend";

const FALLBACK_FROM = "onboarding@resend.dev";

let client: Resend | null = null;

function resend(): Resend {
  const key = (process.env.RESEND_API_KEY ?? "").trim().replace(/^['"]|['"]$/g, "");
  if (!key) throw new Error("Email is not set up: RESEND_API_KEY is missing");
  client ??= new Resend(key);
  return client;
}

function verifiedDomains(): string[] {
  return (process.env.EMAIL_VERIFIED_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

/** The address the platform service can really send from, given the address the company wants. */
export function sendingAddress(wanted: string | null): string {
  const domain = wanted?.split("@")[1]?.toLowerCase();
  if (wanted && domain && verifiedDomains().includes(domain)) return wanted;
  return (process.env.EMAIL_FROM_ADDRESS ?? "").trim() || FALLBACK_FROM;
}

/** "Name <address>", with characters that would break the header taken out of the name. */
export function formatFrom(name: string, address: string): string {
  const clean = name.replace(/[<>"\r\n]/g, "").trim();
  return clean ? `${clean} <${address}>` : address;
}

export interface OutgoingEmail {
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo: string | null;
  subject: string;
  html: string;
  text: string;
  /** Files sent with the email: bytes we made (the PDF) or a link to an uploaded file. */
  attachments: { filename: string; content?: Buffer; path?: string }[];
}

/** Sends the email and returns the id the service gave it. */
export async function deliver(email: OutgoingEmail): Promise<string> {
  const { data, error } = await resend().emails.send({
    from: email.from,
    to: email.to,
    cc: email.cc.length ? email.cc : undefined,
    bcc: email.bcc.length ? email.bcc : undefined,
    replyTo: email.replyTo ?? undefined,
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: email.attachments.length ? email.attachments : undefined,
  });

  if (error || !data) throw new Error(error?.message ?? "The email service did not accept the email");
  return data.id;
}
