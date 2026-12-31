// lib/services/hr/expense.service.ts
// Expense claims: writing them, sending them for approval, deciding and recording the payment.
// Approvals and payments can be undone; nothing is deleted.

import type { PoolClient } from "pg";

import type { AuthContext } from "@/lib/auth/authorize";
import { runQuery } from "@/lib/db";
import { limitNotes, needsReceipt, roundMoney, type OtherSpend } from "@/lib/hr/expense-policy";
import type {
  ClaimAction,
  ClaimDecisionInput,
  ClaimPaymentInput,
  ClaimQuery,
  ExpenseClaimInput,
} from "@/lib/validations/hr/expense.schema";
import { CLAIM_COLUMNS } from "@/types/hr/expense";
import type {
  ClaimColumnKey,
  ClaimStatus,
  ExpenseCategory,
  ExpenseClaim,
  ExpenseClaimDetail,
  ExpenseClaimPage,
  ExpenseEmployeeOption,
  ExpenseLine,
  ExpenseOptions,
  ExpenseReceipt,
} from "@/types/hr/expense";

import { ApprovalEngine } from "@/lib/services/approvals/approval-engine";
import { ExpenseError } from "./expense-error";
import { ExpenseSettingsService } from "./expense-settings.service";
import { EMPLOYEE_NAME, resolveScope, scopeCondition, withTransaction, type ActorScope, type Condition } from "./hr-scope";

const CLAIM_COLUMNS_SELECT = `
  SELECT
    c.id, c.claim_no, c.employee_id, ${EMPLOYEE_NAME} AS employee_name, e.employee_code, d.name AS department_name,
    c.title, c.purpose, c.reference, c.currency, c.pay_by, c.status,
    to_char(c.period_start, 'YYYY-MM-DD') AS period_start, to_char(c.period_end, 'YYYY-MM-DD') AS period_end,
    c.net::float8 AS net, c.vat::float8 AS vat, c.total::float8 AS total,
    c.submitted_at, c.decided_at, decider.name AS decided_by_name, c.decision_note,
    to_char(c.paid_on, 'YYYY-MM-DD') AS paid_on, payer.name AS paid_by_name, c.payment_reference, c.created_at,
    main.name AS category_name, main.color AS category_color, COALESCE(sums.categories, 0) AS category_count,
    sums.miles, COALESCE(sums.over_limit, false) AS over_limit,
    (SELECT count(*)::int FROM hr_expense_receipts r WHERE r.claim_id = c.id AND r.removed_at IS NULL) AS receipt_count
`;

const CLAIM_FROM = `
  FROM hr_expense_claims c
  INNER JOIN employees e ON e.id = c.employee_id
  LEFT JOIN hr_departments d ON d.id = e.department_id
  LEFT JOIN users decider ON decider.id = c.decided_by
  LEFT JOIN users payer ON payer.id = c.paid_by
  LEFT JOIN LATERAL (
    SELECT count(DISTINCT l.category_id)::int AS categories, sum(l.miles)::float8 AS miles,
           bool_or(l.over_limit IS NOT NULL) AS over_limit
    FROM hr_expense_lines l WHERE l.claim_id = c.id
  ) sums ON true
  LEFT JOIN LATERAL (
    SELECT k.name, k.color
    FROM hr_expense_lines l INNER JOIN hr_expense_categories k ON k.id = l.category_id
    WHERE l.claim_id = c.id
    GROUP BY k.id ORDER BY sum(l.total) DESC, k.name LIMIT 1
  ) main ON true
`;

/** What each table column sorts and filters by. */
const COLUMN_SQL: Record<ClaimColumnKey, string> = {
  claim_no: "c.claim_no",
  employee_name: EMPLOYEE_NAME,
  department_name: "d.name",
  title: "c.title",
  category_name: "main.name",
  period_end: "c.period_end",
  total: "c.total",
  over_limit: "COALESCE(sums.over_limit, false)",
  status: "c.status",
  paid_on: "c.paid_on",
  pay_by: "c.pay_by",
  payment_reference: "c.payment_reference",
  paid_by_name: "payer.name",
};

const NEWEST_FIRST = "(c.status = 'pending') DESC, COALESCE(c.submitted_at, c.created_at) DESC";
const EXPORT_LIMIT = 5000;

const isUuid = (value: string): boolean => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

