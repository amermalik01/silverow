// lib/finance/bank-feed/statement-parser.ts
//
// Reads a bank or credit card statement exported as CSV or Excel into standard lines:
// date, signed amount (+ money in, − money out), description, reference, counterparty, the
// bank's own transaction id and running balance. The columns come from the account's import
// template; without one they are guessed from the header row (Date, Description, Amount,
// Paid in / Paid out, Debit / Credit, Balance…).
//
// Pure: no database. The import service checks duplicates and saves the lines.

import { createHash } from "crypto";
import * as XLSX from "xlsx";

export type DateFormat = "auto" | "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";

/** Column layout of a bank's export. A column is its header text, its letter (A, B…) or its number (1, 2…). */
export type ImportTemplate = {
  /** Sheet of an Excel file: its name or number (1 = first). Empty = the first sheet. */
  sheet?: string | null;
  /** Rows above the header row (bank name, account details…). */
  skip_rows: number;
  has_header: boolean;
  date_column: string;
  date_format: DateFormat;
  description_column: string;
  /** Extra columns joined to the description (e.g. "Details 2"). */
  description_extra_column?: string | null;
  reference_column?: string | null;
  counterparty_column?: string | null;
  bank_id_column?: string | null;
  balance_column?: string | null;
  /** One signed amount column, or money in and money out in two columns. */
  amount_mode: "single" | "split";
  amount_column?: string | null;
  /** single: is money in positive (bank style) or money out positive (most card exports)? */
  amount_sign: "in_positive" | "out_positive";
  money_in_column?: string | null;
  money_out_column?: string | null;
};

export type ParsedLine = {
  row: number;
  txn_date: string;
  amount: number;
  description: string;
  reference: string | null;
  counterparty: string | null;
  bank_txn_id: string | null;
  balance: number | null;
  /** Same transaction = same key, also when it comes again in a later, overlapping file. */
  dedupe_key: string;
};

export type ParseResult = {
  template: ImportTemplate;
  /** The template was guessed from the headers (no saved one). */
  guessed: boolean;
  headers: string[];
  lines: ParsedLine[];
  /** Rows that could not be read, with the reason (first 50). */
  skipped: { row: number; reason: string }[];
  skippedCount: number;
  from: string | null;
  to: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_in: number;
  total_out: number;
  warnings: string[];
};

export class StatementParseError extends Error {}

/* ------------------------------------------------------------------ */
/* Reading the file into rows                                           */
/* ------------------------------------------------------------------ */

type Cell = string | number | boolean | Date | null;

export function readRows(buffer: Buffer, fileName: string, sheet?: string | null): Cell[][] {
  const lower = fileName.toLowerCase();
  if (!/\.(csv|txt|xlsx|xls|xlsm)$/.test(lower)) {
    throw new StatementParseError("Upload a CSV or Excel file (.csv, .xlsx or .xls).");
  }
  let book: XLSX.WorkBook;
  try {
    book = lower.endsWith(".csv") || lower.endsWith(".txt")
      ? XLSX.read(buffer.toString("utf8").replace(/^\uFEFF/, ""), { type: "string", raw: true, cellDates: false })
      : XLSX.read(buffer, { type: "buffer", cellDates: true });
  } catch {
    throw new StatementParseError("The file could not be read as CSV or Excel.");
  }
  let name = book.SheetNames[0];
  if (sheet && sheet.trim()) {
    const s = sheet.trim();
    const byNumber = /^\d+$/.test(s) ? book.SheetNames[Number(s) - 1] : undefined;
    const found = byNumber ?? book.SheetNames.find((n) => n.toLowerCase() === s.toLowerCase());
    if (!found) throw new StatementParseError(`The sheet "${s}" is not in the file (sheets: ${book.SheetNames.join(", ")}).`);
    name = found;
  }
  const ws = book.Sheets[name];
  if (!ws) throw new StatementParseError("The file has no sheets.");
  return XLSX.utils.sheet_to_json<Cell[]>(ws, { header: 1, raw: true, defval: null, blankrows: false });
}

/* ------------------------------------------------------------------ */
/* Columns                                                              */
/* ------------------------------------------------------------------ */

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function letterIndex(ref: string): number | null {
  if (!/^[A-Za-z]{1,2}$/.test(ref)) return null;
  const s = ref.toUpperCase();
  return s.length === 1 ? s.charCodeAt(0) - 65 : (s.charCodeAt(0) - 64) * 26 + (s.charCodeAt(1) - 65);
}

/** Index of a column given by header text, letter or number. */
export function columnIndex(ref: string | null | undefined, headers: string[]): number | null {
  if (!ref || !String(ref).trim()) return null;
  const r = String(ref).trim();
  const byHeader = headers.findIndex((h) => norm(h) === norm(r));
  if (byHeader >= 0) return byHeader;
  if (/^\d+$/.test(r)) return Number(r) - 1;
  return letterIndex(r);
}

