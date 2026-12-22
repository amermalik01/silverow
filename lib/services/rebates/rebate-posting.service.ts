// lib/services/rebates/rebate-posting.service.ts
//
// Rebates earned at posting time (stage 2).
//
// When a sales invoice, sales credit note, purchase invoice or purchase debit note is
// posted, each item line is checked against the party's rebate agreements and a
// "rebate earned" record is saved in rebate_transactions:
//   document, line, item, quantity, line value, rate used and rebate amount,
//   in the document currency and in the base currency.
//
//  - At most one rebate per line; the most specific wins (Items > Category > Universal),
//    then the lowest priority number.
//  - Credit notes (customer returns) and debit notes (supplier returns) record negative
//    amounts, so returns reduce the rebate.
//  - The invoice price itself is not changed: the rebate is paid back later (settlement).
//  - One record per document line (unique key), so Recalculate is safe to run again.
//
// Posting services call recordForPostedDocument() inside their transaction, just before
// COMMIT. It runs in a savepoint: if anything goes wrong the invoice still posts and the
// problem is logged; Recalculate on the agreement picks the line up later.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { calculateRebates } from "./rebate-calculation.service";
import { findEligibleRebates, type RebateContext } from "./rebate-eligibility.service";
import { RebateError } from "./rebate.service";
import { ensureRebateSchema, getRebateSetup } from "./rebate-setup.service";
import { GLPostingService } from "@/lib/services/gl/gl-posting.service";

export type RebateDocumentType = "SALES_INVOICE" | "SALES_CREDIT_NOTE" | "PURCHASE_INVOICE" | "PURCHASE_DEBIT_NOTE";

type DocDef = {
  side: "SALES" | "PURCHASE";
  header: string;
  lines: string;
  fk: string;
  party: string;
  /** Posted document number first, then the draft number. */
  docNo: string[];
  /** +1 earns, −1 reverses (returns). */
  sign: 1 | -1;
};

export const REBATE_DOCUMENTS: Record<RebateDocumentType, DocDef> = {
  SALES_INVOICE: {
    side: "SALES",
    header: "sales_orders",
    lines: "sales_order_lines",
    fk: "sales_order_id",
    party: "customer_id",
    docNo: ["sales_invoice_no", "order_no"],
    sign: 1,
  },
  SALES_CREDIT_NOTE: {
    side: "SALES",
    header: "credit_notes",
    lines: "credit_note_lines",
    fk: "credit_note_id",
    party: "customer_id",
    docNo: ["posted_credit_note_no", "credit_note_no"],
    sign: -1,
  },
  PURCHASE_INVOICE: {
    side: "PURCHASE",
    header: "purchase_orders",
    lines: "purchase_order_lines",
    fk: "purchase_order_id",
    party: "supplier_id",
    docNo: ["purchase_invoice_no", "order_no"],
    sign: 1,
  },
  PURCHASE_DEBIT_NOTE: {
    side: "PURCHASE",
    header: "debit_notes",
    lines: "debit_note_lines",
    fk: "debit_note_id",
    party: "supplier_id",
    docNo: ["debit_note_invoice_no", "debit_note_no"],
    sign: -1,
  },
};

export const REBATE_DOCUMENT_LABELS: Record<RebateDocumentType, string> = {
  SALES_INVOICE: "Sales Invoice",
  SALES_CREDIT_NOTE: "Credit Note",
  PURCHASE_INVOICE: "Purchase Invoice",
  PURCHASE_DEBIT_NOTE: "Debit Note",
};

type Json = Record<string, unknown>;

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/* ------------------------------------------------------------------ schema */

/** Kept for callers of stage 2/3: the tables are now ensured in rebate-setup.service. */
export const ensureRebateEarnedSchema = ensureRebateSchema;

/* ------------------------------------------------------------------ recording */

export type RecordResult = { lines: number; amount: number; byRebate: Record<string, number> };

