// app/api/setup/general/company/bank-accounts/route.ts
//
// Setup › Company › Bank Accounts: the one place bank and credit card accounts are kept. Parties,
// orders, payments, journals and Bank Feed all use these records. Each links to its G/L account
// (account_id; gl_no keeps the account code for older screens and reports).
// Company admins only (reading too: full account numbers and IBANs). Changes go to the server log.

import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";

type ParamType = string | number | boolean | null;

const FIELDS = [
  "account_name",
  "preferred_name",
  "sort_code",
  "account_no",
  "swift_code",
  "iban",
  "currency",
  "bank_name",
  "address_line1",
  "address_line2",
  "city",
  "county",
  "postal_code",
  "country_code",
  "contact_name",
  "mobile",
  "telephone",
  "fax",
  "email",
] as const;

const REQUIRED: Partial<Record<(typeof FIELDS)[number], string>> = {
  account_name: "Account name is required.",
  account_no: "Account number is required.",
  bank_name: "Bank name is required.",
};

const pgCode = (err: unknown) => (err as { code?: string })?.code;

/** With the G/L account and the Bank Feed setup; the plain table before the SQL update is run. */
async function listAccounts(companyId: string, search: string) {
  const params: ParamType[] = [companyId];
  let where = "b.company_id = $1";
  if (search) {
    where += ` AND (b.account_name ILIKE $2 OR b.preferred_name ILIKE $2 OR b.bank_name ILIKE $2 OR b.account_no ILIKE $2 OR b.sort_code ILIKE $2)`;
    params.push(`%${search}%`);
  }
  try {
    const result = await pool.query(
      `SELECT b.*, c.code AS gl_account_code, c.name AS gl_account_name,
              f.id AS feed_account_id, f.is_active AS feed_active,
              to_char(f.last_import_at, 'YYYY-MM-DD') AS feed_last_import,
              to_char(f.reconciled_date, 'YYYY-MM-DD') AS feed_reconciled_date,
              (SELECT COUNT(*)::int FROM bank_statement_lines l WHERE l.company_id = b.company_id AND l.account_id = f.id AND l.status = 'unmatched') AS feed_unmatched
         FROM bank_accounts b
         LEFT JOIN chart_of_accounts c ON c.id = b.account_id AND c.company_id = b.company_id
         LEFT JOIN bank_feed_accounts f ON f.bank_account_id = b.id AND f.company_id = b.company_id
        WHERE ${where}
        ORDER BY b.created_at DESC`,
      params,
    );
    return result.rows;
  } catch (err) {
    if (pgCode(err) !== "42P01" && pgCode(err) !== "42703") throw err;
    const result = await pool.query(`SELECT b.* FROM bank_accounts b WHERE ${where} ORDER BY b.created_at DESC`, params);
    return result.rows;
  }
}

/** Reads the body: the fields, the account type and the G/L account (checked to be the company's). */
async function readBody(companyId: string, body: Record<string, unknown>) {
  const value = (k: string) => {
    const v = body[k];
    return typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v);
  };
  for (const [field, message] of Object.entries(REQUIRED)) {
    if (!value(field)) return { error: message as string };
  }
  const accountType = value("account_type") === "credit_card" ? "credit_card" : "bank";
  const accountId = value("account_id") || null;
  let glCode: string | null = null;
  if (accountId) {
    const gl = await pool.query(`SELECT code FROM chart_of_accounts WHERE id::text = $1 AND company_id = $2`, [accountId, companyId]);
    if (!gl.rows.length) return { error: "Choose a G/L account of this company." };
    glCode = gl.rows[0].code;
  }
  const values = FIELDS.map((f) => {
    const v = value(f);
    if (f === "currency") return (v || "GBP").toUpperCase();
    if (f === "account_name" || f === "account_no" || f === "bank_name") return v;
    return v || null;
  });
  return { values, accountType, accountId, glCode };
}