const CLOSED_TO_CHANGES: Partial<Record<ClaimStatus, string>> = {
  pending: "This claim is waiting for approval. Take it back first to change it.",
  approved: "This claim is already approved, so it can't be changed.",
  reimbursed: "This claim has already been paid back, so it can't be changed.",
  cancelled: "This claim was cancelled. Restore it first to change it.",
};

/**
 * Claims the person may see: their scope, minus other people's unsent drafts
 * (those stay private to the employee and whoever wrote them).
 */
function visibleClaims(ctx: AuthContext, scope: ActorScope, nextIndex: number): Condition {
  const cond = scopeCondition(scope, nextIndex);
  const user = nextIndex + cond.params.length;
  return {
    sql: `${cond.sql} AND (c.status NOT IN ('draft', 'cancelled') OR c.created_by = $${user} OR c.employee_id = $${user + 1}::uuid)`,
    params: [...cond.params, ctx.userId, scope.employeeId],
  };
}

type LockedClaim = {
  id: string;
  claim_no: string;
  employee_id: string;
  status: ClaimStatus;
  created_by: string | null;
};

/** The claim, locked until the transaction ends. */
async function lockClaim(client: PoolClient, ctx: AuthContext, scope: ActorScope, id: string): Promise<LockedClaim> {
  const cond = visibleClaims(ctx, scope, 3);
  const result = await client.query<LockedClaim>(
    `
    SELECT c.id, c.claim_no, c.employee_id, c.status, c.created_by
    FROM hr_expense_claims c
    INNER JOIN employees e ON e.id = c.employee_id
    WHERE c.id = $1 AND c.company_id = $2 AND ${cond.sql}
    FOR UPDATE OF c
    `,
    [id, ctx.companyId, ...cond.params],
  );
  if (!result.rows[0]) throw new ExpenseError("This claim was not found.", 404);
  return result.rows[0];
}

/** People can't approve or pay their own claims; only a company admin may. */
function assertNotOwn(ctx: AuthContext, scope: ActorScope, claim: LockedClaim, what: string): void {
  if (!ctx.isAdmin && scope.employeeId === claim.employee_id) {
    throw new ExpenseError(`You can't ${what} your own claim (${claim.claim_no}). Ask someone else to do it.`, 403);
  }
}

async function assertEmployee(client: PoolClient, ctx: AuthContext, scope: ActorScope, employeeId: string): Promise<void> {
  const cond = scopeCondition(scope, 3);
  const result = await client.query<{ name: string; status: string | null }>(
    `SELECT ${EMPLOYEE_NAME} AS name, e.status FROM employees e WHERE e.id = $1 AND e.company_id = $2 AND ${cond.sql}`,
    [employeeId, ctx.companyId, ...cond.params],
  );
  const employee = result.rows[0];
  if (!employee) throw new ExpenseError("You can't make a claim for that person.", 403);
  if (employee.status && employee.status !== "active") {
    throw new ExpenseError(`${employee.name} is not an active employee.`, 400);
  }
}

type PricedLine = ExpenseClaimInput["lines"][number] & { total: number; mileage_rate: number | null };

/** Amounts are worked out here, never taken from the browser: miles x rate for mileage, net + VAT for the rest. */
function priceLines(input: ExpenseClaimInput, categories: ExpenseCategory[], usedBefore: Set<string>): PricedLine[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  // A day ahead of the server still counts as today somewhere.
  const latest = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  return input.lines.map((line, index) => {
    const at = `Line ${index + 1}`;
    const category = byId.get(line.category_id);

    if (!category) throw new ExpenseError(`${at}: that category was not found.`, 400);
    if (category.status !== "active" && !usedBefore.has(category.id)) {
      throw new ExpenseError(`${at}: ${category.name} is switched off.`, 400);
    }
    if (line.expense_date > latest) throw new ExpenseError(`${at}: the date is in the future.`, 400);

    if (category.kind === "mileage") {
      if (!line.miles) throw new ExpenseError(`${at}: enter the miles driven.`, 400);
      const rate = category.mileage_rate ?? 0;
      const net = roundMoney(line.miles * rate);
      return { ...line, nights: null, mileage_rate: rate, net, vat: 0, total: net };
    }

    const total = roundMoney(line.net + line.vat);
    if (total <= 0) throw new ExpenseError(`${at}: enter what it cost.`, 400);
    return {
      ...line,
      miles: null,
      mileage_rate: null,
      nights: category.limit_period === "night" && category.limit_amount !== null ? (line.nights ?? 1) : null,
      total,
    };
  });
}

