// lib/services/rebates/rebate-settlement.service.ts
//
// Rebates stage 4: settlement and G/L postings.
//
// Setup (Setup › Finance › Global Finance Setup › Rebates):
//   accrue_at_posting + two G/L accounts per side.
//
//   Side       At invoice posting (when accruing)            At settlement
//   Customer   Dr Rebate expense,    Cr Rebates payable      credit note: Dr Rebates payable, Cr Receivable
//   Supplier   Dr Rebates receivable, Cr Purchase rebate inc. debit note:  Dr Payable, Cr Rebates receivable
//
// Without accruals the settlement document posts straight to the expense / income account.
//
// Settle takes everything earned (not yet settled) up to a date, for one agreement or for all
// of a party's agreements, and creates the document that pays it:
//   customer rebate → a posted credit note to the customer
//   supplier rebate → a posted debit note (claim) against the supplier
// one document per currency, one G/L line per agreement. The earned records are then marked
// Settled with a link to the settlement and the document number.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { SalesReturnPostingService } from "@/lib/services/sales/sales-return-posting.service";
import { DebitNotePostingService } from "@/lib/services/debit-notes/debit-note-posting.service";
import { RebateError } from "./rebate.service";
import { ensureRebateSchema, getRebateSetup } from "./rebate-setup.service";

export type RebateSide = "SALES" | "PURCHASE";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/* ------------------------------------------------------------------ settlement */

export type SettleScope = { rebateId?: string; partyId?: string; side?: RebateSide };

type EarnedRow = {
  id: string;
  rebate_id: string;
  party_id: string;
  rebate_type: RebateSide;
  currency_id: string | null;
  rebate_amount: number;
  accrued: boolean;
  rebate_no: string;
  rebate_name: string;
};

async function earnedRows(db: Pick<PoolClient, "query">, companyId: string, scope: SettleScope, upTo: string, lock: boolean): Promise<EarnedRow[]> {
  const params: unknown[] = [companyId, upTo];
  let where = `rt.company_id = $1 AND rt.posting_date <= $2::date AND COALESCE(rt.status, 'EARNED') <> 'SETTLED'`;
  if (scope.rebateId) {
    params.push(scope.rebateId);
    where += ` AND rt.rebate_id::text = $${params.length}`;
  } else {
    params.push(scope.partyId, scope.side);
    where += ` AND rt.party_id::text = $${params.length - 1} AND rt.rebate_type = $${params.length}`;
  }
  const { rows } = await db.query(
    `SELECT rt.id::text AS id, rt.rebate_id::text AS rebate_id, rt.party_id::text AS party_id, rt.rebate_type,
            rt.currency_id::text AS currency_id, rt.rebate_amount, COALESCE(rt.accrued, false) AS accrued,
            ra.rebate_no, ra.name AS rebate_name
       FROM rebate_transactions rt
       JOIN rebate_agreements ra ON ra.id = rt.rebate_id
      WHERE ${where}
      ORDER BY rt.posting_date, rt.id
      ${lock ? "FOR UPDATE OF rt" : ""}`,
    params,
  );
  return rows.map((r) => ({ ...r, rebate_amount: num(r.rebate_amount), accrued: r.accrued === true })) as EarnedRow[];
}

type Group = {
  currency_id: string | null;
  amount: number;
  lines: number;
  agreements: { rebate_id: string; rebate_no: string; name: string; amount: number; accrued_amount: number; direct_amount: number }[];
};

function groupRows(rows: EarnedRow[]): Group[] {
  const groups = new Map<string, Group>();
  for (const r of rows) {
    const key = r.currency_id ?? "";
    let g = groups.get(key);
    if (!g) {
      g = { currency_id: r.currency_id, amount: 0, lines: 0, agreements: [] };
      groups.set(key, g);
    }
    g.amount += r.rebate_amount;
    g.lines += 1;
    let a = g.agreements.find((x) => x.rebate_id === r.rebate_id);
    if (!a) {
      a = { rebate_id: r.rebate_id, rebate_no: r.rebate_no, name: r.rebate_name, amount: 0, accrued_amount: 0, direct_amount: 0 };
      g.agreements.push(a);
    }
    a.amount += r.rebate_amount;
    if (r.accrued) a.accrued_amount += r.rebate_amount;
    else a.direct_amount += r.rebate_amount;
  }
  return [...groups.values()].map((g) => ({
    ...g,
    amount: r2(g.amount),
    agreements: g.agreements.map((a) => ({ ...a, amount: r2(a.amount), accrued_amount: r2(a.accrued_amount), direct_amount: r2(a.direct_amount) })),
  }));
}

