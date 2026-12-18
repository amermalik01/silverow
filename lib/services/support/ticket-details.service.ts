// lib/services/support/ticket-details.service.ts
// The ticket page's tabs: communication, participants and follow-up, parts & services,
// warranty, and the History timeline. Every call checks the ticket is in the caller's scope.

import type { PoolClient } from "pg";

import { pool, runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import {
  COMM_CHANNELS,
  type ClaimStatus,
  type CommChannel,
  type HistoryFilter,
  type HistoryKind,
} from "@/lib/support/ticket-options";
import type {
  SupportClaimCreateInput,
  SupportCommunicationInput,
  SupportCostsInput,
  SupportFollowUpInput,
  SupportHistoryFilterInput,
  SupportWarrantyDatesInput,
} from "@/lib/validations/support-ticket-details.schema";
import type {
  SupportTicketCommunication,
  SupportTicketCommunicationPage,
  SupportTicketCosts,
  SupportTicketHistory,
  SupportTicketHistoryEntry,
  SupportTicketParticipant,
  SupportTicketPartLine,
  SupportTicketServiceLine,
  SupportTicketSupplierOption,
  SupportTicketWarranty,
  SupportWarrantyClaim,
} from "@/types/support/ticket";

import { SupportTicketError, inTransaction, isUniqueViolation, ownSql } from "./ticket.service";

type Db = Pick<PoolClient, "query">;

const ISO_TS = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const ISO_DATE = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
const USER_NAME = (alias: string) => `COALESCE(NULLIF(btrim(${alias}.name), ''), ${alias}.email)`;

interface TicketCore {
  id: string;
  ticket_no: string;
  customer_name: string;
  email: string | null;
  phone: string | null;
  assign_person_id: string | null;
  assign_person: string | null;
}

/** The ticket, if it exists and is in the caller's scope. `lock` holds it for the transaction. */
async function getTicket(db: Db, ctx: AuthContext, id: string, lock = false): Promise<TicketCore> {
  const found = await db.query<TicketCore>(
    `SELECT t.id, t.ticket_no, t.customer_name,
            NULLIF(t.email, '') AS email, NULLIF(t.telephone, '') AS phone,
            t.assign_person_id, t.assign_person
     FROM support_tickets t
     WHERE t.id = $1 AND t.company_id = $2${ownSql(ctx, "$3")}
     ${lock ? "FOR UPDATE" : ""}`,
    ctx.scope === "own" ? [id, ctx.companyId, ctx.userId] : [id, ctx.companyId],
  );

  if (!found.rowCount) throw new SupportTicketError("This ticket no longer exists.", 404);
  return found.rows[0];
}

async function logEvent(
  db: Db,
  ctx: AuthContext,
  ticketId: string,
  kind: "parts" | "warranty" | "edit" | "other",
  title: string,
  detail: string | null,
): Promise<void> {
  await db.query(
    `INSERT INTO support_ticket_events (company_id, ticket_id, kind, title, detail, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [ctx.companyId, ticketId, kind, title, detail, ctx.userId],
  );
}

async function touch(db: Db, ctx: AuthContext, ticketId: string): Promise<void> {
  await db.query(`UPDATE support_tickets SET updated_by = $3, updated_at = now() WHERE id = $1 AND company_id = $2`, [
    ticketId,
    ctx.companyId,
    ctx.userId,
  ]);
}

const gbp = (value: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value);

/* ── Communication ───────────────────────────────────────────────────────── */

export class SupportTicketCommunicationService {
  static async list(ctx: AuthContext, ticketId: string, channel: CommChannel | null): Promise<SupportTicketCommunicationPage> {
    const ticket = await getTicket(pool, ctx, ticketId);

    const items = await runQuery<SupportTicketCommunication>(
      `SELECT m.id, m.channel, m.direction, m.subject, m.body, m.contact_name, m.contact_address, m.call_minutes,
              ${ISO_TS("m.occurred_at")} AS occurred_at,
              ${USER_NAME("u")} AS created_by_name
       FROM support_ticket_communications m
       LEFT JOIN users u ON u.id = m.created_by
       WHERE m.company_id = $1 AND m.ticket_id = $2 AND ($3::text IS NULL OR m.channel = $3)
       ORDER BY m.occurred_at DESC
       LIMIT 200`,
      [ctx.companyId, ticketId, channel],
    );

    const countRows = await runQuery<{ channel: CommChannel; total: number }>(
      `SELECT channel, count(*)::int AS total
       FROM support_ticket_communications
       WHERE company_id = $1 AND ticket_id = $2
       GROUP BY channel`,
      [ctx.companyId, ticketId],
    );
    const counts = Object.fromEntries(COMM_CHANNELS.map((c) => [c, 0])) as Record<CommChannel, number>;
    for (const row of countRows.rows) counts[row.channel] = row.total;

    return { items: items.rows, counts, participants: await participants(ctx, ticket) };
  }

  static async add(ctx: AuthContext, ticketId: string, input: SupportCommunicationInput): Promise<void> {
    await inTransaction(async (client) => {
      const ticket = await getTicket(client, ctx, ticketId, true);

      const direction = input.channel === "Note" ? "Internal" : input.direction;
      const contactAddress =
        input.channel === "Email" ? ticket.email : input.channel === "Note" ? null : ticket.phone;

      await client.query(
        `INSERT INTO support_ticket_communications
           (company_id, ticket_id, channel, direction, subject, body, contact_name, contact_address, call_minutes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          ctx.companyId,
          ticketId,
          input.channel,
          direction,
          input.channel === "Email" ? input.subject : null,
          input.body,
          input.channel === "Note" ? null : ticket.customer_name,
          contactAddress,
          input.channel === "Call" ? input.call_minutes : null,
          ctx.userId,
        ],
      );
      await touch(client, ctx, ticketId);
    });
  }

  static async addParticipant(ctx: AuthContext, ticketId: string, userId: string): Promise<void> {
    await inTransaction(async (client) => {
      const ticket = await getTicket(client, ctx, ticketId, true);

      const user = await client.query<{ name: string }>(
        `SELECT ${USER_NAME("u")} AS name FROM users u WHERE u.id = $1 AND u.company_id = $2 AND u.status = 'active'`,
        [userId, ctx.companyId],
      );
      if (!user.rowCount) throw new SupportTicketError("That person can't be added. Choose someone else.", 400);
      if (ticket.assign_person_id === userId) {
        throw new SupportTicketError(`${user.rows[0].name} already owns this ticket.`, 409);
      }

      const added = await client.query(
        `INSERT INTO support_ticket_participants (company_id, ticket_id, user_id, created_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (ticket_id, user_id) DO NOTHING`,
        [ctx.companyId, ticketId, userId, ctx.userId],
      );
      if (!added.rowCount) throw new SupportTicketError(`${user.rows[0].name} is already following this ticket.`, 409);

      await logEvent(client, ctx, ticketId, "other", "Participant Added", `${user.rows[0].name} is following the ticket.`);
    });
  }

  static async setFollowUp(ctx: AuthContext, ticketId: string, input: SupportFollowUpInput): Promise<void> {
    await inTransaction(async (client) => {
      await getTicket(client, ctx, ticketId, true);
      await client.query(
        `UPDATE support_tickets
         SET follow_up_date = $3, follow_up_reminder = $4, updated_by = $5, updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [ticketId, ctx.companyId, input.follow_up_date, input.follow_up_date ? input.follow_up_reminder : null, ctx.userId],
      );
    });
  }
}

/** The customer (Primary), the assignee (Owner) and anyone following the ticket. */
async function participants(ctx: AuthContext, ticket: TicketCore): Promise<SupportTicketParticipant[]> {
  const list: SupportTicketParticipant[] = [
    { key: "customer", name: ticket.customer_name, subtitle: "Customer", role: "Primary" },
  ];

  if (ticket.assign_person_id) {
    list.push({
      key: ticket.assign_person_id,
      name: ticket.assign_person ?? "Assigned user",
      subtitle: "Assigned",
      role: "Owner",
    });
  }

  const followers = await runQuery<{ user_id: string; name: string; email: string }>(
    `SELECT p.user_id, ${USER_NAME("u")} AS name, u.email
     FROM support_ticket_participants p
     JOIN users u ON u.id = p.user_id
     WHERE p.company_id = $1 AND p.ticket_id = $2
     ORDER BY p.created_at`,
    [ctx.companyId, ticket.id],
  );

  for (const f of followers.rows) {
    if (f.user_id === ticket.assign_person_id) continue;
    list.push({ key: f.user_id, name: f.name, subtitle: f.email, role: "Follower" });
  }

  return list;
}

/* ── Parts & services ────────────────────────────────────────────────────── */

async function vatRate(ctx: AuthContext): Promise<number> {
  const rate = await runQuery<{ rate: string }>(
    `SELECT rate FROM vat_rates
     WHERE company_id = $1 AND is_active IS NOT FALSE AND name ILIKE 'standard%'
     ORDER BY created_at
     LIMIT 1`,
    [ctx.companyId],
  );
  return rate.rows[0] ? Number(rate.rows[0].rate) : 20;
}

export class SupportTicketCostService {
  static async get(ctx: AuthContext, ticketId: string): Promise<SupportTicketCosts> {
    await getTicket(pool, ctx, ticketId);

    const [parts, services, notes, vat] = await Promise.all([
      runQuery<SupportTicketPartLine>(
        `SELECT id, item_id, item_code, description,
                quantity::float AS quantity, unit_cost::float AS unit_cost, allocation
         FROM support_ticket_parts
         WHERE company_id = $1 AND ticket_id = $2
         ORDER BY line_no`,
        [ctx.companyId, ticketId],
      ),
      runQuery<SupportTicketServiceLine>(
        `SELECT id, service_name, description, hours::float AS hours, rate::float AS rate, allocation
         FROM support_ticket_services
         WHERE company_id = $1 AND ticket_id = $2
         ORDER BY line_no`,
        [ctx.companyId, ticketId],
      ),
      runQuery<{ parts_notes: string | null }>(
        `SELECT parts_notes FROM support_tickets WHERE id = $1 AND company_id = $2`,
        [ticketId, ctx.companyId],
      ),
      vatRate(ctx),
    ]);

    return {
      parts: parts.rows,
      services: services.rows,
      notes: notes.rows[0]?.parts_notes ?? "",
      vat_rate: vat,
      currency: "GBP",
    };
  }

  /** Replaces the ticket's parts and services with these lines. */
  static async save(ctx: AuthContext, ticketId: string, input: SupportCostsInput): Promise<void> {
    await inTransaction(async (client) => {
      await getTicket(client, ctx, ticketId, true);

      const itemIds = [...new Set(input.parts.map((p) => p.item_id))];
      const items = new Map<string, string>();
      if (itemIds.length) {
        const found = await client.query<{ id: string; item_code: string }>(
          `SELECT id, item_code FROM items WHERE company_id = $1 AND id = ANY($2::uuid[])`,
          [ctx.companyId, itemIds],
        );
        for (const row of found.rows) items.set(row.id, row.item_code);
        if (items.size !== itemIds.length) {
          throw new SupportTicketError("A part is no longer in Inventory. Choose it again.", 400);
        }
      }

      await client.query(`DELETE FROM support_ticket_parts WHERE company_id = $1 AND ticket_id = $2`, [
        ctx.companyId,
        ticketId,
      ]);
      await client.query(`DELETE FROM support_ticket_services WHERE company_id = $1 AND ticket_id = $2`, [
        ctx.companyId,
        ticketId,
      ]);

      for (const [i, p] of input.parts.entries()) {
        await client.query(
          `INSERT INTO support_ticket_parts
             (company_id, ticket_id, line_no, item_id, item_code, description, quantity, unit_cost, allocation)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [ctx.companyId, ticketId, i + 1, p.item_id, items.get(p.item_id), p.description, p.quantity, p.unit_cost, p.allocation],
        );
      }

      for (const [i, s] of input.services.entries()) {
        await client.query(
          `INSERT INTO support_ticket_services
             (company_id, ticket_id, line_no, service_name, description, hours, rate, allocation)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [ctx.companyId, ticketId, i + 1, s.service_name, s.description, s.hours, s.rate, s.allocation],
        );
      }

      await client.query(
        `UPDATE support_tickets SET parts_notes = NULLIF($3, ''), updated_by = $4, updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [ticketId, ctx.companyId, input.notes, ctx.userId],
      );

      const net =
        input.parts.reduce((sum, p) => sum + p.quantity * p.unit_cost, 0) +
        input.services.reduce((sum, s) => sum + s.hours * s.rate, 0);
      const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

      await logEvent(
        client,
        ctx,
        ticketId,
        "parts",
        "Parts & Service Updated",
        `${plural(input.parts.length, "part")}, ${plural(input.services.length, "service")} · ${gbp(net)} before VAT.`,
      );
    });
  }
}

