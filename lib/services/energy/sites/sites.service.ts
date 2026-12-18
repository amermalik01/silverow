// lib/services/energy/sites/sites.service.ts

import type { PoolClient, QueryResultRow } from "pg";
import { serviceStartFrom } from "@/lib/utils/energy-site-dates";
import { ensureBessFunctionText } from "@/lib/services/energy/setup-lists";
import { pool } from "@/lib/db";
import type { EnergySitePayload } from "@/lib/validations/energy-site.schema";

type DbRow = QueryResultRow & Record<string, unknown>;

export class SiteServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = "SiteServiceError";
  }
}

/* ---------------------------------------------------------------- site numbers */

/** Number series used for Site No. (Setup → Module Codes, prefix PE). */
const SITE_SEQUENCE = "energy_site";

let clientSiteNoColumn: Promise<void> | null = null;

/** Fields of meters, BESS units, services and payments the form has but the tables lacked. */
const CHILD_COLUMNS_SQL = `
ALTER TABLE energy_site_bess_units
  ADD COLUMN IF NOT EXISTS capacity_kw numeric(14,3),
  ADD COLUMN IF NOT EXISTS capacity_kwh numeric(14,3),
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS item_id uuid;
ALTER TABLE energy_site_services
  ADD COLUMN IF NOT EXISTS performed_by text,
  ADD COLUMN IF NOT EXISTS cost numeric(14,2),
  ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE energy_site_payments
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS status text,
  ADD COLUMN IF NOT EXISTS schedule_year integer,
  ADD COLUMN IF NOT EXISTS period_no integer,
  ADD COLUMN IF NOT EXISTS invoice_type text,
  ADD COLUMN IF NOT EXISTS invoice_id uuid,
  ADD COLUMN IF NOT EXISTS invoice_source text,
  ADD COLUMN IF NOT EXISTS invoice_no text;`;

/**
 * The form offers these values; when a column is an enum the missing values are added,
 * and a CHECK that limits the column is dropped (the API validates the values).
 */
const ALLOW_FORM_VALUES_SQL = `
DO $$
DECLARE
  spec record;
  v text;
  c record;
  dtype text;
  typ text;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('energy_site_services', 'service_type', ARRAY['PREVENTIVE','MAINTENANCE','REPAIR','INSPECTION','OTHER']),
      ('energy_site_meters', 'meter_type', ARRAY['IMPORT','EXPORT','IMPORT_EXPORT','GENERATION','OTHER']),
      ('energy_sites', 'bess_function', ARRAY['TRADING','UPS','PEAK_SHAVING','BACKUP','OTHER'])
    ) AS s(tbl, col, vals)
  LOOP
    SELECT data_type, udt_name INTO dtype, typ
      FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = spec.tbl AND column_name = spec.col;
    IF dtype = 'USER-DEFINED' THEN
      FOREACH v IN ARRAY spec.vals LOOP
        EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', typ, v);
      END LOOP;
    END IF;
    FOR c IN
      SELECT conname FROM pg_constraint
       WHERE conrelid = spec.tbl::regclass AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%' || spec.col || '%'
    LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', spec.tbl, c.conname);
    END LOOP;
  END LOOP;
END $$;`;

/**
 * Up to five meters per site (positions 1-5): replaces an older CHECK on position.
 * Same SQL as scripts/sql/2026-12-18_energy_site_bess_optimizer.sql.
 */
const METER_POSITIONS_SQL = `
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'energy_site_meters'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%position%'
       AND conname <> 'energy_site_meters_position_1_5'
  LOOP
    EXECUTE format('ALTER TABLE energy_site_meters DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'energy_site_meters_position_1_5') THEN
    ALTER TABLE energy_site_meters
      ADD CONSTRAINT energy_site_meters_position_1_5 CHECK (position BETWEEN 1 AND 5);
  END IF;
END $$;`;

/**
 * "BESS Brand / Model" was one text field: split it into bess_brand / bess_model
 * ("Tesla / Megapack 2" -> Tesla, Megapack 2; without a "/" it all goes to the brand).
 */
const SPLIT_BRAND_MODEL_SQL = `
DO $$
BEGIN
  UPDATE energy_sites
     SET bess_brand = NULLIF(TRIM(split_part(bess_brand_model, '/', 1)), ''),
         bess_model = CASE
           WHEN strpos(bess_brand_model, '/') > 0
             THEN NULLIF(TRIM(substr(bess_brand_model, strpos(bess_brand_model, '/') + 1)), '')
           ELSE bess_model
         END,
         bess_brand_model = NULL
   WHERE NULLIF(TRIM(bess_brand_model), '') IS NOT NULL;
EXCEPTION WHEN others THEN
  RAISE NOTICE 'BESS Brand / Model not split: %', SQLERRM;
END $$;`;

