// lib/services/fixed-assets/fa-transfer.service.ts
//
// Asset transfers between locations, departments and custodians. A transfer is completed
// when saved: the asset moves straight away and the move is kept for the history.
// The latest transfer of an asset can be cancelled (the asset moves back).

import type { PoolClient } from "pg";

import { EMPLOYEE_NAME } from "@/lib/services/hr/hr-scope";
import { faTransferSchema } from "@/lib/validations/fixed-asset.schema";
import type { FaTransfer } from "@/types/fixed-asset";
import { FixedAssetError, addHistory, nextNumber, query, withTransaction, type FaActor } from "./fa-common";

const name = (alias: string) => EMPLOYEE_NAME.replace(/\be\./g, `${alias}.`);

const TRANSFER_SELECT = `
  SELECT t.id, t.transfer_no, t.transfer_date::text AS transfer_date, t.asset_id, a.asset_no, a.name AS asset_name,
         fl.name AS from_location_name, tl.name AS to_location_name,
         fd.name AS from_department_name, td.name AS to_department_name,
         NULLIF(${name("fe")}, '') AS from_custodian_name, NULLIF(${name("te")}, '') AS to_custodian_name,
         t.reason, t.notes, t.book_value::float8 AS book_value, t.status, t.created_by_name, t.created_at
    FROM fa_transfers t
    JOIN fa_assets a ON a.id = t.asset_id
    LEFT JOIN fa_setup_lists fl ON fl.id = t.from_location_id
    LEFT JOIN fa_setup_lists tl ON tl.id = t.to_location_id
    LEFT JOIN fa_setup_lists fd ON fd.id = t.from_department_id
    LEFT JOIN fa_setup_lists td ON td.id = t.to_department_id
    LEFT JOIN employees fe ON fe.id = t.from_custodian_id
    LEFT JOIN employees te ON te.id = t.to_custodian_id`;

async function getOne(client: PoolClient, companyId: string, id: string): Promise<FaTransfer> {
  const { rows } = await client.query(`${TRANSFER_SELECT} WHERE t.company_id = $1 AND t.id = $2`, [companyId, id]);
  if (!rows.length) throw new FixedAssetError("Transfer not found.", 404);
  return rows[0];
}

