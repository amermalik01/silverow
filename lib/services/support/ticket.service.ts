// lib/services/support/ticket.service.ts

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import {
  DONE_STATUSES,
  TICKET_PAGE_SIZE,
  type TicketPriority,
  type TicketRange,
  type TicketStatus,
} from "@/lib/support/ticket-options";
import type { PoolClient } from "pg";

import type {
  SupportTicketCreateInput,
  SupportTicketFilter,
  SupportTicketQuickChange,
  SupportTicketUpdateInput,
} from "@/lib/validations/support-ticket.schema";
import type {
  CreatedSupportTicket,
  SupportTicketActivity,
  SupportTicketCustomerOption,
  SupportTicketOrderOption,
  SupportTicketProductOption,
  SupportTicketDetail,
  SupportTicketOptions,
  SupportTicketQuickChangeResult,
  SupportTicketPage,
  SupportTicketRow,
  SupportTicketSummary,
} from "@/types/support/ticket";

export class SupportTicketError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
  }
}

/** Builds a WHERE clause with numbered parameters. */
class Where {
  readonly parts: string[] = [];
  readonly params: unknown[] = [];

  add(sql: (next: string) => string, value: unknown): void {
    this.params.push(value);
    this.parts.push(sql(`$${this.params.length}`));
  }

  raw(sql: string): void {
    this.parts.push(sql);
  }

  get sql(): string {
    return this.parts.length ? `WHERE ${this.parts.join(" AND ")}` : "";
  }
}

const RANGE_SQL: Record<TicketRange, string | null> = {
  "7d": "t.created_at >= now() - interval '7 days'",
  "30d": "t.created_at >= now() - interval '30 days'",
  "90d": "t.created_at >= now() - interval '90 days'",
  year: "t.created_at >= date_trunc('year', now())",
  all: null,
};

/** Company, the "own" permission scope (tickets they raised or are assigned to) and the date range. */
function baseWhere(ctx: AuthContext, range: TicketRange): Where {
  const where = new Where();

  where.add((p) => `t.company_id = ${p}`, ctx.companyId);

  if (ctx.scope === "own") {
    where.add((p) => `(t.created_by = ${p} OR t.assign_person_id = ${p})`, ctx.userId);
  }

  const rangeSql = RANGE_SQL[range];
  if (rangeSql) where.raw(rangeSql);

  return where;
}

/** "Own" scope: only tickets they raised or are assigned to. Empty for wider scopes. */
export function ownSql(ctx: AuthContext, param: string): string {
  return ctx.scope === "own" ? ` AND (t.created_by = ${param} OR t.assign_person_id = ${param})` : "";
}

/** Sets close_date when a ticket becomes Resolved / Closed and clears it when it is reopened. */
const CLOSE_DATE_SQL = (isDoneParam: string) =>
  `CASE WHEN ${isDoneParam}::boolean THEN COALESCE(close_date, CURRENT_DATE) ELSE NULL END`;

const isDone = (status: TicketStatus) => DONE_STATUSES.includes(status);

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "23505";
}

export async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

interface LockedTicket {
  ticket_no: string;
  status: TicketStatus;
  priority: TicketPriority;
  assign_person_id: string | null;
  assign_person: string | null;
  item_id: string | null;
  product_name: string | null;
  sales_order_id: string | null;
  link_to_so: string | null;
}

interface LinkInput {
  customer_id: string | null;
  assigned_to: string | null;
  item_id: string | null;
  product_name: string | null;
  sales_order_id: string | null;
  order_no: string | null;
}

/** What the linked records give the ticket: the names saved alongside the links. */
interface ResolvedLinks {
  assigneeName: string | null;
  productName: string | null;
  orderNo: string | null;
}

/**
 * Checks every link on a ticket and returns the names to save with it.
 * The customer, product and order must be this company's, and the assignee one of its active users.
 * When editing (`before`), links that haven't changed stay even if the record has since been
 * deactivated, and a product or order typed on an old ticket stays until it is replaced or cleared.
 */
