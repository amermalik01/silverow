// lib/services/hr/payroll/payroll-gl.ts
//
// The payroll journal of an approved pay run (company base currency):
//
//   DR Wages (gross pay; earnings with their own account go there)
//   DR Employer NI
//   DR Employer pension
//      CR PAYE / NI liability   (income tax, employee and employer NI, student and postgraduate loans)
//      CR Pension liability     (employee and employer contributions)
//      CR Other deductions      (deductions with their own account go there)
//      CR Net pay               (wages payable to employees)
//
// Reopening an approved run posts the same journal the other way round.

import type { PoolClient } from "pg";

import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import { round2 } from "@/lib/hr/payroll/paye";
import { PAYROLL_ACCOUNT_KEYS, type PayrollAccountKey } from "@/types/hr/payroll";

import { PayrollError, num } from "./payroll-common";

type Line = { account_id: string; debit: number; credit: number; description: string };

const ACCOUNT_LABEL: Record<PayrollAccountKey, string> = {
  wages_account_id: "Wages",
  employer_ni_account_id: "Employer NI",
  employer_pension_account_id: "Employer pension",
  net_pay_account_id: "Net pay",
  paye_liability_account_id: "PAYE / NI liability",
  pension_liability_account_id: "Pension liability",
  deductions_account_id: "Other deductions",
};

export const payrollAccountLabel = (k: PayrollAccountKey) => ACCOUNT_LABEL[k];

/** A signed amount on one side; a negative amount goes to the other side. */
const leg = (account_id: string, amount: number, side: "debit" | "credit", description: string): Line => {
  const a = round2(amount);
  const onSide = a >= 0 ? side : side === "debit" ? "credit" : "debit";
  return { account_id, debit: onSide === "debit" ? Math.abs(a) : 0, credit: onSide === "credit" ? Math.abs(a) : 0, description };
};

