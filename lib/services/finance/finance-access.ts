// lib/services/finance/finance-access.ts
//
// Role permissions for the Finance section (Setup › Roles › Finance):
//
//   module              area                     actions
//   finance             Finance (main area)      view, create, edit, delete, post
//   chart_of_accounts   Chart of Accounts        view, create, edit, delete
//   gl_journal          General Journal          view, create, edit, delete, post
//   customer_journal    Customer Journal         view, create, edit, delete, post
//   supplier_journal    Supplier Journal         view, create, edit, delete, post
//   item_journal        Item Journal             view, create, edit, delete, post
//   opening_balance     Opening Balances         view, create, edit, delete, post
//   bank_feed           Bank Feed                view, create, edit, delete, post (post = approve entries, finalise reconciliations)
//
// "Finance (main area)" works as an umbrella: finance.<action> gives that action in every
// finance area (e.g. finance.post can post any journal). Shared finance screens (posted
// entries, allocations, open documents) need finance.view or View on the area that uses them.
// Company admins always pass.
//
// Registered once per server start (also scripts/sql/2026-12-22_finance_permissions.sql);
// existing modules and permissions are never changed.

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { pool } from "@/lib/db";
import { PermissionService } from "@/lib/services/auth/permission.service";

export const FINANCE_ACTIONS = ["view", "create", "edit", "delete", "post"] as const;
export type FinanceAction = (typeof FINANCE_ACTIONS)[number];

export const FINANCE_MODULES = {
  finance: { label: "Finance", actions: FINANCE_ACTIONS, prefix: "FIN" },
  chart_of_accounts: { label: "Chart of Accounts", actions: ["view", "create", "edit", "delete"], prefix: "COA" },
  gl_journal: { label: "General Journal", actions: FINANCE_ACTIONS, prefix: "GJ" },
  customer_journal: { label: "Customer Journal", actions: FINANCE_ACTIONS, prefix: "CJ" },
  supplier_journal: { label: "Supplier Journal", actions: FINANCE_ACTIONS, prefix: "SJ" },
  item_journal: { label: "Item Journal", actions: FINANCE_ACTIONS, prefix: "IJ" },
  opening_balance: { label: "Opening Balances", actions: FINANCE_ACTIONS, prefix: "OB" },
  bank_feed: { label: "Bank Feed", actions: FINANCE_ACTIONS, prefix: "BF-" },
} as const;
export type FinanceModule = keyof typeof FINANCE_MODULES;

/** Journal source (journal_entries.source) → finance area. */
export const JOURNAL_SOURCE_MODULE: Record<string, FinanceModule> = {
  GENERAL: "gl_journal",
  CUSTOMER_JOURNAL: "customer_journal",
  SUPPLIER_JOURNAL: "supplier_journal",
  ITEM_JOURNAL: "item_journal",
};

const ACTION_WORD: Record<FinanceAction, string> = {
  view: "view",
  create: "add",
  edit: "change",
  delete: "delete",
  post: "post",
};

const ACTION_LABEL: Record<FinanceAction, string> = {
  view: "View",
  create: "Add",
  edit: "Edit",
  delete: "Delete",
  post: "Post",
};

/* ------------------------------------------------------------------ registration */

let ready: Promise<void> | null = null;

export function ensureFinancePermissions(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const [module, def] of Object.entries(FINANCE_MODULES)) {
        await pool.query(
          `INSERT INTO ref_modules (name, display_name, default_prefix, default_start, default_padding, status, parent_module)
           SELECT $1::varchar, $2::varchar, $3::varchar, 1, 4, true, (SELECT name FROM ref_modules WHERE name = $4::varchar LIMIT 1)
           WHERE NOT EXISTS (SELECT 1 FROM ref_modules WHERE name = $1::varchar)`,
          // "finance" is inserted first, so the areas can point to it as their parent.
          [module, def.label, def.prefix, module === "finance" ? null : "finance"],
        );
        for (const action of def.actions) {
          const code = `${module}.${action}`;
          const exists = await pool.query(`SELECT 1 FROM auth_permissions WHERE code = $1`, [code]);
          if (exists.rowCount) continue;
          const label = module === "finance" ? `${ACTION_LABEL[action]} in every finance area` : `${ACTION_LABEL[action]} ${def.label.toLowerCase()}`;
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
      console.warn("[finance] could not register the role permissions:", error);
    });
  }
  return ready;
}

/* ------------------------------------------------------------------ checks */

export type FinanceRule = readonly [FinanceModule, FinanceAction];

