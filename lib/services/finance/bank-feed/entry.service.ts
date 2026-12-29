// lib/services/finance/bank-feed/entry.service.ts
//
// Receipts, payments and journals proposed from a bank line. Nothing is posted when one is
// proposed: it waits for approval by someone with Bank Feed › Post (not the person who
// proposed it, unless a company admin). On approval the journal is created and posted through
// the journal service (so customer / supplier ledgers are written too) and its bank-account
// G/L entry is matched to the bank line.
//
//   receipt   Customer Journal: customer credited, bank debited     (money in)
//   payment   Supplier Journal: supplier debited, bank credited     (money out)
//   journal   General Journal:  the G/L account against the bank   (either way: charges, interest…)

import { pool } from "@/lib/db";
import { JournalService } from "@/lib/services/journal.service";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import type { EntryInput } from "@/lib/validations/finance/bank-feed.schema";
import type { JournalLineInput, JournalPayload2 } from "@/types/journal";
import type { FeedEntry } from "@/types/finance/bank-feed";

import { BankFeedError, type BankFeedUser, GL_ENTRY_SELECT, mapGlEntry, num, round2 } from "./bank-feed-common";

const ENTRY_SELECT = `
  SELECT e.*, to_char(e.posting_date, 'YYYY-MM-DD') AS posting_day,
         CASE WHEN c.id IS NULL THEN NULL ELSE c.code || ' - ' || c.name END AS gl_account_label,
         COALESCE(p.name, e.party_name) AS party_display,
         uc.name AS created_by_name, ud.name AS decided_by_name,
         j.entry_no::text AS journal_no,
         a.name AS account_name, a.currency, to_char(l.txn_date, 'YYYY-MM-DD') AS txn_day, l.amount AS line_amount, l.description AS line_description
    FROM bank_feed_entries e
    JOIN bank_statement_lines l ON l.id = e.line_id AND l.company_id = e.company_id
    JOIN bank_feed_account_details a ON a.id = l.account_id AND a.company_id = l.company_id
    LEFT JOIN chart_of_accounts c ON c.id = e.gl_account_id AND c.company_id = e.company_id
    LEFT JOIN parties p ON p.id = e.party_id AND p.company_id = e.company_id
    LEFT JOIN journal_entries j ON j.id::text = e.journal_id AND j.company_id = e.company_id
    LEFT JOIN users uc ON uc.id = e.created_by
    LEFT JOIN users ud ON ud.id = e.decided_by`;

const toEntry = (r: Record<string, unknown>): FeedEntry => ({
  id: String(r.id),
  line_id: String(r.line_id),
  kind: r.kind as FeedEntry["kind"],
  party_type: (r.party_type as FeedEntry["party_type"]) ?? null,
  party_id: (r.party_id as string) ?? null,
  party_name: (r.party_display as string) ?? null,
  gl_account_id: (r.gl_account_id as string) ?? null,
  gl_account_label: (r.gl_account_label as string) ?? null,
  amount: num(r.amount),
  posting_date: String(r.posting_day ?? ""),
  description: String(r.description ?? ""),
  reference: (r.reference as string) ?? null,
  status: r.status as FeedEntry["status"],
  journal_id: (r.journal_id as string) ?? null,
  journal_no: (r.journal_no as string) ?? null,
  reject_reason: (r.reject_reason as string) ?? null,
  created_at: r.created_at ? new Date(r.created_at as string).toISOString() : "",
  created_by: (r.created_by as string) ?? null,
  created_by_name: (r.created_by_name as string) ?? null,
  decided_at: r.decided_at ? new Date(r.decided_at as string).toISOString() : null,
  decided_by_name: (r.decided_by_name as string) ?? null,
  account_name: String(r.account_name ?? ""),
  currency: String(r.currency ?? "GBP"),
  txn_date: String(r.txn_day ?? ""),
  line_amount: num(r.line_amount),
  line_description: String(r.line_description ?? ""),
});

const KIND_LABEL = { receipt: "receipt", payment: "payment", journal: "journal" } as const;

/** Company base currency code (company_currencies.is_base), when set up. */
async function baseCurrency(companyId: string): Promise<string | null> {
  try {
    const { rows } = await pool.query<{ code: string }>(
      `SELECT cur.code FROM company_currencies cc JOIN currencies cur ON cur.id = cc.currency_id
        WHERE cc.company_id = $1 AND cc.is_base = true LIMIT 1`,
      [companyId],
    );
    return rows[0]?.code?.toUpperCase() ?? null;
  } catch {
    return null;
  }
}