export const FaTransferService = {
  async list(companyId: string, opts: { assetId?: string | null; search?: string; limit?: number } = {}): Promise<FaTransfer[]> {
    const params: unknown[] = [companyId];
    let where = "t.company_id = $1";
    if (opts.assetId) {
      params.push(opts.assetId);
      where += ` AND t.asset_id = $${params.length}`;
    }
    if (opts.search?.trim()) {
      params.push(`%${opts.search.trim()}%`);
      where += ` AND (t.transfer_no ILIKE $${params.length} OR a.asset_no ILIKE $${params.length} OR a.name ILIKE $${params.length})`;
    }
    params.push(Math.min(500, Math.max(1, opts.limit ?? 50)));
    return query<FaTransfer>(`${TRANSFER_SELECT} WHERE ${where} ORDER BY t.transfer_date DESC, t.created_at DESC LIMIT $${params.length}`, params);
  },

  async get(companyId: string, id: string): Promise<FaTransfer> {
    return withTransaction((c) => getOne(c, companyId, id));
  },

  async create(actor: FaActor, raw: unknown): Promise<FaTransfer> {
    const parsed = faTransferSchema.safeParse(raw);
    if (!parsed.success) throw new FixedAssetError(parsed.error.issues[0]?.message ?? "Invalid transfer.", 422);
    const d = parsed.data;

    return withTransaction(async (c) => {
      const { rows } = await c.query(
        `SELECT id, asset_no, status, location_id, department_id, custodian_employee_id, net_book_value::float8 AS nbv
           FROM fa_assets WHERE company_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [actor.companyId, d.asset_id],
      );
      const asset = rows[0];
      if (!asset) throw new FixedAssetError("Asset not found.", 404);
      if (asset.status === "DISPOSED") throw new FixedAssetError(`${asset.asset_no} has been disposed and cannot be transferred.`, 409);

      const toLocation = d.to_location_id ?? asset.location_id;
      const toDepartment = d.to_department_id ?? asset.department_id;
      const toCustodian = d.to_custodian_id ?? asset.custodian_employee_id;
      if (toLocation === asset.location_id && toDepartment === asset.department_id && toCustodian === asset.custodian_employee_id) {
        throw new FixedAssetError("The asset is already at this location, department and custodian.", 422);
      }

      const refs = await c.query(
        `SELECT
           ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM fa_setup_lists WHERE company_id = $1 AND id = $2 AND list_type = 'locations')) AS loc,
           ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM fa_setup_lists WHERE company_id = $1 AND id = $3 AND list_type = 'departments')) AS dep,
           ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM employees WHERE company_id = $1 AND id = $4)) AS emp`,
        [actor.companyId, toLocation, toDepartment, toCustodian],
      );
      if (!refs.rows[0].loc) throw new FixedAssetError("Location not found.", 422);
      if (!refs.rows[0].dep) throw new FixedAssetError("Department not found.", 422);
      if (!refs.rows[0].emp) throw new FixedAssetError("Custodian (employee) not found.", 422);

      const transferNo = await nextNumber(c, actor.companyId, "transfer");
      const ins = await c.query(
        `INSERT INTO fa_transfers (
           company_id, transfer_no, transfer_date, asset_id, from_location_id, to_location_id, from_department_id, to_department_id,
           from_custodian_id, to_custodian_id, reason, notes, book_value, status, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'COMPLETED',$14,$15) RETURNING id`,
        [
          actor.companyId,
          transferNo,
          d.transfer_date,
          d.asset_id,
          asset.location_id,
          toLocation,
          asset.department_id,
          toDepartment,
          asset.custodian_employee_id,
          toCustodian,
          d.reason,
          d.notes,
          asset.nbv,
          actor.userId,
          actor.userName,
        ],
      );
      const id = ins.rows[0].id as string;

      await c.query(
        `UPDATE fa_assets SET location_id = $2, department_id = $3, custodian_employee_id = $4, updated_by = $5, updated_at = now() WHERE id = $1`,
        [d.asset_id, toLocation, toDepartment, toCustodian, actor.userId],
      );
      const t = await getOne(c, actor.companyId, id);
      await addHistory(c, actor, d.asset_id, {
        type: "TRANSFERRED",
        date: d.transfer_date,
        referenceType: "TRANSFER",
        referenceId: id,
        description: `Transferred (${transferNo}): ${[
          t.from_location_name !== t.to_location_name ? `${t.from_location_name ?? "—"} → ${t.to_location_name ?? "—"}` : "",
          t.from_department_name !== t.to_department_name ? `${t.from_department_name ?? "—"} → ${t.to_department_name ?? "—"}` : "",
          t.from_custodian_name !== t.to_custodian_name ? `${t.from_custodian_name ?? "—"} → ${t.to_custodian_name ?? "—"}` : "",
        ]
          .filter(Boolean)
          .join(", ")}. Reason: ${d.reason}`,
      });
      return t;
    });
  },

  /** Cancels the latest transfer of its asset and moves the asset back. */
  async cancel(actor: FaActor, id: string): Promise<FaTransfer> {
    return withTransaction(async (c) => {
      const { rows } = await c.query(`SELECT * FROM fa_transfers WHERE company_id = $1 AND id = $2 FOR UPDATE`, [actor.companyId, id]);
      const t = rows[0];
      if (!t) throw new FixedAssetError("Transfer not found.", 404);
      if (t.status === "CANCELLED") throw new FixedAssetError("This transfer is already cancelled.", 409);
      const latest = await c.query(
        `SELECT id FROM fa_transfers WHERE asset_id = $1 AND status = 'COMPLETED' ORDER BY transfer_date DESC, created_at DESC LIMIT 1`,
        [t.asset_id],
      );
      if (latest.rows[0]?.id !== id) throw new FixedAssetError("Only the latest transfer of an asset can be cancelled.", 409);
      const asset = await c.query(`SELECT status FROM fa_assets WHERE id = $1 FOR UPDATE`, [t.asset_id]);
      if (asset.rows[0]?.status === "DISPOSED") throw new FixedAssetError("The asset has been disposed.", 409);

      await c.query(`UPDATE fa_transfers SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1`, [id]);
      await c.query(
        `UPDATE fa_assets SET location_id = $2, department_id = $3, custodian_employee_id = $4, updated_by = $5, updated_at = now() WHERE id = $1`,
        [t.asset_id, t.from_location_id, t.from_department_id, t.from_custodian_id, actor.userId],
      );
      await addHistory(c, actor, t.asset_id, {
        type: "TRANSFERRED",
        referenceType: "TRANSFER",
        referenceId: id,
        description: `Transfer ${t.transfer_no} cancelled; asset moved back.`,
      });
      return getOne(c, actor.companyId, id);
    });
  },
};