/** What the person spent in the same months on their other claims, for daily and monthly limits. */
async function otherSpend(client: PoolClient, claimId: string, employeeId: string, lines: PricedLine[]): Promise<OtherSpend[]> {
  if (!lines.length) return [];
  const dates = lines.map((l) => l.expense_date).sort();

  const result = await client.query<OtherSpend>(
    `
    SELECT l.category_id, to_char(l.expense_date, 'YYYY-MM-DD') AS expense_date, sum(l.total)::float8 AS total
    FROM hr_expense_lines l
    INNER JOIN hr_expense_claims c ON c.id = l.claim_id
    WHERE c.employee_id = $1 AND c.id <> $2 AND c.status IN ('pending', 'approved', 'reimbursed')
      AND l.category_id = ANY($3::uuid[])
      AND l.expense_date >= date_trunc('month', $4::date)
      AND l.expense_date < date_trunc('month', $5::date) + interval '1 month'
    GROUP BY 1, 2
    `,
    [employeeId, claimId, [...new Set(lines.map((l) => l.category_id))], dates[0], dates[dates.length - 1]],
  );
  return result.rows;
}

async function saveLines(
  client: PoolClient,
  companyId: string,
  claimId: string,
  input: ExpenseClaimInput,
  categories: ExpenseCategory[],
  currency: string,
): Promise<void> {
  const before = await client.query<{ category_id: string }>(
    `SELECT DISTINCT category_id FROM hr_expense_lines WHERE claim_id = $1`,
    [claimId],
  );
  const lines = priceLines(input, categories, new Set(before.rows.map((r) => r.category_id)));
  const notes = limitNotes(lines, categories, currency, await otherSpend(client, claimId, input.employee_id, lines));
  const ids = lines.map((l) => l.id);

  // Lines taken off the form go, and their receipts are kept as removed.
  await client.query(
    `UPDATE hr_expense_receipts SET removed_at = now()
     WHERE claim_id = $1 AND removed_at IS NULL AND line_id IS NOT NULL AND line_id <> ALL($2::uuid[])`,
    [claimId, ids],
  );
  await client.query(`DELETE FROM hr_expense_lines WHERE claim_id = $1 AND id <> ALL($2::uuid[])`, [claimId, ids]);

  for (const [index, line] of lines.entries()) {
    const saved = await client.query(
      `
      INSERT INTO hr_expense_lines (id, claim_id, line_no, expense_date, category_id, merchant, details, nights, miles,
                                    mileage_rate, net, vat, total, over_limit)
      VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''), $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (id) DO UPDATE
      SET line_no = EXCLUDED.line_no, expense_date = EXCLUDED.expense_date, category_id = EXCLUDED.category_id,
          merchant = EXCLUDED.merchant, details = EXCLUDED.details, nights = EXCLUDED.nights, miles = EXCLUDED.miles,
          mileage_rate = EXCLUDED.mileage_rate, net = EXCLUDED.net, vat = EXCLUDED.vat, total = EXCLUDED.total,
          over_limit = EXCLUDED.over_limit
      WHERE hr_expense_lines.claim_id = EXCLUDED.claim_id
      `,
      [
        line.id, claimId, index + 1, line.expense_date, line.category_id, line.merchant, line.details, line.nights,
        line.miles, line.mileage_rate, line.net, line.vat, line.total, notes[index],
      ],
    );
    if (saved.rowCount !== 1) throw new ExpenseError(`Line ${index + 1} could not be saved. Add it again.`, 409);
  }

  await client.query(
    `
    UPDATE hr_expense_claims c
    SET (period_start, period_end, net, vat, total) = (
          SELECT min(l.expense_date), max(l.expense_date), COALESCE(sum(l.net), 0), COALESCE(sum(l.vat), 0),
                 COALESCE(sum(l.total), 0)
          FROM hr_expense_lines l WHERE l.claim_id = c.id),
        updated_at = now()
    WHERE c.id = $1 AND c.company_id = $2
    `,
    [claimId, companyId],
  );
}

