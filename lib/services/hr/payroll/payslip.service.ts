// lib/services/hr/payroll/payslip.service.ts
// Payslips: the PDF of one employee's pay for a period (HR and the employee's own), the
// Employee Portal list (generated payslips of posted periods only) and emailing them.

import { pool } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import type { SelfContext } from "@/lib/auth/self";
import { deliver, formatFrom, sendingAddress } from "@/lib/email/mailer";
import { escapeHtml, renderEmailLayout, type CompanyBrand } from "@/lib/email/render";
import { payslipFileName, renderPayslipPdf, type PayslipPdfData } from "@/lib/hr/payroll/payslip-pdf";
import type { PayrollPeriodDetail, PayslipSummary } from "@/types/hr/payroll";

import { PayrollError, assertCompanyWide, companyCurrency, num } from "./payroll-common";
import { PayrollPeriodService } from "./payroll-period.service";
import { withTransaction } from "../hr-scope";

const SUMMARY_SELECT = `
  p.id::text AS id, p.pay_run_id::text AS pay_run_id, r.run_no, to_char(r.period_start, 'YYYY-MM-DD') AS period_start,
  to_char(r.period_end, 'YYYY-MM-DD') AS period_end, to_char(r.pay_date, 'YYYY-MM-DD') AS pay_date, r.pay_frequency,
  p.employee_id::text AS employee_id, p.employee_code, p.employee_name, p.gross_pay, p.income_tax, p.employee_ni,
  p.other_deductions, p.net_pay, p.employer_ni, p.employer_pension`;

/** Released to the employee: posted and payslips generated (or paid on the earlier pay runs). */
const RELEASED = `r.status IN ('approved', 'paid') AND r.payslips_generated_at IS NOT NULL`;

const toSummary = (r: Record<string, unknown>): PayslipSummary => {
  const out = { ...r } as Record<string, unknown>;
  for (const k of ["gross_pay", "income_tax", "employee_ni", "other_deductions", "net_pay", "employer_ni", "employer_pension"]) out[k] = num(r[k]);
  return out as unknown as PayslipSummary;
};

async function companyBrand(companyId: string): Promise<CompanyBrand> {
  const { rows } = await pool.query(
    `SELECT name, legal_name, logo_url, email, phone, website, address_line1, address_line2, city, state_province, postal_code,
            country_code, vat_reg_no, company_reg_no
       FROM companies WHERE id = $1`,
    [companyId],
  );
  const c = rows[0];
  if (!c) throw new PayrollError("Company not found.", 404);
  return {
    name: c.name,
    legal_name: c.legal_name,
    logo_url: c.logo_url,
    email: c.email,
    phone: c.phone,
    website: c.website,
    address: [
      [c.address_line1, c.address_line2].filter(Boolean).join(", "),
      [c.city, c.state_province, c.postal_code].filter(Boolean).join(", "),
    ].filter(Boolean),
    vat_reg_no: c.vat_reg_no,
    company_reg_no: c.company_reg_no,
  };
}

