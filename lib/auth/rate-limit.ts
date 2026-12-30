// lib/auth/rate-limit.ts
//
// Fixed-window request limits (sign-in attempts by IP and by email, …). Counted in Redis so all
// server instances share them; without Redis each instance counts in memory.

import { redisReady } from "@/lib/redis";

type Bucket = { count: number; resetAt: number };
const memory = new Map<string, Bucket>();

function memoryHit(key: string, windowMs: number): number {
  const now = Date.now();
  const b = memory.get(key);
  if (!b || b.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowMs });
    if (memory.size > 10_000) {
      for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
    }
    return 1;
  }
  b.count += 1;
  return b.count;
}

/** Counts one hit; true while the key is within `limit` hits per `windowSeconds`. */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const redis = redisReady();
  const k = `rl:${key}`;
  if (redis) {
    try {
      const count = await redis.incr(k);
      if (count === 1) await redis.expire(k, windowSeconds);
      return count <= limit;
    } catch {
      // fall through to memory
    }
  }
  return memoryHit(k, windowSeconds * 1000) <= limit;
}

/** Clears a key (e.g. the email's counter after a successful sign-in). */
export async function rateLimitReset(key: string): Promise<void> {
  const k = `rl:${key}`;
  memory.delete(k);
  const redis = redisReady();
  if (redis) await redis.del(k).catch(() => undefined);
}

/** The caller's IP from the proxy headers (Vercel sets x-forwarded-for / x-real-ip). */
export function clientIp(headers: Record<string, unknown> | Headers | undefined | null): string {
  const get = (name: string): string | null => {
    if (!headers) return null;
    if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
    const v = (headers as Record<string, unknown>)[name];
    return Array.isArray(v) ? String(v[0]) : typeof v === "string" ? v : null;
  };
  const forwarded = get("x-forwarded-for");
  return (forwarded?.split(",")[0] ?? get("x-real-ip") ?? "unknown").trim();
}
