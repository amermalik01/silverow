// app/components/purchases/purchase-orders/utils/poCache.ts
//
// Small in-memory cache for look-up data the Purchase Order screens load again and again
// (master data, VAT rates). One request per key while it is fresh; callers opening the same
// data at the same time share the request. The cache lives in the browser tab only.

type Entry = { at: number; promise: Promise<unknown> };

const cache = new Map<string, Entry>();
const DEFAULT_TTL_MS = 5 * 60 * 1000;

/** GET a URL as JSON, cached for `ttlMs`. Failed requests are not cached. */
export function cachedJson<T>(url: string, ttlMs = DEFAULT_TTL_MS): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return hit.promise as Promise<T>;

  const promise = fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return (await res.json()) as T;
  });
  cache.set(url, { at: Date.now(), promise });
  promise.catch(() => {
    if (cache.get(url)?.promise === promise) cache.delete(url);
  });
  return promise;
}

/** Forget cached data (all, or the URLs starting with `prefix`), e.g. after master data changes. */
export function clearPoCache(prefix?: string) {
  if (!prefix) return cache.clear();
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
}