/** Everything a payslip PDF needs, for one payslip that matches `where`. */
async function pdfData(companyId: string, where: string, params: unknown[]): Promise<{ data: PayslipPdfData; email: string | null }> {
  const { rows } = await pool.query(
    `SELECT p.*, p.employee_id::text AS employee_id_text, COALESCE(NULLIF(p.employee_email, ''), e.email) AS email_to,
            r.run_no, to_char(r.period_start, 'YYYY-MM-DD') AS r_start, to_char(r.period_end, 'YYYY-MM-DD') AS r_end,
            to_char(r.pay_date, 'YYYY-MM-DD') AS r_pay_date, r.tax_year, r.tax_period, r.pay_frequency, r.currency,
            ps.paye_reference, ps.accounts_office_reference
       FROM hr_payslips p
       JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
       LEFT JOIN employees e ON e.id = p.employee_id AND e.company_id = p.company_id
       LEFT JOIN hr_payroll_settings ps ON ps.company_id = p.company_id
      WHERE p.company_id = $1 AND ${where}`,
    [companyId, ...params],
  );
  const p = rows[0];
  if (!p) throw new PayrollError("This payslip was not found.", 404);

  // Year to date: posted periods of the same tax year up to this pay date
  const ytd = await pool.query(
    `SELECT COALESCE(SUM(x.gross_pay), 0) AS gross, COALESCE(SUM(x.income_tax), 0) AS tax,
            COALESCE(SUM(x.employee_ni), 0) AS ni, COALESCE(SUM(x.net_pay), 0) AS net
       FROM hr_payslips x JOIN hr_pay_runs y ON y.id = x.pay_run_id AND y.company_id = x.company_id
      WHERE x.company_id = $1 AND x.employee_id = $2 AND y.tax_year = $3 AND y.pay_date <= $4::date
        AND (y.status IN ('approved', 'paid') OR y.id = $5)`,
    [companyId, p.employee_id_text, p.tax_year, p.r_pay_date, p.pay_run_id],
  );
  const company = await companyBrand(companyId);
  const legacy = num(p.employee_pension) + num(p.student_loan) + num(p.postgrad_loan_deduction);
  return {
    email: p.email_to ?? null,
    data: {
      company: { name: company.name, address: company.address, paye_reference: p.paye_reference, accounts_office_reference: p.accounts_office_reference },
      employee: {
        name: p.employee_name,
        code: p.employee_code,
        department: p.department_name,
        job_title: p.job_title,
        ni_number: p.ni_number,
        tax_code: p.tax_code,
      },
      period: {
        run_no: p.run_no,
        start: p.r_start,
        end: p.r_end,
        pay_date: p.r_pay_date,
        tax_year: p.tax_year,
        tax_period: Number(p.tax_period) || 0,
        frequency: p.pay_frequency,
      },
      pay: {
        gross_pay: num(p.gross_pay),
        income_tax: num(p.income_tax),
        employee_ni: num(p.employee_ni),
        other_deductions: num(p.other_deductions),
        legacy_deductions: legacy,
        net_pay: num(p.net_pay),
      },
      employer: { employer_ni: num(p.employer_ni), employer_pension: num(p.employer_pension) },
      ytd: {
        gross_pay: num(ytd.rows[0]?.gross),
        income_tax: num(ytd.rows[0]?.tax),
        employee_ni: num(ytd.rows[0]?.ni),
        net_pay: num(ytd.rows[0]?.net),
      },
      currency: p.currency || "GBP",
      payment: p.bank_account_no ? { account_name: p.bank_account_name, sort_code: p.bank_sort_code, account_no: p.bank_account_no } : null,
    },
  };
}

export type PayslipFile = { bytes: Uint8Array; filename: string };

async function myEmployeeId(self: SelfContext): Promise<string> {
  const { rows } = await pool.query<{ employee_id: string | null }>(
    `SELECT employee_id::text AS employee_id FROM users WHERE id = $1 AND company_id = $2`,
    [self.userId, self.companyId],
  );
  const id = rows[0]?.employee_id;
  if (!id) throw new PayrollError("Your login is not linked to an employee record.", 404);
  return id;
}