/** Every change of a site's Optimizer: old and new value, who and when. */
const OPTIMIZER_HISTORY_SQL = `
CREATE TABLE IF NOT EXISTS energy_site_optimizer_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  site_id uuid NOT NULL,
  previous_value text,
  new_value text,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS energy_site_optimizer_history_site_idx
  ON energy_site_optimizer_history (company_id, site_id, changed_at DESC);`;

/** Who saved the site (for the optimizer history). */
export type SiteChangedBy = { id?: string | null; name?: string | null };

async function recordOptimizerChange(
  client: PoolClient,
  companyId: string,
  siteId: string,
  previous: string | null,
  next: string | null,
  user?: SiteChangedBy,
) {
  const before = (previous ?? "").trim();
  const after = (next ?? "").trim();
  if (before === after) return;
  await client.query(
    `INSERT INTO energy_site_optimizer_history
       (company_id, site_id, previous_value, new_value, changed_by, changed_by_name)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [companyId, siteId, before || null, after || null, user?.id || null, user?.name || null],
  );
}

/** Adds 'kWh' to connection_unit when it is an enum, and drops any CHECK that limits it. */
const ALLOW_KWH_UNIT_SQL = `
DO $$
DECLARE
  c record;
  dtype text;
  typ text;
BEGIN
  SELECT data_type, udt_name INTO dtype, typ
    FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'energy_sites' AND column_name = 'connection_unit';
  IF dtype = 'USER-DEFINED' THEN
    EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', typ, 'kWh');
  END IF;
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'energy_sites'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%connection_unit%'
  LOOP
    EXECUTE format('ALTER TABLE energy_sites DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;`;

/**
 * The client's own site number lives in client_site_no (Site No. is generated).
 * Added here as well as in scripts/sql/2026-12-16_energy_site_numbers.sql, so the
 * screens work before the script has been run.
 */
function ensureClientSiteNoColumn(): Promise<void> {
  if (!clientSiteNoColumn) {
    clientSiteNoColumn = pool
      .query(
        `ALTER TABLE energy_sites
           ADD COLUMN IF NOT EXISTS client_site_no text,
           ADD COLUMN IF NOT EXISTS segment text,
           ADD COLUMN IF NOT EXISTS site_name text,
           ADD COLUMN IF NOT EXISTS site_latitude numeric(9,6),
           ADD COLUMN IF NOT EXISTS site_longitude numeric(9,6),
           ADD COLUMN IF NOT EXISTS lease_site_type text,
           ADD COLUMN IF NOT EXISTS occupation_basis text,
           ADD COLUMN IF NOT EXISTS go_live_date date,
           ADD COLUMN IF NOT EXISTS install_date date,
           ADD COLUMN IF NOT EXISTS commissioning_date date,
           ADD COLUMN IF NOT EXISTS optimizer text,
           ADD COLUMN IF NOT EXISTS service_start_date date,
           ADD COLUMN IF NOT EXISTS payment_frequency text,
           ADD COLUMN IF NOT EXISTS allow_partial_payments boolean,
           ADD COLUMN IF NOT EXISTS contract_amount numeric(14,2),
           ADD COLUMN IF NOT EXISTS payment_notes text,
           ADD COLUMN IF NOT EXISTS bess_function_trading text,
           ADD COLUMN IF NOT EXISTS bess_brand_model text,
           ADD COLUMN IF NOT EXISTS payment_party_type text,
           ADD COLUMN IF NOT EXISTS payment_party_id uuid,
           ADD COLUMN IF NOT EXISTS gsp_code text,
           ADD COLUMN IF NOT EXISTS bess_brand text,
           ADD COLUMN IF NOT EXISTS bess_model text`,
      )
      .then(() => pool.query(CHILD_COLUMNS_SQL))
      .then(() => pool.query(ALLOW_FORM_VALUES_SQL))
      // BESS Function holds the name from Setup › Energy now
      .then(() => ensureBessFunctionText())
      .then(() => pool.query(METER_POSITIONS_SQL))
      .then(() => pool.query(SPLIT_BRAND_MODEL_SQL))
      .then(() => pool.query(OPTIMIZER_HISTORY_SQL))
      // Connection sizes are always kWh now: let connection_unit hold 'kWh'
      .then(() => pool.query(ALLOW_KWH_UNIT_SQL))
      .then(() => undefined)
      .catch((error: unknown) => {
        clientSiteNoColumn = null;
        throw error;
      });
  }
  return clientSiteNoColumn;
}

/** Next Site No. (PE0001, ...), creating the company's number series on first use. */
async function nextSiteNo(client: PoolClient, companyId: string): Promise<string> {
  await client.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     VALUES ($1, $2, 'Energy Site', 'PE', 0, 4)
     ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId, SITE_SEQUENCE],
  );
  const { rows } = await client.query<{ code: string | null }>(
    `SELECT get_next_sequence($1, $2) AS code`,
    [companyId, SITE_SEQUENCE],
  );
  const code = rows[0]?.code;
  if (!code) throw new SiteServiceError("Could not generate the Site No. Check Setup › Module Codes.", 500);
  return code;
}

const asText = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

const asNumber = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

const asDate = (value: unknown): string =>
  value === null || value === undefined
    ? ""
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);