export class BankFeedEntryService {
  static async forLine(user: BankFeedUser, lineId: string): Promise<FeedEntry[]> {
    const { rows } = await pool.query(`${ENTRY_SELECT} WHERE e.company_id = $1 AND e.line_id = $2 ORDER BY e.created_at DESC`, [
      user.companyId,
      lineId,
    ]);
    return rows.map(toEntry);
  }

  static async list(user: BankFeedUser, status: "pending" | "approved" | "rejected" | "all", accountId?: string): Promise<FeedEntry[]> {
    const params: unknown[] = [user.companyId];
    const where = ["e.company_id = $1"];
    if (status !== "all") {
      params.push(status);
      where.push(`e.status = $${params.length}`);
    }
    if (accountId) {
      params.push(accountId);
      where.push(`l.account_id::text = $${params.length}`);
    }
    const { rows } = await pool.query(
      `${ENTRY_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${status === "pending" ? "e.created_at" : "COALESCE(e.decided_at, e.created_at) DESC"} LIMIT 300`,
      params,
    );
    return rows.map(toEntry);
  }

  static async get(user: BankFeedUser, id: string): Promise<FeedEntry> {
    const { rows } = await pool.query(`${ENTRY_SELECT} WHERE e.company_id = $1 AND e.id::text = $2`, [user.companyId, id]);
    if (!rows.length) throw new BankFeedError("Proposed entry not found.", 404);
    return toEntry(rows[0]);
  }