/** Every line that needs a receipt has one. */
async function assertReadyToSend(client: PoolClient, companyId: string, claimId: string): Promise<void> {
  const settings = await ExpenseSettingsService.get(companyId, client);
  const lines = await client.query<{
    line_no: number;
    total: number;
    kind: ExpenseCategory["kind"];
    receipts: number;
  }>(
    `
    SELECT l.line_no, l.total::float8 AS total, k.kind,
           (SELECT count(*)::int FROM hr_expense_receipts r WHERE r.line_id = l.id AND r.removed_at IS NULL) AS receipts
    FROM hr_expense_lines l
    INNER JOIN hr_expense_categories k ON k.id = l.category_id
    WHERE l.claim_id = $1 ORDER BY l.line_no
    `,
    [claimId],
  );

  if (!lines.rows.length) throw new ExpenseError("Add at least one expense line before sending the claim.", 400);

  const missing = lines.rows
    .filter((l) => l.receipts === 0 && needsReceipt(l.total, l.kind, settings.receipt_over))
    .map((l) => l.line_no);
  if (missing.length) {
    throw new ExpenseError(`Attach a receipt to line ${missing.join(", ")} before sending the claim.`, 400);
  }
}

export class ExpenseService {
  static async options(ctx: AuthContext): Promise<ExpenseOptions> {
    const scope = await resolveScope(ctx);
    const cond = scopeCondition(scope, 2);

    const [employees, categories, settings, currency] = await Promise.all([
      runQuery<ExpenseEmployeeOption>(
        `
        SELECT e.id, ${EMPLOYEE_NAME} AS name, e.employee_code, d.name AS department_name
        FROM employees e
        LEFT JOIN hr_departments d ON d.id = e.department_id
        WHERE e.company_id = $1 AND COALESCE(e.status, 'active') = 'active' AND ${cond.sql}
        ORDER BY name
        `,
        [ctx.companyId, ...cond.params],
      ),
      ExpenseSettingsService.categories(ctx.companyId),
      ExpenseSettingsService.get(ctx.companyId),
      ExpenseSettingsService.currency(ctx.companyId),
    ]);

    return { employees: employees.rows, categories, settings, currency, myEmployeeId: scope.employeeId };
  }

  /** The claims the table's filters match, and in which order. */
  private static async matching(ctx: AuthContext, q: ClaimQuery): Promise<{ where: string; order: string; params: unknown[] }> {
    const cond = visibleClaims(ctx, await resolveScope(ctx), 2);
    const params: unknown[] = [ctx.companyId, ...cond.params];
    const where = ["c.company_id = $1", cond.sql];
    const add = (value: unknown, sql: (p: string) => string) => {
      params.push(value);
      where.push(sql(`$${params.length}`));
    };

    if (q.year) {
      // Claims still being worked on stay in this year's list, however old the spending is.
      add(
        q.year,
        (p) => `(date_part('year', COALESCE(c.period_end, c.created_at::date)) = ${p}::int
                 OR (${p}::int = date_part('year', CURRENT_DATE) AND c.status IN ('draft', 'pending', 'approved')))`,
      );
    }
    if (q.paid_year) add(q.paid_year, (p) => `date_part('year', c.paid_on) = ${p}::int`);
    if (q.search) {
      add(
        `%${q.search}%`,
        (p) => `(${EMPLOYEE_NAME} ILIKE ${p} OR e.employee_code ILIKE ${p} OR c.claim_no ILIKE ${p} OR c.title ILIKE ${p}
                 OR EXISTS (SELECT 1 FROM hr_expense_lines l WHERE l.claim_id = c.id AND l.merchant ILIKE ${p}))`,
      );
    }

    for (const key of CLAIM_COLUMNS) {
      const filter = q.columns[key];
      if (!filter) continue;
      const column = COLUMN_SQL[key];

      if (key === "period_end" || key === "paid_on") {
        // A claim counts for a range when any of its days fall inside it.
        if (filter.from) add(String(filter.from), (p) => `${column} >= ${p}::date`);
        if (filter.to) add(String(filter.to), (p) => `${key === "period_end" ? "c.period_start" : column} <= ${p}::date`);
      } else if (key === "total") {
        if (typeof filter.from === "number") add(filter.from, (p) => `${column} >= ${p}::numeric`);
        if (typeof filter.to === "number") add(filter.to, (p) => `${column} <= ${p}::numeric`);
      } else if (!filter.value) {
        continue;
      } else if (key === "category_name") {
        if (!isUuid(filter.value)) throw new ExpenseError("That category was not found.", 400);
        add(filter.value, (p) => `EXISTS (SELECT 1 FROM hr_expense_lines l WHERE l.claim_id = c.id AND l.category_id = ${p}::uuid)`);
      } else if (key === "over_limit") {
        where.push(filter.value === "over" ? column : `NOT ${column}`);
      } else if (key === "status" || key === "pay_by") {
        add(filter.value, (p) => `${column} = ${p}`);
      } else {
        add(`%${filter.value}%`, (p) => `${column} ILIKE ${p}`);
      }
    }

    const order = q.sort ? `${COLUMN_SQL[q.sort]} ${q.dir === "desc" ? "DESC" : "ASC"} NULLS LAST` : NEWEST_FIRST;
    return { where: where.join(" AND "), order: `${order}, c.claim_no DESC`, params };
  }

