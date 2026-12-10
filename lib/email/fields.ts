// lib/email/fields.ts
// Extra fill-ins taken straight from table columns: the document itself ({{doc.payment_terms}}),
// its customer or supplier ({{party.phone}}) and your company ({{company.website}}).
// Only plain columns are offered: ids, links to other tables, passwords and the like are left out.

import { pool } from "@/lib/db";
import type { EmailField, EmailFieldGroup, EmailSource, EmailTemplateKey } from "@/types/email";

import { TEMPLATE_INFO } from "./defaults";
import { PARTY_COL } from "./documents";
import { formatDate, formatMoney } from "./render";

type Group = EmailFieldGroup["group"];

const DOC_TABLE: Record<EmailTemplateKey, string> = {
  sales_quote: "sales_quotes",
  sales_order: "sales_orders",
  sales_invoice: "sales_invoices",
  purchase_order: "purchase_orders",
  purchase_invoice: "purchase_invoices",
};

/** The tables behind each group, for a template and where its document comes from. */
function tablesFor(key: EmailTemplateKey, source: EmailSource): { doc: string; party: string; partyFk: string } {
  if (source === "prospect_offer") return { doc: "prospect_offers", party: "prospects", partyFk: "prospect_id" };
  return { doc: DOC_TABLE[key], party: "parties", partyFk: PARTY_COL[key] };
}

const HIDDEN_NAME =
  /(^id$|_id$|^company_id$|^created_by|^updated_by|^deleted|^is_deleted$|_at$|password|secret|token|hash|api_key|salt|otp|^logo|^image|_url$|_path$|smtp|^search_vector$|^internal_|^slug$|^plan$|subscription|^max_users$|^gl_account|posting_group|^version$)/i;
const HIDDEN_TYPE = /^(uuid|bytea|json|jsonb|tsvector|ARRAY|USER-DEFINED)$/i;
const MONEY_NAME = /(amount|total|price|cost|charges|subtotal|balance|value|limit)/i;

type Column = { name: string; type: string };
const columnCache = new Map<string, Column[]>();

async function columns(table: string): Promise<Column[]> {
  const cached = columnCache.get(table);
  if (cached) return cached;
  const { rows } = await pool.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  const list = rows
    .filter((r) => !HIDDEN_NAME.test(r.column_name) && !HIDDEN_TYPE.test(r.data_type))
    .map((r) => ({ name: r.column_name, type: r.data_type }));
  columnCache.set(table, list);
  return list;
}

const WORDS: Record<string, string> = { no: "no.", vat: "VAT", reg: "reg.", uom: "unit", eori: "EORI", iban: "IBAN", swift: "SWIFT", url: "URL" };

/** payment_terms → "Payment terms", quote_no → "Quote no.", vat_reg_no → "VAT reg. no." */
export function columnLabel(name: string): string {
  const words = name.split("_").filter(Boolean).map((w) => WORDS[w] ?? w);
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function groupLabels(key: EmailTemplateKey, source: EmailSource): Record<Group, string> {
  return {
    doc: source === "prospect_offer" ? "Price offer" : TEMPLATE_INFO[key].label,
    party: source === "prospect_offer" ? "Prospect" : TEMPLATE_INFO[key].party === "customer" ? "Customer" : "Supplier",
    company: "Your company",
  };
}

/** Every column that can be added to a template, grouped by table. */
export async function emailFieldGroups(key: EmailTemplateKey, source: EmailSource = "document"): Promise<EmailFieldGroup[]> {
  const t = tablesFor(key, source);
  const labels = groupLabels(key, source);
  const tables: Record<Group, string> = { doc: t.doc, party: t.party, company: "companies" };

  return Promise.all(
    (Object.keys(tables) as Group[]).map(async (group) => {
      const cols = await columns(tables[group]);
      const fields: EmailField[] = cols.map((c) => {
        const name = columnLabel(c.name);
        return { key: `${group}.${c.name}`, name, label: `${labels[group]}: ${name}` };
      });
      return { group, label: labels[group], table: tables[group], fields };
    }),
  );
}

const FIELD_TOKEN = /\{\{\s*(doc|party|company)\.(\w+)\s*\}\}/g;

function display(value: unknown, column: Column, currency: string): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value instanceof Date || /^(date|timestamp)/.test(column.type)) {
    const text = formatDate(value instanceof Date ? value : String(value).slice(0, 10));
    return text || String(value);
  }
  if (/^(numeric|integer|bigint|smallint|real|double precision)$/.test(column.type)) {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    if (MONEY_NAME.test(column.name) && currency) return formatMoney(n, currency);
    return n.toLocaleString("en-GB", { maximumFractionDigits: 4 });
  }
  return String(value).trim();
}

const quote = (name: string) => `"${name.replace(/"/g, "")}"`;

/**
 * Values for the {{doc.x}}, {{party.x}} and {{company.x}} fill-ins used in `text`.
 * Without a record (the sample preview) document and party fields show their name in brackets.
 */
export async function emailFieldValues(options: {
  key: EmailTemplateKey;
  source: EmailSource;
  companyId: string;
  recordId: string | null;
  currency: string;
  text: string;
}): Promise<Record<string, string>> {
  const wanted: Record<Group, Set<string>> = { doc: new Set(), party: new Set(), company: new Set() };
  for (const m of options.text.matchAll(FIELD_TOKEN)) wanted[m[1] as Group].add(m[2]);
  if (!wanted.doc.size && !wanted.party.size && !wanted.company.size) return {};

  const t = tablesFor(options.key, options.source);
  const tables: Record<Group, string> = { doc: t.doc, party: t.party, company: "companies" };
  const out: Record<string, string> = {};

  for (const group of Object.keys(tables) as Group[]) {
    if (!wanted[group].size) continue;
    // Only real, allowed columns get near the SQL.
    const cols = (await columns(tables[group])).filter((c) => wanted[group].has(c.name));
    if (!cols.length) continue;

    if (group !== "company" && !options.recordId) {
      for (const c of cols) out[`${group}.${c.name}`] = `[${columnLabel(c.name)}]`;
      continue;
    }

    const select = cols.map((c) => `x.${quote(c.name)}`).join(", ");
    const sql =
      group === "company"
        ? `SELECT ${select} FROM companies x WHERE x.id = $1`
        : group === "doc"
          ? `SELECT ${select} FROM ${quote(t.doc)} x WHERE x.id = $1 AND x.company_id = $2`
          : `SELECT ${select} FROM ${quote(t.party)} x JOIN ${quote(t.doc)} h ON h.${quote(t.partyFk)} = x.id
             WHERE h.id = $1 AND h.company_id = $2`;
    const params = group === "company" ? [options.companyId] : [options.recordId, options.companyId];
    const { rows } = await pool.query<Record<string, unknown>>(sql, params);
    const row = rows[0];
    for (const c of cols) out[`${group}.${c.name}`] = row ? display(row[c.name], c, options.currency) : "";
  }

  return out;
}
