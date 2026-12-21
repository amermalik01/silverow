// lib/services/setup/sequence.service.ts
//
// Module Codes (number series). Every company has its own row per module in `sequences`
// (unique on company_id + module). Every read and write here is scoped to the signed-in
// company: a series of another company is never listed, changed or even confirmed to exist.
// Missing series are created from the defaults in `ref_modules`, so each company runs the
// same default scheme until it changes its own.

import type { PoolClient } from "pg";

import { pool } from "@/lib/db";
import { ensureFaSequences } from "@/lib/services/fixed-assets/fa-common";

export class SequenceError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 404 | 409 | 500 = 400,
  ) {
    super(message);
  }
}

export type CompanySequence = {
  id: string;
  module: string;
  display_name: string;
  prefix: string | null;
  current_value: number;
  padding: number;
};

const SELECT = `SELECT id, module, display_name, prefix, current_value::int AS current_value, padding::int AS padding FROM sequences`;

/** Creates any default series the company does not have yet (never touches existing ones). */
export async function ensureCompanySequences(companyId: string, client?: PoolClient): Promise<void> {
  const db = client ?? pool;
  await db.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     SELECT $1, m.name, m.display_name, m.default_prefix, GREATEST(COALESCE(m.default_start, 1) - 1, 0), COALESCE(m.default_padding, 4)
       FROM ref_modules m
      WHERE m.status = true
     ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId],
  );
}

export const SequenceService = {
  async list(companyId: string): Promise<CompanySequence[]> {
    try {
      await ensureFaSequences(companyId);
      await ensureCompanySequences(companyId);
    } catch (error) {
      console.error("Could not add the default module codes:", error);
    }
    const { rows } = await pool.query<CompanySequence>(`${SELECT} WHERE company_id = $1 ORDER BY display_name, module`, [companyId]);
    return rows;
  },

  /**
   * Changes the name, prefix, padding and (optionally) the next number of one of the
   * company's own series. The next number can only move forward, so numbers already
   * given out are never issued again.
   */
  async update(companyId: string, id: string, raw: unknown): Promise<CompanySequence> {
    const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

    const displayName = String(body.display_name ?? "").trim();
    if (!displayName) throw new SequenceError("Name is required.");
    if (displayName.length > 100) throw new SequenceError("Name can be at most 100 characters.");

    const prefix = String(body.prefix ?? "").trim();
    if (prefix.length > 20) throw new SequenceError("Prefix can be at most 20 characters.");
    if (prefix && !/^[\x21-\x7E]+$/.test(prefix)) {
      throw new SequenceError("Prefix can't contain spaces or special characters.");
    }

    const padding = Number(body.padding);
    if (!Number.isInteger(padding) || padding < 0 || padding > 12) {
      throw new SequenceError("Padding must be a whole number between 0 and 12.");
    }

    const hasNext = body.next_number !== undefined && body.next_number !== null && body.next_number !== "";
    const nextNumber = hasNext ? Number(body.next_number) : null;
    if (hasNext && (!Number.isInteger(nextNumber) || (nextNumber as number) < 1 || (nextNumber as number) > 999_999_999)) {
      throw new SequenceError("Next No. must be a whole number of 1 or more.");
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Locked and checked against the signed-in company in one step
      const current = await client.query<{ current_value: number }>(
        `SELECT current_value::int AS current_value FROM sequences WHERE id = $1 AND company_id = $2 FOR UPDATE`,
        [id, companyId],
      );
      if (current.rowCount === 0) throw new SequenceError("Module code not found.", 404);

      const used = Number(current.rows[0].current_value) || 0;
      if (nextNumber !== null && nextNumber <= used) {
        throw new SequenceError(`Numbers up to ${used} have already been used. Next No. must be ${used + 1} or higher.`);
      }

      const { rows } = await client.query<CompanySequence>(
        `UPDATE sequences
            SET display_name = $3,
                prefix = $4,
                padding = $5,
                current_value = COALESCE($6, current_value)
          WHERE id = $1 AND company_id = $2
          RETURNING id, module, display_name, prefix, current_value::int AS current_value, padding::int AS padding`,
        [id, companyId, displayName, prefix, padding, nextNumber === null ? null : nextNumber - 1],
      );
      await client.query("COMMIT");
      return rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
};
