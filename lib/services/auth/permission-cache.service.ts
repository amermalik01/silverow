// lib/services/auth/permission-cache.service.ts

import { redisReady } from "@/lib/redis";
import type { PermissionScope, UserAccess } from "@/types/rbac";

const TTL_SECONDS = 300;

const versionKey = (companyId: string) => `rbac:ver:${companyId}`;
const accessKey = (companyId: string, userId: string) =>
  `rbac:access:${companyId}:${userId}`;

interface CachedAccess {
  v: string;
  active: boolean;
  isAdmin: boolean;
  permissions: [string, PermissionScope][];
}

export type CacheLookup =
  | { hit: true; access: UserAccess | null }
  | { hit: false; version: string | null };

export class PermissionCacheService {
  static async get(userId: string, companyId: string): Promise<CacheLookup> {
    const redis = redisReady();

    if (!redis) return { hit: false, version: null };

    try {
      const [version, raw] = await redis.mget(
        versionKey(companyId),
        accessKey(companyId, userId),
      );
      const current = version ?? "0";

      if (raw) {
        const cached = JSON.parse(raw) as CachedAccess;

        if (cached.v === current) {
          return {
            hit: true,
            access: cached.active
              ? {
                  userId,
                  companyId,
                  isAdmin: cached.isAdmin,
                  permissions: new Map(cached.permissions),
                }
              : null,
          };
        }
      }

      return { hit: false, version: current };
    } catch {
      return { hit: false, version: null };
    }
  }

  static async set(
    userId: string,
    companyId: string,
    version: string,
    access: UserAccess | null,
  ): Promise<void> {
    const redis = redisReady();

    if (!redis) return;

    const value: CachedAccess = {
      v: version,
      active: access !== null,
      isAdmin: access?.isAdmin ?? false,
      permissions: access ? [...access.permissions] : [],
    };

    await redis
      .set(accessKey(companyId, userId), JSON.stringify(value), "EX", TTL_SECONDS)
      .catch(() => undefined);
  }

  static async invalidateCompany(companyId: string): Promise<void> {
    const redis = redisReady();

    if (!redis) return;

    try {
      await redis.incr(versionKey(companyId));
    } catch (err) {
      console.error("[REDIS] could not invalidate permission cache:", err);
    }
  }
}