function readSettleBody(body: unknown) {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const upTo = String(b.upTo ?? b.up_to ?? "");
  const postingDate = String(b.postingDate ?? b.posting_date ?? upTo);
  if (!DATE.test(upTo)) throw new RebateError("Choose the date to settle up to.", 422);
  if (!DATE.test(postingDate)) throw new RebateError("Choose the posting date.", 422);
  return { upTo, postingDate };
}

async function resolveScope(db: Pick<PoolClient, "query">, companyId: string, scope: SettleScope) {
  if (scope.rebateId) {
    const a = await db.query(
      `SELECT party_id::text AS party_id, rebate_type FROM rebate_agreements WHERE company_id = $1 AND id::text = $2 AND deleted_at IS NULL`,
      [companyId, scope.rebateId],
    );
    if (!a.rowCount) throw new RebateError("Rebate not found", 404);
    return { partyId: String(a.rows[0].party_id), side: a.rows[0].rebate_type as RebateSide };
  }
  if (!scope.partyId || !scope.side) throw new RebateError("Choose the party and the rebate side.", 422);
  return { partyId: scope.partyId, side: scope.side };
}

async function currencyInfo(db: Pick<PoolClient, "query">, companyId: string, currencyId: string | null) {
  if (!currencyId) return { code: "", rate: 1 };
  const { rows } = await db.query(
    `SELECT c.code, cc.exchange_rate, cc.is_base FROM company_currencies cc JOIN currencies c ON c.id = cc.currency_id
      WHERE cc.company_id = $1 AND c.id::text = $2 LIMIT 1`,
    [companyId, currencyId],
  );
  const r = rows[0];
  return { code: String(r?.code ?? ""), rate: r?.is_base ? 1 : num(r?.exchange_rate) || 1 };
}

/** What Settle would create: amount per currency and per agreement, up to the date. */
export async function previewSettlement(companyId: string, scope: SettleScope, upTo: string) {
  await ensureRebateSchema();
  if (!DATE.test(upTo)) throw new RebateError("Choose the date to settle up to.", 422);
  const resolved = await resolveScope(pool, companyId, scope);
  const rows = await earnedRows(pool, companyId, scope.rebateId ? scope : { ...scope, ...resolved }, upTo, false);
  const groups = groupRows(rows);
  const setup = await getRebateSetup(pool, companyId);
  const out: (Group & { currency_code: string })[] = [];
  for (const g of groups) out.push({ ...g, currency_code: (await currencyInfo(pool, companyId, g.currency_id)).code });
  return {
    side: resolved.side,
    document: resolved.side === "SALES" ? "credit note to the customer" : "debit note (claim) against the supplier",
    accrue_at_posting: setup.accrue_at_posting,
    groups: out,
  };
}

/**
 * Settles the earned rebates up to a date: creates and posts one credit note (customer) or
 * debit note (supplier) per currency and marks the records Settled. All or nothing.
 */
