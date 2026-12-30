// app/components/hr/payroll/payrollFile.ts
// Payroll figures in and out of files: reading a payroll provider's CSV / Excel export
// (columns matched by name), the import template, and exporting the period's entries.

import * as XLSX from "xlsx";

import { PAYROLL_FIGURES, PAYROLL_FIGURE_LABELS, type PayrollFigure, type PayrollImportRow, type PayrollPeriodDetail } from "@/types/hr/payroll";

const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Column names providers commonly use, per figure (compared without spaces or punctuation). */
const ALIASES: Record<"employee_code" | PayrollFigure, string[]> = {
  employee_code: ["empno", "employeeno", "employeenumber", "employeecode", "empcode", "employeeid", "payrollid", "worksnumber", "staffno", "staffnumber"],
  gross_pay: ["grosssalary", "grosspay", "gross", "totalgross", "totalgrosspay"],
  employee_ni: ["employeeni", "eeni", "nideduction", "employeenic", "eenic", "ni", "nationalinsurance", "employeenationalinsurance"],
  income_tax: ["payetax", "paye", "tax", "taxdeduction", "incometax"],
  other_deductions: ["otherdeductions", "other", "otherdeduction"],
  employer_ni: ["employerni", "erni", "employernic", "ernic", "employernationalinsurance"],
  employer_pension: ["employerpension", "erpension", "employerpensioncontribution", "erpensioncontribution"],
};

const amount = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined;
  const s = String(v).trim();
  if (!s) return undefined;
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  const n = Number(s.replace(/[£$€,\s()-]/g, ""));
  if (!Number.isFinite(n)) return undefined;
  return Math.round((negative ? -n : n) * 100) / 100;
};

export type ParsedProviderFile = { rows: PayrollImportRow[]; columns: string[]; problems: string[] };

/** Reads the first sheet of a CSV / Excel file into import rows. */
export async function parseProviderFile(file: File): Promise<ParsedProviderFile> {
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return { rows: [], columns: [], problems: ["The file has no sheets."] };
  const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, raw: true });
  // The header is the first row that names an employee number column
  const headerIndex = table.findIndex((r) => (r ?? []).some((c) => ALIASES.employee_code.includes(norm(c))));
  if (headerIndex < 0) return { rows: [], columns: [], problems: ['No employee number column was found (e.g. "Emp. No.").'] };
  const header = (table[headerIndex] ?? []).map(norm);
  const col = {} as Record<"employee_code" | PayrollFigure, number>;
  const found: string[] = [];
  for (const key of Object.keys(ALIASES) as ("employee_code" | PayrollFigure)[]) {
    const i = header.findIndex((h) => ALIASES[key].includes(h));
    col[key] = i;
    if (i >= 0 && key !== "employee_code") found.push(PAYROLL_FIGURE_LABELS[key]);
  }
  if (!found.length) return { rows: [], columns: [], problems: ["No payroll figure columns were found (e.g. Gross Salary, PAYE Tax)."] };

  const rows: PayrollImportRow[] = [];
  const problems: string[] = [];
  for (const [n, r] of table.slice(headerIndex + 1).entries()) {
    const code = String(r?.[col.employee_code] ?? "").trim();
    if (!code || /^total/i.test(code)) continue;
    const row: PayrollImportRow = { employee_code: code };
    for (const f of PAYROLL_FIGURES) {
      if (col[f] < 0) continue;
      const v = amount(r?.[col[f]]);
      if (v === undefined) continue;
      if (v < 0) {
        problems.push(`Row ${headerIndex + n + 2} (${code}): ${PAYROLL_FIGURE_LABELS[f]} is negative.`);
        continue;
      }
      row[f] = v;
    }
    rows.push(row);
  }
  return { rows, columns: found, problems };
}

const HEADERS = ["Emp. No.", "Employee Name", ...PAYROLL_FIGURES.map((f) => PAYROLL_FIGURE_LABELS[f])];

function save(rows: (string | number)[][], name: string, format: "csv" | "xlsx") {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = rows[0].map((_, i) => ({ wch: i === 1 ? 26 : 16 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Payroll");
  XLSX.writeFile(wb, `${name}.${format}`, { bookType: format });
}

/** The template: every employee of the period (or one example row) with empty figures. */
export function downloadTemplate(period: PayrollPeriodDetail | null) {
  const rows: (string | number)[][] = [HEADERS];
  if (period?.entries.length) for (const e of period.entries) rows.push([e.employee_code ?? "", e.employee_name, ...PAYROLL_FIGURES.map(() => "")]);
  else rows.push(["EMP001", "Example Employee", 3000, 252.4, 410.2, 0, 290.15, 90]);
  save(rows, "payroll-import-template", "xlsx");
}

export function exportPeriod(period: PayrollPeriodDetail, format: "csv" | "xlsx") {
  const rows: (string | number)[][] = [[...HEADERS, "Net Pay"]];
  for (const e of period.entries) rows.push([e.employee_code ?? "", e.employee_name, ...PAYROLL_FIGURES.map((f) => e[f]), e.net_pay]);
  const t = period.totals;
  rows.push([`Total (${t.employees} employees)`, "", ...PAYROLL_FIGURES.map((f) => t[f]), t.net_pay]);
  save(rows, `payroll-${period.run_no}-${period.period_start.slice(0, 7)}`, format);
}
