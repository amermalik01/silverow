// lib/services/data-migration/warehouse-import.service.ts
// Data Migration → Warehouses: saves rows into warehouses the way the warehouse screen does —
// the warehouse itself, plus its "<Name> Main" primary location carrying the same address.
//
// All-or-nothing (see shared.ts). Importing the same file again is safe: a warehouse is matched on
// its code and updated. Empty cells never wipe a value that is already saved.
// Warehouse codes are unique across every company on the system, not just this one.

import type { PoolClient } from "pg";

import { text } from "@/lib/import/values";
import {
  amount,
  date,
  email,
  moveNumberSeriesPast,
  oneOf,
  optionalYesNo,
  required,
  RowError,
  runAllOrNothing,
  SetupLookups,
  type ImportRunEvents,
  type ImportUser,
  type Values,
} from "@/lib/services/data-migration/shared";
import type { ImportResult, ImportRow } from "@/types/import";

export const WAREHOUSE_IMPORT_TARGETS = ["warehouses"] as const;
export type WarehouseImportTarget = (typeof WAREHOUSE_IMPORT_TARGETS)[number];

const TYPES = { Distribution: "DISTRIBUTION", Store: "STORE", Transit: "TRANSIT", "Cold Storage": "COLD_STORAGE" } as const;
type TypeLabel = keyof typeof TYPES;
const STATUSES = ["Active", "Inactive"] as const;
const DEFAULT_COUNTRY = "United Kingdom";

interface StorageType {
  id: string;
  code: string;
}

class Lookups extends SetupLookups {
  private storageTypes?: Map<string, StorageType>;

  /** A storage type by its code (AMBIENT) or name (Ambient Storage). */
  async storageType(value: string): Promise<StorageType> {
    if (!this.storageTypes) {
      const { rows } = await this.client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name FROM storage_types
          WHERE (company_id = $1 OR company_id IS NULL) AND deleted_at IS NULL AND COALESCE(status, 1) = 1`,
        [this.companyId],
      );
      this.storageTypes = new Map();
      for (const r of rows) {
        const type = { id: r.id, code: r.code };
        if (r.name) this.storageTypes.set(r.name.trim().toLowerCase(), type);
        if (r.code) this.storageTypes.set(r.code.trim().toLowerCase(), type);
      }
    }
    const found = this.storageTypes.get(value.trim().toLowerCase());
    if (!found) throw new RowError(`Storage Type "${value}" isn't set up. Use a code like AMBIENT or COLD, or leave it empty.`);
    return found;
  }
}

async function saveWarehouse(client: PoolClient, lookups: Lookups, user: ImportUser, values: Values): Promise<string> {
  const code = required(values, "Warehouse Code").trim();
  const name = required(values, "Warehouse Name").trim();
  const typeLabel = oneOf(text(values["Type"]), Object.keys(TYPES) as TypeLabel[], "Type");
  const statusLabel = oneOf(text(values["Status"]), STATUSES, "Status");
  const status = statusLabel === null ? null : statusLabel === "Active" ? 1 : 0;
  const storageValue = text(values["Storage Type"]);
  const storage = storageValue ? await lookups.storageType(storageValue) : null;
  const currencyCode = text(values["Currency"]);
  const currency = currencyCode ? await lookups.currency(currencyCode) : null;
  const isDefault = optionalYesNo(values, "Default Warehouse");

  // Codes are unique across all companies; say so plainly instead of failing on the database rule.
  const existing = await client.query<{ id: string; company_id: string; primary_location_id: string | null }>(
    `SELECT id, company_id, primary_location_id FROM warehouses WHERE UPPER(code) = UPPER($1) LIMIT 1`,
    [code],
  );
  const found = existing.rows[0];
  if (found && found.company_id !== user.companyId) {
    throw new RowError(
      `Warehouse code ${code} is already used by another company on this system. Warehouse codes must be different across all companies, so pick another code.`,
    );
  }

  const address = [
    text(values["Address Line 1"]),
    text(values["Address Line 2"]),
    text(values["City"]),
    text(values["County"]),
    text(values["Postcode"]),
    text(values["Country"]),
  ];
  // $3.. in the same order for insert and update
  const fields = [
    name,
    typeLabel ? TYPES[typeLabel] : null,
    status,
    storage?.id ?? null,
    storage?.code ?? null,
    currency,
    isDefault,
    ...address,
    text(values["Contact Person"]),
    text(values["Job Title"]),
    text(values["Telephone"]),
    text(values["Direct Line"]),
    text(values["Mobile"]),
    email(values, "Email"),
    text(values["Fax"]),
    optionalYesNo(values, "Email Dispatch Notes"),
    text(values["Unit of Measure"]),
    text(values["Cost Frequency"]),
    amount(values, "Cost"),
    date(values, "Start Date"),
    text(values["Comments"]),
  ];

  if (isDefault) {
    await client.query(
      `UPDATE warehouses SET is_default = FALSE, updated_at = NOW()
        WHERE company_id = $1 AND is_default AND UPPER(code) <> UPPER($2)`,
      [user.companyId, code],
    );
  }

  let warehouseId: string;
  let locationId: string | null;
  if (!found) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO warehouses (
         company_id, code, name, type, status, storage_type_id, warehouse_storage_type, currency_id, is_default,
         address_line_1, address_line_2, city, county, postcode, country,
         contact_person, job_title, telephone, direct_line, mobile, email, fax, e_dispatch_email,
         unit_of_measure, cost_frequency, cost, start_date, comments, created_at, updated_at
       ) VALUES (
         $1, $2, $3, COALESCE($4::warehouse_type_enum, 'DISTRIBUTION'), COALESCE($5, 1), $6, $7, $8, COALESCE($9, FALSE),
         $10, $11, $12, $13, $14, COALESCE($15, '${DEFAULT_COUNTRY}'),
         $16, $17, $18, $19, $20, $21, $22, COALESCE($23, FALSE),
         $24, $25, $26, $27, $28, NOW(), NOW()
       ) RETURNING id`,
      [user.companyId, code, ...fields],
    );
    warehouseId = rows[0].id;
    locationId = null;
  } else {
    await client.query(
      `UPDATE warehouses SET
         name = $3, type = COALESCE($4::warehouse_type_enum, type), status = COALESCE($5, status),
         storage_type_id = COALESCE($6, storage_type_id), warehouse_storage_type = COALESCE($7, warehouse_storage_type),
         currency_id = COALESCE($8, currency_id), is_default = COALESCE($9, is_default),
         address_line_1 = COALESCE($10, address_line_1), address_line_2 = COALESCE($11, address_line_2),
         city = COALESCE($12, city), county = COALESCE($13, county), postcode = COALESCE($14, postcode),
         country = COALESCE($15, country),
         contact_person = COALESCE($16, contact_person), job_title = COALESCE($17, job_title),
         telephone = COALESCE($18, telephone), direct_line = COALESCE($19, direct_line), mobile = COALESCE($20, mobile),
         email = COALESCE($21, email), fax = COALESCE($22, fax), e_dispatch_email = COALESCE($23, e_dispatch_email),
         unit_of_measure = COALESCE($24, unit_of_measure), cost_frequency = COALESCE($25, cost_frequency),
         cost = COALESCE($26, cost), start_date = COALESCE($27::date, start_date), comments = COALESCE($28, comments),
         updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [found.id, user.companyId, ...fields],
    );
    warehouseId = found.id;
    locationId = found.primary_location_id;
  }

  await savePrimaryLocation(client, user, warehouseId, locationId, name, address);
  return code;
}