function combine(lines: Line[]): Line[] {
  const map = new Map<string, Line>();
  for (const l of lines) {
    const key = `${l.account_id}|${l.description}`;
    const cur = map.get(key) ?? { account_id: l.account_id, debit: 0, credit: 0, description: l.description };
    cur.debit = round2(cur.debit + l.debit);
    cur.credit = round2(cur.credit + l.credit);
    map.set(key, cur);
  }
  // Net each account/description to one side
  return [...map.values()]
    .map((l) => {
      const net = round2(l.debit - l.credit);
      return { ...l, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    })
    .filter((l) => l.debit > 0.004 || l.credit > 0.004);
}

async function baseCurrencyId(client: PoolClient, companyId: string): Promise<string | null> {
  const { rows } = await client.query(`SELECT currency_id FROM company_currencies WHERE company_id = $1 AND is_base = true LIMIT 1`, [companyId]);
  return rows[0]?.currency_id ?? null;
}

async function journalLines(client: PoolClient, companyId: string, runId: string, runNo: string): Promise<Line[]> {
  const { rows: s } = await client.query(`SELECT * FROM hr_payroll_settings WHERE company_id = $1`, [companyId]);
  const settings = s[0] ?? {};
  const missing = PAYROLL_ACCOUNT_KEYS.filter((k) => !settings[k]);
  if (missing.length) {
    throw new PayrollError(
      `Set the payroll G/L accounts first (Payroll › Settings): ${missing.map((k) => ACCOUNT_LABEL[k]).join(", ")}.`,
      422,
    );
  }

  const { rows: t } = await client.query(
    `SELECT COALESCE(SUM(gross_pay), 0) AS gross, COALESCE(SUM(income_tax), 0) AS tax, COALESCE(SUM(employee_ni), 0) AS ee_ni,
            COALESCE(SUM(employer_ni), 0) AS er_ni, COALESCE(SUM(employee_pension), 0) AS ee_pension,
            COALESCE(SUM(employer_pension), 0) AS er_pension, COALESCE(SUM(student_loan + postgrad_loan_deduction), 0) AS loans,
            COALESCE(SUM(other_deductions), 0) AS other, COALESCE(SUM(net_pay), 0) AS net
       FROM hr_payslips WHERE company_id = $1 AND pay_run_id = $2`,
    [companyId, runId],
  );
  const tot = t[0];

  // Earnings and deductions that go to their own account
  const { rows: own } = await client.query<{ kind: string; gl_account_id: string; name: string; amount: string }>(
    `SELECT i.kind, i.gl_account_id::text AS gl_account_id, MIN(i.name) AS name, SUM(i.amount) AS amount
       FROM hr_payslip_items i JOIN hr_payslips p ON p.id = i.payslip_id AND p.company_id = i.company_id
      WHERE i.company_id = $1 AND p.pay_run_id = $2 AND i.gl_account_id IS NOT NULL AND i.source <> 'statutory'
      GROUP BY i.kind, i.gl_account_id`,
    [companyId, runId],
  );

  const d = (k: string) => `${runNo} ${k}`;
  const lines: Line[] = [];
  let wages = num(tot.gross);
  let other = num(tot.other);
  for (const o of own) {
    if (o.kind === "earning") {
      lines.push(leg(o.gl_account_id, num(o.amount), "debit", d(o.name)));
      wages -= num(o.amount);
    } else if (o.kind === "deduction") {
      lines.push(leg(o.gl_account_id, num(o.amount), "credit", d(o.name)));
      other -= num(o.amount);
    }
  }
  lines.push(
    leg(settings.wages_account_id, wages, "debit", d("Gross pay")),
    leg(settings.employer_ni_account_id, num(tot.er_ni), "debit", d("Employer NI")),
    leg(settings.employer_pension_account_id, num(tot.er_pension), "debit", d("Employer pension")),
    leg(settings.paye_liability_account_id, num(tot.tax) + num(tot.ee_ni) + num(tot.er_ni) + num(tot.loans), "credit", d("PAYE, NI and loans due")),
    leg(settings.pension_liability_account_id, num(tot.ee_pension) + num(tot.er_pension), "credit", d("Pension due")),
    leg(settings.deductions_account_id, other, "credit", d("Other deductions")),
    leg(settings.net_pay_account_id, num(tot.net), "credit", d("Net pay")),
  );
  return combine(lines);
}

async function post(
  client: PoolClient,
  companyId: string,
  userId: string,
  journal: { date: string; type: string; reference: string; sourceId: string; description: string; lines: Line[] },
): Promise<string> {
  if (!journal.lines.length) throw new PayrollError("There is nothing to post: the pay run has no pay.", 422);
  const debit = round2(journal.lines.reduce((s, l) => s + l.debit, 0));
  const credit = round2(journal.lines.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(debit - credit) > 0.005) {
    throw new PayrollError(`The payroll journal does not balance (debit ${debit.toFixed(2)}, credit ${credit.toFixed(2)}).`, 500);
  }
  const accountIds = [...new Set(journal.lines.map((l) => l.account_id))];
  const { rows } = await client.query(`SELECT id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [companyId, accountIds]);
  if (rows.length !== accountIds.length) throw new PayrollError("A payroll G/L account was not found.", 422);

  const posted = await GLPostingService.postJournal(client, {
    company_id: companyId,
    entry_date: journal.date,
    source: "GENERAL",
    journal_type: journal.type,
    reference: journal.reference,
    source_id: journal.sourceId,
    description: journal.description,
    currency_id: await baseCurrencyId(client, companyId),
    exchange_rate: 1,
    created_by: userId,
    lines: journal.lines.map((l) => ({ account_id: l.account_id, debit: l.debit, credit: l.credit, description: l.description })),
  });
  return posted.id;
}

/** Posts the journal of a pay run on its pay date. Returns the journal id. */
export async function postPayRunJournal(
  client: PoolClient,
  companyId: string,
  userId: string,
  run: { id: string; run_no: string; pay_date: string; period_label: string },
): Promise<string> {
  const gate = await validateLedgerPostingDate(companyId, run.pay_date);
  if (!gate.allowed) throw new PayrollError(gate.reason || `${run.pay_date} is not in an open accounting period.`, 409);
  const lines = await journalLines(client, companyId, run.id, run.run_no);
  return post(client, companyId, userId, {
    date: run.pay_date,
    type: "PAYROLL",
    reference: run.run_no,
    sourceId: run.id,
    description: `Payroll ${run.run_no} (${run.period_label})`,
    lines,
  });
}

/** Posts the reverse of a run's journal: on its pay date when that period is open, else today. */
export async function reversePayRunJournal(
  client: PoolClient,
  companyId: string,
  userId: string,
  run: { id: string; run_no: string; pay_date: string; journal_id: string },
): Promise<string> {
  const { rows } = await client.query<{ account_id: string; debit: string; credit: string; description: string | null }>(
    `SELECT account_id::text AS account_id, debit, credit, description
       FROM journal_entry_lines WHERE journal_id = $1 AND company_id = $2`,
    [run.journal_id, companyId],
  );
  if (!rows.length) throw new PayrollError("The payroll journal of this run was not found.", 404);
  const today = new Date().toISOString().slice(0, 10);
  const open = await validateLedgerPostingDate(companyId, run.pay_date);
  const date = open.allowed ? run.pay_date : today;
  if (!open.allowed) {
    const gate = await validateLedgerPostingDate(companyId, today);
    if (!gate.allowed) throw new PayrollError(gate.reason || "Today is not in an open accounting period.", 409);
  }
  return post(client, companyId, userId, {
    date,
    type: "PAYROLL_REVERSAL",
    reference: `${run.run_no}-REV`,
    sourceId: run.id,
    description: `Reversal of payroll ${run.run_no}`,
    lines: combine(
      rows.map((r) => ({
        account_id: r.account_id,
        debit: num(r.credit),
        credit: num(r.debit),
        description: `Reversal: ${r.description ?? run.run_no}`,
      })),
    ),
  });
}
