// lib/services/rebates/rebate-report.service.ts
//
// Reports › Customer Rebate (SALES) and Supplier Rebate (PURCHASE).
// Rebates earned in a period, grouped party → agreement → invoice lines, with what has been
// settled and what is still outstanding. Amounts are in the company's base currency.
//
// Permissions (Setup › Roles): "Customer Rebate Report" and "Supplier Rebate Report",
// each with View and Export. Company admins always pass.

import { pool } from "@/lib/db";
import { RebateError } from "./rebate.service";
import { ensureRebateEarnedSchema } from "./rebate-posting.service";

export type RebateSide = "SALES" | "PURCHASE";
export type RebateReportStatus = "EARNED" | "SETTLED" | "ALL";

export const REBATE_REPORT_MODULE: Record<RebateSide, string> = {
  SALES: "rpt_customer_rebate",
  PURCHASE: "rpt_supplier_rebate",
};

export const REBATE_REPORT_PERMISSION = {
  SALES: { view: "rpt_customer_rebate.view", export: "rpt_customer_rebate.export" },
  PURCHASE: { view: "rpt_supplier_rebate.view", export: "rpt_supplier_rebate.export" },
} as const;

export type RebateReportFilters = {
  side: RebateSide;
  from: string;
  to: string;
  partyIds: string[];
  status: RebateReportStatus;
};

export type RebateReportLine = {
  id: string;
  document_type: string;
  document_no: string;
  posting_date: string;
  item_code: string;
  item_name: string;
  quantity: number;
  line_value: number;
  rate: number | null;
  rebate: number;
  settled: number;
  outstanding: number;
  settled_document_no: string | null;
};

export type RebateReportAgreement = {
  rebate_id: string;
  rebate_no: string;
  name: string;
  status: string;
  start_date: string;
  end_date: string;
  /** "All items", category names or item codes. */
  applies_to: string;
  scope: string;
  /** "Percentage", "Fixed per unit", "Tiered". */
  type_label: string;
  /** e.g. "5%", "1.50 per unit", "3 tiers". */
  value_label: string;
  earned: number;
  settled: number;
  outstanding: number;
  lines: RebateReportLine[];
};

export type RebateReportParty = {
  party_id: string;
  party_code: string;
  party_name: string;
  earned: number;
  settled: number;
  outstanding: number;
  agreements: RebateReportAgreement[];
};