/** The posted document's lines that can earn a rebate. */
async function loadDocument(client: PoolClient, companyId: string, type: RebateDocumentType, documentId: string) {
  const def = REBATE_DOCUMENTS[type];
  const head = await client.query<{ j: Json }>(`SELECT to_jsonb(h) AS j FROM ${def.header} h WHERE h.id::text = $1 AND h.company_id = $2`, [
    documentId,
    companyId,
  ]);
  const h = head.rows[0]?.j;
  if (!h) return null;

  const lines = await client.query<{ j: Json }>(`SELECT to_jsonb(l) AS j FROM ${def.lines} l WHERE l.${def.fk}::text = $1 AND l.company_id = $2`, [
    documentId,
    companyId,
  ]);
  const itemLines = lines.rows
    .map((r) => r.j)
    .filter((l) => {
      if (l.is_deleted === true) return false;
      const type = str(l.line_type).toUpperCase();
      return Boolean(l.item_id) && (type === "" || type === "ITEM");
    });
  return { def, h, lines: itemLines };
}

/**
 * Records the rebate earned by each item line of a posted document.
 * Must run inside the caller's transaction. Lines already recorded are skipped.
 */
export async function recordDocumentRebates(
  client: PoolClient,
  companyId: string,
  type: RebateDocumentType,
  documentId: string,
  opts: { postingDate?: string } = {},
): Promise<RecordResult> {
  const result: RecordResult = { lines: 0, amount: 0, byRebate: {} };
  const doc = await loadDocument(client, companyId, type, documentId);
  if (!doc || !doc.lines.length) return result;
  const { def, h, lines } = doc;

  const partyId = str(h[def.party]);
  if (!partyId) return result;

  const postingDate =
    opts.postingDate || str(h.posting_date).slice(0, 10) || str(h.posted_at).slice(0, 10) || str(h.invoice_date).slice(0, 10) || str(h.order_date).slice(0, 10);
  if (!postingDate) return result;

  // Agreements are in a currency; an empty document currency is the base currency.
  let currencyId = str(h.currency_id);
  if (!currencyId) {
    const base = await client.query<{ id: string }>(
      `SELECT currency_id::text AS id FROM company_currencies WHERE company_id = $1 AND is_base = true LIMIT 1`,
      [companyId],
    );
    currencyId = base.rows[0]?.id ?? "";
  }
  if (!currencyId) return result;
  const rate = num(h.exchange_rate) || 1;
  const documentNo = def.docNo.map((k) => str(h[k])).find(Boolean) ?? "";

  // Item categories and standard prices (used by "standard price" rebates).
  const itemIds = [...new Set(lines.map((l) => str(l.item_id)))];
  const items = await client.query<{ j: Json }>(`SELECT to_jsonb(i) AS j FROM items i WHERE i.id::text = ANY($1::text[]) AND i.company_id = $2`, [
    itemIds,
    companyId,
  ]);
  const itemInfo = new Map(items.rows.map((r) => [str(r.j.id), r.j]));

  // Lines already recorded (any agreement).
  const done = await client.query<{ line_id: string }>(
    `SELECT source_document_line_id::text AS line_id FROM rebate_transactions
      WHERE company_id = $1 AND source_document_type = $2 AND source_document_id::text = $3`,
    [companyId, type, documentId],
  );
  const recorded = new Set(done.rows.map((r) => r.line_id));
  const inserted: { id: string; amount: number }[] = [];

  for (const line of lines) {
    const lineId = str(line.id);
    if (!lineId || recorded.has(lineId)) continue;

    const quantity = num(line.quantity) - num(line.cancelled_quantity);
    if (quantity <= 0) continue;
    const net = line.net_amount !== null && line.net_amount !== undefined
      ? num(line.net_amount)
      : quantity * num(line.unit_price ?? line.unit_cost) - num(line.discount_amount);
    if (net < 0) continue;

    const item = itemInfo.get(str(line.item_id)) ?? {};
    const categoryIds = [item.category_id, item.sub_category_id, item.item_category_id].map(str).filter(Boolean);
    const standardUnit =
      def.side === "SALES"
        ? num(item.standard_sales_price ?? item.unit_price ?? item.sales_price)
        : num(item.standard_cost ?? item.unit_cost ?? item.last_direct_cost);

    const ctx: RebateContext = {
      companyId,
      partyId,
      rebateType: def.side,
      postingDate,
      itemId: str(line.item_id),
      uomId: str(line.uom_id) || null,
      categoryIds,
      quantity,
      netUnitPrice: net / quantity,
      standardUnitPrice: standardUnit || net / quantity,
      currencyId,
    };

    const rules = await findEligibleRebates(client, ctx);
    if (!rules.length) continue;
    const [quote] = calculateRebates(ctx, rules);
    if (!quote) continue;

    const sign = def.sign;
    const baseAmount = round6(num(quote.base_amount) * sign);
    const rebateAmount = round6(num(quote.rebate_amount) * sign);

    const ins = await client.query(
      `INSERT INTO rebate_transactions (
         company_id, rebate_id, party_id, rebate_type, source_document_type, source_document_id, source_document_line_id,
         document_no, posting_date, item_id, uom_id, quantity, base_amount, rebate_rate, rebate_amount,
         base_amount_lcy, rebate_amount_lcy, currency_id, exchange_rate, settlement_method, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 'EARNED')
       ON CONFLICT DO NOTHING
       RETURNING id::text AS id`,
      [
        companyId,
        quote.rebate_id,
        partyId,
        def.side,
        type,
        documentId,
        lineId,
        documentNo || null,
        postingDate,
        ctx.itemId,
        ctx.uomId,
        quantity * sign,
        baseAmount,
        quote.rebate_rate,
        rebateAmount,
        round6(baseAmount * rate),
        round6(rebateAmount * rate),
        currencyId,
        rate,
        quote.settlement_method,
      ],
    );
    if (ins.rowCount) {
      inserted.push({ id: String(ins.rows[0].id), amount: rebateAmount });
      result.lines += 1;
      result.amount = round6(result.amount + rebateAmount);
      result.byRebate[quote.rebate_id] = round6((result.byRebate[quote.rebate_id] ?? 0) + rebateAmount);
    }
  }
  if (inserted.length) await postAccrual(client, companyId, def.side, inserted, { documentId, documentNo, postingDate, currencyId, rate });
  return result;
}