async function checkLinks(
  client: PoolClient,
  ctx: AuthContext,
  input: LinkInput,
  before?: LockedTicket,
): Promise<ResolvedLinks> {
  if (input.customer_id) {
    const customer = await client.query(
      `SELECT 1 FROM parties WHERE id = $1 AND company_id = $2 AND is_customer = true`,
      [input.customer_id, ctx.companyId],
    );
    if (!customer.rowCount) throw new SupportTicketError("That customer no longer exists. Choose it again.", 400);
  }

  let productName: string | null = null;
  if (input.item_id && before?.item_id === input.item_id) {
    productName = before.product_name;
  } else if (input.item_id) {
    const item = await client.query<{ name: string }>(
      `SELECT name FROM items WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL AND status = 1`,
      [input.item_id, ctx.companyId],
    );
    if (!item.rowCount) throw new SupportTicketError("That product is no longer available. Choose it again.", 400);
    productName = item.rows[0].name;
  } else if (before && !before.item_id && before.product_name && input.product_name === before.product_name) {
    productName = before.product_name;
  }

  let orderNo: string | null = null;
  if (input.sales_order_id && before?.sales_order_id === input.sales_order_id) {
    orderNo = before.link_to_so;
  } else if (input.sales_order_id) {
    const order = await client.query<{ order_no: string; customer_id: string }>(
      `SELECT order_no, customer_id FROM sales_orders WHERE id = $1 AND company_id = $2`,
      [input.sales_order_id, ctx.companyId],
    );
    if (!order.rowCount) throw new SupportTicketError("That sales order no longer exists. Choose it again.", 400);
    if (input.customer_id && order.rows[0].customer_id !== input.customer_id) {
      throw new SupportTicketError("That sales order belongs to another customer. Choose one of this customer's orders.", 400);
    }
    orderNo = order.rows[0].order_no;
  } else if (before && !before.sales_order_id && before.link_to_so && input.order_no === before.link_to_so) {
    orderNo = before.link_to_so;
  }

  let assigneeName: string | null = null;
  if (input.assigned_to && before?.assign_person_id === input.assigned_to) {
    assigneeName = before.assign_person;
  } else if (input.assigned_to) {
    const assignee = await client.query<{ name: string }>(
      `SELECT COALESCE(NULLIF(btrim(name), ''), email) AS name
       FROM users WHERE id = $1 AND company_id = $2 AND status = 'active'`,
      [input.assigned_to, ctx.companyId],
    );
    if (!assignee.rowCount) throw new SupportTicketError("That person can't be assigned tickets. Choose someone else.", 400);
    assigneeName = assignee.rows[0].name;
  }

  return { assigneeName, productName, orderNo };
}

/** Locks a ticket the caller may change and returns what it was. */
async function lockTicket(
  client: PoolClient,
  ctx: AuthContext,
  id: string,
): Promise<LockedTicket> {
  const found = await client.query<LockedTicket>(
    `SELECT t.ticket_no, t.status, t.priority, t.assign_person_id, t.assign_person,
            t.item_id, NULLIF(t.product_name, '') AS product_name,
            t.sales_order_id, NULLIF(t.link_to_so, '') AS link_to_so
     FROM support_tickets t
     WHERE t.id = $1 AND t.company_id = $2${ownSql(ctx, "$3")}
     FOR UPDATE`,
    ctx.scope === "own" ? [id, ctx.companyId, ctx.userId] : [id, ctx.companyId],
  );

  if (!found.rowCount) throw new SupportTicketError("This ticket no longer exists.", 404);

  return found.rows[0];
}