export type FinanceAccess = {
  companyId: string;
  userId: string;
  isAdmin: boolean;
  /** Area permission, or the same action on Finance (main area); company admins always. */
  can: (module: FinanceModule, action: FinanceAction) => boolean;
  /** Any permission code (company admins always). */
  has: (code: string) => boolean;
};

export async function financeAccess(): Promise<FinanceAccess | NextResponse> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  const companyId = session?.user?.company_id;
  if (!userId || !companyId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureFinancePermissions();
  const access = await PermissionService.getUserAccess(userId, companyId);
  if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const has = (code: string) => access.isAdmin || access.permissions.has(code);
  return {
    companyId,
    userId,
    isAdmin: access.isAdmin,
    has,
    can: (module, action) => has(`${module}.${action}`) || has(`finance.${action}`),
  };
}

export function financeDenied(rules: readonly FinanceRule[]): NextResponse {
  const [module, action] = rules[0] ?? ["finance", "view"];
  const area = FINANCE_MODULES[module]?.label.toLowerCase() ?? "finance";
  const what = module === "finance" ? "finance records" : area.endsWith("s") ? area : `${area} entries`;
  return NextResponse.json({ error: `You don't have permission to ${ACTION_WORD[action]} ${what}.` }, { status: 403 });
}

/** Checks the rules (any one is enough). Returns the access, or the response to send. */
export async function financeGuard(rules: readonly FinanceRule[]): Promise<FinanceAccess | NextResponse> {
  const access = await financeAccess();
  if (access instanceof NextResponse) return access;
  return rules.some(([m, a]) => access.can(m, a)) ? access : financeDenied(rules);
}

/** The finance area of a journal (by its source), or null when it doesn't exist in the company. */
export async function journalModuleOf(companyId: string, journalId: string): Promise<{ module: FinanceModule; isPosted: boolean } | null> {
  const { rows } = await pool.query<{ source: string; is_posted: boolean }>(
    `SELECT source, is_posted FROM journal_entries WHERE id::text = $1 AND company_id = $2`,
    [journalId, companyId],
  );
  if (!rows.length) return null;
  return { module: JOURNAL_SOURCE_MODULE[String(rows[0].source).toUpperCase()] ?? "gl_journal", isPosted: rows[0].is_posted === true };
}

type WrapOptions = {
  /** Saving with { is_posted: true } posts too, so it also needs Post on this area. */
  postFlagModule?: FinanceModule;
  /**
   * Further rules worked out from the request (e.g. the area of the journal being opened).
   * Any one of the returned rules must pass; null = nothing more to check.
   */
  resolve?: (req: Request, context: unknown, access: FinanceAccess) => Promise<readonly FinanceRule[] | NextResponse | null>;
};

/**
 * Wraps a route handler with a finance permission check (any of the rules):
 *   export const GET = withFinancePermission([["gl_journal", "view"]], handleGET);
 * The handler keeps its own signature (and its own company checks).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withFinancePermission<H extends (...args: any[]) => Promise<Response>>(
  rules: readonly FinanceRule[],
  handler: H,
  options: WrapOptions = {},
): H {
  const wrapped = async (...args: Parameters<H>) => {
    const access = await financeGuard(rules);
    if (access instanceof NextResponse) return access;

    if (options.postFlagModule) {
      const req = args[0] as Request;
      const body = (await req
        .clone()
        .json()
        .catch(() => null)) as { is_posted?: unknown } | null;
      if (body?.is_posted === true && !access.can(options.postFlagModule, "post")) {
        return financeDenied([[options.postFlagModule, "post"]]);
      }
    }
    if (options.resolve) {
      const more = await options.resolve(args[0] as Request, args[1], access);
      if (more instanceof NextResponse) return more;
      if (more && !more.some(([m, a]) => access.can(m, a))) return financeDenied(more);
    }
    return handler(...args);
  };
  return wrapped as unknown as H;
}

/** resolve: the area of the journal in the route's [id] (View, Edit, … on that area). */
export function byJournalId(action: FinanceAction) {
  return async (_req: Request, context: unknown, access: FinanceAccess) => {
    const params = await (context as { params?: Promise<Record<string, string>> })?.params;
    const id = params?.id;
    if (!id) return null;
    const journal = await journalModuleOf(access.companyId, id);
    if (!journal) return NextResponse.json({ error: "Journal not found." }, { status: 404 });
    return [[journal.module, action]] as const;
  };
}

