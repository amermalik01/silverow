// lib/services/finance/vat/vat-return.service.ts
//
// Submitting VAT returns.
//
//   By other means   the return is saved with its boxes, the open VAT entries it covers are
//                    closed, and (optionally) a VAT settlement journal moves the VAT account
//                    balances to the settlement (HMRC VAT) account.
//   Online to HMRC   the same, after HMRC accepts the return (Making Tax Digital). The work is
//                    one database transaction: if HMRC refuses, nothing is saved or closed.
//
// The boxes are worked out again on the server from the open entries only (VatReportService),
// so a return never includes entries another return already closed. Closing writes the
// return's settlement number into gl_ledger_entries.vat_settlement_transaction_id for every
// line of each document. Every query is filtered by the company; return numbers come from the
// company's own "vat_return" series.

import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";

import { pool } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import { keyedHash, open, seal } from "@/lib/auth/secret-box";
import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { VatReportService, vatAccountIds } from "@/lib/services/reports/vat-report.service";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import type { VatBox, VatEntry } from "@/lib/reports/vat-boxes";
import type { HmrcObligation, VatReturnMethod, VatReturnPreview, VatReturnRow, VatSettingsView } from "@/types/finance/vat-return";

import {
  HMRC_SCOPE,
  HmrcError,
  authorizeUrl,
  exchangeCode,
  getObligations,
  hmrcConfigured,
  hmrcEnvironment,
  refreshTokens,
  submitReturn,
  validateFraudHeaders,
  type FraudContext,
  type HmrcReturnBody,
} from "./hmrc-client";
import { ensureVatSchema, ensureVatSeries } from "./vat-schema";

export class VatReturnError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.");

/* ---------------------------------------------------------------- settings */

export const vatSettingsSchema = z.object({
  vrn: z
    .string()
    .trim()
    .transform((v) => v.replace(/^GB/i, "").replace(/\s+/g, ""))
    .refine((v) => v === "" || /^\d{9}$/.test(v), "The VAT registration number has 9 digits (GB is optional).")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  settlement_account_id: z.union([z.string().uuid(), z.literal(""), z.null()]).optional().transform((v) => v || null),
});

