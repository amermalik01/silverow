// lib/hr/payroll/payslip-pdf.ts
// One employee's payslip as an A4 PDF (pdf-lib, built-in Helvetica: nothing to install).
// The figures are the ones entered for the payroll period; nothing is calculated here except
// the totals of the columns.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

export type PayslipPdfData = {
  company: { name: string; address: string[]; paye_reference: string | null; accounts_office_reference: string | null };
  employee: {
    name: string;
    code: string | null;
    department: string | null;
    job_title: string | null;
    ni_number: string | null;
    tax_code: string | null;
  };
  period: { run_no: string; start: string; end: string; pay_date: string; tax_year: string; tax_period: number; frequency: string };
  pay: { gross_pay: number; income_tax: number; employee_ni: number; other_deductions: number; legacy_deductions: number; net_pay: number };
  employer: { employer_ni: number; employer_pension: number };
  ytd: { gross_pay: number; income_tax: number; employee_ni: number; net_pay: number } | null;
  currency: string;
  payment: { account_name: string | null; sort_code: string | null; account_no: string | null } | null;
};

const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const C = {
  ink: hex("#0f172a"),
  body: hex("#334155"),
  muted: hex("#64748b"),
  line: hex("#e2e8f0"),
  soft: hex("#f8fafc"),
  brand: hex("#065f46"),
  mint: hex("#ecfdf5"),
  mintLine: hex("#a7f3d0"),
  white: rgb(1, 1, 1),
};

const W = 595.28;
const H = 841.89;
const M = 40;

/** pdf-lib's standard fonts only cover WinAnsi: drop anything else. */
const safe = (s: string | null | undefined) => (s ?? "").replace(/[^\x20-\x7E\u00A0-\u00FF£€]/g, "");

const fmtDate = (v: string) => {
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};