const nullable = (value: string): string | null =>
  value.trim() ? value.trim() : null;

const unitToDb = (value: string): string => {
  if (value === "KWH") return "kWh";
  if (value === "KW") return "kW";
  if (value === "KVA") return "kVA";
  return value;
};

const unitFromDb = (value: unknown): "KWH" | "KW" | "KVA" | "MW" | "MVA" => {
  if (value === "kWh" || value === null || value === undefined || value === "") return "KWH";
  if (value === "kVA") return "KVA";
  if (value === "MW") return "MW";
  if (value === "MVA") return "MVA";
  return "KW";
};

const derivePaymentStatus = (
  amount: number,
  paid: number,
): "PENDING" | "PARTIAL" | "PAID" => {
  if (paid <= 0) return "PENDING";
  return paid >= amount ? "PAID" : "PARTIAL";
};

async function assertChildOwnership(
  client: PoolClient,
  table: string,
  ids: string[],
  companyId: string,
  siteId: string,
): Promise<void> {
  if (ids.length === 0) return;

  const allowedTables = new Set([
    "energy_site_meters",
    "energy_site_bess_units",
    "energy_site_services",
    "energy_site_payments",
  ]);

  if (!allowedTables.has(table)) {
    throw new SiteServiceError("Invalid child table");
  }

  if (new Set(ids).size !== ids.length) {
    throw new SiteServiceError(`Duplicate child IDs in ${table}`);
  }

  const result = await client.query<{ id: string }>(
    `SELECT id FROM ${table}
     WHERE company_id = $1 AND site_id = $2
       AND id = ANY($3::uuid[])`,
    [companyId, siteId, ids],
  );

  if (result.rows.length !== ids.length) {
    throw new SiteServiceError(
      `One or more ${table} records do not belong to this site`,
      403,
    );
  }
}