export async function GET(req: NextRequest) {
  try {
    // Company admins only: bank details are printed on invoices and used for payments
    const auth = await authorize("admin");
    if (!auth.ok) return auth.response;
    const { companyId } = auth.ctx;
    const { searchParams } = new URL(req.url);
    return NextResponse.json(await listAccounts(companyId, searchParams.get("search") || ""));
  } catch (error) {
    console.error("Bank Accounts GET Error:", error);
    return NextResponse.json({ error: "Failed to retrieve bank accounts" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    // Company admins only: bank details are printed on invoices and used for payments
    const auth = await authorize("admin");
    if (!auth.ok) return auth.response;
    const { companyId, userId } = auth.ctx;
    const parsed = await readBody(companyId, await req.json());
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const columns = [...FIELDS, "gl_no", "account_id", "account_type"];
    const result = await pool.query(
      `INSERT INTO bank_accounts (company_id, ${columns.join(", ")})
       VALUES ($1, ${columns.map((_, i) => `$${i + 2}`).join(", ")})
       RETURNING *`,
      [companyId, ...parsed.values, parsed.glCode, parsed.accountId, parsed.accountType],
    );
    console.info("[BANK ACCOUNTS] created", { companyId, userId, id: result.rows[0]?.id });
    return NextResponse.json(result.rows[0], { status: 201 });
  } catch (error) {
    if (pgCode(error) === "42703") {
      return NextResponse.json({ error: "Run scripts/sql/2026-12-29_bank_accounts_unify.sql to add the account type and G/L account." }, { status: 500 });
    }
    console.error("Bank Accounts POST Error:", error);
    return NextResponse.json({ error: "Failed to create bank account" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    // Company admins only: bank details are printed on invoices and used for payments
    const auth = await authorize("admin");
    if (!auth.ok) return auth.response;
    const { companyId, userId } = auth.ctx;
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Missing ID" }, { status: 400 });
    }
    const parsed = await readBody(companyId, body);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const current = await pool.query(`SELECT account_id::text AS account_id FROM bank_accounts WHERE id::text = $1 AND company_id = $2`, [id, companyId]);
    if (!current.rows.length) return NextResponse.json({ error: "Bank account not found" }, { status: 404 });

    // Bank Feed matches and reconciles against the G/L account: it can't move once used
    if ((current.rows[0].account_id ?? null) !== parsed.accountId) {
      try {
        const used = await pool.query(
          `SELECT 1 FROM bank_feed_accounts f
            WHERE f.company_id = $1 AND f.bank_account_id::text = $2
              AND (EXISTS (SELECT 1 FROM bank_statement_lines l JOIN bank_feed_matches m ON m.line_id = l.id WHERE l.account_id = f.id)
                   OR EXISTS (SELECT 1 FROM bank_reconciliations r WHERE r.account_id = f.id))
            LIMIT 1`,
          [companyId, id],
        );
        if (used.rows.length) {
          return NextResponse.json(
            { error: "The G/L account can't change: Bank Feed has matched or reconciled this account's bank lines against it." },
            { status: 409 },
          );
        }
      } catch (err) {
        if (pgCode(err) !== "42P01" && pgCode(err) !== "42703") throw err;
      }
    }

    const sets = [...FIELDS, "gl_no", "account_id", "account_type"].map((c, i) => `${c} = $${i + 1}`).join(", ");
    const n = FIELDS.length + 3;
    const result = await pool.query(
      `UPDATE bank_accounts SET ${sets}, updated_at = NOW() WHERE id::text = $${n + 1} AND company_id = $${n + 2} RETURNING *`,
      [...parsed.values, parsed.glCode, parsed.accountId, parsed.accountType, id, companyId],
    );
    if (result.rowCount === 0) {
      return NextResponse.json({ error: "Bank account not found" }, { status: 404 });
    }
    console.info("[BANK ACCOUNTS] changed", { companyId, userId, id, glAccountChanged: (current.rows[0].account_id ?? null) !== parsed.accountId });
    return NextResponse.json(result.rows[0]);
  } catch (error) {
    if (pgCode(error) === "42703") {
      return NextResponse.json({ error: "Run scripts/sql/2026-12-29_bank_accounts_unify.sql to add the account type and G/L account." }, { status: 500 });
    }
    console.error("Bank Accounts PUT Error:", error);
    return NextResponse.json({ error: "Failed to update bank account" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    // Company admins only: bank details are printed on invoices and used for payments
    const auth = await authorize("admin");
    if (!auth.ok) return auth.response;
    const { companyId, userId } = auth.ctx;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Missing account ID" }, { status: 400 });
    }

    const deleted = await pool.query("DELETE FROM bank_accounts WHERE id::text = $1 AND company_id = $2", [id, companyId]);
    if (!deleted.rowCount) return NextResponse.json({ error: "Bank account not found" }, { status: 404 });
    console.info("[BANK ACCOUNTS] deleted", { companyId, userId, id });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (pgCode(error) === "23503") {
      return NextResponse.json(
        { error: "This bank account is in use (Bank Feed, parties or documents): it can't be deleted." },
        { status: 409 },
      );
    }
    console.error("Bank Accounts DELETE Error:", error);
    return NextResponse.json({ error: "Failed to delete bank account" }, { status: 500 });
  }
}