export type RebateReportResult = {
  side: RebateSide;
  from: string;
  to: string;
  status: RebateReportStatus;
  currencyCode: string;
  summary: { earned: number; settled: number; outstanding: number; activeAgreements: number; parties: number; lines: number };
  parties: RebateReportParty[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export function parseRebateReportFilters(body: unknown): RebateReportFilters {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const side = b.side === "PURCHASE" ? "PURCHASE" : b.side === "SALES" ? "SALES" : null;
  if (!side) throw new RebateError("Choose the customer or supplier rebate report.", 422);
  const from = String(b.from ?? "");
  const to = String(b.to ?? "");
  if (!DATE.test(from) || !DATE.test(to)) throw new RebateError("Choose the From and To dates.", 422);
  if (from > to) throw new RebateError("The From date must be on or before the To date.", 422);
  const partyIds = Array.isArray(b.partyIds) ? b.partyIds.filter((x): x is string => typeof x === "string" && UUID.test(x)) : [];
  if (partyIds.length > 500) throw new RebateError("Choose up to 500 parties.", 422);
  const status = b.status === "EARNED" || b.status === "SETTLED" ? b.status : "ALL";
  return { side, from, to, partyIds, status };
}

function valueText(priceType: string, method: string, value: number, tiers: number): { type: string; value: string } {
  const type = method === "TIERED" ? "Tiered" : priceType === "PERCENTAGE" ? "Percentage" : "Fixed per unit";
  if (method === "TIERED") return { type, value: `${tiers} tier${tiers === 1 ? "" : "s"} (${priceType === "PERCENTAGE" ? "%" : "per unit"})` };
  return {
    type,
    value:
      priceType === "PERCENTAGE"
        ? `${Number(value.toFixed(4))}%`
        : `${value.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} per unit`,
  };
}

function listText(names: string[], max = 4): string {
  if (!names.length) return "—";
  return names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} +${names.length - max} more`;
}

export const RebateReportService = {
  async run(companyId: string, f: RebateReportFilters): Promise<RebateReportResult> {
    await ensureRebateEarnedSchema();

    const base = await pool.query<{ code: string }>(
      `SELECT c.code FROM company_currencies cc JOIN currencies c ON c.id = cc.currency_id WHERE cc.company_id = $1 AND cc.is_base = true LIMIT 1`,
      [companyId],
    );
    const currencyCode = base.rows[0]?.code || "GBP";

    const params: unknown[] = [companyId, f.side, f.from, f.to];
    let where = `rt.company_id = $1 AND rt.rebate_type = $2 AND rt.posting_date BETWEEN $3::date AND $4::date`;
    if (f.partyIds.length) {
      params.push(f.partyIds);
      where += ` AND rt.party_id::text = ANY($${params.length}::text[])`;
    }
    if (f.status === "SETTLED") where += ` AND rt.status = 'SETTLED'`;
    if (f.status === "EARNED") where += ` AND rt.status <> 'SETTLED'`;

    const { rows } = await pool.query(
      `SELECT rt.id::text AS id, rt.party_id::text AS party_id, rt.rebate_id::text AS rebate_id,
              rt.source_document_type AS document_type, COALESCE(rt.document_no, '') AS document_no,
              to_char(rt.posting_date, 'YYYY-MM-DD') AS posting_date,
              COALESCE(i.item_code, '') AS item_code, COALESCE(i.name, '') AS item_name,
              rt.quantity, rt.rebate_rate, rt.status, rt.settled_document_no,
              COALESCE(rt.base_amount_lcy, rt.base_amount * COALESCE(rt.exchange_rate, 1)) AS line_value,
              COALESCE(rt.rebate_amount_lcy, rt.rebate_amount * COALESCE(rt.exchange_rate, 1)) AS rebate,
              COALESCE(p.${f.side === "SALES" ? "customer_code" : "supplier_code"}, '') AS party_code, COALESCE(p.name, '') AS party_name
         FROM rebate_transactions rt
         LEFT JOIN items i ON i.id = rt.item_id
         LEFT JOIN parties p ON p.id = rt.party_id
        WHERE ${where}
        ORDER BY lower(p.name), rt.party_id, rt.rebate_id, rt.posting_date, rt.document_no`,
      params,
    );

    // Agreement details for the agreements in the result
    const rebateIds = [...new Set(rows.map((r) => String(r.rebate_id)))];
    const agreements = new Map<string, Omit<RebateReportAgreement, "earned" | "settled" | "outstanding" | "lines">>();
    if (rebateIds.length) {
      const a = await pool.query(
        `SELECT ra.id::text AS id, ra.rebate_no, ra.name, ra.status, ra.scope, ra.price_type, ra.calculation_method, ra.rebate_value,
                to_char(ra.start_date, 'YYYY-MM-DD') AS start_date, to_char(ra.end_date, 'YYYY-MM-DD') AS end_date,
                (SELECT COUNT(*) FROM rebate_tiers t WHERE t.rebate_id = ra.id)::int AS tiers,
                COALESCE((SELECT array_agg(COALESCE(ic.name, ic.code) ORDER BY ic.name) FROM rebate_categories rc JOIN item_categories ic ON ic.id = rc.category_id WHERE rc.rebate_id = ra.id), '{}') AS categories,
                COALESCE((SELECT array_agg(COALESCE(it.item_code, it.name) ORDER BY it.item_code) FROM rebate_items ri JOIN items it ON it.id = ri.item_id WHERE ri.rebate_id = ra.id), '{}') AS items
           FROM rebate_agreements ra
          WHERE ra.company_id = $1 AND ra.id::text = ANY($2::text[])`,
        [companyId, rebateIds],
      );
      for (const r of a.rows) {
        const v = valueText(String(r.price_type), String(r.calculation_method), num(r.rebate_value), num(r.tiers));
        agreements.set(String(r.id), {
          rebate_id: String(r.id),
          rebate_no: String(r.rebate_no ?? ""),
          name: String(r.name ?? ""),
          status: String(r.status ?? ""),
          start_date: String(r.start_date ?? ""),
          end_date: String(r.end_date ?? ""),
          scope: String(r.scope),
          applies_to:
            r.scope === "UNIVERSAL" ? "All items" : r.scope === "CATEGORY" ? `Categories: ${listText(r.categories ?? [])}` : `Items: ${listText(r.items ?? [])}`,
          type_label: v.type,
          value_label: v.value,
        });
      }
    }

    const parties = new Map<string, RebateReportParty>();
    for (const r of rows) {
      const partyId = String(r.party_id);
      let party = parties.get(partyId);
      if (!party) {
        party = { party_id: partyId, party_code: String(r.party_code), party_name: String(r.party_name || "Unknown"), earned: 0, settled: 0, outstanding: 0, agreements: [] };
        parties.set(partyId, party);
      }
      const rebateId = String(r.rebate_id);
      let agreement = party.agreements.find((x) => x.rebate_id === rebateId);
      if (!agreement) {
        const info = agreements.get(rebateId) ?? {
          rebate_id: rebateId,
          rebate_no: "",
          name: "Deleted agreement",
          status: "",
          start_date: "",
          end_date: "",
          scope: "",
          applies_to: "—",
          type_label: "—",
          value_label: "—",
        };
        agreement = { ...info, earned: 0, settled: 0, outstanding: 0, lines: [] };
        party.agreements.push(agreement);
      }
      const rebate = r2(num(r.rebate));
      const settled = r.status === "SETTLED" ? rebate : 0;
      const line: RebateReportLine = {
        id: String(r.id),
        document_type: String(r.document_type),
        document_no: String(r.document_no),
        posting_date: String(r.posting_date),
        item_code: String(r.item_code),
        item_name: String(r.item_name),
        quantity: num(r.quantity),
        line_value: r2(num(r.line_value)),
        rate: r.rebate_rate === null || r.rebate_rate === undefined ? null : num(r.rebate_rate),
        rebate,
        settled,
        outstanding: r2(rebate - settled),
        settled_document_no: (r.settled_document_no as string | null) ?? null,
      };
      agreement.lines.push(line);
      agreement.earned = r2(agreement.earned + rebate);
      agreement.settled = r2(agreement.settled + settled);
      agreement.outstanding = r2(agreement.outstanding + line.outstanding);
      party.earned = r2(party.earned + rebate);
      party.settled = r2(party.settled + settled);
      party.outstanding = r2(party.outstanding + line.outstanding);
    }

    // Active agreements in the period (for the selected parties)
    const aParams: unknown[] = [companyId, f.side, f.from, f.to];
    let aWhere = `company_id = $1 AND rebate_type = $2 AND status = 'ACTIVE' AND deleted_at IS NULL AND start_date <= $4::date AND end_date >= $3::date`;
    if (f.partyIds.length) {
      aParams.push(f.partyIds);
      aWhere += ` AND party_id::text = ANY($5::text[])`;
    }
    const active = await pool.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM rebate_agreements WHERE ${aWhere}`, aParams);

    const list = [...parties.values()];
    const sum = (k: "earned" | "settled" | "outstanding") => r2(list.reduce((s, p) => s + p[k], 0));
    return {
      side: f.side,
      from: f.from,
      to: f.to,
      status: f.status,
      currencyCode,
      summary: {
        earned: sum("earned"),
        settled: sum("settled"),
        outstanding: sum("outstanding"),
        activeAgreements: num(active.rows[0]?.n),
        parties: list.length,
        lines: rows.length,
      },
      parties: list,
    };
  },
};