async function syncChildren(
  client: PoolClient,
  companyId: string,
  siteId: string,
  payload: EnergySitePayload,
): Promise<void> {
  const { meters, bess_units, services, payment_schedules } = payload;

  await assertChildOwnership(
    client,
    "energy_site_meters",
    meters.flatMap((row) => (row.id ? [row.id] : [])),
    companyId,
    siteId,
  );
  await assertChildOwnership(
    client,
    "energy_site_bess_units",
    bess_units.flatMap((row) => (row.id ? [row.id] : [])),
    companyId,
    siteId,
  );
  await assertChildOwnership(
    client,
    "energy_site_services",
    services.flatMap((row) => (row.id ? [row.id] : [])),
    companyId,
    siteId,
  );
  await assertChildOwnership(
    client,
    "energy_site_payments",
    payment_schedules.flatMap((row) => (row.id ? [row.id] : [])),
    companyId,
    siteId,
  );

  // Meters: a site has at most five, at positions 1 (primary) to 5, and positions are
  // unique. Re-inserting them (with their own ids) avoids clashes when the primary meter
  // changes. (The old "position = -position" step broke the CHECK on position, and a failed
  // statement aborts the whole transaction, so saving any site with meters failed.)
  await client.query(
    `DELETE FROM energy_site_meters WHERE company_id = $1 AND site_id = $2`,
    [companyId, siteId],
  );

  const ordered = [...meters].sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  for (let index = 0; index < ordered.length; index++) {
    const meter = ordered[index];
    await client.query(
      `INSERT INTO energy_site_meters
        (id, company_id, site_id, position, mpan_no, meter_serial_no, meter_type)
       VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7)`,
      [
        meter.id || null,
        companyId,
        siteId,
        index + 1,
        meter.mpan_no,
        nullable(meter.meter_serial_no),
        meter.meter_type,
      ],
    );
  }

  const bessIds = bess_units.flatMap((row) => (row.id ? [row.id] : []));

  await client.query(
    `DELETE FROM energy_site_bess_units
     WHERE company_id = $1 AND site_id = $2
       AND NOT (id = ANY($3::uuid[]))`,
    [companyId, siteId, bessIds],
  );

  for (const unit of bess_units) {
    if (unit.id) {
      await client.query(
        `UPDATE energy_site_bess_units SET
          serial_no = $1, brand = $2, model = $3,
          allocation_date = $4,
          capacity_kw = $8, capacity_kwh = $9, notes = $10, item_id = $11
         WHERE id = $5 AND company_id = $6 AND site_id = $7`,
        [
          unit.serial_no,
          nullable(unit.brand),
          nullable(unit.model),
          unit.allocation_date || null,
          unit.id,
          companyId,
          siteId,
          unit.capacity_kw ?? null,
          unit.capacity_kwh ?? null,
          nullable(unit.notes ?? ""),
          unit.item_id || null,
        ],
      );
    } else {
      await client.query(
        `INSERT INTO energy_site_bess_units
          (company_id,site_id,serial_no,brand,model,allocation_date,
           capacity_kw,capacity_kwh,notes,item_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          companyId,
          siteId,
          unit.serial_no,
          nullable(unit.brand),
          nullable(unit.model),
          unit.allocation_date || null,
          unit.capacity_kw ?? null,
          unit.capacity_kwh ?? null,
          nullable(unit.notes ?? ""),
          unit.item_id || null,
        ],
      );
    }
  }

  const serviceIds = services.flatMap((row) => (row.id ? [row.id] : []));

  await client.query(
    `DELETE FROM energy_site_services
     WHERE company_id = $1 AND site_id = $2
       AND NOT (id = ANY($3::uuid[]))`,
    [companyId, siteId, serviceIds],
  );

  for (const service of services) {
    const values = [
      service.service_date,
      service.service_type,
      service.description,
      nullable(service.documentation_url),
      service.next_service_date || null,
      nullable(service.performed_by ?? ""),
      service.cost ?? null,
      service.status,
    ];

    if (service.id) {
      await client.query(
        `UPDATE energy_site_services SET
          service_date=$1, service_type=$2,
          description=$3, document_url=$4,
          next_service_date=$5,
          performed_by=$6, cost=$7, status=$8
         WHERE id=$9 AND company_id=$10 AND site_id=$11`,
        [...values, service.id, companyId, siteId],
      );
    } else {
      await client.query(
        `INSERT INTO energy_site_services
          (company_id,site_id,service_date,service_type,
           description,document_url,next_service_date,
           performed_by,cost,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [companyId, siteId, ...values],
      );
    }
  }

  const paymentIds = payment_schedules.flatMap((row) =>
    row.id ? [row.id] : [],
  );

  await client.query(
    `DELETE FROM energy_site_payments
     WHERE company_id = $1 AND site_id = $2
       AND NOT (id = ANY($3::uuid[]))`,
    [companyId, siteId, paymentIds],
  );

  for (const payment of payment_schedules) {
    const values = [
      payment.due_date,
      payment.amount,
      payment.paid_amount,
      payment.paid_date || null,
      nullable(payment.reference_no),
      nullable(payment.description ?? ""),
      payment.status,
      payment.schedule_year ?? (payment.due_date ? Number(payment.due_date.slice(0, 4)) : null),
      payment.period_no ?? null,
      payment.invoice_type || null,
      payment.invoice_id || null,
      payment.invoice_id ? payment.invoice_source || null : null,
      payment.invoice_id ? payment.invoice_no || null : null,
    ];

    if (payment.id) {
      await client.query(
        `UPDATE energy_site_payments SET
          due_date=$1, amount=$2, paid_amount=$3,
          paid_date=$4, reference=$5,
          description=$6, status=$7,
          schedule_year=$8, period_no=$9,
          invoice_type=$10, invoice_id=$11, invoice_source=$12, invoice_no=$13
         WHERE id=$14 AND company_id=$15 AND site_id=$16`,
        [...values, payment.id, companyId, siteId],
      );
    } else {
      await client.query(
        `INSERT INTO energy_site_payments
          (company_id,site_id,due_date,amount,paid_amount,
           paid_date,reference,description,status,
           schedule_year,period_no,invoice_type,invoice_id,invoice_source,invoice_no)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [companyId, siteId, ...values],
      );
    }
  }
}

function siteValues(companyId: string, payload: EnergySitePayload): unknown[] {
  const site = payload.site;

  // BESS Brand and Model are site-level fields; BESS allocations are stored separately.
  // Service Start Date is the Commissioning Date + 6 months when there is one.
  const serviceStart = site.commissioning_date
    ? serviceStartFrom(site.commissioning_date)
    : site.service_start_date || "";

  return [
    companyId,
    site.site_no,
    nullable(site.gsp_uk),
    nullable(site.distributor_network_operator),
    site.connection_size,
    site.connection_size_approved,
    // Energy sites always use kWh
    unitToDb("KWH"),
    nullable(site.bess_brand ?? ""),
    nullable(site.bess_model ?? ""),
    payload.bess_units[0]?.capacity_kw ?? null,
    nullable(site.bess_function ?? ""),
    site.ups_enabled,
    site.service_interval_months,
    nullable(site.service_notes),
    "QUARTERLY",
    site.payment_currency,
    site.status,
    nullable(site.client_site_no ?? ""),
    nullable(site.segments ?? ""),
    nullable(site.site_name ?? ""),
    site.site_latitude ?? null,
    site.site_longitude ?? null,
    nullable(site.lease_site_type ?? ""),
    nullable(site.occupation_basis ?? ""),
    site.go_live_date || null,
    site.install_date || null,
    site.commissioning_date || null,
    nullable(site.optimizer ?? ""),
    serviceStart || null,
    site.payment_frequency,
    site.allow_partial_payments,
    site.contract_amount ?? null,
    nullable(site.payment_notes ?? ""),
    nullable(site.bess_function_trading ?? ""),
    // Old combined field: split into bess_brand / bess_model
    null,
    site.payment_party_type || null,
    site.payment_party_type && site.payment_party_id ? site.payment_party_id : null,
    nullable(site.gsp_code ?? ""),
  ];
}

function mapSite(row: DbRow): Record<string, unknown> {
  return {
    id: row.id,
    company_id: row.company_id,
    site_no: asText(row.site_no),
    client_site_no: asText(row.client_site_no),
    site_name: asText(row.site_name),
    site_latitude: asNumber(row.site_latitude),
    site_longitude: asNumber(row.site_longitude),
    lease_site_type: asText(row.lease_site_type),
    occupation_basis: asText(row.occupation_basis),
    go_live_date: asDate(row.go_live_date),
    install_date: asDate(row.install_date),
    commissioning_date: asDate(row.commissioning_date),
    optimizer: asText(row.optimizer),
    gsp_uk: asText(row.gsp_uk),
    gsp_code: asText(row.gsp_code),
    distributor_network_operator: asText(row.distributor_network_operator),
    segments: asText(row.segment),
    connection_size: asNumber(row.connection_size),
    connection_size_approved: asNumber(row.connection_size_approved),
    connection_size_unit: unitFromDb(row.connection_unit),
    bess_brand: asText(row.bess_brand),
    bess_model: asText(row.bess_model),
    bess_brand_model:
      asText(row.bess_brand_model) ||
      [row.bess_brand, row.bess_model].filter(Boolean).join(" - "),
    bess_function_trading: asText(row.bess_function_trading),
    bess_function: asText(row.bess_function),
    ups_enabled: row.ups === true,
    status: Number(row.status),
    service_interval_months: asNumber(row.service_interval_months),
    service_start_date: asDate(row.service_start_date),
    service_notes: asText(row.service_documentation),
    payment_frequency: asText(row.payment_frequency) || "QUARTERLY",
    payment_party_type: asText(row.payment_party_type),
    payment_party_id: asText(row.payment_party_id),
    payment_party_code: asText(row.payment_party_code),
    payment_party_name: asText(row.payment_party_name),
    allow_partial_payments: row.allow_partial_payments === false ? false : true,
    payment_currency: asText(row.payment_currency).trim(),
    contract_amount: asNumber(row.contract_amount),
    payment_notes: asText(row.payment_notes),
  };
}

export class EnergySiteService {
  static async get(companyId: string, siteId: string) {
    await ensureClientSiteNoColumn();
    const client = await pool.connect();

    try {
      const siteResult = await client.query<DbRow>(
        `SELECT s.*,
                pp.name AS payment_party_name,
                CASE WHEN s.payment_party_type = 'SUPPLIER' THEN pp.supplier_code ELSE pp.customer_code END
                  AS payment_party_code
           FROM energy_sites s
           LEFT JOIN parties pp ON pp.id = s.payment_party_id AND pp.company_id = s.company_id
         WHERE s.id=$1 AND s.company_id=$2 AND s.deleted_at IS NULL`,
        [siteId, companyId],
      );

      const row = siteResult.rows[0];
      if (!row) {
        throw new SiteServiceError("Site not found", 404);
      }

      const [meters, bess, services, payments] = await Promise.all([
        client.query<DbRow>(
          `SELECT * FROM energy_site_meters
           WHERE company_id=$1 AND site_id=$2
           ORDER BY position`,
          [companyId, siteId],
        ),
        client.query<DbRow>(
          `SELECT b.*, i.item_code, i.name AS item_name
             FROM energy_site_bess_units b
             LEFT JOIN items i ON i.id = b.item_id AND i.company_id = b.company_id
           WHERE b.company_id=$1 AND b.site_id=$2
           ORDER BY b.allocation_date NULLS LAST, b.id`,
          [companyId, siteId],
        ),
        client.query<DbRow>(
          `SELECT * FROM energy_site_services
           WHERE company_id=$1 AND site_id=$2
           ORDER BY service_date DESC, id`,
          [companyId, siteId],
        ),
        client.query<DbRow>(
          `SELECT * FROM energy_site_payments
           WHERE company_id=$1 AND site_id=$2
           ORDER BY schedule_year NULLS FIRST, due_date, period_no NULLS LAST, id`,
          [companyId, siteId],
        ),
      ]);

      return {
        site: mapSite(row),
        meters: meters.rows.map((meter) => ({
          id: meter.id,
          mpan_no: asText(meter.mpan_no),
          meter_serial_no: asText(meter.meter_serial_no),
          meter_type: asText(meter.meter_type) || "IMPORT",
          is_primary: Number(meter.position) === 1,
        })),
        bess_units: bess.rows.map((unit) => ({
          id: unit.id,
          brand: asText(unit.brand),
          model: asText(unit.model),
          serial_no: asText(unit.serial_no),
          capacity_kw: asNumber(unit.capacity_kw),
          capacity_kwh: asNumber(unit.capacity_kwh),
          allocation_date: asDate(unit.allocation_date),
          notes: asText(unit.notes),
          item_id: asText(unit.item_id) || null,
          item_code: asText(unit.item_code) || null,
          item_name: asText(unit.item_name) || null,
        })),
        services: services.rows.map((service) => ({
          id: service.id,
          service_type: service.service_type,
          service_date: asDate(service.service_date),
          next_service_date: asDate(service.next_service_date),
          description: asText(service.description),
          documentation_url: asText(service.document_url),
          performed_by: asText(service.performed_by),
          cost: asNumber(service.cost),
          status: asText(service.status) || "SCHEDULED",
        })),
        payment_schedules: payments.rows.map((payment) => {
          const amount = Number(payment.amount);
          const paid = Number(payment.paid_amount);

          return {
            id: payment.id,
            description: asText(payment.description),
            due_date: asDate(payment.due_date),
            amount,
            paid_amount: paid,
            // Stored status (Overdue / Cancelled can be chosen), else worked out from the amounts
            status: asText(payment.status) || derivePaymentStatus(amount, paid),
            reference_no: asText(payment.reference),
            paid_date: asDate(payment.paid_date),
            schedule_year:
              payment.schedule_year !== null && payment.schedule_year !== undefined
                ? Number(payment.schedule_year)
                : payment.due_date
                  ? Number(asDate(payment.due_date).slice(0, 4))
                  : null,
            period_no: payment.period_no === null || payment.period_no === undefined ? null : Number(payment.period_no),
            invoice_type: asText(payment.invoice_type),
            invoice_id: asText(payment.invoice_id) || null,
            invoice_source: asText(payment.invoice_source) || null,
            invoice_no: asText(payment.invoice_no) || null,
          };
        }),
      };
    } finally {
      client.release();
    }
  }

  static async create(companyId: string, payload: EnergySitePayload, user?: SiteChangedBy) {
    await ensureClientSiteNoColumn();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const values = siteValues(companyId, payload);
      // Site No. always comes from the number series
      const siteNo = await nextSiteNo(client, companyId);
      values[1] = siteNo;

      const result = await client.query<{ id: string }>(
        `INSERT INTO energy_sites (
          company_id, site_no, gsp_uk,
          distributor_network_operator, connection_size,
          connection_size_approved, connection_unit,
          bess_brand, bess_model, bess_capacity_kw,
          bess_function, ups, service_interval_months,
          service_documentation, payment_terms,
          payment_currency, status, client_site_no, segment, site_name,
          site_latitude, site_longitude, lease_site_type, occupation_basis,
          go_live_date, install_date, commissioning_date, optimizer,
          service_start_date, payment_frequency, allow_partial_payments,
          contract_amount, payment_notes, bess_function_trading, bess_brand_model,
          payment_party_type, payment_party_id, gsp_code
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          $11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
          $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,
          $31,$32,$33,$34,$35,$36,$37,$38
        ) RETURNING id`,
        values,
      );

      const id = result.rows[0].id;

      await recordOptimizerChange(client, companyId, id, null, payload.site.optimizer ?? null, user);
      await syncChildren(client, companyId, id, payload);
      await client.query("COMMIT");

      return { id, site_no: siteNo };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  static async update(
    companyId: string,
    siteId: string,
    payload: EnergySitePayload,
    user?: SiteChangedBy,
  ) {
    await ensureClientSiteNoColumn();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const values = siteValues(companyId, payload);

      // Current optimizer, for the history
      const before = await client.query<{ optimizer: string | null }>(
        `SELECT optimizer FROM energy_sites
          WHERE company_id = $1 AND id = $2 AND deleted_at IS NULL
          FOR UPDATE`,
        [companyId, siteId],
      );

      const result = await client.query<{ id: string }>(
        `UPDATE energy_sites SET
          site_no=COALESCE(NULLIF($2::text, ''), site_no), gsp_uk=$3,
          distributor_network_operator=$4,
          connection_size=$5,
          connection_size_approved=$6,
          connection_unit=$7,
          bess_brand=$8,
          bess_model=$9,
          bess_capacity_kw=$10,
          bess_function=$11,
          ups=$12,
          service_interval_months=$13,
          service_documentation=$14,
          payment_terms=$15,
          payment_currency=$16,
          status=$17,
          client_site_no=$18,
          segment=$19,
          site_name=$20,
          site_latitude=$21,
          site_longitude=$22,
          lease_site_type=$23,
          occupation_basis=$24,
          go_live_date=$25,
          install_date=$26,
          commissioning_date=$27,
          optimizer=$28,
          service_start_date=$29,
          payment_frequency=$30,
          allow_partial_payments=$31,
          contract_amount=$32,
          payment_notes=$33,
          bess_function_trading=$34,
          bess_brand_model=$35,
          payment_party_type=$36,
          payment_party_id=$37,
          gsp_code=$38,
          updated_at=NOW()
         WHERE company_id=$1 AND id=$39
           AND deleted_at IS NULL
         RETURNING id`,
        [...values, siteId],
      );

      if (!result.rows[0]) {
        throw new SiteServiceError("Site not found", 404);
      }

      await recordOptimizerChange(
        client,
        companyId,
        siteId,
        before.rows[0]?.optimizer ?? null,
        payload.site.optimizer ?? null,
        user,
      );
      await syncChildren(client, companyId, siteId, payload);
      await client.query("COMMIT");

      return { id: siteId };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /** Optimizer changes for a site, newest first. */
  static async optimizerHistory(companyId: string, siteId: string) {
    await ensureClientSiteNoColumn();
    const result = await pool.query(
      `SELECT h.id, h.previous_value, h.new_value, h.changed_at,
              COALESCE(NULLIF(h.changed_by_name, ''), u.name, u.email, 'Unknown user') AS changed_by_name
         FROM energy_site_optimizer_history h
         LEFT JOIN users u ON u.id = h.changed_by
        WHERE h.company_id = $1 AND h.site_id = $2
        ORDER BY h.changed_at DESC`,
      [companyId, siteId],
    );
    return result.rows.map((r) => ({
      id: String(r.id),
      previous_value: r.previous_value ? String(r.previous_value) : "",
      new_value: r.new_value ? String(r.new_value) : "",
      changed_by_name: String(r.changed_by_name),
      changed_at: r.changed_at instanceof Date ? r.changed_at.toISOString() : String(r.changed_at),
    }));
  }

  static async updateStatus(companyId: string, siteId: string, status: 0 | 1) {
    const result = await pool.query<{ id: string; status: number }>(
      `UPDATE energy_sites SET status=$3, updated_at=NOW()
       WHERE company_id=$1 AND id=$2 AND deleted_at IS NULL
       RETURNING id,status`,
      [companyId, siteId, status],
    );

    if (!result.rows[0]) {
      throw new SiteServiceError("Site not found", 404);
    }

    return result.rows[0];
  }

  static async delete(companyId: string, siteId: string) {
    const result = await pool.query<{ id: string }>(
      `UPDATE energy_sites
       SET deleted_at=NOW(), updated_at=NOW(), status=0
       WHERE company_id=$1 AND id=$2 AND deleted_at IS NULL
       RETURNING id`,
      [companyId, siteId],
    );

    if (!result.rows[0]) {
      throw new SiteServiceError("Site not found", 404);
    }

    return result.rows[0];
  }

  static async getPaginated(
    companyId: string,
    options: {
      page: number;
      limit: number;
      search: string;
      sortBy: string;
      sortOrder: "ASC" | "DESC";
      status?: number;
    },
  ) {
    await ensureClientSiteNoColumn();
    const page = Math.max(1, options.page);
    const limit = Math.min(200, Math.max(1, options.limit));
    const offset = (page - 1) * limit;

    const sortColumns: Record<string, string> = {
      site_no: "s.site_no",
      site_name: "s.site_name",
      client_site_no: "s.client_site_no",
      gsp_uk: "s.gsp_uk",
      distributor_network_operator: "s.distributor_network_operator",
      connection_size: "s.connection_size",
      connection_size_approved: "s.connection_size_approved",
      status: "s.status",
      created_at: "s.created_at",
    };

    const sortColumn = sortColumns[options.sortBy] ?? "s.created_at";

    const values: (string | number)[] = [companyId];
    const conditions = ["s.company_id = $1", "s.deleted_at IS NULL"];

    if (options.search.trim()) {
      values.push(`%${options.search.trim()}%`);
      const index = values.length;

      conditions.push(`(
        s.site_no ILIKE $${index}
        OR s.client_site_no ILIKE $${index}
        OR s.site_name ILIKE $${index}
        OR s.gsp_uk ILIKE $${index}
        OR s.distributor_network_operator ILIKE $${index}
        OR s.bess_brand ILIKE $${index}
        OR s.bess_model ILIKE $${index}
        OR EXISTS (
          SELECT 1 FROM energy_site_meters sm
          WHERE sm.company_id = s.company_id
            AND sm.site_id = s.id
            AND sm.mpan_no ILIKE $${index}
        )
      )`);
    }

    if (options.status === 0 || options.status === 1) {
      values.push(options.status);
      conditions.push(`s.status = $${values.length}`);
    }

    const where = conditions.join(" AND ");

    const countResult = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM energy_sites s
       WHERE ${where}`,
      values,
    );

    const totalRows = Number(countResult.rows[0]?.total ?? 0);

    const queryValues = [...values, limit, offset];
    const limitParam = values.length + 1;
    const offsetParam = values.length + 2;

    const result = await pool.query(
      `SELECT
        s.id,
        s.site_no,
        s.client_site_no,
        s.site_name,
        s.gsp_uk,
        s.distributor_network_operator,
        s.connection_size,
        s.connection_size_approved,
        CONCAT_WS(' - ', s.bess_brand, s.bess_model)
          AS bess_brand_model,
        CASE
          WHEN s.bess_function = 'TRADING' THEN 'Trading'
          ELSE s.bess_function
        END AS bess_function_trading,
        s.segment AS segments,
        s.status,
        (
          SELECT COUNT(*)::integer
          FROM energy_site_meters m
          WHERE m.company_id = s.company_id
            AND m.site_id = s.id
        ) AS meter_count,
        (
          SELECT COUNT(*)::integer
          FROM energy_site_bess_units b
          WHERE b.company_id = s.company_id
            AND b.site_id = s.id
        ) AS bess_unit_count,
        (
          SELECT m.mpan_no
          FROM energy_site_meters m
          WHERE m.company_id = s.company_id
            AND m.site_id = s.id
          ORDER BY m.position
          LIMIT 1
        ) AS mpan_no
       FROM energy_sites s
       WHERE ${where}
       ORDER BY ${sortColumn} ${options.sortOrder}, s.id ASC
       LIMIT $${limitParam}
       OFFSET $${offsetParam}`,
      queryValues,
    );

    return {
      rows: result.rows,
      totalRows,
      page,
      limit,
      totalPages: Math.ceil(totalRows / limit),
    };
  }
}