  /** One page of the claims table. */
  static async list(ctx: AuthContext, q: ClaimQuery): Promise<ExpenseClaimPage> {
    const { where, order, params } = await this.matching(ctx, q);

    const [rows, count] = await Promise.all([
      runQuery<ExpenseClaim>(
        `${CLAIM_COLUMNS_SELECT} ${CLAIM_FROM} WHERE ${where} ORDER BY ${order}
         LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
        params,
      ),
      runQuery<{ total: number }>(`SELECT count(*)::int AS total ${CLAIM_FROM} WHERE ${where}`, params),
    ]);
    return { rows: rows.rows, total: count.rows[0]?.total ?? 0 };
  }

  /** Every claim the filters match, for the CSV file. */
  static async listAll(ctx: AuthContext, q: ClaimQuery): Promise<ExpenseClaim[]> {
    const { where, order, params } = await this.matching(ctx, q);
    const result = await runQuery<ExpenseClaim>(
      `${CLAIM_COLUMNS_SELECT} ${CLAIM_FROM} WHERE ${where} ORDER BY ${order} LIMIT ${EXPORT_LIMIT}`,
      params,
    );
    return result.rows;
  }

  static async find(ctx: AuthContext, id: string): Promise<ExpenseClaimDetail> {
    const scope = await resolveScope(ctx);
    const cond = visibleClaims(ctx, scope, 3);

    const claim = await runQuery<ExpenseClaim>(`${CLAIM_COLUMNS_SELECT} ${CLAIM_FROM} WHERE c.id = $1 AND c.company_id = $2 AND ${cond.sql}`, [
      id,
      ctx.companyId,
      ...cond.params,
    ]);
    if (!claim.rows[0]) throw new ExpenseError("This claim was not found.", 404);

    const [lines, receipts] = await Promise.all([
      this.lines([id]),
      runQuery<ExpenseReceipt>(
        `SELECT id, line_id, file_name, file_size, mime_type FROM hr_expense_receipts
         WHERE claim_id = $1 AND removed_at IS NULL ORDER BY created_at`,
        [id],
      ),
    ]);

    return { ...claim.rows[0], lines, receipts: receipts.rows };
  }

  /** Lines of claims the caller has already been allowed to see. */
  static async lines(claimIds: string[]): Promise<(ExpenseLine & { claim_id: string })[]> {
    const result = await runQuery<ExpenseLine & { claim_id: string }>(
      `
      SELECT l.id, l.claim_id, to_char(l.expense_date, 'YYYY-MM-DD') AS expense_date, l.category_id,
             k.name AS category_name, k.color AS category_color, k.kind AS category_kind, l.merchant, l.details,
             l.nights, l.miles::float8 AS miles, l.mileage_rate::float8 AS mileage_rate,
             l.net::float8 AS net, l.vat::float8 AS vat, l.total::float8 AS total, l.over_limit
      FROM hr_expense_lines l
      INNER JOIN hr_expense_categories k ON k.id = l.category_id
      WHERE l.claim_id = ANY($1::uuid[])
      ORDER BY l.claim_id, l.line_no
      `,
      [claimIds],
    );
    return result.rows;
  }

  static async create(ctx: AuthContext, input: ExpenseClaimInput): Promise<string> {
    const [scope, categories, currency] = await Promise.all([
      resolveScope(ctx),
      ExpenseSettingsService.categories(ctx.companyId),
      ExpenseSettingsService.currency(ctx.companyId),
    ]);

    return withTransaction(async (client) => {
      await assertEmployee(client, ctx, scope, input.employee_id);

      const inserted = await client.query<{ id: string }>(
        `
        INSERT INTO hr_expense_claims (company_id, claim_no, employee_id, title, purpose, reference, currency, pay_by, created_by)
        VALUES ($1, get_next_sequence($1, 'employee_expenses'), $2, $3, NULLIF($4, ''), NULLIF($5, ''), $6, $7, $8)
        RETURNING id
        `,
        [ctx.companyId, input.employee_id, input.title, input.purpose, input.reference, currency, input.pay_by, ctx.userId],
      );

      await saveLines(client, ctx.companyId, inserted.rows[0].id, input, categories, currency);
      return inserted.rows[0].id;
    });
  }

  /** `ownDraftsOnly`: the caller may create claims but not edit other people's. */
  static async update(ctx: AuthContext, id: string, input: ExpenseClaimInput, ownDraftsOnly = false): Promise<void> {
    const [scope, categories, currency] = await Promise.all([
      resolveScope(ctx),
      ExpenseSettingsService.categories(ctx.companyId),
      ExpenseSettingsService.currency(ctx.companyId),
    ]);

    await withTransaction(async (client) => {
      const claim = await this.lockForChange(client, ctx, scope, id, ownDraftsOnly);
      if (claim.employee_id !== input.employee_id) await assertEmployee(client, ctx, scope, input.employee_id);

      await client.query(
        `
        UPDATE hr_expense_claims
        SET employee_id = $3, title = $4, purpose = NULLIF($5, ''), reference = NULLIF($6, ''), pay_by = $7, updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [id, ctx.companyId, input.employee_id, input.title, input.purpose, input.reference, input.pay_by],
      );
      await saveLines(client, ctx.companyId, id, input, categories, currency);
    });
  }

