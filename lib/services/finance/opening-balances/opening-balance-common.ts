// lib/services/finance/opening-balances/opening-balance-common.ts
//
// Shared server helpers for the opening balance services and APIs
// (Bank, Customer, Supplier, Stock and G/L Account opening balances).

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import type { PoolClient } from "pg";

import { authOptions } from "@/lib/auth";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { pool } from "@/lib/db";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import { OB_MAX_AMOUNT, OB_MAX_LINES } from "@/lib/finance/opening-balance-rules";

/* ------------------------------------------------------------------ errors */

/** A problem the user can fix; the message is shown as-is. */
export class OpeningBalanceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "OpeningBalanceError";
    this.status = status;
  }
}

export function fail(message: string, status = 400): never {
  throw new OpeningBalanceError(message, status);
}

/* ------------------------------------------------------------------ values */

type Queryable = Pick<PoolClient, "query">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A date column as YYYY-MM-DD, without shifting it across time zones. */
export function ymd(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}`;
  }
  return String(value).slice(0, 10);
}

/** A required date from the request (YYYY-MM-DD). */
export function requireDate(value: unknown, label: string): string {
  const text = typeof value === "string" ? value.trim().slice(0, 10) : "";
  if (!text) fail(`${label} is required.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) fail(`${label} must be a valid date.`);
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) fail(`${label} must be a valid date.`);
  return text;
}

/** An optional date from the request (YYYY-MM-DD) or null. */
export function optionalDate(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  return requireDate(value, label);
}

export function text(value: unknown, max = 250): string | null {
  if (value === null || value === undefined) return null;
  const t = String(value).trim();
  return t ? t.slice(0, max) : null;
}

/** A non-negative amount (0 allowed), rounded to 2 decimals. */
export function amount(value: unknown, label: string): number {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) fail(`${label} must be zero or a positive number.`);
  if (n > OB_MAX_AMOUNT) fail(`${label} is too large.`);
  return round2(n);
}

export function exchangeRate(value: unknown, label = "Exchange rate"): number {
  const n = value === null || value === undefined || value === "" ? 1 : Number(value);
  if (!Number.isFinite(n) || n <= 0) fail(`${label} must be greater than zero.`);
  if (n > 1e8) fail(`${label} is too large.`);
  return n;
}

/** Validates the lines array of a save request. */
export function readLines(body: unknown): Record<string, unknown>[] {
  if (!body || typeof body !== "object" || Array.isArray(body)) fail("Invalid request body.");
  const lines = (body as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) fail("lines must be an array.");
  if (!lines.length) fail("Add at least one line.");
  if (lines.length > OB_MAX_LINES) fail(`You can save up to ${OB_MAX_LINES} lines at a time.`);
  return lines.map((l, i) => {
    if (!l || typeof l !== "object" || Array.isArray(l)) fail(`Line ${i + 1} is not valid.`);
    return l as Record<string, unknown>;
  });
}

/** The record ids of a post request: { ids: [...] } (or { id }). */
export function readIds(body: unknown): string[] {
  const b = (body && typeof body === "object" ? body : {}) as { ids?: unknown; id?: unknown };
  const ids = Array.isArray(b.ids) ? b.ids : b.id !== undefined ? [b.id] : [];
  if (!ids.length) fail("Choose at least one opening balance to post.");
  if (ids.length > OB_MAX_LINES) fail(`You can post up to ${OB_MAX_LINES} lines at a time.`);
  if (!ids.every(isUuid)) fail("One or more opening balance ids are not valid.");
  if (new Set(ids).size !== ids.length) fail("The same opening balance was sent twice.");
  return ids as string[];
}

/** Line prefix for messages: "Line 3: ..." (only when there are several lines). */
export const linePrefix = (index: number, count: number) => (count > 1 ? `Line ${index + 1}: ` : "");

/* ------------------------------------------------------------------ lookups */

export type ResolvedCurrency = {
  /** null = company base currency */
  currencyId: string | null;
  code: string;
  isBase: boolean;
};

let baseCache: { companyId: string; value: { id: string; code: string } | null; at: number } | null = null;

export async function baseCurrency(db: Queryable, companyId: string): Promise<{ id: string; code: string } | null> {
  if (baseCache && baseCache.companyId === companyId && Date.now() - baseCache.at < 30_000) return baseCache.value;
  const { rows } = await db.query<{ id: string; code: string }>(
    `SELECT c.id::text AS id, c.code
       FROM company_currencies cc
       JOIN currencies c ON c.id = cc.currency_id
      WHERE cc.company_id = $1 AND cc.is_base = true
      LIMIT 1`,
    [companyId],
  );
  baseCache = { companyId, value: rows[0] ?? null, at: Date.now() };
  return rows[0] ?? null;
}

/**
 * The line currency: empty / base currency → base (rate 1); otherwise it must be
 * one of the company's active currencies.
 */