/** resolve: the area named by the request body's journal `source` (journal listings). */
export function byBodySource(action: FinanceAction) {
  return async (req: Request) => {
    const body = (await req
      .clone()
      .json()
      .catch(() => null)) as { source?: unknown } | null;
    const module = JOURNAL_SOURCE_MODULE[String(body?.source ?? "").toUpperCase()];
    if (!module) return NextResponse.json({ error: "Unknown journal type." }, { status: 400 });
    return [[module, action]] as const;
  };
}

/**
 * Deletes a draft journal of the given areas (lines and planned allocations with it).
 * Posted journals are never deleted.
 */
export async function deleteDraftJournal(companyId: string, journalId: string, sources: string[]): Promise<NextResponse> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ is_posted: boolean; source: string; entry_no: string | null }>(
      `SELECT is_posted, source, entry_no FROM journal_entries WHERE id::text = $1 AND company_id = $2 FOR UPDATE`,
      [journalId, companyId],
    );
    const j = rows[0];
    if (!j || !sources.includes(String(j.source).toUpperCase())) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Journal not found." }, { status: 404 });
    }
    if (j.is_posted) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "A posted journal can't be deleted." }, { status: 409 });
    }
    await client.query(`DELETE FROM ledger_allocations WHERE payment_entry_id::text = $1 AND company_id = $2`, [journalId, companyId]);
    await client.query(
      `DELETE FROM inventory_allocations
        WHERE company_id = $2 AND journal_line_id IN (SELECT id FROM journal_entry_lines WHERE journal_id::text = $1)`,
      [journalId, companyId],
    );
    await client.query(`DELETE FROM journal_entry_lines WHERE journal_id::text = $1`, [journalId]);
    await client.query(`DELETE FROM journal_entries WHERE id::text = $1 AND company_id = $2`, [journalId, companyId]);
    await client.query("COMMIT");
    return NextResponse.json({ success: true, entry_no: j.entry_no });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const code = (error as { code?: string }).code;
    if (code === "23503") return NextResponse.json({ error: "This journal is linked to other records and can't be deleted." }, { status: 409 });
    console.error("Delete draft journal error:", error);
    return NextResponse.json({ error: "The journal could not be deleted." }, { status: 500 });
  } finally {
    client.release();
  }
}

/**
 * Deletes a chart-of-accounts entry only when nothing uses it: no sub-accounts and no
 * reference from any other table (journal lines, ledger entries, setup, items, parties…).
 */
export async function deleteUnusedAccount(companyId: string, accountId: string): Promise<NextResponse> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const acc = await client.query<{ code: string; name: string }>(
      `SELECT code, name FROM chart_of_accounts WHERE id::text = $1 AND company_id = $2 FOR UPDATE`,
      [accountId, companyId],
    );
    if (!acc.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const children = await client.query(`SELECT 1 FROM chart_of_accounts WHERE parent_id::text = $1 LIMIT 1`, [accountId]);
    if (children.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "This account has sub-accounts. Delete or move them first." }, { status: 409 });
    }

    // Every column elsewhere that can hold an account id (account_id, *_account_id, *_gl_id…).
    const cols = await client.query<{ table_name: string; column_name: string }>(
      `SELECT c.table_name, c.column_name
         FROM information_schema.columns c
         JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
        WHERE c.table_schema = current_schema()
          AND c.table_name <> 'chart_of_accounts'
          AND (c.column_name = 'account_id' OR c.column_name LIKE '%\\_account\\_id' OR c.column_name LIKE '%\\_gl\\_id' OR c.column_name LIKE '%\\_gl\\_account')
          AND c.data_type IN ('uuid', 'text', 'character varying', 'integer', 'bigint')`,
    );
    for (const { table_name, column_name } of cols.rows) {
      const used = await client.query(
        `SELECT 1 FROM "${table_name.replace(/"/g, '""')}" WHERE "${column_name.replace(/"/g, '""')}"::text = $1 LIMIT 1`,
        [accountId],
      );
      if (used.rowCount) {
        await client.query("ROLLBACK");
        const where = table_name.replace(/_/g, " ");
        return NextResponse.json(
          { error: `This account is in use (${where}) and can't be deleted. Set it to inactive instead.` },
          { status: 409 },
        );
      }
    }

    await client.query(`DELETE FROM chart_of_accounts WHERE id::text = $1 AND company_id = $2`, [accountId, companyId]);
    await client.query("COMMIT");
    return NextResponse.json({ success: true, code: acc.rows[0].code });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if ((error as { code?: string }).code === "23503") {
      return NextResponse.json({ error: "This account is in use and can't be deleted. Set it to inactive instead." }, { status: 409 });
    }
    console.error("Delete account error:", error);
    return NextResponse.json({ error: "The account could not be deleted." }, { status: 500 });
  } finally {
    client.release();
  }
}