const HEADER_GUESSES: Record<string, string[]> = {
  date: ["date", "transaction date", "posting date", "posted date", "booking date", "trans date", "txn date", "date posted"],
  description: ["description", "details", "narrative", "transaction description", "memo", "particulars", "transaction details", "payee", "merchant"],
  reference: ["reference", "ref", "transaction reference", "cheque number", "check number"],
  counterparty: ["counterparty", "payee", "payer", "name", "beneficiary", "merchant name"],
  bank_id: ["transaction id", "id", "fitid", "bank reference", "unique id"],
  amount: ["amount", "value", "transaction amount", "amount gbp", "net amount"],
  money_in: ["paid in", "money in", "credit", "credits", "deposit", "deposits", "in", "credit amount"],
  money_out: ["paid out", "money out", "debit", "debits", "withdrawal", "withdrawals", "out", "debit amount"],
  balance: ["balance", "running balance", "closing balance", "ledger balance"],
};

function guess(headers: string[], key: keyof typeof HEADER_GUESSES, used: Set<number>): string | null {
  for (const want of HEADER_GUESSES[key]) {
    const i = headers.findIndex((h, n) => !used.has(n) && norm(h) === want);
    if (i >= 0) {
      used.add(i);
      return headers[i];
    }
  }
  return null;
}

