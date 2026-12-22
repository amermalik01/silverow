// lib/services/parties/party-access.ts
//
// Role permissions for the parties screens (one parties table shared by four areas):
//
//   Area           party flag       permission module   e.g.
//   CRM Leads      is_crm_lead      crm_lead            crm_lead.view
//   SRM Vendors    is_srm_vendor    srm                 srm.edit
//   Customers      is_customer      customer            customer.delete
//   Suppliers      is_supplier      supplier            supplier.export
//
// Actions: view, create, edit, delete, convert, export.
//   * A party with several roles (e.g. customer and supplier) can be opened or changed by someone
//     with the permission for ANY of its roles; deleting it needs Delete for EVERY role it has.
//   * Giving an existing party a new role (e.g. making a customer also a supplier) needs Create
//     for that new role.
//   * Converting a CRM Lead → Customer or an SRM Vendor → Supplier needs Convert on the lead / vendor area.
//   * Company admins always pass.
//
// The permissions are registered once per server start (also in
// scripts/sql/2026-12-22_party_permissions.sql) and listed in Setup › Roles.

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { pool } from "@/lib/db";
import { PermissionService } from "@/lib/services/auth/permission.service";

export const PARTY_ROLES = ["is_crm_lead", "is_srm_vendor", "is_customer", "is_supplier"] as const;
export type PartyRole = (typeof PARTY_ROLES)[number];

export const PARTY_ACTIONS = ["view", "create", "edit", "delete", "convert", "export"] as const;
export type PartyAction = (typeof PARTY_ACTIONS)[number];

export const PARTY_ROLE_MODULE: Record<PartyRole, string> = {
  is_crm_lead: "crm_lead",
  is_srm_vendor: "srm",
  is_customer: "customer",
  is_supplier: "supplier",
};

const ROLE_LABEL: Record<PartyRole, string> = {
  is_crm_lead: "CRM leads",
  is_srm_vendor: "SRM vendors",
  is_customer: "customers",
  is_supplier: "suppliers",
};

const ACTION_WORD: Record<PartyAction, string> = {
  view: "view",
  create: "add",
  edit: "change",
  delete: "delete",
  convert: "convert",
  export: "export",
};

/** partyType / type query values used by the party screens → role flag. */
export function roleFromType(value: string | null | undefined): PartyRole | null {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return null;
  if ((PARTY_ROLES as readonly string[]).includes(v)) return v as PartyRole;
  if (v === "customer" || v === "customers") return "is_customer";
  if (v === "supplier" || v === "suppliers" || v === "vendor") return "is_supplier";
  if (v === "crm" || v === "crm_lead" || v === "lead" || v === "prospect") return "is_crm_lead";
  if (v === "srm" || v === "srm_vendor") return "is_srm_vendor";
  return null;
}

export const partyPermission = (role: PartyRole, action: PartyAction) => `${PARTY_ROLE_MODULE[role]}.${action}`;

/* ------------------------------------------------------------------ registration */

const MODULE_DEFAULTS: Record<string, { display: string; prefix: string; parent: string }> = {
  crm_lead: { display: "CRM Leads", prefix: "CRM", parent: "sales" },
  customer: { display: "Customers", prefix: "CU", parent: "sales" },
  srm: { display: "SRM Vendors", prefix: "SRM", parent: "purchase" },
  supplier: { display: "Suppliers", prefix: "SU", parent: "purchase" },
};

const PERMISSION_LABEL: Record<PartyAction, string> = {
  view: "View",
  create: "Add",
  edit: "Edit",
  delete: "Delete",
  convert: "Convert",
  export: "Export",
};

let ready: Promise<void> | null = null;

/** Adds any missing party permission (never changes existing modules or permissions). */
export function ensurePartyPermissions(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const [module, d] of Object.entries(MODULE_DEFAULTS)) {
        await pool.query(
          `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
           SELECT $1::varchar, $2::varchar, $3::varchar, 1, 4, true, (SELECT name FROM ref_modules WHERE name = $4::varchar LIMIT 1)
           WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
          [module, d.display, d.prefix, d.parent],
        );
        for (const action of PARTY_ACTIONS) {
          // convert only makes sense where a party is promoted from (leads and SRM vendors)
          if (action === "convert" && module !== "crm_lead" && module !== "srm") continue;
          const code = `${module}.${action}`;
          const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
          if (exists.rowCount) continue;
          const label = `${PERMISSION_LABEL[action]} ${d.display.toLowerCase()}`;
          try {
            await pool.query(`INSERT INTO auth_permissions (module, action, code, display_name) VALUES ($1, $2, $3, $4)`, [module, action, code, label]);
          } catch {
            // auth_permissions.id has no default on some databases
            await pool.query(
              `INSERT INTO auth_permissions (id, module, action, code, display_name) VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
              [module, action, code, label],
            );
          }
        }
      }
    })().catch((error: unknown) => {
      ready = null;
      console.warn("[parties] could not register the role permissions:", error);
    });
  }
  return ready;
}