/** The warehouse's "<Name> Main" location carries the same address, as the warehouse screen keeps it. */
async function savePrimaryLocation(
  client: PoolClient,
  user: ImportUser,
  warehouseId: string,
  locationId: string | null,
  name: string,
  address: (string | null)[],
) {
  const [line1, line2, city, county, postcode, country] = address;

  if (locationId) {
    await client.query(
      `UPDATE warehouse_locations SET
         address_line_1 = COALESCE($2, address_line_1), address_line_2 = COALESCE($3, address_line_2),
         city = COALESCE($4, city), county = COALESCE($5, county), postcode = COALESCE($6, postcode),
         country = COALESCE($7, country), updated_at = NOW()
       WHERE id = $1`,
      [locationId, line1, line2, city, county, postcode, country],
    );
    return;
  }

  // A warehouse already marked with a primary location (made elsewhere) keeps it.
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM warehouse_locations WHERE warehouse_id = $1 AND is_primary LIMIT 1`,
    [warehouseId],
  );
  let id = rows[0]?.id;
  if (!id) {
    const created = await client.query<{ id: string }>(
      `INSERT INTO warehouse_locations (
         warehouse_id, company_id, type, title, is_primary, status,
         address_line_1, address_line_2, city, county, postcode, country, created_at, updated_at
       ) VALUES ($1, $2, 'WAREHOUSE', $3, TRUE, 1, $4, $5, $6, $7, $8, COALESCE($9, '${DEFAULT_COUNTRY}'), NOW(), NOW())
       RETURNING id`,
      [warehouseId, user.companyId, `${name} Main`.slice(0, 255), line1, line2, city, county, postcode, country],
    );
    id = created.rows[0].id;
  }
  await client.query(`UPDATE warehouses SET primary_location_id = $2 WHERE id = $1`, [warehouseId, id]);
}

/** Saves the whole file: every row, or none (see shared.ts). */
export function importWarehouseRows(
  target: WarehouseImportTarget,
  rows: ImportRow[],
  user: ImportUser,
  events: ImportRunEvents,
): Promise<ImportResult> {
  return runAllOrNothing(target, rows, events, (client) => {
    const lookups = new Lookups(client, user.companyId);
    const savedCodes: string[] = [];
    return {
      save: async ({ values }) => {
        savedCodes.push(await saveWarehouse(client, lookups, user, values));
      },
      // The warehouse screen numbers WRH0001, WRH0002… although the series prefix is WH.
      finish: () => moveNumberSeriesPast(client, user.companyId, "warehouse", savedCodes, ["WRH"]),
    };
  });
}