  /** A receipt, payment or journal for the bank line, waiting for approval. Nothing is posted yet. */
  static async propose(user: BankFeedUser, lineId: string, input: EntryInput): Promise<string> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `SELECT l.id, l.amount, l.status, a.gl_account_id, a.currency, a.name AS account_name
           FROM bank_statement_lines l JOIN bank_feed_account_details a ON a.id = l.account_id AND a.company_id = l.company_id
          WHERE l.company_id = $1 AND l.id::text = $2 FOR UPDATE OF l`,
        [user.companyId, lineId],
      );
      const line = rows[0];
      if (!line) throw new BankFeedError("Bank line not found.", 404);
      if (line.status !== "unmatched") throw new BankFeedError(`The line is ${line.status}: an entry can only be made for an unmatched line.`, 409);
      if (!line.gl_account_id) throw new BankFeedError("The bank account has no G/L account: set it in Setup › Company › Bank Accounts.", 409);
      const amount = num(line.amount);
      if (input.kind === "receipt" && amount < 0) throw new BankFeedError("Money went out on this line: make a payment or a journal, not a receipt.");
      if (input.kind === "payment" && amount > 0) throw new BankFeedError("Money came in on this line: make a receipt or a journal, not a payment.");

      const base = await baseCurrency(user.companyId);
      if (base && String(line.currency).toUpperCase() !== base) {
        throw new BankFeedError(
          `The account is in ${line.currency} and the company's currency is ${base}: post this entry from the journals, then match it here.`,
        );
      }

      let partyType: "customer" | "supplier" | null = null;
      let partyName: string | null = null;
      if (input.kind !== "journal") {
        partyType = input.kind === "receipt" ? "customer" : "supplier";
        const party = await client.query(`SELECT name FROM parties WHERE id = $1 AND company_id = $2`, [input.party_id, user.companyId]);
        if (!party.rows.length) throw new BankFeedError(`Choose a ${partyType} of this company.`);
        partyName = party.rows[0].name ?? input.party_name;
      } else {
        const acc = await client.query(`SELECT id FROM chart_of_accounts WHERE id = $1 AND company_id = $2`, [input.gl_account_id, user.companyId]);
        if (!acc.rows.length) throw new BankFeedError("Choose a G/L account of this company.");
        if (input.gl_account_id === line.gl_account_id) throw new BankFeedError("Choose another G/L account than the bank account's own.");
      }

      const gate = await validateLedgerPostingDate(user.companyId, input.posting_date);
      if (!gate.allowed) throw new BankFeedError(gate.reason ?? "The posting date is not open for posting.");

      const ins = await client.query<{ id: string }>(
        `INSERT INTO bank_feed_entries (company_id, line_id, kind, party_type, party_id, party_name, gl_account_id, amount, posting_date,
                                        description, reference, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          user.companyId,
          line.id,
          input.kind,
          partyType,
          input.kind === "journal" ? null : input.party_id,
          partyName,
          input.kind === "journal" ? input.gl_account_id : null,
          Math.abs(amount),
          input.posting_date,
          input.description,
          input.reference,
          user.userId,
        ],
      );
      await client.query(`UPDATE bank_statement_lines SET status = 'proposed' WHERE id = $1 AND company_id = $2`, [line.id, user.companyId]);
      await client.query("COMMIT");
      return ins.rows[0].id;
    } catch (err) {
      await client.query("ROLLBACK");
      if ((err as { code?: string }).code === "23505") throw new BankFeedError("An entry for this line is already waiting for approval.", 409);
      throw err;
    } finally {
      client.release();
    }
  }

  /** Creates and posts the journal, then matches its bank G/L entry to the line. */
  static async approve(user: BankFeedUser, id: string): Promise<void> {
    const lock = await pool.connect();
    try {
      const got = await lock.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext('bank_feed_entry:' || $1)) AS ok`, [id]);
      if (!got.rows[0]?.ok) throw new BankFeedError("Someone else is approving this entry right now.", 409);
      try {
        await BankFeedEntryService.approveLocked(user, id);
      } finally {
        await lock.query(`SELECT pg_advisory_unlock(hashtext('bank_feed_entry:' || $1))`, [id]);
      }
    } finally {
      lock.release();
    }
  }

  private static async approveLocked(user: BankFeedUser, id: string): Promise<void> {
    const { rows } = await pool.query(
      `SELECT e.*, to_char(e.posting_date, 'YYYY-MM-DD') AS posting_day, l.amount AS line_amount, l.status AS line_status,
              l.reference AS line_reference, a.gl_account_id AS bank_gl_account_id
         FROM bank_feed_entries e
         JOIN bank_statement_lines l ON l.id = e.line_id AND l.company_id = e.company_id
         JOIN bank_feed_account_details a ON a.id = l.account_id AND a.company_id = l.company_id
        WHERE e.company_id = $1 AND e.id::text = $2`,
      [user.companyId, id],
    );
    const e = rows[0];
    if (!e) throw new BankFeedError("Proposed entry not found.", 404);
    if (e.status !== "pending") throw new BankFeedError(`This entry is already ${e.status}.`, 409);
    if (e.created_by === user.userId && !user.isAdmin) {
      throw new BankFeedError("Someone else must approve an entry you proposed.", 403);
    }

    const amount = round2(num(e.amount));
    const bankGl = String(e.bank_gl_account_id);
    const moneyIn = num(e.line_amount) > 0;

    let journalId: string | null = e.journal_id ? String(e.journal_id) : null;
    let posted = false;
    if (journalId) {
      const j = await pool.query(`SELECT is_posted FROM journal_entries WHERE id::text = $1 AND company_id = $2`, [journalId, user.companyId]);
      if (!j.rows.length) journalId = null;
      else posted = Boolean(j.rows[0].is_posted);
    }

    if (!journalId) {
      const common = {
        posting_date: e.posting_day as string,
        description: e.description as string,
        document_no: (e.reference as string) || (e.line_reference as string) || undefined,
      };
      let payload: JournalPayload2;
      if (e.kind === "receipt") {
        payload = {
          entry_date: e.posting_day,
          source: "CUSTOMER_JOURNAL",
          reference: e.reference || undefined,
          description: e.description,
          lines: [
            {
              ...common,
              transaction_type: "customer",
              party_type: "customer",
              party_id: e.party_id,
              account_id: bankGl,
              document_type: "PAYMENT",
              credit: amount,
              debit: 0,
              balancing_account_id: bankGl,
            },
          ],
        };
      } else if (e.kind === "payment") {
        payload = {
          entry_date: e.posting_day,
          source: "SUPPLIER_JOURNAL",
          reference: e.reference || undefined,
          description: e.description,
          lines: [
            {
              ...common,
              transaction_type: "supplier",
              party_type: "supplier",
              party_id: e.party_id,
              account_id: bankGl,
              document_type: "PAYMENT",
              debit: amount,
              credit: 0,
              balancing_account_id: bankGl,
            },
          ],
        };
      } else {
        const bankLine: JournalLineInput = { ...common, transaction_type: "gl_no", account_id: bankGl, debit: moneyIn ? amount : 0, credit: moneyIn ? 0 : amount };
        const otherLine: JournalLineInput = {
          ...common,
          transaction_type: "gl_no",
          account_id: e.gl_account_id,
          debit: moneyIn ? 0 : amount,
          credit: moneyIn ? amount : 0,
        };
        payload = {
          entry_date: e.posting_day,
          source: "GENERAL",
          reference: e.reference || undefined,
          description: e.description,
          lines: [bankLine, otherLine],
        };
      }
      const journal = await JournalService.create(user.companyId, payload);
      journalId = String(journal.id);
      // Kept at once: a retry posts this draft instead of making another
      await pool.query(`UPDATE bank_feed_entries SET journal_id = $3 WHERE id = $1 AND company_id = $2`, [id, user.companyId, journalId]);
    }

    if (!posted) {
      try {
        await JournalService.post(user.companyId, journalId);
      } catch (err) {
        throw new BankFeedError(
          `The ${KIND_LABEL[e.kind as keyof typeof KIND_LABEL]} was created as a draft journal but could not be posted: ${
            err instanceof Error ? err.message : "posting failed"
          }`,
          422,
        );
      }
    }

    // Its G/L entries on the bank account → matched to the bank line
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const gl = await client.query(`${GL_ENTRY_SELECT} AND g.source_journal_id::text = $3`, [user.companyId, bankGl, journalId]);
      const entries = gl.rows.map(mapGlEntry).filter((g) => !g.matched_line_id);
      const total = round2(entries.reduce((s, g) => s + g.amount, 0));
      const line = await client.query(`SELECT status FROM bank_statement_lines WHERE id = $1 AND company_id = $2 FOR UPDATE`, [e.line_id, user.companyId]);
      const canMatch = entries.length > 0 && Math.abs(total - num(e.line_amount)) < 0.005 && line.rows[0]?.status === "proposed";
      if (canMatch) {
        for (const g of entries) {
          await client.query(
            `INSERT INTO bank_feed_matches (company_id, line_id, gl_entry_id, amount, match_type, created_by) VALUES ($1, $2, $3, $4, 'created', $5)`,
            [user.companyId, e.line_id, g.id, g.amount, user.userId],
          );
        }
      }
      await client.query(
        `UPDATE bank_statement_lines SET status = $3, matched_at = CASE WHEN $3 = 'matched' THEN now() END, matched_by = CASE WHEN $3 = 'matched' THEN $4::uuid END
          WHERE id = $1 AND company_id = $2`,
        [e.line_id, user.companyId, canMatch ? "matched" : "unmatched", user.userId],
      );
      await client.query(
        `UPDATE bank_feed_entries SET status = 'approved', decided_at = now(), decided_by = $3, journal_id = $4 WHERE id = $1 AND company_id = $2`,
        [id, user.companyId, user.userId, journalId],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Rejected (by an approver) or withdrawn (by the person who proposed it): the line goes back
   * to unmatched. A draft journal made by a failed approval is deleted.
   */
  static async reject(user: BankFeedUser, id: string, reason: string | null, canApprove: boolean): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(`SELECT * FROM bank_feed_entries WHERE company_id = $1 AND id::text = $2 FOR UPDATE`, [user.companyId, id]);
      const e = rows[0];
      if (!e) throw new BankFeedError("Proposed entry not found.", 404);
      if (e.status !== "pending") throw new BankFeedError(`This entry is already ${e.status}.`, 409);
      if (!canApprove && e.created_by !== user.userId) throw new BankFeedError("You can only withdraw entries you proposed.", 403);
      if (e.journal_id) {
        const j = await client.query(`SELECT is_posted FROM journal_entries WHERE id::text = $1 AND company_id = $2`, [e.journal_id, user.companyId]);
        if (j.rows[0]?.is_posted) throw new BankFeedError("Its journal is already posted: approve it again to finish.", 409);
      }
      await client.query(
        `UPDATE bank_feed_entries SET status = 'rejected', reject_reason = $3, decided_at = now(), decided_by = $4, journal_id = NULL WHERE id = $1 AND company_id = $2`,
        [e.id, user.companyId, reason, user.userId],
      );
      await client.query(`UPDATE bank_statement_lines SET status = 'unmatched' WHERE id = $1 AND company_id = $2 AND status = 'proposed'`, [
        e.line_id,
        user.companyId,
      ]);
      await client.query("COMMIT");
      if (e.journal_id) await JournalService.delete(user.companyId, e.journal_id).catch(() => undefined);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