/* ------------------------------------------------------------------ permission */

let permissionReady: Promise<void> | null = null;

/** Registers "Customer / Supplier Rebate Report → View / Export" for Setup › Roles (once per server). */
export function ensureRebateReportPermissions(): Promise<void> {
  if (!permissionReady) {
    permissionReady = (async () => {
      const defs = [
        { module: "rpt_customer_rebate", label: "Customer Rebate Report", prefix: "RCR", noun: "customer rebate report" },
        { module: "rpt_supplier_rebate", label: "Supplier Rebate Report", prefix: "RSR", noun: "supplier rebate report" },
      ];
      for (const d of defs) {
        await pool.query(
          `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
           SELECT $1::varchar, $2::varchar, $3::varchar, 1, 4, true,
                  (SELECT parent_module FROM ref_modules WHERE name LIKE 'rpt\\_%' AND parent_module IS NOT NULL LIMIT 1)
           WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
          [d.module, d.label, d.prefix],
        );
        for (const [action, verb] of [
          ["view", "View"],
          ["export", "Export"],
        ] as const) {
          const code = `${d.module}.${action}`;
          const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
          if (exists.rowCount) continue;
          const label = `${verb} ${d.noun}`;
          try {
            await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ($1, $2, $3, $4)`, [d.module, action, code, label]);
          } catch {
            await pool.query(`INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [
              d.module,
              action,
              code,
              label,
            ]);
          }
        }
      }
    })().catch((error: unknown) => {
      permissionReady = null;
      console.warn("[rebates] could not register the report permissions:", error);
    });
  }
  return permissionReady;
}