  /** The claim, when its details and receipts can still be changed. */
  static async lockForChange(
    client: PoolClient,
    ctx: AuthContext,
    scope: ActorScope,
    id: string,
    ownDraftsOnly: boolean,
  ): Promise<LockedClaim> {
    const claim = await lockClaim(client, ctx, scope, id);
    if (ownDraftsOnly && claim.created_by !== ctx.userId) {
      throw new ExpenseError("You do not have permission to change this claim.", 403);
    }
    const closed = CLOSED_TO_CHANGES[claim.status];
    if (closed) throw new ExpenseError(closed, 409);
    return claim;
  }

  /** Send, take back, cancel or restore a claim. */
  static async act(ctx: AuthContext, id: string, action: ClaimAction, ownDraftsOnly = false): Promise<void> {
    const scope = await resolveScope(ctx);
    const rules: Record<ClaimAction, { from: ClaimStatus[]; to: ClaimStatus; refused: string }> = {
      submit: { from: ["draft", "rejected"], to: "pending", refused: "This claim has already been sent." },
      withdraw: { from: ["pending"], to: "draft", refused: "Only a claim that is waiting for approval can be taken back." },
      cancel: { from: ["draft", "rejected"], to: "cancelled", refused: "Only a draft or rejected claim can be cancelled." },
      restore: { from: ["cancelled"], to: "draft", refused: "This claim isn't cancelled." },
    };
    const rule = rules[action];

    await withTransaction(async (client) => {
      const claim = await lockClaim(client, ctx, scope, id);
      if (ownDraftsOnly && claim.created_by !== ctx.userId) {
        throw new ExpenseError("You do not have permission to change this claim.", 403);
      }
      if (!rule.from.includes(claim.status)) throw new ExpenseError(rule.refused, 409);
      if (action === "submit") await assertReadyToSend(client, ctx.companyId, id);

      await client.query(
        `
        UPDATE hr_expense_claims
        SET status = $3::varchar,
            submitted_at = CASE WHEN $3::varchar = 'pending' THEN now() ELSE submitted_at END,
            submitted_by = CASE WHEN $3::varchar = 'pending' THEN $4::uuid ELSE submitted_by END,
            decided_at = NULL, decided_by = NULL,
            decision_note = CASE WHEN $3::varchar = 'pending' THEN NULL ELSE decision_note END,
            updated_at = now()
        WHERE id = $1 AND company_id = $2
        `,
        [id, ctx.companyId, rule.to, ctx.userId],
      );

      if (action === "submit") {
        const metaRes = await client.query<{
          claim_no: string;
          title: string;
          purpose: string | null;
          total: number;
          currency: string;
          employee_id: string;
        }>(
          `SELECT claim_no, title, purpose, total::float8 AS total, currency, employee_id
           FROM hr_expense_claims WHERE id = $1 AND company_id = $2`,
          [id, ctx.companyId],
        );
        const meta = metaRes.rows[0];
        if (meta) {
          await ApprovalEngine.routeRequest(client, {
            companyId: ctx.companyId,
            documentType: "employee_expenses",
            recordId: id,
            recordNo: meta.claim_no,
            title: meta.title,
            summary: meta.purpose,
            requesterEmployeeId: meta.employee_id,
            requesterUserId: ctx.userId,
            amount: meta.total,
            currency: meta.currency,
          });
        }
      } else if (action === "withdraw" || action === "cancel") {
        await ApprovalEngine.syncStatus(client, {
          companyId: ctx.companyId,
          documentType: "employee_expenses",
          recordId: id,
          status: "cancelled",
          action: "cancelled",
          actorUserId: ctx.userId,
          note: action === "withdraw" ? "Withdrawn before a decision" : "Cancelled",
        });
      }
    });
  }

