// lib/services/notifications/notification.service.ts
//
// The one place notifications are created and read.
//
// To raise a notification from anywhere in the app:
//
//   await NotificationService.notify({
//     companyId,
//     userIds: ["..."],              // recipients; the actor is filtered out
//     event: "approval.requested",   // add new events in types/notifications.ts
//     title: "Leave request awaiting your approval",
//     body: "Ali Raza - 3 days from 12 Jan",
//     url: "/portal/approvals",      // company slug is added when the link is opened
//   });
//
// Pass `client` to enlist in a caller's transaction: the rows then commit or roll
// back with the rest of the work, and the FCM push is dispatched just after commit.

import type { PoolClient } from "pg";

import type { AuthContext } from "@/lib/auth/authorize";
import { pool, runQuery } from "@/lib/db";
import { isPushConfigured, messaging } from "@/lib/firebase/admin";
import {
  notificationLook,
  type NotificationCategory,
  type NotificationEvent,
  type NotificationListResponse,
  type NotificationRecord,
} from "@/types/notifications";

import { ensureNotificationSetup } from "./notification.setup";

export interface NotifyParams {
  companyId: string;
  /** Recipients. Duplicates and the acting user are removed. */
  userIds: (string | null | undefined)[];
  event: NotificationEvent;
  title: string;
  body?: string | null;
  /** App-relative path, e.g. /portal/approvals. The slug is prefixed client-side. */
  url?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId?: string | null;
  actorName?: string | null;
  data?: Record<string, unknown>;
  /** Override the category the event maps to. */
  category?: NotificationCategory;
  /** Run inside the caller's transaction. */
  client?: PoolClient;
  /** Notify the actor about their own action too. Off by default. */
  includeActor?: boolean;
}

const LIST_COLUMNS = `
  id, event_type, category, title, body, url, entity_type, entity_id,
  actor_name, data, read_at, created_at
`;

export class NotificationService {
  /**
   * Record a notification for each recipient and queue the push.
   * Never throws: a failed notification must not fail the business action
   * that triggered it.
   */
  static async notify(params: NotifyParams): Promise<string[]> {
    try {
      // Only bootstrap on our own connection. Running DDL while the caller holds a
      // transaction would block on their locks, on a second connection that
      // Postgres cannot see as a deadlock - it would simply hang.
      if (!params.client) await ensureNotificationSetup();

      const actorId = params.actorUserId ?? null;

      const recipients = Array.from(
        new Set(params.userIds.filter((id): id is string => Boolean(id))),
      ).filter((id) => params.includeActor || id !== actorId);

      if (recipients.length === 0) return [];

      const look = notificationLook(params.event);
      const category = params.category ?? look.category;
      const runner = params.client ?? pool;

      const inserted = await runner.query<{ id: string }>(
        `
        INSERT INTO notifications (
          company_id, user_id, employee_id, event_type, category, title, body, url,
          entity_type, entity_id, actor_user_id, actor_name, data
        )
        SELECT
          $1, u.id, u.employee_id, $3, $4, $5, NULLIF($6, ''), NULLIF($7, ''),
          $8, $9::uuid, $10::uuid, NULLIF($11, ''), $12::jsonb
        FROM users u
        WHERE u.id = ANY($2::uuid[]) AND u.company_id = $1
        RETURNING id
        `,
        [
          params.companyId,
          recipients,
          params.event,
          category,
          params.title.slice(0, 200),
          params.body ?? "",
          params.url ?? "",
          params.entityType ?? null,
          params.entityId ?? null,
          actorId,
          params.actorName ?? "",
          JSON.stringify(params.data ?? {}),
        ],
      );

      const ids = inserted.rows.map((row) => row.id);

      // Dispatch after the caller's transaction has had a chance to commit. The
      // dispatcher reads the rows on a fresh connection, so a rolled-back
      // transaction simply finds nothing to send.
      if (ids.length > 0) this.schedulePush(ids);

      return ids;
    } catch (err) {
      console.error("[notifications] notify failed:", err);
      return [];
    }
  }

  /** Fire-and-forget push, deliberately detached from the request lifecycle. */
  private static schedulePush(ids: string[]): void {
    setTimeout(() => {
      void this.pushNow(ids).catch((err) =>
        console.error("[notifications] push failed:", err),
      );
    }, 150);
  }

