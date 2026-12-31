// lib/services/finance/vat/hmrc-client.ts
//
// HMRC Making Tax Digital (VAT API 1.0): sign-in (OAuth 2.0 authorisation code), token refresh,
// VAT obligations, return submission and the fraud prevention headers HMRC requires on every
// call (connection method WEB_APP_VIA_SERVER).
//
// Server settings (one HMRC Developer Hub application for the whole platform; each company
// signs in to its own HMRC account):
//   HMRC_CLIENT_ID, HMRC_CLIENT_SECRET   from the Developer Hub application
//   HMRC_ENVIRONMENT                     "sandbox" (default) or "production"
//   HMRC_REDIRECT_URI                    optional; default <app url>/api/finance/vat/hmrc/callback
//                                        (register the same address on the application)
//   HMRC_VENDOR_PUBLIC_IP                optional: the server's public IP, for Gov-Vendor-Public-IP
// Tokens are stored encrypted (lib/auth/secret-box), per company.

import { createHash } from "node:crypto";

import type { HmrcClientInfo, HmrcEnvironment, HmrcObligation } from "@/types/finance/vat-return";

export class HmrcError extends Error {
  constructor(
    message: string,
    public status = 502,
    public code?: string,
  ) {
    super(message);
  }
}

export function hmrcEnvironment(): HmrcEnvironment {
  return (process.env.HMRC_ENVIRONMENT ?? "").trim().toLowerCase() === "production" ? "production" : "sandbox";
}

const apiBase = () => (hmrcEnvironment() === "production" ? "https://api.service.hmrc.gov.uk" : "https://test-api.service.hmrc.gov.uk");

export function hmrcConfigured(): boolean {
  return Boolean(process.env.HMRC_CLIENT_ID?.trim() && process.env.HMRC_CLIENT_SECRET?.trim());
}

function credentials() {
  const id = process.env.HMRC_CLIENT_ID?.trim();
  const secret = process.env.HMRC_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new HmrcError("HMRC isn't set up on this server yet (HMRC_CLIENT_ID and HMRC_CLIENT_SECRET).", 503, "NOT_CONFIGURED");
  return { id, secret };
}

export function redirectUri(): string {
  const explicit = process.env.HMRC_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const base = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "").trim().replace(/\/$/, "");
  if (!base) throw new HmrcError("Set NEXT_PUBLIC_APP_URL (or HMRC_REDIRECT_URI) so HMRC can return to the app.", 503, "NOT_CONFIGURED");
  return `${base}/api/finance/vat/hmrc/callback`;
}

export const HMRC_SCOPE = "read:vat write:vat";

export function authorizeUrl(state: string): string {
  const { id } = credentials();
  const q = new URLSearchParams({ response_type: "code", client_id: id, scope: HMRC_SCOPE, state, redirect_uri: redirectUri() });
  return `${apiBase()}/oauth/authorize?${q}`;
}

export type HmrcTokens = { access_token: string; refresh_token: string; expires_in: number; scope?: string };

