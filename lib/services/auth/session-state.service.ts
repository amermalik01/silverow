// lib/services/auth/session-state.service.ts
//
// Whether a signed-in session is still valid, checked on every request by the JWT callback:
//   * the login is still active and its company is not suspended,
//   * the session is not older than the login's token_version (raised on password reset or
//     change, block, "sign out everywhere"). keep_session_id lets the one session that changed
//     its own password stay signed in.
// Cached for 30 seconds (Redis, or memory without it) so it costs one small query at most.

import { runQuery } from "@/lib/db";
import { redisReady } from "@/lib/redis";

export type SessionState = {
  active: boolean;
  tokenVersion: number;
  keepSessionId: string | null;
};

const TTL_SECONDS = 30;
const memory = new Map<string, { at: number; state: SessionState }>();
const key = (userId: string) => `auth:state:${userId}`;

async function load(userId: string): Promise<SessionState> {
  const { rows } = await runQuery<{ active: boolean; token_version: number | null; keep_session_id: string | null }>(
    `SELECT (u.status = 'active' AND (c.id IS NULL OR COALESCE(c.status, 'active') <> 'suspended')) AS active,
            u.token_version, u.keep_session_id
       FROM users u
       LEFT JOIN companies c ON c.id = u.company_id
      WHERE u.id = $1`,
    [userId],
  );
  const r = rows[0];
  return { active: Boolean(r?.active), tokenVersion: Number(r?.token_version ?? 0), keepSessionId: r?.keep_session_id ?? null };
}

export class SessionStateService {
  static async get(userId: string): Promise<SessionState> {
    const redis = redisReady();
    if (redis) {
      try {
        const raw = await redis.get(key(userId));
        if (raw) return JSON.parse(raw) as SessionState;
        const state = await load(userId);
        await redis.set(key(userId), JSON.stringify(state), "EX", TTL_SECONDS);
        return state;
      } catch {
        // fall through
      }
    }
    const hit = memory.get(userId);
    if (hit && Date.now() - hit.at < TTL_SECONDS * 1000) return hit.state;
    const state = await load(userId);
    memory.set(userId, { at: Date.now(), state });
    return state;
  }

  /** After a change that must take effect at once (password, block, company suspended). */
  static async forget(userIds: string[]): Promise<void> {
    for (const id of userIds) memory.delete(id);
    const redis = redisReady();
    if (redis && userIds.length) await redis.del(...userIds.map(key)).catch(() => undefined);
  }

  /** Every login of a company (suspend / reactivate). */
  static async forgetCompany(companyId: string): Promise<void> {
    const { rows } = await runQuery<{ id: string }>(`SELECT id::text AS id FROM users WHERE company_id = $1`, [companyId]);
    await this.forget(rows.map((r) => r.id));
  }
}
