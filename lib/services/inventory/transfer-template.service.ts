// lib/services/inventory/transfer-template.service.ts
//
// Saved Stock Transfer templates: a named set of transfer details (warehouses, transit method,
// shipping agent, notes) and lines (items, quantities, locations) to start a new transfer from.
// Stored per company in stock_transfer_templates (created on first use).

import { pool } from "@/lib/db";

export type TransferTemplateLine = {
  item_id: string;
  item_code: string;
  item_description: string;
  uom: string;
  qty: number;
  from_location_id: string;
  from_location_name: string;
  to_location_id: string;
  to_location_name: string;
};

export type TransferTemplateData = {
  warehouse_from_id: string;
  warehouse_to_id: string;
  in_transit_code: string;
  shipping_agent: string;
  notes: string;
  lines: TransferTemplateLine[];
};

export type TransferTemplate = {
  id: string;
  name: string;
  data: TransferTemplateData;
  created_at: string;
  updated_at: string;
};

let ready: Promise<void> | null = null;

export function ensureTransferTemplateTable(): Promise<void> {
  ready ??= pool
    .query(
      `
      CREATE TABLE IF NOT EXISTS stock_transfer_templates (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id UUID NOT NULL,
        name TEXT NOT NULL,
        data JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS stock_transfer_templates_company_name_uq
        ON stock_transfer_templates (company_id, lower(name));
      `,
    )
    .then(() => undefined)
    .catch((err) => {
      ready = null;
      throw err;
    });
  return ready;
}

const UUID = /^[0-9a-f-]{36}$/i;
const id = (v: unknown) => (UUID.test(String(v ?? "")) ? String(v) : "");
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const qty = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1e6) / 1e6 : 0;
};

/** Keep only the fields a template stores, with sane values. */
export function cleanTransferTemplateData(raw: unknown): TransferTemplateData {
  const r = (raw ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(r.lines) ? r.lines : [];
  return {
    warehouse_from_id: id(r.warehouse_from_id),
    warehouse_to_id: id(r.warehouse_to_id),
    in_transit_code: str(r.in_transit_code, 50),
    shipping_agent: str(r.shipping_agent, 250),
    notes: str(r.notes, 2000),
    lines: lines
      .slice(0, 200)
      .map((l) => {
        const x = (l ?? {}) as Record<string, unknown>;
        return {
          item_id: id(x.item_id),
          item_code: str(x.item_code, 100),
          item_description: str(x.item_description, 250),
          uom: str(x.uom, 30),
          qty: qty(x.qty),
          from_location_id: id(x.from_location_id),
          from_location_name: str(x.from_location_name, 150),
          to_location_id: id(x.to_location_id),
          to_location_name: str(x.to_location_name, 150),
        };
      })
      .filter((l) => l.item_id),
  };
}

export const TransferTemplateService = {
  async list(companyId: string): Promise<TransferTemplate[]> {
    await ensureTransferTemplateTable();
    const res = await pool.query(
      `SELECT id, name, data, created_at, updated_at
         FROM stock_transfer_templates
        WHERE company_id = $1
        ORDER BY lower(name)`,
      [companyId],
    );
    return res.rows;
  },

  /** Create, or overwrite the template with the same name (case-insensitive). */
  async save(companyId: string, name: string, data: TransferTemplateData, userId?: string | null): Promise<TransferTemplate> {
    await ensureTransferTemplateTable();
    const res = await pool.query(
      `
      INSERT INTO stock_transfer_templates (company_id, name, data, created_by)
      VALUES ($1, $2, $3::jsonb, $4)
      ON CONFLICT (company_id, lower(name))
      DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
      RETURNING id, name, data, created_at, updated_at
      `,
      [companyId, name, JSON.stringify(data), userId ?? null],
    );
    return res.rows[0];
  },

  async remove(companyId: string, templateId: string): Promise<boolean> {
    await ensureTransferTemplateTable();
    const res = await pool.query(`DELETE FROM stock_transfer_templates WHERE company_id = $1 AND id = $2`, [companyId, templateId]);
    return (res.rowCount ?? 0) > 0;
  },
};