export async function settleRebates(companyId: string, scope: SettleScope, body: unknown, userId: string | null) {
  await ensureRebateSchema();
  const { upTo, postingDate } = readSettleBody(body);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { partyId, side } = await resolveScope(client, companyId, scope);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [companyId, partyId]);

    const rows = await earnedRows(client, companyId, scope.rebateId ? scope : { partyId, side }, upTo, true);
    if (!rows.length) throw new RebateError(`Nothing to settle up to ${upTo}.`, 409);

    const setup = await getRebateSetup(client, companyId);
    const accrualAccount = side === "SALES" ? setup.sales_rebate_payable_account_id : setup.purchase_rebate_receivable_account_id;
    const directAccount = side === "SALES" ? setup.sales_rebate_expense_account_id : setup.purchase_rebate_income_account_id;

    const party = await client.query(
      `SELECT id::text AS id, name, ${side === "SALES" ? "customer_code" : "supplier_code"} AS code,
              (to_jsonb(p)->>'posting_group') AS posting_group, (to_jsonb(p)->>'vat_business_posting_group_id') AS vat_group
         FROM parties p WHERE id::text = $1 AND company_id = $2`,
      [partyId, companyId],
    );
    const p = party.rows[0];
    if (!p) throw new RebateError("Party not found", 404);

    const groups = groupRows(rows);
    const results: { document_no: string; currency_code: string; amount: number; lines: number }[] = [];
    const skipped: string[] = [];

    for (const g of groups) {
      const cur = await currencyInfo(client, companyId, g.currency_id);
      if (g.amount <= 0) {
        skipped.push(`${cur.code || "base currency"}: returns exceed the rebate earned (${g.amount.toFixed(2)})`);
        continue;
      }

      // One G/L line per agreement and account (accrued → payable / receivable, otherwise expense / income).
      const docLines: { account_id: string; amount: number; description: string }[] = [];
      for (const a of g.agreements) {
        for (const [amt, accountId, label] of [
          [a.accrued_amount, accrualAccount, side === "SALES" ? "Rebates payable" : "Rebates receivable"],
          [a.direct_amount, directAccount, side === "SALES" ? "Rebate expense" : "Purchase rebate income"],
        ] as const) {
          const amount = r2(amt);
          if (!amount) continue;
          if (!accountId) {
            throw new RebateError(`Set the "${label}" account in Setup › Finance › Global Finance Setup › Rebates before settling.`, 422);
          }
          docLines.push({ account_id: accountId, amount, description: `Rebate ${a.rebate_no} ${a.name} – earned to ${upTo}` });
        }
      }
      // A net negative line (returns on one agreement exceed what it earned) can't go on the document.
      const total = r2(docLines.reduce((s, l) => s + l.amount, 0));
      if (docLines.some((l) => l.amount < 0)) {
        throw new RebateError("Returns on some agreements exceed what they earned. Settle each agreement on its own.", 409);
      }

      const settlementId = (
        await client.query(
          `INSERT INTO rebate_settlements (company_id, party_id, rebate_type, document_type, currency_id, exchange_rate, amount, lines, up_to_date, posting_date, rebate_ids, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::uuid[], $12) RETURNING id::text AS id`,
          [
            companyId,
            partyId,
            side,
            side === "SALES" ? "SALES_CREDIT_NOTE" : "PURCHASE_DEBIT_NOTE",
            g.currency_id,
            cur.rate,
            total,
            g.lines,
            upTo,
            postingDate,
            g.agreements.map((a) => a.rebate_id),
            UUID.test(userId ?? "") ? userId : null,
          ],
        )
      ).rows[0].id as string;

      const reference = `Rebate settlement to ${upTo}`;
      let documentId: string;
      let documentNo: string;

      if (side === "SALES") {
        const seq = await client.query(`SELECT get_next_sequence($1, $2) AS code`, [companyId, "sales_return"]);
        const head = await client.query(
          `INSERT INTO credit_notes (
             company_id, credit_note_no, customer_id, customer_no, customer_name,
             bill_to_customer_id, bill_to_customer_no, bill_to_customer_name,
             currency_id, exchange_rate, credit_note_date, posting_date, due_date,
             reference, reason, notes, subtotal, vat_amount, total_amount, status,
             customer_posting_group_id, created_at
           ) VALUES ($1, $2, $3, $4, $5, $3, $4, $5, $6, $7, $8, $8, $8, $9, $10, $11, $12, 0, $12, 'draft', $13, NOW())
           RETURNING id::text AS id`,
          [
            companyId,
            seq.rows[0].code,
            partyId,
            p.code,
            p.name,
            g.currency_id,
            cur.rate,
            postingDate,
            reference,
            "Rebate settlement",
            `Rebate settlement ${settlementId}`,
            total,
            p.posting_group && UUID.test(p.posting_group) ? p.posting_group : null,
          ],
        );
        documentId = head.rows[0].id;
        let lineNo = 10000;
        for (const l of docLines) {
          await client.query(
            `INSERT INTO credit_note_lines (
               company_id, credit_note_id, line_no, line_type, gl_account_id, description,
               quantity, returned_quantity, unit_price, discount_value, discount_amount,
               vat_percent, vat_amount, net_amount, gross_amount, line_amount, is_deleted, created_at
             ) VALUES ($1, $2, $3, 'GL_ACCOUNT', $4, $5, 1, 1, $6, 0, 0, 0, 0, $6, $6, $6, false, NOW())`,
            [companyId, documentId, lineNo, l.account_id, l.description.slice(0, 250), l.amount],
          );
          lineNo += 10000;
        }
        const posted = await SalesReturnPostingService.postSalesReturnTransactional(client, {
          companyId,
          salesReturnId: documentId,
          userId: userId ?? undefined,
          skipReturnMatchCheck: true,
          creditNoteData: { posting_date: postingDate, credit_note_date: postingDate, due_date: postingDate, currency_id: g.currency_id ?? undefined, exchange_rate: cur.rate },
          financials: { amount: total, vat: 0, amountInclVat: total },
        });
        documentNo = posted.posted_credit_note_no;
      } else {
        const seq = await client.query(`SELECT get_next_sequence($1, $2) AS code`, [companyId, "purchase_return"]);
        const head = await client.query(
          `INSERT INTO debit_notes (
             company_id, debit_note_no, supplier_id, supplier_no, supplier_name,
             pay_to_supplier_id, pay_to_supplier_no, pay_to_supplier_name,
             currency_id, exchange_rate, document_date, invoice_date, due_date,
             reference, reason, notes, subtotal, tax_amount, total_amount, status,
             supplier_posting_group_id, created_at
           ) VALUES ($1, $2, $3, $4, $5, $3, $4, $5, $6, $7, $8, $8, $8, $9, $10, $11, $12, 0, $12, 'draft', $13, NOW())
           RETURNING id::text AS id`,
          [
            companyId,
            seq.rows[0].code,
            partyId,
            p.code,
            p.name,
            g.currency_id,
            cur.rate,
            postingDate,
            reference,
            "Rebate claim",
            `Rebate settlement ${settlementId}`,
            total,
            p.posting_group && UUID.test(p.posting_group) ? p.posting_group : null,
          ],
        );
        documentId = head.rows[0].id;
        let lineNo = 10000;
        for (const l of docLines) {
          await client.query(
            `INSERT INTO debit_note_lines (
               company_id, debit_note_id, line_no, line_type, gl_account_id, description,
               quantity, unit_cost, discount_type, discount_value, discount_amount,
               vat_percent, vat_amount, net_amount, gross_amount, is_deleted, created_at
             ) VALUES ($1, $2, $3, 'GL_ACCOUNT', $4, $5, 1, $6, 'PERCENT', 0, 0, 0, 0, $6, $6, false, NOW())`,
            [companyId, documentId, lineNo, l.account_id, l.description.slice(0, 250), l.amount],
          );
          lineNo += 10000;
        }
        const posted = await DebitNotePostingService.postDebitNoteTransactional(client, {
          companyId,
          debitNoteId: documentId,
          userId: userId ?? undefined,
          postingData: { posting_date: postingDate, currency_id: g.currency_id ?? undefined, exchange_rate: cur.rate, notes: reference },
          financials: { amount: total, vat: 0, amountInclVat: total },
        });
        documentNo = posted.posted_debit_note_no;
      }

      await client.query(`UPDATE rebate_settlements SET document_id = $2, document_no = $3 WHERE id = $1`, [settlementId, documentId, documentNo]);
      const ids = rows.filter((r) => (r.currency_id ?? "") === (g.currency_id ?? "")).map((r) => r.id);
      await client.query(
        `UPDATE rebate_transactions SET status = 'SETTLED', settlement_id = $2, settled_at = now(), settled_document_no = $3
          WHERE company_id = $1 AND id::text = ANY($4::text[])`,
        [companyId, settlementId, documentNo, ids],
      );
      results.push({ document_no: documentNo, currency_code: cur.code, amount: total, lines: g.lines });
    }

    if (!results.length) throw new RebateError(`Nothing to settle: ${skipped.join("; ")}.`, 409);
    await client.query("COMMIT");
    return { side, documents: results, skipped };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Settlements of a party (newest first), for the rebate tab. */
export async function listSettlements(companyId: string, partyId: string, side: RebateSide) {
  await ensureRebateSchema();
  const { rows } = await pool.query(
    `SELECT s.id::text AS id, s.document_type, s.document_no, s.amount, s.lines, c.code AS currency_code,
            to_char(s.up_to_date, 'YYYY-MM-DD') AS up_to_date, to_char(s.posting_date, 'YYYY-MM-DD') AS posting_date, s.created_at
       FROM rebate_settlements s
       LEFT JOIN currencies c ON c.id = s.currency_id
      WHERE s.company_id = $1 AND s.party_id::text = $2 AND s.rebate_type = $3 AND s.document_no IS NOT NULL
      ORDER BY s.created_at DESC
      LIMIT 100`,
    [companyId, partyId, side],
  );
  return rows.map((r) => ({ ...r, amount: num(r.amount) }));
}
