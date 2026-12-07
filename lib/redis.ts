// lib/redis.ts

import Redis from "ioredis";

const globalForRedis = globalThis as unknown as {
  redis: Redis | null | undefined;
};

function createClient(): Redis | null {
  const url = process.env.REDIS_URL;

  if (!url) return null;

  const client = new Redis(url, {
    lazyConnect: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 500,
    retryStrategy: (times) => Math.min(times * 500, 10_000),
  });

  let lastErrorLog = 0;

  client.on("error", (err) => {
    if (Date.now() - lastErrorLog > 60_000) {
      lastErrorLog = Date.now();
      console.error("[REDIS] unavailable, falling back to database:", err.message);
    }
  });

  return client;
}

export const redis: Redis | null =
  globalForRedis.redis !== undefined ? globalForRedis.redis : createClient();

globalForRedis.redis = redis;

export function redisReady(): Redis | null {
  return redis?.status === "ready" ? redis : null;
}
