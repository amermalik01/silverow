// lib/services/fixed-assets/fa-gl.ts
//
// G/L posting for Fixed Assets (depreciation runs and disposals) through the shared
// GLPostingService: checks the posting date is in an open period, the journal balances
// and every account belongs to the company. Amounts are in the company base currency.

import type { PoolClient } from "pg";

import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import { FixedAssetError, round2, type FaActor } from "./fa-common";

export type FaGlLine = { account_id: string; debit: number; credit: number; description: string };

async function baseCurrencyId(client: PoolClient, companyId: string): Promise<string | null> {
  const { rows } = await client.query(
    `SELECT currency_id FROM company_currencies WHERE company_id = $1 AND is_base = true LIMIT 1`,
    [companyId],
  );
  return rows[0]?.currency_id ?? null;
}

/** Combines lines on the same account and side, and drops zero lines. */
export function combineLines(lines: FaGlLine[]): FaGlLine[] {
  const map = new Map<string, FaGlLine>();
  for (const l of lines) {
    const side = l.debit > 0 ? "D" : "C";
    const key = `${l.account_id}|${side}|${l.description}`;
    const cur = map.get(key);
    if (cur) {
      cur.debit = round2(cur.debit + l.debit);
      cur.credit = round2(cur.credit + l.credit);
    } else {
      map.set(key, { ...l, debit: round2(l.debit), credit: round2(l.credit) });
    }
  }
  return [...map.values()].filter((l) => l.debit > 0.004 || l.credit > 0.004);
}

export async function postFaJournal(
  client: PoolClient,
  actor: FaActor,
  journal: {
    date: string;
    type: "FA_DEPRECIATION" | "FA_DISPOSAL" | "FA_REVALUATION";
    reference: string;
    sourceId: string;
    description: string;
    lines: FaGlLine[];
  },
): Promise<{ id: string; entry_no: string }> {
  const lines = combineLines(journal.lines);
  if (!lines.length) throw new FixedAssetError("There is nothing to post.", 422);

  const gate = await validateLedgerPostingDate(actor.companyId, journal.date);
  if (!gate.allowed) throw new FixedAssetError(gate.reason || `${journal.date} is not in an open accounting period.`, 409);

  const debit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const credit = round2(lines.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(debit - credit) > 0.005) {
    throw new FixedAssetError(`The journal does not balance (debit ${debit.toFixed(2)}, credit ${credit.toFixed(2)}).`, 500);
  }

  const accountIds = [...new Set(lines.map((l) => l.account_id))];
  const { rows } = await client.query(`SELECT id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [
    actor.companyId,
    accountIds,
  ]);
  if (rows.length !== accountIds.length) throw new FixedAssetError("A G/L account set on the asset category was not found.", 422);

  const posted = await GLPostingService.postJournal(client, {
    company_id: actor.companyId,
    entry_date: journal.date,
    source: "GENERAL",
    journal_type: journal.type,
    reference: journal.reference,
    source_id: journal.sourceId,
    description: journal.description,
    currency_id: await baseCurrencyId(client, actor.companyId),
    exchange_rate: 1,
    created_by: actor.userId,
    lines: lines.map((l) => ({ account_id: l.account_id, debit: l.debit, credit: l.credit, description: l.description })),
  });
  return { id: posted.id, entry_no: String(posted.entry_no) };
}
