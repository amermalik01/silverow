// lib/services/finance/bank-feed/summary.service.ts
// Bank Feed dashboard figures and the settings form.

import { pool } from "@/lib/db";
import type { SettingsInput } from "@/lib/validations/finance/bank-feed.schema";
import type { BankFeedSettingsRecord, BankFeedSummary, LineStatus } from "@/types/finance/bank-feed";

import { ACCOUNT_SELECT, toAccount } from "./account.service";
import { BankFeedError, type BankFeedUser, ensureCompanyBankFeed, getSettings, num } from "./bank-feed-common";
import { BankFeedImportService } from "./import.service";

export class BankFeedSummaryService {
  static async summary(user: BankFeedUser, accountId?: string): Promise<BankFeedSummary> {
    await ensureCompanyBankFeed(user.companyId);
    const settings = await getSettings(pool, user.companyId);
    const params: unknown[] = [user.companyId];
    let lineFilter = "";
    if (accountId) {
      params.push(accountId);
      lineFilter = ` AND l.account_id::text = $2`;
    }
    const [kpi, monthly, statuses, pending, accounts, imports] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE l.status = 'unmatched')::int AS to_match,
                COALESCE(SUM(ABS(l.amount)) FILTER (WHERE l.status = 'unmatched'), 0) AS to_match_amount
           FROM bank_statement_lines l WHERE l.company_id = $1${lineFilter}`,
        params,
      ),
      pool.query(
        `SELECT to_char(m.month, 'YYYY-MM') AS month,
                COALESCE(SUM(l.amount) FILTER (WHERE l.amount > 0), 0) AS money_in,
                COALESCE(-SUM(l.amount) FILTER (WHERE l.amount < 0), 0) AS money_out
           FROM generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month') AS m(month)
           LEFT JOIN bank_statement_lines l ON l.company_id = $1${lineFilter} AND date_trunc('month', l.txn_date) = m.month
          GROUP BY m.month ORDER BY m.month`,
        params,
      ),
      pool.query(`SELECT l.status, COUNT(*)::int AS n FROM bank_statement_lines l WHERE l.company_id = $1${lineFilter} GROUP BY l.status`, params),
      pool.query(
        `SELECT COUNT(*)::int AS n FROM bank_feed_entries e JOIN bank_statement_lines l ON l.id = e.line_id
          WHERE e.company_id = $1 AND e.status = 'pending'${lineFilter}`,
        params,
      ),
      pool.query(`${ACCOUNT_SELECT} WHERE a.company_id = $1 ${accountId ? "AND a.id::text = $2" : ""} ORDER BY a.is_active DESC, a.name`, params),
      BankFeedImportService.recent(user, 6),
    ]);
    const list = accounts.rows.map(toAccount);
    const active = list.filter((a) => a.is_active);
    const staleCut = Date.now() - settings.stale_after_days * 86_400_000;
    const reconciledDates = active.map((a) => a.reconciled_date).filter((d): d is string => Boolean(d)).sort();
    const order: LineStatus[] = ["unmatched", "proposed", "matched", "reconciled", "ignored"];
    const counts = new Map(statuses.rows.map((r) => [r.status as LineStatus, num(r.n)]));
    return {
      kpis: {
        to_match: num(kpi.rows[0]?.to_match),
        to_match_amount: num(kpi.rows[0]?.to_match_amount),
        waiting_approval: num(pending.rows[0]?.n),
        stale_accounts: active.filter((a) => !a.last_import_at || Date.parse(a.last_import_at) < staleCut).length,
        active_accounts: active.length,
        last_reconciled: reconciledDates.length ? reconciledDates[reconciledDates.length - 1] : null,
        unreconciled_accounts: active.filter((a) => !a.reconciled_date).length,
      },
      monthly: monthly.rows.map((r) => ({ month: String(r.month), money_in: num(r.money_in), money_out: num(r.money_out) })),
      status_counts: order.map((status) => ({ status, count: counts.get(status) ?? 0 })),
      accounts: list,
      recent_imports: accountId ? imports.filter((i) => i.account_id === accountId) : imports,
      stale_after_days: settings.stale_after_days,
    };
  }

  static async settings(user: BankFeedUser): Promise<BankFeedSettingsRecord> {
    await ensureCompanyBankFeed(user.companyId);
    return getSettings(pool, user.companyId);
  }

  static async saveSettings(user: BankFeedUser, input: SettingsInput): Promise<void> {
    await ensureCompanyBankFeed(user.companyId);
    if (input.suspense_account_id) {
      const ok = await pool.query(`SELECT 1 FROM chart_of_accounts WHERE id = $1 AND company_id = $2`, [input.suspense_account_id, user.companyId]);
      if (!ok.rows.length) throw new BankFeedError("Choose a G/L account of this company.");
    }
    await pool.query(
      `UPDATE bank_feed_settings
          SET match_date_window = $2, amount_tolerance = $3, stale_after_days = $4, suspense_account_id = $5, notify_emails = $6,
              updated_at = now(), updated_by = $7
        WHERE company_id = $1`,
      [user.companyId, input.match_date_window, input.amount_tolerance, input.stale_after_days, input.suspense_account_id, input.notify_emails, user.userId],
    );
  }
}
