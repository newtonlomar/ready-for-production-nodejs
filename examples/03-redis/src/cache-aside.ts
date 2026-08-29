export interface Cache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
}

export async function cacheAside<T>(
  cache: Cache,
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>
): Promise<T> {
  try {
    const cached = await cache.get(key);
    if (cached) return JSON.parse(cached) as T;
  } catch {
    // Cache availability must not determine application availability.
  }

  const value = await load();
  try {
    await cache.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch {
    // The source of truth succeeded; do not turn a cache write into a request failure.
  }
  return value;
}
