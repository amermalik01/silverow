// lib/services/energy/setup-lists.ts
//
// Energy setup lists (Setup › Energy): Grid Supply Points, Distribution Network Operators,
// Segments / Classifications, Lease Site Types and Bases of Occupation. All live in
// energy_setup_lists, told apart by list_type (checked here, not by the database).
// Sites keep the chosen name as text (energy_sites.gsp_uk, distributor_network_operator, segment,
// lease_site_type, occupation_basis).

import { pool } from "@/lib/db";

export const ENERGY_LIST_TYPES = {
  gsp: { label: "Grid Supply Point", siteColumn: "gsp_uk" },
  gsp_codes: { label: "GSP Code", siteColumn: "gsp_code" },
  dno: { label: "Distribution Network Operator", siteColumn: "distributor_network_operator" },
  segments: { label: "Segment / Classification", siteColumn: "segment" },
  lease_types: { label: "Lease Site Type", siteColumn: "lease_site_type" },
  occupation_basis: { label: "Basis of Occupation (Agreement)", siteColumn: "occupation_basis" },
  optimizers: { label: "Optimizer", siteColumn: "optimizer" },
  bess_functions: { label: "BESS Function", siteColumn: "bess_function" },
} as const;

export type EnergyListType = keyof typeof ENERGY_LIST_TYPES;

export const isEnergyListType = (value: string): value is EnergyListType => value in ENERGY_LIST_TYPES;

/**
 * Lists filled on first use for a company: these values plus every value its sites already use
 * (the Optimizer and BESS Function were typed in / fixed options before they became lists).
 */
const SEED_LISTS: Partial<Record<EnergyListType, readonly string[]>> = {
  optimizers: [],
  bess_functions: ["Energy Trading", "UPS", "Peak Shaving", "Backup Power", "Other"],
};

/**
 * energy_sites.bess_function was an enum of codes (TRADING, ...). It holds the name from
 * Setup › Energy › BESS Function now: make it text and turn the old codes into names.
 * Same SQL as scripts/sql/2026-12-18_energy_site_bess_optimizer.sql.
 */
export const BESS_FUNCTION_TEXT_SQL = `
DO $$
DECLARE
  dtype text;
BEGIN
  SELECT data_type INTO dtype
    FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'energy_sites' AND column_name = 'bess_function';
  IF dtype IS NULL THEN
    RETURN;
  END IF;
  IF dtype <> 'text' THEN
    BEGIN
      ALTER TABLE energy_sites ALTER COLUMN bess_function DROP DEFAULT;
      ALTER TABLE energy_sites ALTER COLUMN bess_function TYPE text USING bess_function::text;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'energy_sites.bess_function stays %: %', dtype, SQLERRM;
    END;
  END IF;
  BEGIN
    ALTER TABLE energy_sites ALTER COLUMN bess_function DROP NOT NULL;
  EXCEPTION WHEN others THEN
    NULL;
  END;
  SELECT data_type INTO dtype
    FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'energy_sites' AND column_name = 'bess_function';
  IF dtype = 'text' THEN
    UPDATE energy_sites
       SET bess_function = CASE bess_function
             WHEN 'TRADING' THEN 'Energy Trading'
             WHEN 'PEAK_SHAVING' THEN 'Peak Shaving'
             WHEN 'BACKUP' THEN 'Backup Power'
             WHEN 'OTHER' THEN 'Other'
           END
     WHERE bess_function IN ('TRADING', 'PEAK_SHAVING', 'BACKUP', 'OTHER');
  END IF;
END $$;`;

let bessText: Promise<void> | null = null;

/** Runs BESS_FUNCTION_TEXT_SQL once per process. */
export function ensureBessFunctionText(): Promise<void> {
  if (!bessText) {
    bessText = pool
      .query(BESS_FUNCTION_TEXT_SQL)
      .then(() => undefined)
      .catch((error: unknown) => {
        bessText = null;
        throw error;
      });
  }
  return bessText;
}

const seeded = new Set<string>();

/** Fills a SEED_LISTS list the first time a company opens it (while it is still empty). */
export async function seedEnergyList(companyId: string, type: EnergyListType): Promise<void> {
  const key = `${companyId}:${type}`;
  const defaults = SEED_LISTS[type];
  if (!defaults || seeded.has(key)) return;
  if (type === "bess_functions") await ensureBessFunctionText();

  const { rows } = await pool.query(
    `SELECT 1 FROM energy_setup_lists WHERE company_id = $1 AND list_type = $2 LIMIT 1`,
    [companyId, type],
  );
  if (rows.length === 0) {
    const column = ENERGY_LIST_TYPES[type].siteColumn;
    await pool.query(
      `INSERT INTO energy_setup_lists (company_id, list_type, name)
       SELECT $1, $2, name
         FROM (
           SELECT DISTINCT ON (lower(name)) name
             FROM (
               SELECT TRIM(v) AS name FROM unnest($3::text[]) AS v
               UNION ALL
               SELECT TRIM(${column}::text) FROM energy_sites
                WHERE company_id = $1 AND NULLIF(TRIM(${column}::text), '') IS NOT NULL
             ) AS all_names
            WHERE name <> ''
            ORDER BY lower(name), name
         ) AS unique_names
       ON CONFLICT DO NOTHING`,
      [companyId, type, [...defaults]],
    );
  }
  seeded.add(key);
}

let ready: Promise<void> | null = null;

/**
 * Creates energy_setup_lists and energy_sites.segment when missing.
 * Same SQL as scripts/sql/2026-12-17_energy_setup_lists.sql, so the screens work before it is run.
 */
export function ensureEnergySetupTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const { rows } = await pool.query(
        `SELECT
           to_regclass('public.energy_setup_lists') IS NOT NULL AS has_table,
           EXISTS (
             SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'energy_sites' AND column_name = 'gsp_code'
           ) AS has_columns,
           EXISTS (
             SELECT 1 FROM pg_constraint WHERE conname = 'energy_setup_lists_list_type_check'
           ) AS has_type_check`,
      );
      if (!rows[0]?.has_table) {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS public.energy_setup_lists (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            company_id uuid NOT NULL,
            list_type text NOT NULL,
            name text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
          )`);
        await pool.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS energy_setup_lists_company_type_name_uq
            ON public.energy_setup_lists (company_id, list_type, lower(name))`);
      }
      // The first version limited list_type to three lists; the API checks the type now
      if (rows[0]?.has_type_check) {
        await pool.query(
          `ALTER TABLE public.energy_setup_lists DROP CONSTRAINT IF EXISTS energy_setup_lists_list_type_check`,
        );
      }
      if (!rows[0]?.has_columns) {
        await pool.query(`
          ALTER TABLE public.energy_sites
            ADD COLUMN IF NOT EXISTS segment text,
            ADD COLUMN IF NOT EXISTS lease_site_type text,
            ADD COLUMN IF NOT EXISTS occupation_basis text,
            ADD COLUMN IF NOT EXISTS gsp_code text`);
      }
      await ensureBessFunctionText();
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