async function settingsRow(db: Pick<PoolClient, "query">, companyId: string) {
  const { rows } = await db.query(
    `SELECT s.vrn, s.settlement_account_id::text AS settlement_account_id, a.code AS account_code, a.name AS account_name,
            s.hmrc_access_enc, s.hmrc_refresh_enc, s.hmrc_token_expires_at, s.hmrc_refresh_expires_at, s.hmrc_connected_at
       FROM vat_settings s
       LEFT JOIN chart_of_accounts a ON a.id = s.settlement_account_id AND a.company_id = s.company_id
      WHERE s.company_id = $1`,
    [companyId],
  );
  return rows[0] ?? null;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

async function settingsView(companyId: string): Promise<VatSettingsView> {
  await ensureVatSchema();
  const s = await settingsRow(pool, companyId);
  const connected = Boolean(s?.hmrc_refresh_enc) && (!s?.hmrc_refresh_expires_at || new Date(s.hmrc_refresh_expires_at) > new Date());
  return {
    vrn: s?.vrn ?? null,
    settlement_account: s?.settlement_account_id ? { id: s.settlement_account_id, code: s.account_code, name: s.account_name } : null,
    hmrc: {
      configured: hmrcConfigured(),
      environment: hmrcEnvironment(),
      connected,
      connected_at: connected ? iso(s?.hmrc_connected_at) : null,
      expires_at: connected ? iso(s?.hmrc_refresh_expires_at) : null,
    },
  };
}

/** A valid HMRC access token for the company, refreshed when it is about to expire. */
async function accessToken(companyId: string): Promise<string> {
  const s = await settingsRow(pool, companyId);
  if (!s?.hmrc_refresh_enc) throw new VatReturnError("Connect to HMRC first (VAT Return Settings).", 409);
  const expires = s.hmrc_token_expires_at ? new Date(s.hmrc_token_expires_at).getTime() : 0;
  if (s.hmrc_access_enc && expires - Date.now() > 60_000) return open(s.hmrc_access_enc);
  try {
    const t = await refreshTokens(open(s.hmrc_refresh_enc));
    await pool.query(
      `UPDATE vat_settings SET hmrc_access_enc = $2, hmrc_refresh_enc = $3, hmrc_token_expires_at = now() + make_interval(secs => $4),
              hmrc_refresh_expires_at = now() + interval '18 months', updated_at = now()
        WHERE company_id = $1`,
      [companyId, seal(t.access_token), seal(t.refresh_token), Math.max(60, Number(t.expires_in) || 14400)],
    );
    return t.access_token;
  } catch (err) {
    if (err instanceof HmrcError && err.code === "RECONNECT") {
      await pool.query(
        `UPDATE vat_settings SET hmrc_access_enc = NULL, hmrc_refresh_enc = NULL, hmrc_token_expires_at = NULL, hmrc_refresh_expires_at = NULL
          WHERE company_id = $1`,
        [companyId],
      );
    }
    throw err;
  }
}

/* ---------------------------------------------------------------- figures */

async function figures(companyId: string, from: string, to: string, includeOpenBefore: boolean) {
  // Open entries only: closed ones are in an earlier return
  const report = await VatReportService.run(companyId, { fromDate: from, toDate: to, vatStatus: "open", includeOpenBefore });
  return report;
}

type JournalLine = { account_id: string; code: string; name: string; debit: number; credit: number };

/** The settlement journal: each VAT account's balance from these documents cleared to the settlement account. */
async function settlementLines(
  db: Pick<PoolClient, "query">,
  companyId: string,
  journalIds: string[],
  settlement: { id: string; code: string; name: string } | null,
): Promise<JournalLine[]> {
  if (!journalIds.length) return [];
  const vat = await vatAccountIds(pool, companyId);
  if (!vat.length) return [];
  const { rows } = await db.query<{ account_id: string; code: string; name: string; balance: string }>(
    `SELECT g.account_id::text AS account_id, a.code, a.name, SUM(g.debit - g.credit) AS balance
       FROM gl_ledger_entries g
       JOIN chart_of_accounts a ON a.id = g.account_id AND a.company_id = g.company_id
      WHERE g.company_id = $1 AND g.source_journal_id = ANY($2::uuid[]) AND g.account_id = ANY($3::uuid[])
      GROUP BY g.account_id, a.code, a.name
      ORDER BY a.code`,
    [companyId, journalIds, vat],
  );
  const lines: JournalLine[] = [];
  let total = 0;
  for (const r of rows) {
    const b = r2(Number(r.balance));
    if (Math.abs(b) < 0.005) continue;
    total = r2(total + b);
    // Clear the balance: a debit balance (input VAT) is credited, a credit balance (output VAT) debited
    lines.push({ account_id: r.account_id, code: r.code, name: r.name, debit: b < 0 ? -b : 0, credit: b > 0 ? b : 0 });
  }
  if (lines.length && Math.abs(total) >= 0.005) {
    if (!settlement) throw new VatReturnError("Choose the VAT settlement account (VAT Return Settings) to post the settlement journal.", 422);
    // Net output VAT (credit balance) becomes owed to HMRC: credit the settlement account
    lines.push({ account_id: settlement.id, code: settlement.code, name: settlement.name, debit: total > 0 ? total : 0, credit: total < 0 ? -total : 0 });
  }
  return lines;
}

const box = (boxes: VatBox[], n: number) => boxes.find((b) => b.box === n)?.amount ?? 0;

/** HMRC's format: VAT to the penny, Boxes 6–9 in whole pounds (pence dropped). */
export function hmrcBody(periodKey: string, boxes: VatBox[]): HmrcReturnBody {
  const whole = (n: number) => Math.trunc(n) || 0;
  return {
    periodKey,
    vatDueSales: r2(box(boxes, 1)),
    vatDueAcquisitions: r2(box(boxes, 2)),
    totalVatDue: r2(box(boxes, 3)),
    vatReclaimedCurrPeriod: r2(box(boxes, 4)),
    netVatDue: Math.abs(r2(box(boxes, 5))),
    totalValueSalesExVAT: whole(box(boxes, 6)),
    totalValuePurchasesExVAT: whole(box(boxes, 7)),
    totalValueGoodsSuppliedExVAT: whole(box(boxes, 8)),
    totalAcquisitionsExVAT: whole(box(boxes, 9)),
    finalised: true,
  };
}

async function baseCurrencyId(client: PoolClient, companyId: string): Promise<string | null> {
  const { rows } = await client.query(`SELECT currency_id FROM company_currencies WHERE company_id = $1 AND is_base = true LIMIT 1`, [companyId]);
  return rows[0]?.currency_id ?? null;
}

/* ---------------------------------------------------------------- returns */

export const submitSchema = z
  .object({
    method: z.enum(["hmrc", "other"]),
    from: day,
    to: day,
    include_open_before: z.boolean().default(false),
    posting_date: day,
    post_journal: z.boolean().default(true),
    reference: z.string().trim().max(100).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    period_key: z.string().trim().max(10).optional().nullable(),
    period_start: day.optional().nullable(),
    period_end: day.optional().nullable(),
    declaration: z.boolean().default(false),
  })
  .refine((d) => d.to >= d.from, { message: "The To date is before the From date." });

const RETURN_SELECT = `
  SELECT r.*, to_char(r.period_from, 'YYYY-MM-DD') AS p_from, to_char(r.period_to, 'YYYY-MM-DD') AS p_to,
         to_char(r.posting_date, 'YYYY-MM-DD') AS p_posting, to_char(r.hmrc_period_start, 'YYYY-MM-DD') AS h_start,
         to_char(r.hmrc_period_end, 'YYYY-MM-DD') AS h_end, us.name AS submitted_by_name, uc.name AS cancelled_by_name
    FROM vat_returns r
    LEFT JOIN users us ON us.id = r.submitted_by
    LEFT JOIN users uc ON uc.id = r.cancelled_by`;

const BOX_LABELS = [
  "VAT due on sales and other outputs",
  "VAT due on acquisition from other EU Member States",
  "Total VAT due (Box 1 + Box 2)",
  "VAT reclaimed on purchases (incl. EU acquisitions)",
  "Net VAT to be paid (+) or to be reclaimed (−)",
  "Total value of sales excl. VAT, incl. Box 8",
  "Total value of purchases excl. VAT, incl. Box 9",
  "Total value of EU sales (goods, excl. VAT)",
  "Total value of EU purchases (goods, excl. VAT)",
];

function toRow(r: Record<string, unknown>): VatReturnRow {
  return {
    id: String(r.id),
    return_no: String(r.return_no),
    method: r.method as VatReturnMethod,
    status: r.status as VatReturnRow["status"],
    period_from: String(r.p_from),
    period_to: String(r.p_to),
    posting_date: String(r.p_posting),
    include_open_before: Boolean(r.include_open_before),
    boxes: BOX_LABELS.map((description, i) => ({ box: i + 1, description, amount: Number(r[`box${i + 1}`]) || 0 })),
    document_count: Number(r.document_count) || 0,
    journal_no: (r.journal_no as string) ?? null,
    reference: (r.reference as string) ?? null,
    notes: (r.notes as string) ?? null,
    hmrc:
      r.method === "hmrc"
        ? {
            period_start: (r.h_start as string) ?? null,
            period_end: (r.h_end as string) ?? null,
            processing_date: iso(r.hmrc_processing_date),
            form_bundle_number: (r.hmrc_form_bundle_number as string) ?? null,
            payment_indicator: (r.hmrc_payment_indicator as string) ?? null,
            charge_ref: (r.hmrc_charge_ref as string) ?? null,
            receipt_id: (r.hmrc_receipt_id as string) ?? null,
          }
        : null,
    submitted_at: iso(r.submitted_at) ?? "",
    submitted_by_name: (r.submitted_by_name as string) ?? null,
    cancelled_at: iso(r.cancelled_at),
    cancelled_by_name: (r.cancelled_by_name as string) ?? null,
  };
}

export const VatReturnService = {
  settings: (ctx: AuthContext) => settingsView(ctx.companyId),

  async saveSettings(ctx: AuthContext, raw: unknown): Promise<VatSettingsView> {
    await ensureVatSchema();
    const d = vatSettingsSchema.parse(raw);
    if (d.settlement_account_id) {
      const ok = await pool.query(`SELECT 1 FROM chart_of_accounts WHERE company_id = $1 AND id = $2`, [ctx.companyId, d.settlement_account_id]);
      if (!ok.rowCount) throw new VatReturnError("The settlement account was not found in your chart of accounts.", 422);
      const vat = await vatAccountIds(pool, ctx.companyId);
      if (vat.includes(d.settlement_account_id)) throw new VatReturnError("Choose an account other than the VAT accounts, e.g. 'HMRC VAT liability'.", 422);
    }
    await pool.query(
      `INSERT INTO vat_settings (company_id, vrn, settlement_account_id, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (company_id) DO UPDATE SET vrn = EXCLUDED.vrn, settlement_account_id = EXCLUDED.settlement_account_id,
              updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [ctx.companyId, d.vrn ?? null, d.settlement_account_id ?? null, ctx.userId],
    );
    return settingsView(ctx.companyId);
  },

  /* ---------------- HMRC connection ---------------- */

  /** The HMRC sign-in address; `returnTo` is the page to come back to (same site only). */
  async startConnect(ctx: AuthContext, returnTo: string): Promise<{ url: string }> {
    await ensureVatSchema();
    const back = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
    const state = randomBytes(32).toString("base64url");
    await pool.query(`DELETE FROM hmrc_oauth_states WHERE created_at < now() - interval '15 minutes'`);
    await pool.query(`INSERT INTO hmrc_oauth_states (state_hash, company_id, user_id, return_to) VALUES ($1, $2, $3, $4)`, [
      keyedHash(state),
      ctx.companyId,
      ctx.userId,
      back.slice(0, 300),
    ]);
    return { url: authorizeUrl(state) };
  },

  /** HMRC returned with a code: the same signed-in user must finish within 15 minutes. */
  async finishConnect(user: { userId: string; companyId: string }, code: string, state: string): Promise<string> {
    await ensureVatSchema();
    const { rows } = await pool.query(
      `DELETE FROM hmrc_oauth_states WHERE state_hash = $1 RETURNING company_id::text AS company_id, user_id::text AS user_id, return_to,
              (created_at > now() - interval '15 minutes') AS fresh`,
      [keyedHash(state)],
    );
    const s = rows[0];
    if (!s || !s.fresh) throw new VatReturnError("The HMRC sign-in took too long or was already used. Try again.", 400);
    if (s.user_id !== user.userId || s.company_id !== user.companyId) throw new VatReturnError("This HMRC sign-in was started by another user.", 403);
    const t = await exchangeCode(code);
    await pool.query(
      `INSERT INTO vat_settings (company_id, hmrc_access_enc, hmrc_refresh_enc, hmrc_token_expires_at, hmrc_refresh_expires_at, hmrc_scope,
                                 hmrc_connected_at, hmrc_connected_by, updated_by, updated_at)
       VALUES ($1, $2, $3, now() + make_interval(secs => $4), now() + interval '18 months', $5, now(), $6, $6, now())
       ON CONFLICT (company_id) DO UPDATE SET hmrc_access_enc = EXCLUDED.hmrc_access_enc, hmrc_refresh_enc = EXCLUDED.hmrc_refresh_enc,
              hmrc_token_expires_at = EXCLUDED.hmrc_token_expires_at, hmrc_refresh_expires_at = EXCLUDED.hmrc_refresh_expires_at,
              hmrc_scope = EXCLUDED.hmrc_scope, hmrc_connected_at = now(), hmrc_connected_by = EXCLUDED.hmrc_connected_by,
              updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [user.companyId, seal(t.access_token), seal(t.refresh_token), Math.max(60, Number(t.expires_in) || 14400), t.scope ?? HMRC_SCOPE, user.userId],
    );
    return String(s.return_to || "/");
  },

  async disconnect(ctx: AuthContext): Promise<VatSettingsView> {
    await ensureVatSchema();
    await pool.query(
      `UPDATE vat_settings SET hmrc_access_enc = NULL, hmrc_refresh_enc = NULL, hmrc_token_expires_at = NULL, hmrc_refresh_expires_at = NULL,
              hmrc_connected_at = NULL, updated_by = $2, updated_at = now()
        WHERE company_id = $1`,
      [ctx.companyId, ctx.userId],
    );
    return settingsView(ctx.companyId);
  },

  /** Open VAT periods at HMRC. */
  async obligations(ctx: AuthContext, fraud: FraudContext): Promise<HmrcObligation[]> {
    await ensureVatSchema();
    const s = await settingsRow(pool, ctx.companyId);
    if (!s?.vrn) throw new VatReturnError("Enter the VAT registration number first (VAT Return Settings).", 409);
    return getObligations(await accessToken(ctx.companyId), s.vrn, fraud);
  },

  async testHeaders(ctx: AuthContext, fraud: FraudContext): Promise<unknown> {
    return validateFraudHeaders(await accessToken(ctx.companyId), fraud);
  },

  /* ---------------- returns ---------------- */

  /** The boxes and settlement journal a return for these dates would have (open entries only). */
  async preview(ctx: AuthContext, raw: unknown): Promise<VatReturnPreview> {
    await ensureVatSchema();
    const d = z.object({ from: day, to: day, include_open_before: z.boolean().default(false) }).parse(raw);
    const report = await figures(ctx.companyId, d.from, d.to, d.include_open_before);
    const s = await settingsRow(pool, ctx.companyId);
    const settlement = s?.settlement_account_id ? { id: s.settlement_account_id, code: s.account_code, name: s.account_name } : null;
    let journal: JournalLine[] = [];
    try {
      journal = await settlementLines(pool, ctx.companyId, report.entries.map((e) => e.id), settlement);
    } catch {
      journal = [];
    }
    return {
      from: d.from,
      to: d.to,
      include_open_before: d.include_open_before,
      boxes: report.boxes,
      documents: report.entries.length,
      journal: journal.map((l) => ({ account_code: l.code, account_name: l.name, debit: l.debit, credit: l.credit })),
      settlement_account: settlement,
      currency: report.currency,
    };
  },

  async submit(ctx: AuthContext, raw: unknown, fraud: FraudContext | null): Promise<VatReturnRow> {
    await ensureVatSeries(ctx.companyId);
    const d = submitSchema.parse(raw);
    if (d.method === "hmrc") {
      if (!d.declaration) throw new VatReturnError("Accept the declaration to submit the return to HMRC.", 422);
      if (!d.period_key) throw new VatReturnError("Choose the HMRC VAT period.", 422);
      if (!fraud) throw new VatReturnError("Your browser details for HMRC are missing. Reload the page and try again.", 422);
      if (d.period_start && d.period_end && (d.period_start !== d.from || d.period_end !== d.to)) {
        throw new VatReturnError("The return dates must match the HMRC VAT period you chose.", 422);
      }
    }
    if (d.post_journal) {
      const gate = await validateLedgerPostingDate(ctx.companyId, d.posting_date);
      if (!gate.allowed) throw new VatReturnError(gate.reason || `${d.posting_date} is not in an open accounting period.`, 409);
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // One submission at a time per company
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext('vat_return'))`, [ctx.companyId]);

      const s = await settingsRow(client, ctx.companyId);
      if (d.method === "hmrc" && !s?.vrn) throw new VatReturnError("Enter the VAT registration number first (VAT Return Settings).", 409);
      const report = await figures(ctx.companyId, d.from, d.to, d.include_open_before);
      const docs: VatEntry[] = report.entries;
      if (!docs.length) throw new VatReturnError("There are no open VAT entries for these dates: nothing to submit.", 422);
      const boxes = report.boxes;

      const settlement = s?.settlement_account_id ? { id: s.settlement_account_id, code: s.account_code, name: s.account_name } : null;
      const lines = d.post_journal ? await settlementLines(client, ctx.companyId, docs.map((e) => e.id), settlement) : [];

      const tx = await client.query<{ id: string }>(`SELECT nextval('vat_transaction_id_seq')::text AS id`);
      const settlementTx = tx.rows[0].id;
      const ins = await client.query<{ id: string; return_no: string }>(
        `INSERT INTO vat_returns (company_id, return_no, method, status, period_from, period_to, posting_date, include_open_before,
                                  box1, box2, box3, box4, box5, box6, box7, box8, box9, document_count, settlement_tx_id,
                                  reference, notes, hmrc_period_key, hmrc_period_start, hmrc_period_end, submitted_by)
         VALUES ($1, get_next_sequence($1, 'vat_return'), $2, 'submitted', $3, $4, $5, $6,
                 $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::bigint, NULLIF($18, ''), NULLIF($19, ''), $20, $21, $22, $23)
         RETURNING id::text AS id, return_no`,
        [
          ctx.companyId,
          d.method,
          d.from,
          d.to,
          d.posting_date,
          d.include_open_before,
          ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => box(boxes, n)),
          docs.length,
          settlementTx,
          d.reference ?? "",
          d.notes ?? "",
          d.method === "hmrc" ? d.period_key : null,
          d.method === "hmrc" ? (d.period_start ?? null) : null,
          d.method === "hmrc" ? (d.period_end ?? null) : null,
          ctx.userId,
        ],
      );
      const ret = ins.rows[0];
      if (!ret?.return_no) throw new VatReturnError("Could not number the VAT return. Check Setup › Module Codes (VAT Return).", 500);

      // The documents it covers, then close their entries
      for (const e of docs) {
        await client.query(
          `INSERT INTO vat_return_documents (return_id, company_id, journal_id, side, posting_date, document_no, document_type, net_amount, vat_amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [ret.id, ctx.companyId, e.id, e.side, e.posting_date, e.document_no, e.document_type, e.net, e.vat],
        );
      }
      const closed = await client.query(
        `UPDATE gl_ledger_entries SET vat_settlement_transaction_id = $3::bigint
          WHERE company_id = $1 AND source_journal_id = ANY($2::uuid[]) AND vat_settlement_transaction_id IS NULL`,
        [ctx.companyId, docs.map((e) => e.id), settlementTx],
      );
      if (!closed.rowCount) throw new VatReturnError("These VAT entries were closed by another return. Run the report again.", 409);

      // Settlement journal: VAT accounts cleared to the settlement account
      let journalId: string | null = null;
      let journalNo: string | null = null;
      if (lines.length) {
        const posted = await GLPostingService.postJournal(client, {
          company_id: ctx.companyId,
          entry_date: d.posting_date,
          source: "GENERAL",
          journal_type: "VAT_SETTLEMENT",
          reference: ret.return_no,
          source_id: ret.id,
          description: `VAT return ${ret.return_no} (${d.from} to ${d.to})`,
          currency_id: await baseCurrencyId(client, ctx.companyId),
          exchange_rate: 1,
          created_by: ctx.userId,
          lines: lines.map((l) => ({ account_id: l.account_id, debit: l.debit, credit: l.credit, description: `VAT return ${ret.return_no}` })),
        });
        journalId = posted.id;
        journalNo = posted.entry_no;
        // The settlement journal is not VAT to report again
        await client.query(`UPDATE gl_ledger_entries SET vat_settlement_transaction_id = $3::bigint WHERE company_id = $1 AND source_journal_id = $2`, [
          ctx.companyId,
          journalId,
          settlementTx,
        ]);
        await client.query(`UPDATE vat_returns SET journal_id = $3, journal_no = $4 WHERE company_id = $1 AND id = $2`, [ctx.companyId, ret.id, journalId, journalNo]);
      }

      // Online: HMRC last, so a refusal rolls everything back
      if (d.method === "hmrc" && fraud && s?.vrn) {
        const token = await accessToken(ctx.companyId);
        const receipt = await submitReturn(token, s.vrn, hmrcBody(d.period_key as string, boxes), fraud);
        try {
          await client.query(
            `UPDATE vat_returns SET hmrc_processing_date = $3, hmrc_form_bundle_number = $4, hmrc_payment_indicator = $5, hmrc_charge_ref = $6,
                    hmrc_receipt_id = $7, hmrc_correlation_id = $8, hmrc_response = $9
              WHERE company_id = $1 AND id = $2`,
            [
              ctx.companyId,
              ret.id,
              receipt.processingDate,
              receipt.formBundleNumber,
              receipt.paymentIndicator ?? null,
              receipt.chargeRefNumber ?? null,
              receipt.receiptId,
              receipt.correlationId,
              JSON.stringify(receipt),
            ],
          );
          await client.query("COMMIT");
        } catch (err) {
          // HMRC has the return: keep its receipt in the log even if saving failed
          console.error("[VAT RETURN] HMRC accepted the return but saving failed", { companyId: ctx.companyId, return_no: ret.return_no, receipt }, err);
          throw new VatReturnError(
            `HMRC accepted the return (form bundle ${receipt.formBundleNumber}) but it could not be saved here. Contact support with this number.`,
            500,
          );
        }
      } else {
        await client.query("COMMIT");
      }

      const out = await pool.query(`${RETURN_SELECT} WHERE r.company_id = $1 AND r.id = $2`, [ctx.companyId, ret.id]);
      return toRow(out.rows[0]);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },

  async list(ctx: AuthContext, method: VatReturnMethod | null): Promise<VatReturnRow[]> {
    await ensureVatSchema();
    const { rows } = await pool.query(
      `${RETURN_SELECT} WHERE r.company_id = $1 AND ($2::text IS NULL OR r.method = $2) ORDER BY r.submitted_at DESC LIMIT 200`,
      [ctx.companyId, method],
    );
    return rows.map(toRow);
  },

  async documents(ctx: AuthContext, id: string) {
    await ensureVatSchema();
    const { rows } = await pool.query(
      `SELECT d.journal_id::text AS id, d.side, to_char(d.posting_date, 'YYYY-MM-DD') AS posting_date, d.document_no, d.document_type,
              d.net_amount::float8 AS net, d.vat_amount::float8 AS vat
         FROM vat_return_documents d JOIN vat_returns r ON r.id = d.return_id AND r.company_id = d.company_id
        WHERE d.company_id = $1 AND d.return_id = $2
        ORDER BY d.side DESC, d.posting_date, d.document_no`,
      [ctx.companyId, id],
    );
    return rows;
  },

  /**
   * Cancels a return submitted by other means (e.g. recorded by mistake): its entries open again
   * and the settlement journal is reversed. A return HMRC accepted can't be cancelled here;
   * corrections go on a later return or to HMRC.
   */
  async cancel(ctx: AuthContext, id: string): Promise<VatReturnRow> {
    await ensureVatSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext('vat_return'))`, [ctx.companyId]);
      const { rows } = await client.query(
        `SELECT id::text AS id, return_no, method, status, settlement_tx_id::text AS tx, journal_id::text AS journal_id,
                to_char(posting_date, 'YYYY-MM-DD') AS posting_date
           FROM vat_returns WHERE company_id = $1 AND id = $2 FOR UPDATE`,
        [ctx.companyId, id],
      );
      const r = rows[0];
      if (!r) throw new VatReturnError("This VAT return was not found.", 404);
      if (r.status !== "submitted") throw new VatReturnError(`${r.return_no} is already cancelled.`, 409);
      if (r.method === "hmrc") throw new VatReturnError("A return HMRC accepted can't be cancelled. Correct it on your next return or tell HMRC.", 409);
      const later = await client.query(
        `SELECT return_no FROM vat_returns WHERE company_id = $1 AND status = 'submitted' AND submitted_at > (SELECT submitted_at FROM vat_returns WHERE id = $2) LIMIT 1`,
        [ctx.companyId, id],
      );
      if (later.rows.length) throw new VatReturnError(`${later.rows[0].return_no} was submitted later: cancel it first.`, 409);

      let reversalId: string | null = null;
      if (r.journal_id) {
        const jl = await client.query<{ account_id: string; debit: string; credit: string }>(
          `SELECT account_id::text AS account_id, debit, credit FROM gl_ledger_entries WHERE company_id = $1 AND source_journal_id = $2`,
          [ctx.companyId, r.journal_id],
        );
        const today = new Date().toISOString().slice(0, 10);
        const openPeriod = await validateLedgerPostingDate(ctx.companyId, r.posting_date);
        const date = openPeriod.allowed ? r.posting_date : today;
        if (!openPeriod.allowed) {
          const gate = await validateLedgerPostingDate(ctx.companyId, today);
          if (!gate.allowed) throw new VatReturnError(gate.reason || "Today is not in an open accounting period.", 409);
        }
        const posted = await GLPostingService.postJournal(client, {
          company_id: ctx.companyId,
          entry_date: date,
          source: "GENERAL",
          journal_type: "VAT_SETTLEMENT_REVERSAL",
          reference: `${r.return_no}-REV`,
          source_id: r.id,
          description: `Cancelled VAT return ${r.return_no}`,
          currency_id: await baseCurrencyId(client, ctx.companyId),
          exchange_rate: 1,
          created_by: ctx.userId,
          lines: jl.rows.map((l) => ({ account_id: l.account_id, debit: Number(l.credit), credit: Number(l.debit), description: `Cancelled VAT return ${r.return_no}` })),
        });
        reversalId = posted.id;
        await client.query(`UPDATE gl_ledger_entries SET vat_settlement_transaction_id = $3::bigint WHERE company_id = $1 AND source_journal_id = $2`, [
          ctx.companyId,
          reversalId,
          r.tx,
        ]);
      }
      // Open the documents' entries again (the settlement journal and its reversal stay closed)
      await client.query(
        `UPDATE gl_ledger_entries SET vat_settlement_transaction_id = NULL
          WHERE company_id = $1 AND vat_settlement_transaction_id = $2::bigint
            AND source_journal_id IN (SELECT journal_id FROM vat_return_documents WHERE company_id = $1 AND return_id = $3)`,
        [ctx.companyId, r.tx, id],
      );
      await client.query(
        `UPDATE vat_returns SET status = 'cancelled', cancelled_at = now(), cancelled_by = $3, reversal_journal_id = $4 WHERE company_id = $1 AND id = $2`,
        [ctx.companyId, id, ctx.userId, reversalId],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    const out = await pool.query(`${RETURN_SELECT} WHERE r.company_id = $1 AND r.id = $2`, [ctx.companyId, id]);
    return toRow(out.rows[0]);
  },
};