async function tokenRequest(form: Record<string, string>): Promise<HmrcTokens> {
  const { id, secret } = credentials();
  const res = await fetch(`${apiBase()}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...form }),
    signal: AbortSignal.timeout(20000),
  });
  const json = (await res.json().catch(() => ({}))) as Partial<HmrcTokens> & { error?: string; error_description?: string };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    const reconnect = json.error === "invalid_grant";
    throw new HmrcError(
      reconnect ? "The HMRC sign-in has expired or was withdrawn. Connect to HMRC again." : `HMRC sign-in failed: ${json.error_description || json.error || res.status}.`,
      reconnect ? 401 : 502,
      reconnect ? "RECONNECT" : json.error,
    );
  }
  return json as HmrcTokens;
}

export const exchangeCode = (code: string) => tokenRequest({ grant_type: "authorization_code", redirect_uri: redirectUri(), code });
export const refreshTokens = (refreshToken: string) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

/* ---------------------------------------------------------------- fraud prevention headers */

export type FraudContext = {
  client: HmrcClientInfo;
  /** The user's public IP as the server saw it (first x-forwarded-for address). */
  clientIp: string | null;
  clientPort: string | null;
  userId: string;
  /** Two-factor sign-in, when the user has it on. */
  mfa: { at: string } | null;
};

const enc = encodeURIComponent;
const isPublicIp = (ip: string | null) =>
  !!ip && !/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/i.test(ip) && ip !== "localhost";

/** Gov-* headers for WEB_APP_VIA_SERVER. */
export function fraudHeaders(ctx: FraudContext): Record<string, string> {
  const c = ctx.client;
  const h: Record<string, string> = {
    "Gov-Client-Connection-Method": "WEB_APP_VIA_SERVER",
    "Gov-Client-Browser-JS-User-Agent": c.user_agent.slice(0, 500),
    "Gov-Client-Device-ID": c.device_id,
    "Gov-Client-Screens": `width=${c.screens.width}&height=${c.screens.height}&scaling-factor=${c.screens.scaling_factor}&colour-depth=${c.screens.colour_depth}`,
    "Gov-Client-Timezone": c.timezone,
    "Gov-Client-User-IDs": `silverow=${enc(ctx.userId)}`,
    "Gov-Client-Window-Size": `width=${c.window.width}&height=${c.window.height}`,
    "Gov-Vendor-Product-Name": enc("Silverow ERP"),
    "Gov-Vendor-Version": `silverow-erp=${enc(process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0")}`,
  };
  if (isPublicIp(ctx.clientIp)) {
    h["Gov-Client-Public-IP"] = ctx.clientIp as string;
    h["Gov-Client-Public-IP-Timestamp"] = c.collected_at;
  }
  if (ctx.clientPort && /^\d{1,5}$/.test(ctx.clientPort)) h["Gov-Client-Public-Port"] = ctx.clientPort;
  if (ctx.mfa) {
    const ref = createHash("sha256").update(`silverow-mfa:${ctx.userId}`).digest("hex");
    h["Gov-Client-Multi-Factor"] = `type=TOTP&timestamp=${enc(ctx.mfa.at)}&unique-reference=${ref}`;
  }
  const vendorIp = process.env.HMRC_VENDOR_PUBLIC_IP?.trim();
  if (vendorIp) {
    h["Gov-Vendor-Public-IP"] = vendorIp;
    if (isPublicIp(ctx.clientIp)) h["Gov-Vendor-Forwarded"] = `by=${vendorIp}&for=${ctx.clientIp}`;
  }
  return h;
}

/* ---------------------------------------------------------------- API calls */

type ApiResult<T> = { data: T; headers: Headers };

async function api<T>(path: string, token: string, fraud: FraudContext, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Accept: "application/vnd.hmrc.1.0+json",
      Authorization: `Bearer ${token}`,
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...fraudHeaders(fraud),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    const j = json as { code?: string; message?: string; errors?: { code?: string; message?: string }[] };
    const detail = [j.message, ...(j.errors ?? []).map((e) => e.message)].filter(Boolean).join(" ");
    const known: Record<string, string> = {
      INVALID_VRN: "HMRC doesn't recognise this VAT registration number.",
      VRN_INVALID: "HMRC doesn't recognise this VAT registration number.",
      CLIENT_OR_AGENT_NOT_AUTHORISED: "The HMRC account you connected can't act for this VAT number. Connect with the business's own Government Gateway account (or an authorised agent).",
      DUPLICATE_SUBMISSION: "HMRC already has a return for this period.",
      TAX_PERIOD_NOT_ENDED: "HMRC won't accept this return until the VAT period has ended.",
      NOT_FINALISED: "The return must be finalised (the declaration must be accepted).",
      INVALID_CREDENTIALS: "The HMRC sign-in has expired. Connect to HMRC again.",
      MATCHING_RESOURCE_NOT_FOUND: "HMRC has no record for this request.",
    };
    const code = j.code ?? j.errors?.[0]?.code;
    throw new HmrcError(
      (code && known[code]) || `HMRC refused the request${detail ? `: ${detail}` : ` (${res.status})`}.`,
      res.status === 401 ? 401 : res.status === 403 ? 403 : res.status >= 500 ? 502 : 422,
      code,
    );
  }
  return { data: json as T, headers: res.headers };
}

export async function getObligations(token: string, vrn: string, fraud: FraudContext): Promise<HmrcObligation[]> {
  const { data } = await api<{ obligations?: { periodKey: string; start: string; end: string; due: string; status: "O" | "F"; received?: string }[] }>(
    `/organisations/vat/${vrn}/obligations?status=O`,
    token,
    fraud,
  ).catch((err) => {
    // No open obligations is a 404 from HMRC
    if (err instanceof HmrcError && err.code === "MATCHING_RESOURCE_NOT_FOUND") return { data: { obligations: [] }, headers: new Headers() };
    throw err;
  });
  return (data.obligations ?? []).map((o) => ({
    period_key: o.periodKey,
    start: o.start,
    end: o.end,
    due: o.due,
    status: o.status,
    received: o.received ?? null,
  }));
}

/** The nine boxes in HMRC's format: VAT amounts to the penny, values (Boxes 6–9) in whole pounds. */
export type HmrcReturnBody = {
  periodKey: string;
  vatDueSales: number;
  vatDueAcquisitions: number;
  totalVatDue: number;
  vatReclaimedCurrPeriod: number;
  netVatDue: number;
  totalValueSalesExVAT: number;
  totalValuePurchasesExVAT: number;
  totalValueGoodsSuppliedExVAT: number;
  totalAcquisitionsExVAT: number;
  finalised: true;
};

export type HmrcReceipt = {
  processingDate: string;
  paymentIndicator?: string;
  formBundleNumber: string;
  chargeRefNumber?: string;
  receiptId: string | null;
  correlationId: string | null;
};

export async function submitReturn(token: string, vrn: string, body: HmrcReturnBody, fraud: FraudContext): Promise<HmrcReceipt> {
  const { data, headers } = await api<{ processingDate: string; paymentIndicator?: string; formBundleNumber: string; chargeRefNumber?: string }>(
    `/organisations/vat/${vrn}/returns`,
    token,
    fraud,
    { method: "POST", body },
  );
  return { ...data, receiptId: headers.get("Receipt-ID") ?? headers.get("receipt-id"), correlationId: headers.get("X-CorrelationId") };
}

/** Sandbox only: HMRC's check of the fraud prevention headers we send. */
export async function validateFraudHeaders(token: string, fraud: FraudContext): Promise<unknown> {
  if (hmrcEnvironment() !== "sandbox") throw new HmrcError("The header check is only available in the HMRC sandbox.", 409);
  const { data } = await api<unknown>(`/test/fraud-prevention-headers/validate`, token, fraud);
  return data;
}