/* ── Warranty ────────────────────────────────────────────────────────────── */

const CLAIM_SELECT = `
  SELECT c.id, c.claim_no, c.supplier_id, c.supplier_name, c.claim_type, c.status,
         c.amount::float AS amount, ${ISO_DATE("c.submitted_date")} AS submitted_date,
         c.reference, c.notes, ${ISO_TS("c.created_at")} AS created_at,
         ${USER_NAME("u")} AS created_by_name
  FROM support_warranty_claims c
  LEFT JOIN users u ON u.id = c.created_by`;

export class SupportTicketWarrantyService {
  static async get(ctx: AuthContext, ticketId: string): Promise<SupportTicketWarranty> {
    await getTicket(pool, ctx, ticketId);

    const info = await runQuery<Omit<SupportTicketWarranty, "claims" | "warranty_cost"> & { warranty_cost: string }>(
      `SELECT ${ISO_DATE("t.purchase_date")} AS purchase_date,
              ${ISO_DATE("t.warranty_until")} AS warranty_until,
              NULLIF(t.link_to_so, '') AS order_no,
              ${ISO_DATE("so.order_date")} AS order_date,
              NULLIF(t.product_name, '') AS product_name,
              NULLIF(t.batch_frame_no, '') AS serial_no,
              COALESCE((SELECT sum(p.quantity * p.unit_cost) FROM support_ticket_parts p
                        WHERE p.company_id = t.company_id AND p.ticket_id = t.id AND p.allocation = 'Warranty'), 0)
              + COALESCE((SELECT sum(s.hours * s.rate) FROM support_ticket_services s
                          WHERE s.company_id = t.company_id AND s.ticket_id = t.id AND s.allocation = 'Warranty'), 0)
                AS warranty_cost
       FROM support_tickets t
       LEFT JOIN sales_orders so ON so.id = t.sales_order_id
       WHERE t.id = $1 AND t.company_id = $2`,
      [ticketId, ctx.companyId],
    );

    const claims = await runQuery<SupportWarrantyClaim>(
      `${CLAIM_SELECT}
       WHERE c.company_id = $1 AND c.ticket_id = $2
       ORDER BY c.created_at DESC`,
      [ctx.companyId, ticketId],
    );

    const row = info.rows[0];
    return { ...row, warranty_cost: Number(row.warranty_cost), claims: claims.rows };
  }