const longDate = (v: string) =>
  new Date(`${v}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const PayslipService = {
  /** PDF for HR (company-wide payroll access). */
  async pdf(ctx: AuthContext, id: string): Promise<PayslipFile> {
    assertCompanyWide(ctx);
    const { data } = await pdfData(ctx.companyId, `p.id = $2`, [id]);
    return { bytes: await renderPayslipPdf(data), filename: payslipFileName(data.employee.name, data.period.pay_date) };
  },

  /* ---------------- Employee Portal ---------------- */

  async mine(self: SelfContext): Promise<{ payslips: PayslipSummary[]; currency: string }> {
    const employeeId = await myEmployeeId(self);
    const { rows } = await pool.query(
      `SELECT ${SUMMARY_SELECT}
         FROM hr_payslips p JOIN hr_pay_runs r ON r.id = p.pay_run_id AND r.company_id = p.company_id
        WHERE p.company_id = $1 AND p.employee_id = $2 AND ${RELEASED}
        ORDER BY r.pay_date DESC LIMIT 60`,
      [self.companyId, employeeId],
    );
    return { payslips: rows.map(toSummary), currency: await companyCurrency(pool, self.companyId) };
  },

  async myPdf(self: SelfContext, id: string): Promise<PayslipFile> {
    const employeeId = await myEmployeeId(self);
    const { data } = await pdfData(self.companyId, `p.id = $2 AND p.employee_id = $3 AND ${RELEASED}`, [id, employeeId]);
    return { bytes: await renderPayslipPdf(data), filename: payslipFileName(data.employee.name, data.period.pay_date) };
  },

  /** Emails each employee their payslip PDF (all, or the ones given). Generated payslips only. */
  async email(ctx: AuthContext, periodId: string, entryIds: string[] | null): Promise<{ sent: number; skipped: string[]; failed: string[]; period: PayrollPeriodDetail }> {
    assertCompanyWide(ctx);
    const period = await PayrollPeriodService.get(ctx, periodId);
    if (!period.payslips_generated_at) throw new PayrollError("Generate the payslips first.", 409);
    const company = await companyBrand(ctx.companyId);
    const from = formatFrom(company.name, sendingAddress(company.email));
    const targets = period.entries.filter((e) => !entryIds || entryIds.includes(e.id));
    if (!targets.length) throw new PayrollError("Choose who to email.", 422);

    let sent = 0;
    const skipped: string[] = [];
    const failed: string[] = [];
    for (const entry of targets) {
      const { data, email } = await pdfData(ctx.companyId, `p.id = $2 AND p.pay_run_id = $3`, [entry.id, periodId]);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        skipped.push(entry.employee_name);
        continue;
      }
      const label = new Date(`${data.period.start}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      const end = longDate(data.period.end);
      const paid = longDate(data.period.pay_date);
      try {
        const bytes = await renderPayslipPdf(data);
        const first = entry.employee_name.split(" ")[0] || entry.employee_name;
        const body = `<p style="margin:0 0 14px;font-size:15px;line-height:24px;">Hello ${escapeHtml(first)},</p>
          <p style="margin:0 0 14px;font-size:15px;line-height:24px;">Your payslip for the period ending ${escapeHtml(end)} (paid ${escapeHtml(paid)}) is attached as a PDF. You can also find it in the Employee Portal under My Payslips.</p>`;
        await deliver({
          from,
          to: [email],
          cc: [],
          bcc: [],
          replyTo: company.email,
          subject: `Your payslip – ${company.name} (${label})`,
          html: renderEmailLayout({
            company,
            sender: { name: company.name, reply_to: company.email, signature: "" },
            badge: "Payslip",
            heading: "Your payslip is ready",
            preheader: `Payslip for the period ending ${end}`,
            bodyHtml: body,
            closing: `Kind regards,<br>${escapeHtml(company.name)}`,
          }),
          text: `Hello ${first},\n\nYour payslip for the period ending ${end} (paid ${paid}) is attached. You can also find it in the Employee Portal under My Payslips.\n\n${company.name}`,
          attachments: [{ filename: payslipFileName(entry.employee_name, data.period.pay_date), content: Buffer.from(bytes) }],
        });
        await pool.query(`UPDATE hr_payslips SET emailed_at = now() WHERE company_id = $1 AND id = $2`, [ctx.companyId, entry.id]);
        sent += 1;
        await sleep(550); // the email service allows about two a second
      } catch (err) {
        console.error("[PAYROLL] payslip email", entry.id, err);
        failed.push(entry.employee_name);
      }
    }
    if (sent) {
      await withTransaction(async (client) => {
        await client.query(`UPDATE hr_pay_runs SET payslips_emailed_at = now(), updated_at = now() WHERE company_id = $1 AND id = $2`, [ctx.companyId, periodId]);
      });
    }
    return { sent, skipped, failed, period: await PayrollPeriodService.get(ctx, periodId) };
  },
};