/** A template from the header row: used when the account has none yet (shown for checking). */
export function guessTemplate(rows: Cell[][]): { template: ImportTemplate; headerRow: number } | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const headers = (rows[r] ?? []).map((c) => String(c ?? "").trim());
    const used = new Set<number>();
    const date = guess(headers, "date", used);
    const description = guess(headers, "description", used);
    const moneyIn = guess(headers, "money_in", used);
    const moneyOut = guess(headers, "money_out", used);
    const amount = moneyIn && moneyOut ? null : guess(headers, "amount", used);
    if (!date || (!amount && !(moneyIn && moneyOut))) continue;
    return {
      headerRow: r,
      template: {
        sheet: null,
        skip_rows: r,
        has_header: true,
        date_column: date,
        date_format: "auto",
        description_column: description ?? "",
        reference_column: guess(headers, "reference", used),
        counterparty_column: guess(headers, "counterparty", used),
        bank_id_column: guess(headers, "bank_id", used),
        balance_column: guess(headers, "balance", used),
        amount_mode: amount ? "single" : "split",
        amount_column: amount,
        amount_sign: "in_positive",
        money_in_column: amount ? null : moneyIn,
        money_out_column: amount ? null : moneyOut,
      },
    };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Values                                                               */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number): string | null => {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parseDate(value: Cell, format: DateFormat): string | null {
  if (value === null || value === "") return null;
  if (value instanceof Date) {
    // Excel dates are read as local midnight; take the calendar day
    return isoOf(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  if (typeof value === "number") {
    // Excel serial day number
    if (value > 20000 && value < 80000) {
      const d = XLSX.SSF.parse_date_code(value);
      return d ? isoOf(d.y, d.m, d.d) : null;
    }
    return null;
  }
  const s = String(value).trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, "");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return isoOf(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ,]*(\d{2,4})$/.exec(s);
  if (m) {
    const mon = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return mon ? isoOf(y, mon, Number(m[1])) : null;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (format === "MM/DD/YYYY") return isoOf(y, a, b);
    if (format === "DD/MM/YYYY" || format === "auto") return isoOf(y, b, a) ?? (format === "auto" ? isoOf(y, a, b) : null);
    return null;
  }
  return null;
}

/** "£1,234.50", "(12.00)", "12.00 CR", "-5", "1.234,50"… → number; empty → null. */
export function parseAmount(value: Cell): number | null {
  if (value === null || value === "" || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  let s = String(value).trim();
  if (!s || s === "-") return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  if (/\b(DR|D)$/i.test(s)) {
    sign = -sign;
    s = s.replace(/\s*(DR|D)$/i, "");
  } else {
    s = s.replace(/\s*(CR|C)$/i, "");
  }
  s = s.replace(/[£$€¥\s]|[A-Z]{3}$/gi, "");
  if (s.startsWith("-")) {
    sign = -sign;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    sign = -sign;
    s = s.slice(0, -1);
  }
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!/^\d*\.?\d+$/.test(s)) return null;
  return Math.round(sign * Number(s) * 100) / 100;
}

const text = (v: Cell): string => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

/* ------------------------------------------------------------------ */
/* Parse                                                                */
/* ------------------------------------------------------------------ */

export function hashFile(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

const keyOf = (parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 40);

export function parseStatement(buffer: Buffer, fileName: string, saved: ImportTemplate | null): ParseResult {
  const firstRows = readRows(buffer, fileName, saved?.sheet ?? null);
  let template = saved;
  let guessed = false;
  if (!template) {
    const g = guessTemplate(firstRows);
    if (!g) {
      throw new StatementParseError(
        "The columns could not be recognised. Set up the account's import template (which column is the date, the amount…).",
      );
    }
    template = g.template;
    guessed = true;
  }
  const rows = firstRows;
  const start = Math.max(0, template.skip_rows);
  const headers = template.has_header ? (rows[start] ?? []).map((c) => text(c)) : [];
  const body = rows.slice(template.has_header ? start + 1 : start);

  const col = (ref: string | null | undefined) => columnIndex(ref, headers);
  const iDate = col(template.date_column);
  const iDesc = col(template.description_column);
  const iDesc2 = col(template.description_extra_column);
  const iRef = col(template.reference_column);
  const iParty = col(template.counterparty_column);
  const iBankId = col(template.bank_id_column);
  const iBal = col(template.balance_column);
  const iAmt = col(template.amount_column);
  const iIn = col(template.money_in_column);
  const iOut = col(template.money_out_column);

  if (iDate === null) throw new StatementParseError(`The date column "${template.date_column}" is not in the file.`);
  if (template.amount_mode === "single" && iAmt === null) {
    throw new StatementParseError(`The amount column "${template.amount_column ?? ""}" is not in the file.`);
  }
  if (template.amount_mode === "split" && (iIn === null || iOut === null)) {
    throw new StatementParseError("Set both the money in and money out columns of the import template.");
  }

  const lines: ParsedLine[] = [];
  const skipped: { row: number; reason: string }[] = [];
  let skippedCount = 0;
  const skip = (row: number, reason: string) => {
    skippedCount++;
    if (skipped.length < 50) skipped.push({ row, reason });
  };
  const seen = new Map<string, number>();

  body.forEach((r, n) => {
    const rowNo = n + (template.has_header ? start + 2 : start + 1);
    if (!r || r.every((c) => c === null || String(c).trim() === "")) return;
    const at = (i: number | null): Cell => (i === null ? null : (r[i] ?? null));
    const date = parseDate(at(iDate), template.date_format);
    if (!date) {
      // Totals or footer rows have no date: skipped quietly when nothing else is filled in
      skip(rowNo, `No date in "${text(at(iDate)) || "(empty)"}"`);
      return;
    }
    let amount: number | null;
    if (template.amount_mode === "single") {
      const a = parseAmount(at(iAmt));
      amount = a === null ? null : template.amount_sign === "out_positive" ? -a : a;
    } else {
      const inn = parseAmount(at(iIn));
      const out = parseAmount(at(iOut));
      amount = inn === null && out === null ? null : Math.round(((inn ?? 0) - Math.abs(out ?? 0)) * 100) / 100;
      // A money-out column that already holds negatives
      if (inn === null && out !== null && out < 0) amount = out;
    }
    if (amount === null) {
      skip(rowNo, "No amount");
      return;
    }
    if (amount === 0) {
      skip(rowNo, "Amount is zero");
      return;
    }
    const description = [text(at(iDesc)), text(at(iDesc2))].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const bankId = text(at(iBankId)) || null;
    const base = bankId ? ["id", bankId] : [date, amount.toFixed(2), description.toLowerCase(), (text(at(iRef)) || "").toLowerCase()];
    const k = base.join("|");
    const nth = (seen.get(k) ?? 0) + 1;
    seen.set(k, nth);
    lines.push({
      row: rowNo,
      txn_date: date,
      amount,
      description: description.slice(0, 500),
      reference: text(at(iRef)).slice(0, 120) || null,
      counterparty: text(at(iParty)).slice(0, 200) || null,
      bank_txn_id: bankId ? bankId.slice(0, 120) : null,
      balance: parseAmount(at(iBal)),
      dedupe_key: keyOf([...base, String(nth)]),
    });
  });

  const warnings: string[] = [];
  if (!lines.length) throw new StatementParseError("No transactions were found in the file. Check the import template.");

  // Statements newest first → oldest first (balances and dedupe order stay with each line)
  const desc = lines.length > 1 && lines[0].txn_date > lines[lines.length - 1].txn_date;
  const ordered = desc ? [...lines].reverse() : lines;
  const from = ordered[0].txn_date;
  const to = ordered[ordered.length - 1].txn_date;

  let opening: number | null = null;
  let closing: number | null = null;
  const withBalance = ordered.filter((l) => l.balance !== null);
  if (withBalance.length) {
    const first = withBalance[0];
    const last = withBalance[withBalance.length - 1];
    opening = Math.round(((first.balance as number) - first.amount) * 100) / 100;
    closing = last.balance;
    // Running balances should follow the amounts; if not, the sign is probably the other way round
    const sum = Math.round(ordered.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    if (Math.abs((opening ?? 0) + sum - (closing ?? 0)) > 0.01) {
      warnings.push(
        "The running balance does not follow the amounts (opening + transactions ≠ closing). Check the amount sign in the import template.",
      );
    }
  }
  if (skippedCount) warnings.push(`${skippedCount} row(s) were skipped (no date or no amount).`);
  if (guessed) warnings.push("The columns were recognised from the header row: check them, then save them as the account's import template.");

  return {
    template,
    guessed,
    headers,
    lines: ordered,
    skipped,
    skippedCount,
    from,
    to,
    opening_balance: opening,
    closing_balance: closing,
    total_in: Math.round(ordered.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0) * 100) / 100,
    total_out: Math.round(ordered.filter((l) => l.amount < 0).reduce((s, l) => s - l.amount, 0) * 100) / 100,
    warnings,
  };
}
