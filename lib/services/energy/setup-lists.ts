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
} as const;

export type EnergyListType = keyof typeof ENERGY_LIST_TYPES;

export const isEnergyListType = (value: string): value is EnergyListType => value in ENERGY_LIST_TYPES;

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
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