  static async setDates(ctx: AuthContext, ticketId: string, input: SupportWarrantyDatesInput): Promise<void> {
    await inTransaction(async (client) => {
      await getTicket(client, ctx, ticketId, true);
      await client.query(
        `UPDATE support_tickets
         SET purchase_date = $3, warranty_until = $4, updated_by = $5, updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [ticketId, ctx.companyId, input.purchase_date, input.warranty_until, ctx.userId],
      );

      const until = input.warranty_until
        ? `Warranty until ${input.warranty_until.split("-").reverse().join("/")}.`
        : "Warranty end date cleared.";
      await logEvent(client, ctx, ticketId, "warranty", "Warranty Dates Updated", until);
    });
  }

  static async searchSuppliers(ctx: AuthContext, search: string): Promise<SupportTicketSupplierOption[]> {
    const term = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const result = await runQuery<SupportTicketSupplierOption>(
      `SELECT id, name, NULLIF(supplier_code, '') AS code
       FROM parties
       WHERE company_id = $1 AND is_supplier = true AND status = 'active'
         AND ($2 = '%%' OR name ILIKE $2 OR supplier_code ILIKE $2)
       ORDER BY name
       LIMIT 20`,
      [ctx.companyId, term],
    );
    return result.rows;
  }

  static async addClaim(ctx: AuthContext, ticketId: string, input: SupportClaimCreateInput): Promise<SupportWarrantyClaim> {
    try {
      return await inTransaction(async (client) => {
        await getTicket(client, ctx, ticketId, true);

        let supplierName = input.supplier_name;
        if (input.supplier_id) {
          const supplier = await client.query<{ name: string }>(
            `SELECT name FROM parties WHERE id = $1 AND company_id = $2 AND is_supplier = true`,
            [input.supplier_id, ctx.companyId],
          );
          if (!supplier.rowCount) throw new SupportTicketError("That supplier no longer exists. Choose it again.", 400);
          supplierName = supplier.rows[0].name;
        }

        const inserted = await client.query<{ id: string; claim_no: string }>(
          `INSERT INTO support_warranty_claims
             (company_id, ticket_id, claim_no, supplier_id, supplier_name, claim_type, status, amount,
              submitted_date, reference, notes, created_by, updated_by)
           VALUES ($1, $2, get_next_sequence($1, 'support_warranty_claim'), $3, $4, $5, $6, $7,
                   CASE WHEN $11::boolean THEN CURRENT_DATE END, $8, $9, $10, $10)
           RETURNING id, claim_no`,
          [
            ctx.companyId,
            ticketId,
            input.supplier_id,
            supplierName,
            input.claim_type,
            input.status,
            input.amount,
            input.reference,
            input.notes,
            ctx.userId,
            input.status === "Submitted",
          ],
        );
        const claim = inserted.rows[0];

        await logEvent(
          client,
          ctx,
          ticketId,
          "warranty",
          "Warranty Claim Created",
          `Claim ${claim.claim_no} ${input.status === "Submitted" ? "submitted to" : "drafted for"} ${supplierName} (${input.claim_type}).`,
        );

        const saved = await client.query<SupportWarrantyClaim>(`${CLAIM_SELECT} WHERE c.id = $1`, [claim.id]);
        return saved.rows[0];
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new SupportTicketError(
          "That claim number is already used. Check the Warranty Claims number series in Setup > Sequences.",
          409,
        );
      }
      throw err;
    }
  }

  /** Changes a claim's status; returns what it was so it can be undone. */
  static async setClaimStatus(
    ctx: AuthContext,
    ticketId: string,
    claimId: string,
    status: ClaimStatus,
  ): Promise<{ claim_no: string; previous: ClaimStatus; current: ClaimStatus }> {
    return inTransaction(async (client) => {
      await getTicket(client, ctx, ticketId, true);

      const found = await client.query<{ claim_no: string; status: ClaimStatus }>(
        `SELECT claim_no, status FROM support_warranty_claims
         WHERE id = $1 AND company_id = $2 AND ticket_id = $3
         FOR UPDATE`,
        [claimId, ctx.companyId, ticketId],
      );
      if (!found.rowCount) throw new SupportTicketError("This claim no longer exists.", 404);

      const before = found.rows[0];
      if (before.status !== status) {
        await client.query(
          `UPDATE support_warranty_claims
           SET status = $3,
               submitted_date = CASE WHEN $5::boolean THEN NULL ELSE COALESCE(submitted_date, CURRENT_DATE) END,
               updated_by = $4, updated_at = now()
           WHERE id = $1 AND company_id = $2`,
          [claimId, ctx.companyId, status, ctx.userId, status === "Draft"],
        );
        await logEvent(
          client,
          ctx,
          ticketId,
          "warranty",
          "Warranty Claim Updated",
          `Claim ${before.claim_no} changed from “${before.status}” to “${status}”.`,
        );
      }

      return { claim_no: before.claim_no, previous: before.status, current: status };
    });
  }
}

/* ── History ─────────────────────────────────────────────────────────────── */

const FILTER_KINDS: Record<Exclude<HistoryFilter, "all">, HistoryKind[]> = {
  communication: ["communication"],
  parts: ["parts"],
  warranty: ["warranty"],
  status: ["status"],
  other: ["created", "attachment", "edit", "other"],
};

const COMM_TITLE_SQL = `
  CASE
    WHEN m.channel = 'Note' THEN 'Note Added'
    WHEN m.channel = 'Email' AND m.direction = 'Inbound' THEN 'Email from Customer'
    WHEN m.channel = 'Email' THEN 'Reply Sent'
    WHEN m.channel = 'Call' AND m.direction = 'Inbound' THEN 'Phone Call – Inbound'
    WHEN m.channel = 'Call' THEN 'Phone Call – Outbound'
    WHEN m.direction = 'Inbound' THEN 'WhatsApp from Customer'
    ELSE 'WhatsApp Sent'
  END`;

export class SupportTicketHistoryService {
  static async list(
    ctx: AuthContext,
    ticketId: string,
    filter: SupportHistoryFilterInput,
    limit = 500,
  ): Promise<SupportTicketHistory> {
    const ticket = await getTicket(pool, ctx, ticketId);

    const all = await runQuery<SupportTicketHistoryEntry>(
      `WITH entries AS (
         SELECT h.id, CASE WHEN h.previous_status IS NULL THEN 'created' ELSE 'status' END AS kind,
                CASE WHEN h.previous_status IS NULL THEN 'Ticket Created'
                     WHEN h.remarks = 'Ticket edited' THEN 'Ticket Edited'
                     ELSE 'Status Updated' END AS title,
                CASE WHEN h.previous_status IS NULL THEN 'Support ticket ' || $3 || ' opened as “' || h.new_status || '”.'
                     ELSE 'Status changed from “' || h.previous_status || '” to “' || h.new_status || '”.' END AS detail,
                h.changed_by AS user_id, h.changed_at AS at
         FROM support_ticket_status_history h
         WHERE h.company_id = $1 AND h.support_ticket_id = $2
         UNION ALL
         SELECT m.id, 'communication', ${COMM_TITLE_SQL},
                CASE WHEN m.channel = 'Call' AND m.call_minutes IS NOT NULL
                     THEN m.call_minutes || ' min · ' || left(m.body, 280)
                     ELSE left(COALESCE(m.subject || ' — ', '') || m.body, 300) END,
                m.created_by, m.occurred_at
         FROM support_ticket_communications m
         WHERE m.company_id = $1 AND m.ticket_id = $2
         UNION ALL
         SELECT e.id, e.kind, e.title, e.detail, e.created_by, e.created_at
         FROM support_ticket_events e
         WHERE e.company_id = $1 AND e.ticket_id = $2
         UNION ALL
         SELECT a.id, 'attachment', 'File Attached', a.file_name, a.uploaded_by, a.created_at AT TIME ZONE 'UTC'
         FROM attachments a
         WHERE a.company_id = $1 AND a.module = 'support_ticket' AND a.record_id = $2
       )
       SELECT e.id, e.kind, e.title, e.detail, e.user_id, ${USER_NAME("u")} AS user_name, ${ISO_TS("e.at")} AS at
       FROM entries e
       LEFT JOIN users u ON u.id = e.user_id
       ORDER BY e.at DESC`,
      [ctx.companyId, ticketId, ticket.ticket_no],
    );

    const counts = { communication: 0, parts: 0, warranty: 0, status: 0, other: 0 };
    const users = new Map<string, string>();
    for (const entry of all.rows) {
      const group = (Object.keys(FILTER_KINDS) as (keyof typeof FILTER_KINDS)[]).find((g) =>
        FILTER_KINDS[g].includes(entry.kind),
      );
      if (group) counts[group] += 1;
      if (entry.user_id && entry.user_name) users.set(entry.user_id, entry.user_name);
    }

    const kinds = filter.type === "all" ? null : FILTER_KINDS[filter.type];
    const entries = all.rows
      .filter((e) => !kinds || kinds.includes(e.kind))
      .filter((e) => !filter.user || e.user_id === filter.user)
      .filter((e) => !filter.from || e.at.slice(0, 10) >= filter.from)
      .filter((e) => !filter.to || e.at.slice(0, 10) <= filter.to)
      .slice(0, limit);

    return {
      entries,
      counts,
      users: [...users].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
}
