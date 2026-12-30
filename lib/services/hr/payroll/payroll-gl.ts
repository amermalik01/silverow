// lib/services/hr/payroll/payroll-gl.ts
//
// The consolidated month-end payroll journal of a period (company base currency), from the
// figures entered for each employee and the accounts linked in Payroll Setup:
//
//   DR Salaries & wages        gross pay
//   DR Employer NI             employer NI
//   DR Employer pension        employer pension
//      CR PAYE tax payable     PAYE tax (and student loans on older runs)
//      CR NI payable           employee + employer NI (no NI account: the PAYE account)
//      CR Pension payable      employer pension (and employee pension on older runs)
//      CR Other deductions     other deductions
//      CR Net pay payable      net pay owed to employees
//
// Reversing a posted period posts the same journal the other way round.

import type { PoolClient } from "pg";

import { GLPostingService } from "@/lib/services/gl/gl-posting.service";
import { validateLedgerPostingDate } from "@/lib/validations/postingGate";
import type { PayrollAccountKey, PayrollAccountRef, PayrollJournalLine, PayrollJournalPreview, PayrollSettings } from "@/types/hr/payroll";

import { PayrollError, num, round2 } from "./payroll-common";

export const PAYROLL_ACCOUNT_LABELS: Record<PayrollAccountKey, string> = {
  wages_account_id: "Salaries & Wages (Gross Pay)",
  employer_ni_account_id: "Employer NI Expense",
  employer_pension_account_id: "Employer Pension Expense",
  paye_liability_account_id: "PAYE Tax Payable",
  ni_liability_account_id: "National Insurance Payable",
  pension_liability_account_id: "Pension Payable",
  deductions_account_id: "Other Deductions Payable",
  net_pay_account_id: "Payroll Accrual / Net Payable",
};

/** Totals of a period as the journal needs them (older runs may have pension and loan deductions). */
export type JournalTotals = {
  gross_pay: number;
  income_tax: number;
  employee_ni: number;
  employer_ni: number;
  employer_pension: number;
  other_deductions: number;
  net_pay: number;
  employee_pension: number;
  loans: number;
};

/** The journal lines (debit positive, credit negative), and the accounts still to set. */
export function journalPreview(
  t: JournalTotals,
  settings: PayrollSettings,
  accounts: Partial<Record<PayrollAccountKey, PayrollAccountRef>>,
): PayrollJournalPreview {
  const parts: { key: PayrollAccountKey; amount: number; fallback?: PayrollAccountKey }[] = [
    { key: "wages_account_id", amount: t.gross_pay },
    { key: "employer_ni_account_id", amount: t.employer_ni },
    { key: "employer_pension_account_id", amount: t.employer_pension },
    { key: "paye_liability_account_id", amount: -(t.income_tax + t.loans) },
    { key: "ni_liability_account_id", amount: -(t.employee_ni + t.employer_ni), fallback: "paye_liability_account_id" },
    { key: "pension_liability_account_id", amount: -(t.employer_pension + t.employee_pension) },
    { key: "deductions_account_id", amount: -t.other_deductions },
    { key: "net_pay_account_id", amount: -t.net_pay },
  ];
  const lines: PayrollJournalLine[] = [];
  const missing: string[] = [];
  for (const p of parts) {
    const amount = round2(p.amount);
    if (Math.abs(amount) < 0.005) continue;
    let key = p.key;
    if (!settings[key] && p.fallback && settings[p.fallback]) key = p.fallback;
    const account = settings[key] ? (accounts[key] ?? null) : null;
    if (!account) missing.push(PAYROLL_ACCOUNT_LABELS[p.key]);
    // NI posted to the PAYE account is still shown as its own line
    lines.push({ key: p.key, label: PAYROLL_ACCOUNT_LABELS[p.key], account, amount });
  }
  const sum = round2(lines.reduce((s, l) => s + l.amount, 0));
  return { lines, missing, balanced: Math.abs(sum) < 0.005 };
}

async function baseCurrencyId(client: PoolClient, companyId: string): Promise<string | null> {
  const { rows } = await client.query(`SELECT currency_id FROM company_currencies WHERE company_id = $1 AND is_base = true LIMIT 1`, [companyId]);
  return rows[0]?.currency_id ?? null;
}

type Line = { account_id: string; debit: number; credit: number; description: string };

async function post(
  client: PoolClient,
  companyId: string,
  userId: string,
  journal: { date: string; type: string; reference: string; sourceId: string; description: string; lines: Line[] },
): Promise<{ id: string; entry_no: string }> {
  if (!journal.lines.length) throw new PayrollError("There is nothing to post: enter the payroll figures first.", 422);
  const debit = round2(journal.lines.reduce((s, l) => s + l.debit, 0));
  const credit = round2(journal.lines.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(debit - credit) > 0.005) {
    throw new PayrollError(`The payroll journal does not balance (debit ${debit.toFixed(2)}, credit ${credit.toFixed(2)}).`, 422);
  }
  const accountIds = [...new Set(journal.lines.map((l) => l.account_id))];
  const { rows } = await client.query(`SELECT id FROM chart_of_accounts WHERE company_id = $1 AND id = ANY($2::uuid[])`, [companyId, accountIds]);
  if (rows.length !== accountIds.length) throw new PayrollError("A payroll G/L account was not found. Check Payroll Setup.", 422);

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
  return { id: posted.id, entry_no: String(posted.entry_no ?? "") };
}

/** Posts the period's consolidated journal on its pay date. */
export async function postPayrollJournal(
  client: PoolClient,
  companyId: string,
  userId: string,
  run: { id: string; run_no: string; pay_date: string; label: string },
  preview: PayrollJournalPreview,
  settings: PayrollSettings,
): Promise<{ id: string; entry_no: string }> {
  if (preview.missing.length) {
    throw new PayrollError(`Link these accounts in Payroll Setup first: ${preview.missing.join(", ")}.`, 422);
  }
  if (!preview.balanced) throw new PayrollError("The payroll journal does not balance. Check the figures.", 422);
  const gate = await validateLedgerPostingDate(companyId, run.pay_date);
  if (!gate.allowed) throw new PayrollError(gate.reason || `${run.pay_date} is not in an open accounting period.`, 409);

  const lines: Line[] = preview.lines.map((l) => ({
    account_id: (settings[l.key] ?? settings.paye_liability_account_id) as string,
    debit: l.amount > 0 ? l.amount : 0,
    credit: l.amount < 0 ? -l.amount : 0,
    description: `${run.run_no} ${l.label}`,
  }));
  return post(client, companyId, userId, {
    date: run.pay_date,
    type: "PAYROLL",
    reference: run.run_no,
    sourceId: run.id,
    description: `Payroll ${run.run_no} (${run.label})`,
    lines,
  });
}

/** Posts the reverse of a period's journal: on its pay date when that period is open, else today. */
export async function reversePayrollJournal(
  client: PoolClient,
  companyId: string,
  userId: string,
  run: { id: string; run_no: string; pay_date: string; journal_id: string },
): Promise<{ id: string; entry_no: string }> {
  const { rows } = await client.query<{ account_id: string; debit: string; credit: string; description: string | null }>(
    `SELECT account_id::text AS account_id, debit, credit, description
       FROM journal_entry_lines WHERE journal_id = $1 AND company_id = $2`,
    [run.journal_id, companyId],
  );
  if (!rows.length) throw new PayrollError("The payroll journal of this period was not found.", 404);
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
    lines: rows.map((r) => ({
      account_id: r.account_id,
      debit: num(r.credit),
      credit: num(r.debit),
      description: `Reversal: ${r.description ?? run.run_no}`,
    })),
  });
}
