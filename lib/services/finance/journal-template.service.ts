// lib/services/finance/journal-template.service.ts
//
// Saved General Journal templates: a named set of journal lines (accounts,
// descriptions, amounts, currencies) to start a new general journal from.
// Stored per company in general_journal_templates (created on first use).

import { pool } from "@/lib/db";

export type JournalTemplateLine = {
  account_id: string;
  account_label: string;
  description: string;
  debit: number;
  credit: number;
  currency_id: string | null;
  exchange_rate: number;
};

export type JournalTemplateData = {
  description: string;
  reference: string;
  notes: string;
  lines: JournalTemplateLine[];
};

export type JournalTemplate = {
  id: string;
  name: string;
  data: JournalTemplateData;
  created_at: string;
  updated_at: string;
};

let ready: Promise<void> | null = null;

export function ensureJournalTemplateTable(): Promise<void> {
  ready ??= pool
    .query(
      `
      CREATE TABLE IF NOT EXISTS general_journal_templates (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id UUID NOT NULL,
        name TEXT NOT NULL,
        data JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS general_journal_templates_company_name_uq
        ON general_journal_templates (company_id, lower(name));
      `,
    )
    .then(() => undefined)
    .catch((err) => {
      ready = null;
      throw err;
    });
  return ready;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : 0;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keep only the fields a template stores, with sane values. */
export function cleanTemplateData(raw: unknown): JournalTemplateData {
  const r = (raw ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(r.lines) ? r.lines : [];
  return {
    description: str(r.description, 250),
    reference: str(r.reference, 100),
    notes: str(r.notes, 2000),
    lines: lines.slice(0, 200).map((l) => {
      const x = (l ?? {}) as Record<string, unknown>;
      return {
        account_id: /^[0-9a-f-]{36}$/i.test(String(x.account_id ?? "")) ? String(x.account_id) : "",
        account_label: str(x.account_label, 250),
        description: str(x.description, 250),
        debit: Math.max(0, num(x.debit)),
        credit: Math.max(0, num(x.credit)),
        currency_id: /^[0-9a-f-]{36}$/i.test(String(x.currency_id ?? "")) ? String(x.currency_id) : null,
        exchange_rate: num(x.exchange_rate) > 0 ? num(x.exchange_rate) : 1,
      };
    }),
  };
}

export const JournalTemplateService = {
  async list(companyId: string): Promise<JournalTemplate[]> {
    await ensureJournalTemplateTable();
    const res = await pool.query(
      `SELECT id, name, data, created_at, updated_at
       FROM general_journal_templates
       WHERE company_id = $1
       ORDER BY lower(name)`,
      [companyId],
    );
    return res.rows;
  },

  /** Create, or overwrite the template with the same name (case-insensitive). */
  async save(companyId: string, name: string, data: JournalTemplateData, userId?: string | null): Promise<JournalTemplate> {
    await ensureJournalTemplateTable();
    const res = await pool.query(
      `
      INSERT INTO general_journal_templates (company_id, name, data, created_by)
      VALUES ($1, $2, $3::jsonb, $4)
      ON CONFLICT (company_id, lower(name))
      DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
      RETURNING id, name, data, created_at, updated_at
      `,
      [companyId, name, JSON.stringify(data), userId ?? null],
    );
    return res.rows[0];
  },

  async remove(companyId: string, id: string): Promise<boolean> {
    await ensureJournalTemplateTable();
    const res = await pool.query(`DELETE FROM general_journal_templates WHERE company_id = $1 AND id = $2`, [companyId, id]);
    return (res.rowCount ?? 0) > 0;
  },
};
