// lib/services/finance/vat/vat-schema.ts
// VAT return tables, number series and permissions (scripts/sql/2026-12-31_vat_returns.sql),
// applied once per server start so the feature works before the script is run.

import { pool } from "@/lib/db";

let ready: Promise<void> | null = null;

const FALLBACK_SQL = `
CREATE TABLE IF NOT EXISTS vat_settings (
  company_id uuid PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  vrn text CHECK (vrn IS NULL OR vrn ~ '^[0-9]{9}$'),
  settlement_account_id uuid REFERENCES chart_of_accounts(id),
  hmrc_access_enc text, hmrc_refresh_enc text, hmrc_token_expires_at timestamptz, hmrc_refresh_expires_at timestamptz,
  hmrc_scope text, hmrc_connected_at timestamptz, hmrc_connected_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);
CREATE TABLE IF NOT EXISTS vat_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  return_no text NOT NULL,
  method text NOT NULL CHECK (method IN ('hmrc', 'other')),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'cancelled')),
  period_from date NOT NULL, period_to date NOT NULL, posting_date date NOT NULL,
  include_open_before boolean NOT NULL DEFAULT false,
  box1 numeric(16,2) NOT NULL DEFAULT 0, box2 numeric(16,2) NOT NULL DEFAULT 0, box3 numeric(16,2) NOT NULL DEFAULT 0,
  box4 numeric(16,2) NOT NULL DEFAULT 0, box5 numeric(16,2) NOT NULL DEFAULT 0, box6 numeric(16,2) NOT NULL DEFAULT 0,
  box7 numeric(16,2) NOT NULL DEFAULT 0, box8 numeric(16,2) NOT NULL DEFAULT 0, box9 numeric(16,2) NOT NULL DEFAULT 0,
  document_count integer NOT NULL DEFAULT 0,
  settlement_tx_id bigint NOT NULL,
  journal_id uuid REFERENCES journal_entries(id), journal_no text, reversal_journal_id uuid REFERENCES journal_entries(id),
  reference text, notes text,
  hmrc_period_key text, hmrc_period_start date, hmrc_period_end date, hmrc_processing_date timestamptz,
  hmrc_form_bundle_number text, hmrc_payment_indicator text, hmrc_charge_ref text, hmrc_receipt_id text,
  hmrc_correlation_id text, hmrc_response jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now(), submitted_by uuid, cancelled_at timestamptz, cancelled_by uuid,
  CHECK (period_to >= period_from),
  UNIQUE (company_id, return_no)
);
CREATE INDEX IF NOT EXISTS ix_vat_returns_list ON vat_returns (company_id, method, submitted_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_vat_returns_period_key ON vat_returns (company_id, hmrc_period_key) WHERE method = 'hmrc' AND status = 'submitted';
CREATE TABLE IF NOT EXISTS vat_return_documents (
  return_id uuid NOT NULL REFERENCES vat_returns(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  journal_id uuid NOT NULL,
  side text NOT NULL CHECK (side IN ('sales', 'purchases')),
  posting_date date NOT NULL, document_no text, document_type text,
  net_amount numeric(16,2) NOT NULL DEFAULT 0, vat_amount numeric(16,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (return_id, journal_id)
);
CREATE INDEX IF NOT EXISTS ix_vat_return_documents_company ON vat_return_documents (company_id, journal_id);
CREATE TABLE IF NOT EXISTS hmrc_oauth_states (
  state_hash text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL, return_to text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status)
SELECT 'vat_return', 'VAT Return', 'VR-', 1, 4, true WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = 'vat_return');
`;

const PERMISSIONS: [string, string][] = [
  ["view", "View submitted VAT returns"],
  ["post", "Submit VAT returns (online to HMRC or by other means), cancel them and change VAT return settings"],
];

async function ensurePermissions() {
  for (const [action, label] of PERMISSIONS) {
    const code = `vat_return.${action}`;
    const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
    if (exists.rowCount) continue;
    try {
      await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ('vat_return', $1, $2, $3)`, [action, code, label]);
    } catch {
      await pool.query(
        `INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), 'vat_return', $1, $2, $3) ON CONFLICT DO NOTHING`,
        [action, code, label],
      );
    }
  }
}

export function ensureVatSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const { rows } = await pool.query(`SELECT to_regclass('public.hmrc_oauth_states') IS NOT NULL AS ok`);
      if (!rows[0]?.ok) await pool.query(FALLBACK_SQL);
      await ensurePermissions();
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const seriesReady = new Set<string>();

/** The company's own VR- number series (created on first use, never shared). */
export async function ensureVatSeries(companyId: string): Promise<void> {
  await ensureVatSchema();
  if (seriesReady.has(companyId)) return;
  await pool.query(
    `INSERT INTO sequences (company_id, module, display_name, prefix, current_value, padding)
     VALUES ($1, 'vat_return', 'VAT Return', 'VR-', 0, 4) ON CONFLICT (company_id, module) DO NOTHING`,
    [companyId],
  );
  seriesReady.add(companyId);
}