export async function resolveCurrency(
  db: Queryable,
  companyId: string,
  currencyId: unknown,
  fallbackCode?: unknown,
): Promise<ResolvedCurrency> {
  const base = await baseCurrency(db, companyId);
  const id = typeof currencyId === "string" ? currencyId.trim() : "";

  if (!id || (base && id === base.id)) {
    const code = base?.code || (typeof fallbackCode === "string" && fallbackCode.trim()) || "";
    if (!code) fail("Set the company's base currency before entering opening balances.");
    return { currencyId: null, code, isBase: true };
  }

  const { rows } = await db.query<{ code: string }>(
    `SELECT c.code
       FROM company_currencies cc
       JOIN currencies c ON c.id = cc.currency_id
      WHERE cc.company_id = $1 AND c.id::text = $2 AND cc.status = 1
      LIMIT 1`,
    [companyId, id],
  );
  if (!rows.length) fail("The currency isn't one of the company's active currencies.");
  return { currencyId: id, code: rows[0].code, isBase: false };
}

/** A G/L account of the company that can be posted to. */
export async function postingAccount(
  db: Queryable,
  companyId: string,
  accountId: unknown,
  label: string,
): Promise<{ id: string; code: string; name: string }> {
  if (!isUuid(accountId)) fail(`${label} is required.`);
  const { rows } = await db.query<{ id: string; code: string; name: string; is_active: boolean | null; is_posting: boolean | null }>(
    `SELECT id::text AS id, code, name, is_active, is_posting
       FROM chart_of_accounts
      WHERE id::text = $1 AND company_id = $2
      LIMIT 1`,
    [accountId, companyId],
  );
  const acc = rows[0];
  if (!acc) fail(`${label} was not found.`, 404);
  if (acc.is_active === false) fail(`${label} ${acc.code} is inactive.`);
  if (acc.is_posting === false) fail(`${label} ${acc.code} is not a posting account.`);
  return { id: acc.id, code: acc.code, name: acc.name };
}

/** Finance Setup › Opening Balance Equity account (the offset of every opening balance). */
export async function openingEquityAccount(db: Queryable, companyId: string): Promise<string> {
  const { rows } = await db.query<{ id: string | null }>(
    `SELECT opening_balance_equity_account_id::text AS id FROM company_finance_setup WHERE company_id = $1 LIMIT 1`,
    [companyId],
  );
  const id = rows[0]?.id;
  if (!id) fail("Set the Opening Balance Equity account in Setup › Finance › Global Finance Setup before posting.");
  await postingAccount(db, companyId, id, "The Opening Balance Equity account");
  return id;
}

/** The posting date must fall in an open accounting period. */
export async function checkPostingDate(companyId: string, date: string): Promise<void> {
  const gate = await validateLedgerPostingDate(companyId, date);
  if (!gate.allowed) fail(gate.reason || `The posting date ${date} is not open for posting.`);
}

/** A party of the company in the given role (customer / supplier). */
export async function partyInRole(
  db: Queryable,
  companyId: string,
  partyType: "customer" | "supplier",
  partyId: unknown,
): Promise<{ id: string; code: string | null; name: string; currency_id: string | null }> {
  const label = partyType === "customer" ? "Customer" : "Supplier";
  if (!isUuid(partyId)) fail(`${label} is required.`);
  const roleColumn = partyType === "customer" ? "is_customer" : "is_supplier";
  const codeColumn = partyType === "customer" ? "customer_code" : "supplier_code";
  const { rows } = await db.query<{ id: string; code: string | null; name: string; currency_id: string | null; in_role: boolean | null }>(
    `SELECT id::text AS id, ${codeColumn} AS code, name, currency_id::text AS currency_id, ${roleColumn} AS in_role
       FROM parties
      WHERE id::text = $1 AND company_id = $2
      LIMIT 1`,
    [partyId, companyId],
  );
  const p = rows[0];
  if (!p) fail(`${label} was not found.`, 404);
  if (p.in_role === false) fail(`${p.name} is not set up as a ${partyType}.`);
  return { id: p.id, code: p.code, name: p.name, currency_id: p.currency_id };
}

/* ------------------------------------------------------------------ transactions */

export async function inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/* ------------------------------------------------------------------ routes */

export async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  const id = (session?.user as { id?: string } | undefined)?.id;
  return isUuid(id) ? id : null;
}

type HandlerArgs = { req: Request; companyId: string; params: Record<string, string> };

/**
 * Route handler wrapper: company check, JSON body helpers and one error format
 * ({ success: false, error }) for every opening balance API.
 */
export function obHandler(fn: (args: HandlerArgs) => Promise<Record<string, unknown>>, label: string) {
  return async (req: Request, context?: { params?: Promise<Record<string, string>> }) => {
    try {
      const companyId = await getCompanyId();
      if (!companyId) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
      const params = (await context?.params) ?? {};
      const result = await fn({ req, companyId, params });
      const status = typeof result.status === "number" ? result.status : 200;
      const { status: _ignored, ...body } = result;
      return NextResponse.json({ success: true, ...body }, { status });
    } catch (error) {
      if (error instanceof OpeningBalanceError) {
        return NextResponse.json({ success: false, error: error.message }, { status: error.status });
      }
      const code = (error as { code?: string }).code;
      if (code === "23505") {
        return NextResponse.json({ success: false, error: "This opening balance already exists." }, { status: 409 });
      }
      if (code === "23503") {
        return NextResponse.json({ success: false, error: "A linked record (account, party, item or warehouse) doesn't exist." }, { status: 400 });
      }
      console.error(`${label} error:`, error);
      const message = error instanceof Error && error.message ? error.message : `${label} failed.`;
      return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
  };
}

export async function jsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    fail("Invalid request body.");
  }
}
