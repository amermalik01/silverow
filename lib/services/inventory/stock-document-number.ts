// lib/services/inventory/stock-document-number.ts
//
// Document numbers of stock movements, per company (Setup › Module Codes).
//
// Shipments (sales orders, debit notes) and sales return receipts used to take their number
// from one database-wide sequence (stock_dispatch_no_seq / stock_receipt_no_seq), so every
// company shared one counter. Each company now has its own series in `sequences`, created on
// first use from the defaults below and started after the highest number the company already
// has, so no number is issued twice.

import type { PoolClient } from "pg";

export const STOCK_SERIES = {
  DISPATCH: { module: "STOCK_DISPATCH", name: "Stock Shipments", prefix: "DSP-", padding: 6 },
  RETURN_RECEIPT: { module: "STOCK_RETURN_RECEIPT", name: "Sales Return Receipts", prefix: "SRR-", padding: 6 },
} as const;

export type StockSeries = keyof typeof STOCK_SERIES;

const registered = new Set<string>();

/** Next number of a stock series for the company, e.g. "DSP-000042". */
export async function nextStockDocumentNo(client: PoolClient, companyId: string, series: StockSeries): Promise<string> {
  const s = STOCK_SERIES[series];

  // Template for new companies (Setup › Module Codes defaults)
  if (!registered.has(s.module)) {
    await client.query(
      `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
       SELECT $1::varchar, $2::varchar, $3::varchar, 1, $4::int, true
        WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
      [s.module, s.name, s.prefix, s.padding],
    );
    registered.add(s.module);
  }

  // The company's own series, started after its highest existing number of this prefix
  await client.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     SELECT $1, $2::varchar, $3::varchar, $4::varchar,
            COALESCE((
              SELECT MAX(SUBSTRING(sd.dispatch_no FROM LENGTH($4::text) + 1)::bigint)
                FROM stock_dispatches sd
               WHERE sd.company_id = $1
                 AND LEFT(sd.dispatch_no, LENGTH($4::text)) = $4::text
                 AND SUBSTRING(sd.dispatch_no FROM LENGTH($4::text) + 1) ~ '^[0-9]{1,15}$'
            ), 0),
            $5::int
     ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId, s.module, s.name, s.prefix, s.padding],
  );

  const { rows } = await client.query<{ code: string | null }>(`SELECT get_next_sequence($1, $2) AS code`, [
    companyId,
    s.module,
  ]);
  const code = rows[0]?.code;
  if (!code) {
    throw new Error(`Could not generate the ${s.name} number. Check Setup › Module Codes.`);
  }
  return code;
}