export async function renderPayslipPdf(p: PayslipPdfData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Payslip ${p.employee.name} ${p.period.run_no}`);
  pdf.setAuthor(safe(p.company.name));
  const page = pdf.addPage([W, H]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const money = (n: number) => {
    const s = new Intl.NumberFormat("en-GB", { style: "currency", currency: p.currency || "GBP" }).format(n || 0);
    return safe(s);
  };

  const text = (pg: PDFPage, s: string, x: number, y: number, size = 9, f: PDFFont = font, color = C.body) =>
    pg.drawText(safe(s), { x, y, size, font: f, color });
  const right = (pg: PDFPage, s: string, xRight: number, y: number, size = 9, f: PDFFont = font, color = C.body) => {
    const t = safe(s);
    pg.drawText(t, { x: xRight - f.widthOfTextAtSize(t, size), y, size, font: f, color });
  };

  /* Header band */
  page.drawRectangle({ x: 0, y: H - 96, width: W, height: 96, color: C.brand });
  text(page, p.company.name, M, H - 44, 17, bold, C.white);
  p.company.address.slice(0, 2).forEach((line, i) => text(page, line, M, H - 62 - i * 12, 8.5, font, C.mintLine));
  right(page, "PAYSLIP", W - M, H - 44, 17, bold, C.white);
  right(page, `${fmtDate(p.period.start)} - ${fmtDate(p.period.end)}`, W - M, H - 62, 9, font, C.mintLine);
  right(page, `Pay date ${fmtDate(p.period.pay_date)}`, W - M, H - 74, 9, font, C.mintLine);

  /* Employee and period details */
  let y = H - 128;
  const details: [string, string][] = [
    ["Employee", p.employee.name],
    ["Employee No.", p.employee.code ?? "-"],
    ["Department", p.employee.department ?? "-"],
    ["Job title", p.employee.job_title ?? "-"],
    ["NI number", p.employee.ni_number ?? "-"],
    ["Tax code", p.employee.tax_code || "-"],
  ];
  const periodDetails: [string, string][] = [
    ["Payroll", p.period.run_no],
    ["Pay frequency", p.period.frequency === "weekly" ? "Weekly" : "Monthly"],
    ["Tax year", p.period.tax_year],
    [p.period.frequency === "weekly" ? "Tax week" : "Tax month", String(p.period.tax_period)],
    ["Employer PAYE ref.", p.company.paye_reference ?? "-"],
    ["Accounts office ref.", p.company.accounts_office_reference ?? "-"],
  ];
  const colW = (W - M * 2 - 16) / 2;
  page.drawRectangle({ x: M, y: y - 92, width: colW, height: 100, color: C.soft, borderColor: C.line, borderWidth: 0.8 });
  page.drawRectangle({ x: M + colW + 16, y: y - 92, width: colW, height: 100, color: C.soft, borderColor: C.line, borderWidth: 0.8 });
  details.forEach(([k, v], i) => {
    text(page, k, M + 10, y - 8 - i * 15, 8.5, font, C.muted);
    right(page, v, M + colW - 10, y - 8 - i * 15, 9, i === 0 ? bold : font, C.ink);
  });
  periodDetails.forEach(([k, v], i) => {
    text(page, k, M + colW + 26, y - 8 - i * 15, 8.5, font, C.muted);
    right(page, v, W - M - 10, y - 8 - i * 15, 9, font, C.ink);
  });

  /* Payments and deductions */
  y -= 124;
  const section = (title: string, x: number, width: number, rows: [string, number][], totalLabel: string, top: number) => {
    page.drawRectangle({ x, y: top - 20, width, height: 20, color: C.mint });
    text(page, title, x + 10, top - 14, 9.5, bold, C.brand);
    right(page, "Amount", x + width - 10, top - 14, 8.5, bold, C.brand);
    let ry = top - 38;
    for (const [label, amount] of rows) {
      text(page, label, x + 10, ry, 9, font, C.body);
      right(page, money(amount), x + width - 10, ry, 9, font, C.ink);
      page.drawLine({ start: { x: x + 10, y: ry - 6 }, end: { x: x + width - 10, y: ry - 6 }, thickness: 0.5, color: C.line });
      ry -= 18;
    }
    const total = rows.reduce((s, [, a]) => s + a, 0);
    text(page, totalLabel, x + 10, ry - 2, 9.5, bold, C.ink);
    right(page, money(total), x + width - 10, ry - 2, 9.5, bold, C.ink);
    return ry - 2;
  };
  const deductions: [string, number][] = [
    ["PAYE tax", p.pay.income_tax],
    ["Employee National Insurance", p.pay.employee_ni],
    ["Other deductions", p.pay.other_deductions],
  ];
  if (p.pay.legacy_deductions) deductions.push(["Pension and loan deductions", p.pay.legacy_deductions]);
  const endA = section("Payments", M, colW, [["Gross salary", p.pay.gross_pay]], "Total payments", y);
  const endB = section("Deductions", M + colW + 16, colW, deductions, "Total deductions", y);
  y = Math.min(endA, endB) - 26;

  /* Net pay */
  page.drawRectangle({ x: M, y: y - 44, width: W - M * 2, height: 50, color: C.brand });
  text(page, "NET PAY", M + 16, y - 16, 10, bold, C.mintLine);
  text(page, p.payment?.account_no ? `Paid to ${p.payment.account_name ?? "account"} ${p.payment.sort_code ?? ""} ****${p.payment.account_no.slice(-4)}` : "", M + 16, y - 32, 8.5, font, C.mintLine);
  right(page, money(p.pay.net_pay), W - M - 16, y - 28, 20, bold, C.white);
  y -= 74;

  /* Employer contributions and year to date */
  const employerRows: [string, number][] = [
    ["Employer National Insurance", p.employer.employer_ni],
    ["Employer pension contribution", p.employer.employer_pension],
  ];
  const endC = section("Paid by your employer (not deducted)", M, colW, employerRows, "Total employer contributions", y);
  let endD = y;
  if (p.ytd) {
    page.drawRectangle({ x: M + colW + 16, y: y - 20, width: colW, height: 20, color: C.mint });
    text(page, `Year to date (${p.period.tax_year})`, M + colW + 26, y - 14, 9.5, bold, C.brand);
    let ry = y - 38;
    const ytdRows: [string, number][] = [
      ["Gross pay", p.ytd.gross_pay],
      ["PAYE tax", p.ytd.income_tax],
      ["Employee NI", p.ytd.employee_ni],
      ["Net pay", p.ytd.net_pay],
    ];
    for (const [label, amount] of ytdRows) {
      text(page, label, M + colW + 26, ry, 9, font, C.body);
      right(page, money(amount), W - M - 10, ry, 9, font, C.ink);
      page.drawLine({ start: { x: M + colW + 26, y: ry - 6 }, end: { x: W - M - 10, y: ry - 6 }, thickness: 0.5, color: C.line });
      ry -= 18;
    }
    endD = ry;
  }
  y = Math.min(endC, endD) - 30;

  /* Footer */
  page.drawLine({ start: { x: M, y: 60 }, end: { x: W - M, y: 60 }, thickness: 0.6, color: C.line });
  text(page, "Figures as provided by the payroll provider. Keep this payslip for your records.", M, 46, 8, font, C.muted);
  right(page, `${p.company.name} · ${p.period.run_no}`, W - M, 46, 8, font, C.muted);
  void y;

  return pdf.save();
}

export const payslipFileName = (employeeName: string, payDate: string) =>
  `Payslip ${employeeName} ${payDate.slice(0, 7)}.pdf`.replace(/[\\/:*?"<>|]+/g, "-");