  static async decide(ctx: AuthContext, id: string, input: ClaimDecisionInput): Promise<void> {
    const scope = await resolveScope(ctx);
    const reopen = input.action === "reopen";

    await withTransaction(async (client) => {
      const claim = await lockClaim(client, ctx, scope, id);
      assertNotOwn(ctx, scope, claim, reopen ? "reopen" : input.action);

      const allowed: ClaimStatus[] = reopen ? ["approved", "rejected"] : ["pending"];
      if (!allowed.includes(claim.status)) {
        throw new ExpenseError(
          reopen ? "Only an approved or rejected claim can go back to waiting." : `${claim.claim_no} is no longer waiting for approval.`,
          409,
        );
      }

      const nextStatus: "pending" | "approved" | "rejected" = reopen
        ? "pending"
        : input.action === "approve"
          ? "approved"
          : "rejected";

      await client.query(
        `
        UPDATE hr_expense_claims
        SET status = $3::varchar, decision_note = NULLIF($4, ''), updated_at = now(),
            decided_by = CASE WHEN $3::varchar = 'pending' THEN NULL ELSE $5::uuid END,
            decided_at = CASE WHEN $3::varchar = 'pending' THEN NULL ELSE now() END
        WHERE id = $1 AND company_id = $2
        `,
        [id, ctx.companyId, nextStatus, input.note, ctx.userId],
      );

      await ApprovalEngine.syncStatus(client, {
        companyId: ctx.companyId,
        documentType: "employee_expenses",
        recordId: id,
        status: nextStatus,
        action: nextStatus === "pending" ? "reopened" : nextStatus,
        actorUserId: ctx.userId,
        note: input.note,
      });
    });
  }

  /** Records that claims were paid back (no money is moved from here), or undoes that. All of them or none. */
  static async pay(ctx: AuthContext, input: ClaimPaymentInput): Promise<number> {
    const scope = await resolveScope(ctx);
    const pay = input.action === "pay";
    // The same order every time, so two people paying at once can't block each other.
    const ids = [...new Set(input.claim_ids)].sort();

    await withTransaction(async (client) => {
      for (const id of ids) {
        const claim = await lockClaim(client, ctx, scope, id);
        assertNotOwn(ctx, scope, claim, "pay");
        if (claim.status !== (pay ? "approved" : "reimbursed")) {
          throw new ExpenseError(
            pay ? `${claim.claim_no} isn't approved and waiting to be paid. Nothing was changed.` : `${claim.claim_no} isn't marked as paid.`,
            409,
          );
        }
      }

      await client.query(
        pay
          ? `UPDATE hr_expense_claims SET status = 'reimbursed', paid_on = $3, payment_reference = NULLIF($4, ''), paid_by = $5,
                    updated_at = now()
             WHERE company_id = $1 AND id = ANY($2::uuid[])`
          : `UPDATE hr_expense_claims SET status = 'approved', paid_on = NULL, payment_reference = NULL, paid_by = NULL,
                    updated_at = now()
             WHERE company_id = $1 AND id = ANY($2::uuid[])`,
        input.action === "pay" ? [ctx.companyId, ids, input.paid_on, input.reference, ctx.userId] : [ctx.companyId, ids],
      );
    });

    return ids.length;
  }
}