/* ------------------------------------------------------------------ checks */

export type PartyAccess = {
  companyId: string;
  userId: string;
  userName: string | null;
  isAdmin: boolean;
  /** True when the user has `action` for `role` (company admins always). */
  can: (role: PartyRole, action: PartyAction) => boolean;
  /** Roles the user may `action`. */
  rolesWith: (action: PartyAction) => PartyRole[];
  /** Any permission code, e.g. "customer_journal.view" (company admins always). */
  has: (code: string) => boolean;
};

/** Signed-in user and their party permissions, or a 401 response. */
export async function partyAccess(): Promise<PartyAccess | NextResponse> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  const companyId = session?.user?.company_id;
  if (!userId || !companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensurePartyPermissions();
  const access = await PermissionService.getUserAccess(userId, companyId);
  if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const can = (role: PartyRole, action: PartyAction) => access.isAdmin || access.permissions.has(partyPermission(role, action));
  return {
    companyId,
    userId,
    userName: session?.user?.name ?? null,
    isAdmin: access.isAdmin,
    can,
    rolesWith: (action) => PARTY_ROLES.filter((r) => can(r, action)),
    has: (code) => access.isAdmin || access.permissions.has(code),
  };
}

export function partyDenied(action: PartyAction, roles: PartyRole[]): NextResponse {
  const what = roles.length ? roles.map((r) => ROLE_LABEL[r]).join(" / ") : "parties";
  return NextResponse.json({ error: `You don't have permission to ${ACTION_WORD[action]} ${what}.` }, { status: 403 });
}

/** The party's roles (company scoped), or null when it doesn't exist. */
export async function partyRolesOf(companyId: string, partyId: string): Promise<PartyRole[] | null> {
  const { rows } = await pool.query<Record<PartyRole, boolean>>(
    `SELECT is_crm_lead, is_srm_vendor, is_customer, is_supplier FROM parties WHERE id::text = $1 AND company_id = $2`,
    [partyId, companyId],
  );
  if (!rows.length) return null;
  return PARTY_ROLES.filter((r) => rows[0][r] === true);
}

/**
 * Permission check for one party.
 *   mode "any": allowed when the user has `action` for any of the party's roles
 *   mode "all": allowed only when the user has `action` for every role it has
 * A party with no role at all needs a company admin.
 * Returns the access (allowed) or the response to send (401 / 403 / 404).
 */
export async function guardPartyRecord(
  partyId: string,
  action: PartyAction,
  mode: "any" | "all" = "any",
  options: { only?: PartyRole } = {},
): Promise<{ access: PartyAccess; roles: PartyRole[] } | NextResponse> {
  const access = await partyAccess();
  if (access instanceof NextResponse) return access;
  const roles = await partyRolesOf(access.companyId, partyId);
  if (!roles) return NextResponse.json({ error: "Party not found." }, { status: 404 });

  // A screen working with one side of the party (e.g. its customer ledger) checks that side
  // when the party has it; otherwise any of its roles
  const checked = options.only && roles.includes(options.only) ? [options.only] : roles;

  const allowed = access.isAdmin || (checked.length > 0 && (mode === "all" ? checked.every((r) => access.can(r, action)) : checked.some((r) => access.can(r, action))));
  return allowed ? { access, roles } : partyDenied(action, checked);
}

/** Permission check for a set of roles (listing a role, creating a party with these roles). */
export async function guardPartyRoles(roles: PartyRole[], action: PartyAction, mode: "any" | "all" = "all"): Promise<PartyAccess | NextResponse> {
  const access = await partyAccess();
  if (access instanceof NextResponse) return access;
  if (access.isAdmin) return access;
  if (!roles.length) return partyDenied(action, roles);
  const ok = mode === "all" ? roles.every((r) => access.can(r, action)) : roles.some((r) => access.can(r, action));
  return ok ? access : partyDenied(action, roles.filter((r) => !access.can(r, action)));
}