  /** Send queued notifications to every enabled device of their recipients. */
  static async pushNow(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    const fcm = messaging();

    if (!fcm) {
      await runQuery(
        `UPDATE notifications SET push_state = 'skipped' WHERE id = ANY($1::uuid[]) AND push_state = 'pending'`,
        [ids],
      );
      return;
    }

    const rows = await runQuery<{
      id: string;
      title: string;
      body: string | null;
      url: string | null;
      event_type: string;
      entity_id: string | null;
      token: string;
    }>(
      `
      SELECT n.id, n.title, n.body, n.url, n.event_type, n.entity_id, d.token
      FROM notifications n
      INNER JOIN notification_devices d
        ON d.user_id = n.user_id AND d.company_id = n.company_id AND d.enabled
      LEFT JOIN notification_preferences p
        ON p.user_id = n.user_id AND p.category = n.category
      WHERE n.id = ANY($1::uuid[])
        AND n.push_state = 'pending'
        AND COALESCE(p.push, true)
      `,
      [ids],
    );

    if (rows.rowCount === 0) {
      await runQuery(
        `UPDATE notifications SET push_state = 'skipped' WHERE id = ANY($1::uuid[]) AND push_state = 'pending'`,
        [ids],
      );
      return;
    }

    const stale: string[] = [];
    const sent = new Set<string>();

    await Promise.all(
      rows.rows.map(async (row) => {
        try {
          await fcm.send({
            token: row.token,
            notification: { title: row.title, body: row.body ?? "" },
            data: {
              notification_id: row.id,
              event_type: row.event_type,
              url: row.url ?? "",
              entity_id: row.entity_id ?? "",
            },
            webpush: {
              fcmOptions: { link: row.url ?? "/" },
              notification: { icon: "/icons/icon-192.png", badge: "/icons/icon-192.png" },
            },
          });
          sent.add(row.id);
        } catch (err) {
          const code = (err as { code?: string })?.code ?? "";
          // The device is gone; stop sending to it.
          if (
            code.includes("registration-token-not-registered") ||
            code.includes("invalid-argument") ||
            code.includes("invalid-registration-token")
          ) {
            stale.push(row.token);
          } else {
            console.error("[notifications] send error:", err);
          }
        }
      }),
    );

    if (stale.length > 0) {
      await runQuery(
        `UPDATE notification_devices SET enabled = false WHERE token = ANY($1::text[])`,
        [stale],
      );
    }

    await runQuery(
      `
      UPDATE notifications
      SET push_state = CASE WHEN id = ANY($2::uuid[]) THEN 'sent' ELSE 'failed' END,
          pushed_at = now()
      WHERE id = ANY($1::uuid[]) AND push_state = 'pending'
      `,
      [ids, Array.from(sent)],
    );
  }

  static async unreadCount(ctx: AuthContext): Promise<number> {
    await ensureNotificationSetup();

    const res = await runQuery<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM notifications
      WHERE company_id = $1 AND user_id = $2 AND read_at IS NULL
      `,
      [ctx.companyId, ctx.userId],
    );

    return Number(res.rows[0]?.count ?? 0);
  }

  static async listMine(
    ctx: AuthContext,
    opts: { limit?: number; unreadOnly?: boolean } = {},
  ): Promise<NotificationListResponse> {
    await ensureNotificationSetup();

    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);

    const rows = await runQuery<NotificationRecord>(
      `
      SELECT ${LIST_COLUMNS}
      FROM notifications
      WHERE company_id = $1 AND user_id = $2
        AND ($4::boolean IS NOT TRUE OR read_at IS NULL)
      ORDER BY created_at DESC
      LIMIT $3
      `,
      [ctx.companyId, ctx.userId, limit, opts.unreadOnly ?? false],
    );

    const totals = await runQuery<{ unread: string; total: string }>(
      `
      SELECT
        COUNT(*) FILTER (WHERE read_at IS NULL)::text AS unread,
        COUNT(*)::text AS total
      FROM notifications
      WHERE company_id = $1 AND user_id = $2
      `,
      [ctx.companyId, ctx.userId],
    );

    return {
      rows: rows.rows,
      unread: Number(totals.rows[0]?.unread ?? 0),
      total: Number(totals.rows[0]?.total ?? 0),
    };
  }

  static async markRead(ctx: AuthContext, id: string): Promise<void> {
    await runQuery(
      `
      UPDATE notifications
      SET read_at = COALESCE(read_at, now())
      WHERE company_id = $1 AND user_id = $2 AND id = $3
      `,
      [ctx.companyId, ctx.userId, id],
    );
  }

  static async markAllRead(ctx: AuthContext): Promise<number> {
    const res = await runQuery(
      `
      UPDATE notifications
      SET read_at = now()
      WHERE company_id = $1 AND user_id = $2 AND read_at IS NULL
      `,
      [ctx.companyId, ctx.userId],
    );

    return res.rowCount ?? 0;
  }

  /** Save (or refresh) an FCM registration token for the signed-in person. */
  static async registerDevice(
    ctx: AuthContext,
    input: { token: string; platform?: "web" | "android" | "ios"; user_agent?: string | null },
  ): Promise<void> {
    await ensureNotificationSetup();

    await runQuery(
      `
      INSERT INTO notification_devices (company_id, user_id, token, platform, user_agent)
      VALUES ($1, $2, $3, $4, NULLIF($5, ''))
      ON CONFLICT (token) DO UPDATE SET
        company_id = EXCLUDED.company_id,
        user_id = EXCLUDED.user_id,
        platform = EXCLUDED.platform,
        user_agent = EXCLUDED.user_agent,
        enabled = true,
        last_seen_at = now()
      `,
      [ctx.companyId, ctx.userId, input.token, input.platform ?? "web", input.user_agent ?? ""],
    );
  }

  static async removeDevice(ctx: AuthContext, token: string): Promise<void> {
    await runQuery(
      `DELETE FROM notification_devices WHERE company_id = $1 AND user_id = $2 AND token = $3`,
      [ctx.companyId, ctx.userId, token],
    );
  }

  static pushEnabled(): boolean {
    return isPushConfigured();
  }
}
