// lib/services/energy/setup-lists.ts
//
// Energy setup lists (Setup › Energy): Grid Supply Points, Distribution Network Operators
// and Segments / Classifications. All three live in energy_setup_lists, told apart by list_type.
// Sites keep the chosen name as text (energy_sites.gsp_uk, distributor_network_operator, segment).

import { pool } from "@/lib/db";

export const ENERGY_LIST_TYPES = {
  gsp: { label: "Grid Supply Point", siteColumn: "gsp_uk" },
  dno: { label: "Distribution Network Operator", siteColumn: "distributor_network_operator" },
  segments: { label: "Segment / Classification", siteColumn: "segment" },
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
              WHERE table_schema = 'public' AND table_name = 'energy_sites' AND column_name = 'segment'
           ) AS has_segment`,
      );
      if (!rows[0]?.has_table) {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS public.energy_setup_lists (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            company_id uuid NOT NULL,
            list_type text NOT NULL CHECK (list_type IN ('gsp', 'dno', 'segments')),
            name text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now()
          )`);
        await pool.query(`
          CREATE UNIQUE INDEX IF NOT EXISTS energy_setup_lists_company_type_name_uq
            ON public.energy_setup_lists (company_id, list_type, lower(name))`);
      }
      if (!rows[0]?.has_segment) {
        await pool.query(`ALTER TABLE public.energy_sites ADD COLUMN IF NOT EXISTS segment text`);
      }
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