/**
 * Optional accrual (Setup › Finance › Global Finance Setup › Rebates → "Post rebates at invoice posting"):
 *   customer: Dr Rebate expense, Cr Rebates payable     (reversed for credit notes)
 *   supplier: Dr Rebates receivable, Cr Purchase rebate income (reversed for debit notes)
 * Settling later clears the payable / receivable. Without the accounts nothing is accrued.
 */
async function postAccrual(
  client: PoolClient,
  companyId: string,
  side: "SALES" | "PURCHASE",
  records: { id: string; amount: number }[],
  doc: { documentId: string; documentNo: string; postingDate: string; currencyId: string; rate: number },
) {
  const setup = await getRebateSetup(client, companyId);
  if (!setup.accrue_at_posting) return;
  const debitAccount = side === "SALES" ? setup.sales_rebate_expense_account_id : setup.purchase_rebate_receivable_account_id;
  const creditAccount = side === "SALES" ? setup.sales_rebate_payable_account_id : setup.purchase_rebate_income_account_id;
  if (!debitAccount || !creditAccount) {
    console.warn("[rebates] accrual is on but the rebate accounts are not set; rebates were recorded without an accrual.");
    return;
  }
  const total = Math.round(records.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  if (!total) return;
  const amount = Math.abs(total);
  const [dr, cr] = total > 0 ? [debitAccount, creditAccount] : [creditAccount, debitAccount];

  const journal = await GLPostingService.postJournal(client, {
    company_id: companyId,
    entry_date: doc.postingDate,
    source: "GENERAL",
    journal_type: "REBATE_ACCRUAL",
    reference: doc.documentNo || null,
    source_id: doc.documentId,
    description: `${side === "SALES" ? "Customer" : "Supplier"} rebate accrual${doc.documentNo ? ` – ${doc.documentNo}` : ""}`,
    currency_id: doc.currencyId,
    exchange_rate: doc.rate,
    lines: [
      { account_id: dr, debit: amount, credit: 0, description: `Rebate accrual ${doc.documentNo}` },
      { account_id: cr, debit: 0, credit: amount, description: `Rebate accrual ${doc.documentNo}` },
    ],
  });
  await client.query(`UPDATE rebate_transactions SET accrued = true, accrual_journal_id = $2 WHERE company_id = $1 AND id::text = ANY($3::text[])`, [
    companyId,
    journal.id,
    records.map((r) => r.id),
  ]);
}

/**
 * For the posting services: records the document's rebates inside the posting
 * transaction, in a savepoint so a rebate problem never stops the posting.
 */
export async function recordForPostedDocument(
  client: PoolClient,
  companyId: string,
  type: RebateDocumentType,
  documentId: string,
  opts: { postingDate?: string } = {},
): Promise<RecordResult | null> {
  try {
    await ensureRebateEarnedSchema();
  } catch (error) {
    console.error("[rebates] rebate tables are not ready; rebates were not recorded for", type, documentId, error);
    return null;
  }
  await client.query("SAVEPOINT rebate_earned");
  try {
    const result = await recordDocumentRebates(client, companyId, type, documentId, opts);
    await client.query("RELEASE SAVEPOINT rebate_earned");
    return result;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT rebate_earned").catch(() => undefined);
    console.error(`[rebates] could not record rebates for ${type} ${documentId}; use Recalculate on the agreement:`, error);
    return null;
  }
}

/* ------------------------------------------------------------------ recalculate */

/**
 * Picks up posted documents in the agreement's period that have no rebate record yet
 * (e.g. posted before the agreement was activated). Safe to run more than once.
 */
export async function recalculateAgreement(companyId: string, rebateId: string) {
  await ensureRebateEarnedSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const agreement = await client.query<{ party_id: string; rebate_type: "SALES" | "PURCHASE"; status: string; start: string; end: string }>(
      `SELECT party_id::text AS party_id, rebate_type, status, to_char(start_date, 'YYYY-MM-DD') AS start, to_char(end_date, 'YYYY-MM-DD') AS "end"
         FROM rebate_agreements WHERE company_id = $1 AND id::text = $2 AND deleted_at IS NULL FOR UPDATE`,
      [companyId, rebateId],
    );
    const a = agreement.rows[0];
    if (!a) throw new RebateError("Rebate not found", 404);
    if (a.status !== "ACTIVE" && a.status !== "EXPIRED") {
      throw new RebateError("Only active or expired agreements can be recalculated", 409);
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [companyId, a.party_id]);

    const types = (Object.keys(REBATE_DOCUMENTS) as RebateDocumentType[]).filter((t) => REBATE_DOCUMENTS[t].side === a.rebate_type);
    let documents = 0;
    let lines = 0;
    let amount = 0;
    for (const type of types) {
      const def = REBATE_DOCUMENTS[type];
      const docs = await client.query<{ id: string; posting_date: string }>(
        `SELECT h.id::text AS id,
                COALESCE((to_jsonb(h)->>'posting_date')::date, (to_jsonb(h)->>'posted_at')::date)::text AS posting_date
           FROM ${def.header} h
          WHERE h.company_id = $1
            AND h.${def.party}::text = $2
            AND COALESCE((to_jsonb(h)->>'is_posted')::boolean, false) = true
            AND COALESCE((to_jsonb(h)->>'posting_date')::date, (to_jsonb(h)->>'posted_at')::date) BETWEEN $3::date AND LEAST($4::date, CURRENT_DATE)`,
        [companyId, a.party_id, a.start, a.end],
      );
      for (const d of docs.rows) {
        documents += 1;
        const r = await recordDocumentRebates(client, companyId, type, d.id, { postingDate: d.posting_date.slice(0, 10) });
        lines += r.lines;
        amount = round6(amount + (r.byRebate[rebateId] ?? 0));
      }
    }
    const thisAgreement = await client.query<{ n: string; total: string | null }>(
      `SELECT COUNT(*)::text AS n, SUM(rebate_amount)::text AS total FROM rebate_transactions WHERE company_id = $1 AND rebate_id::text = $2`,
      [companyId, rebateId],
    );
    await client.query("COMMIT");
    return {
      documents,
      lines_added: lines,
      amount_added: amount,
      agreement_lines: Number(thisAgreement.rows[0]?.n ?? 0),
      agreement_total: num(thisAgreement.rows[0]?.total),
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