async function logStatus(
  client: PoolClient,
  ctx: AuthContext,
  id: string,
  from: string | null,
  to: string,
  remarks: string,
): Promise<void> {
  await client.query(
    `INSERT INTO support_ticket_status_history
       (company_id, support_ticket_id, previous_status, new_status, changed_by, remarks)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [ctx.companyId, id, from, to, ctx.userId, remarks],
  );
}

const ROW_SELECT = `
  SELECT
    t.id,
    t.ticket_no,
    t.subject,
    t.customer_name,
    NULLIF(t.email, '') AS email,
    NULLIF(t.product_name, '') AS product_name,
    NULLIF(t.batch_frame_no, '') AS serial_no,
    t.ticket_type,
    t.priority,
    t.status,
    t.source,
    t.assign_person_id AS assigned_to_id,
    COALESCE(NULLIF(u.name, ''), u.email, NULLIF(t.assign_person, '')) AS assigned_to_name,
    to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
  FROM support_tickets t
  LEFT JOIN users u ON u.id = t.assign_person_id`;

export class SupportTicketService {
  static async list(ctx: AuthContext, filter: SupportTicketFilter): Promise<SupportTicketPage> {
    const where = baseWhere(ctx, filter.range);

    switch (filter.tab) {
      case "mine":
        where.add((p) => `t.assign_person_id = ${p}`, ctx.userId);
        break;
      case "warranty":
        where.raw("t.ticket_type = 'Warranty'");
        break;
      case "service":
        where.raw("t.ticket_type = 'Service'");
        break;
      case "open":
        where.raw("t.status = 'Open'");
        break;
      case "resolved":
        where.add((p) => `t.status = ANY(${p}::text[])`, DONE_STATUSES);
        break;
      case "all":
        break;
    }

    if (filter.type) where.add((p) => `t.ticket_type = ${p}`, filter.type);
    if (filter.priority) where.add((p) => `t.priority = ${p}`, filter.priority);
    if (filter.status) where.add((p) => `t.status = ${p}`, filter.status);

    if (filter.search) {
      where.add(
        (p) => `(
          t.ticket_no ILIKE ${p} OR t.subject ILIKE ${p} OR t.customer_name ILIKE ${p}
          OR t.email ILIKE ${p} OR t.batch_frame_no ILIKE ${p} OR t.product_name ILIKE ${p}
        )`,
        `%${filter.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      );
    }

    const count = await runQuery<{ total: number }>(
      `SELECT count(*)::int AS total FROM support_tickets t ${where.sql}`,
      where.params,
    );
    const total = count.rows[0]?.total ?? 0;

    const lastPage = Math.max(1, Math.ceil(total / TICKET_PAGE_SIZE));
    const page = Math.min(filter.page, lastPage);

    const rows = await runQuery<SupportTicketRow>(
      `${ROW_SELECT}
       ${where.sql}
       ORDER BY t.created_at DESC, t.ticket_no DESC
       LIMIT ${TICKET_PAGE_SIZE} OFFSET ${(page - 1) * TICKET_PAGE_SIZE}`,
      where.params,
    );

    return { rows: rows.rows, total, page, pageSize: TICKET_PAGE_SIZE };
  }

  static async summary(ctx: AuthContext, range: TicketRange): Promise<SupportTicketSummary> {
    const where = baseWhere(ctx, range);
    where.params.push(DONE_STATUSES);
    const done = `$${where.params.length}::text[]`;

    const result = await runQuery<SupportTicketSummary>(
      `SELECT
         count(*)::int AS total,
         count(*) FILTER (WHERE t.status = 'Open')::int AS open,
         count(*) FILTER (WHERE t.status = 'In Progress')::int AS "inProgress",
         count(*) FILTER (WHERE t.status = ANY(${done}))::int AS resolved
       FROM support_tickets t
       ${where.sql}`,
      where.params,
    );

    return result.rows[0] ?? { total: 0, open: 0, inProgress: 0, resolved: 0 };
  }

  static async options(ctx: AuthContext): Promise<SupportTicketOptions> {
    const users = await runQuery<{ id: string; name: string; email: string }>(
      `SELECT id, COALESCE(NULLIF(btrim(name), ''), email) AS name, email
       FROM users
       WHERE company_id = $1 AND status = 'active'
       ORDER BY lower(COALESCE(NULLIF(btrim(name), ''), email))`,
      [ctx.companyId],
    );

    return { users: users.rows, myUserId: ctx.userId };
  }

  static async searchCustomers(ctx: AuthContext, search: string): Promise<SupportTicketCustomerOption[]> {
    const term = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

    const result = await runQuery<SupportTicketCustomerOption>(
      `SELECT id, name, NULLIF(customer_code, '') AS code,
              NULLIF(email, '') AS email,
              COALESCE(NULLIF(phone, ''), NULLIF(mobile, '')) AS phone
       FROM parties
       WHERE company_id = $1 AND is_customer = true AND status = 'active'
         AND ($2 = '%%' OR name ILIKE $2 OR customer_code ILIKE $2 OR email ILIKE $2)
       ORDER BY name
       LIMIT 20`,
      [ctx.companyId, term],
    );

    return result.rows;
  }

  /** Active products (items) to pick from. */
  static async searchProducts(ctx: AuthContext, search: string): Promise<SupportTicketProductOption[]> {
    const term = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

    const result = await runQuery<SupportTicketProductOption>(
      `SELECT id, item_code AS code, name,
              COALESCE(standard_cost, standard_purchase_price, 0)::float AS cost
       FROM items
       WHERE company_id = $1 AND deleted_at IS NULL AND status = 1
         AND ($2 = '%%' OR name ILIKE $2 OR item_code ILIKE $2 OR barcode ILIKE $2)
       ORDER BY name
       LIMIT 20`,
      [ctx.companyId, term],
    );

    return result.rows;
  }

  /** Sales orders to pick from, only the customer's own when one is chosen. */
  static async searchOrders(
    ctx: AuthContext,
    search: string,
    customerId: string | null,
  ): Promise<SupportTicketOrderOption[]> {
    const term = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

    const result = await runQuery<SupportTicketOrderOption>(
      `SELECT so.id, so.order_no,
              COALESCE(NULLIF(p.name, ''), NULLIF(so.customer_name, '')) AS customer_name,
              to_char(so.order_date, 'YYYY-MM-DD') AS order_date,
              so.status::text AS status
       FROM sales_orders so
       LEFT JOIN parties p ON p.id = so.customer_id
       WHERE so.company_id = $1
         AND ($3::uuid IS NULL OR so.customer_id = $3::uuid)
         AND ($2 = '%%' OR so.order_no ILIKE $2 OR so.cust_order_no ILIKE $2 OR p.name ILIKE $2)
       ORDER BY so.order_date DESC, so.order_no DESC
       LIMIT 20`,
      [ctx.companyId, term, customerId],
    );

    return result.rows;
  }

  static async find(ctx: AuthContext, id: string): Promise<SupportTicketDetail> {
    const result = await runQuery<Omit<SupportTicketDetail, "activity">>(
      `SELECT
         t.id, t.ticket_no, t.subject,
         t.customer_no AS customer_id, t.customer_name,
         NULLIF(t.email, '') AS email, NULLIF(t.telephone, '') AS phone,
         t.item_id, i.item_code, NULLIF(t.product_name, '') AS product_name,
         NULLIF(i.image_url, '') AS item_image,
         NULLIF(t.batch_frame_no, '') AS serial_no,
         t.sales_order_id, NULLIF(t.link_to_so, '') AS order_no,
         t.ticket_type, t.category, t.priority, t.status,
         t.assign_person_id AS assigned_to_id,
         COALESCE(NULLIF(u.name, ''), u.email, NULLIF(t.assign_person, '')) AS assigned_to_name,
         t.department, t.source,
         COALESCE(t.general_description, '') AS description,
         t.next_action,
         to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
         to_char(t.open_date, 'YYYY-MM-DD') AS open_date,
         to_char(t.close_date, 'YYYY-MM-DD') AS close_date,
         to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
         COALESCE(NULLIF(c.name, ''), c.email) AS created_by_name,
         to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at,
         to_char(so.order_date, 'YYYY-MM-DD') AS order_date,
         to_char(t.purchase_date, 'YYYY-MM-DD') AS purchase_date,
         to_char(t.warranty_until, 'YYYY-MM-DD') AS warranty_until,
         to_char(t.follow_up_date, 'YYYY-MM-DD') AS follow_up_date,
         t.follow_up_reminder,
         (SELECT count(*)::int FROM support_ticket_communications m
           WHERE m.company_id = t.company_id AND m.ticket_id = t.id) AS communication_count,
         (SELECT count(*)::int FROM attachments a
           WHERE a.company_id = t.company_id AND a.module = 'support_ticket' AND a.record_id = t.id) AS attachment_count
       FROM support_tickets t
       LEFT JOIN users u ON u.id = t.assign_person_id
       LEFT JOIN users c ON c.id = t.created_by
       LEFT JOIN items i ON i.id = t.item_id
       LEFT JOIN sales_orders so ON so.id = t.sales_order_id
       WHERE t.id = $1 AND t.company_id = $2${ownSql(ctx, "$3")}`,
      ctx.scope === "own" ? [id, ctx.companyId, ctx.userId] : [id, ctx.companyId],
    );

    const ticket = result.rows[0];
    if (!ticket) throw new SupportTicketError("This ticket no longer exists.", 404);

    const activity = await runQuery<SupportTicketActivity>(
      `SELECT h.id, h.previous_status, h.new_status,
              COALESCE(NULLIF(u.name, ''), u.email) AS changed_by_name,
              to_char(h.changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS changed_at,
              h.remarks
       FROM support_ticket_status_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.company_id = $1 AND h.support_ticket_id = $2
       ORDER BY h.changed_at DESC
       LIMIT 20`,
      [ctx.companyId, id],
    );

    return { ...ticket, activity: activity.rows };
  }

  static async create(ctx: AuthContext, input: SupportTicketCreateInput): Promise<CreatedSupportTicket> {
    try {
      return await inTransaction(async (client) => {
        const links = await checkLinks(client, ctx, input);

        const inserted = await client.query<CreatedSupportTicket>(
          `INSERT INTO support_tickets (
             company_id, ticket_no, subject,
             customer_no, customer_name, email, telephone,
             product_name, batch_frame_no, link_to_so,
             ticket_type, category, priority, status,
             assign_person_id, assign_person, department, source,
             general_description, next_action, due_date,
             open_date, created_by, updated_by,
             item_id, sales_order_id
           ) VALUES (
             $1, get_next_sequence($1, 'support_ticket'), $2,
             $3, $4, $5, $6,
             $7, $8, $9,
             $10, $11, $12, $13,
             $14, $15, $16, $17,
             $18, $19, $20,
             CURRENT_DATE, $21, $21,
             $22, $23
           )
           RETURNING id, ticket_no`,
          [
            ctx.companyId,
            input.subject,
            input.customer_id,
            input.customer_name,
            input.email,
            input.phone,
            links.productName,
            input.serial_no,
            links.orderNo,
            input.ticket_type,
            input.category,
            input.priority,
            input.status,
            input.assigned_to,
            links.assigneeName,
            input.department,
            input.source,
            input.description,
            input.next_action,
            input.due_date,
            ctx.userId,
            input.item_id,
            input.sales_order_id,
          ],
        );

        const ticket = inserted.rows[0];
        await logStatus(client, ctx, ticket.id, null, input.status, "Ticket created");

        return ticket;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new SupportTicketError(
          "That ticket number is already used. Check the Support Tickets number series in Setup > Sequences.",
          409,
        );
      }
      throw err;
    }
  }

  static async update(ctx: AuthContext, id: string, input: SupportTicketUpdateInput): Promise<void> {
    await inTransaction(async (client) => {
      const before = await lockTicket(client, ctx, id);
      const links = await checkLinks(client, ctx, input, before);

      await client.query(
        `UPDATE support_tickets SET
           subject = $3,
           customer_no = $4, customer_name = $5, email = $6, telephone = $7,
           product_name = $8, batch_frame_no = $9, link_to_so = $10,
           ticket_type = $11, category = $12, priority = $13, status = $14,
           assign_person_id = $15, assign_person = $16, department = $17, source = $18,
           general_description = $19, next_action = $20, due_date = $21,
           close_date = ${CLOSE_DATE_SQL("$23")},
           item_id = $24, sales_order_id = $25,
           updated_by = $22, updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [
          id,
          ctx.companyId,
          input.subject,
          input.customer_id,
          input.customer_name,
          input.email,
          input.phone,
          links.productName,
          input.serial_no,
          links.orderNo,
          input.ticket_type,
          input.category,
          input.priority,
          input.status,
          input.assigned_to,
          links.assigneeName,
          input.department,
          input.source,
          input.description,
          input.next_action,
          input.due_date,
          ctx.userId,
          isDone(input.status),
          input.item_id,
          input.sales_order_id,
        ],
      );

      if (before.status !== input.status) {
        await logStatus(client, ctx, id, before.status, input.status, "Ticket edited");
      }
    });
  }

  /** Status and / or priority from the ⋮ menu. Returns the old values so the change can be undone. */
  static async quickChange(
    ctx: AuthContext,
    id: string,
    change: SupportTicketQuickChange,
  ): Promise<SupportTicketQuickChangeResult> {
    return inTransaction(async (client) => {
      const before = await lockTicket(client, ctx, id);
      const status = change.status ?? before.status;
      const priority = change.priority ?? before.priority;

      await client.query(
        `UPDATE support_tickets SET
           status = $3, priority = $4,
           close_date = ${CLOSE_DATE_SQL("$6")},
           updated_by = $5, updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [id, ctx.companyId, status, priority, ctx.userId, isDone(status)],
      );

      if (status !== before.status) {
        await logStatus(client, ctx, id, before.status, status, "Status changed");
      }

      return {
        ticket_no: before.ticket_no,
        previous: { status: before.status, priority: before.priority },
        current: { status, priority },
      };
    });
  }
}
