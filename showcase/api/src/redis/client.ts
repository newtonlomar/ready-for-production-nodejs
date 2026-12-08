import { createClient } from 'redis';
import type { Logger } from 'pino';

/** The few Redis commands the park uses. Small on purpose: tests swap in an in-memory fake. */
export interface RedisMulti {
  incr(key: string): RedisMulti;
  /** `NX`: only set a TTL when the key has none (Redis 7+), so a window never slides. */
  expire(key: string, seconds: number, mode?: 'NX'): RedisMulti;
  pTTL(key: string): RedisMulti;
  exec(): Promise<unknown[]>;
}

export interface RedisLike {
  get(key: string): Promise<string | null>;
  /** Resolves `'OK'`, or `null` when `NX` found the key already set. */
  set(
    key: string,
    value: string,
    options?: { EX?: number; PX?: number; NX?: boolean }
  ): Promise<string | null>;
  /** GET and reset the TTL in one atomic command (sliding expiry). */
  getEx(key: string, seconds: number): Promise<string | null>;
  del(key: string): Promise<number>;
  /** Remaining milliseconds; -2 = no such key, -1 = no TTL. */
  pTTL(key: string): Promise<number>;
  ping(): Promise<string>;
  /** MULTI/EXEC: queued commands run atomically. */
  multi(): RedisMulti;
}

export interface ManagedRedis {
  redis: RedisLike;
  close(): Promise<void>;
}

/** Reconnect delay: exponential from 50 ms, capped at 2 s, and never gives up (Redis may come back). */
export function reconnectDelay(retries: number): number {
  return Math.min(50 * 2 ** Math.min(retries, 10), 2_000);
}

/**
 * node-redis client for `REDIS_URL` (it carries the password: never logged, and node-redis errors are logged by
 * message only). Failing fast matters more than queueing here:
 * - connect timeout 2 s, so a black-holed host does not hang a connect attempt;
 * - `disableOfflineQueue`: while disconnected, commands REJECT at once instead of waiting for a reconnect, so a
 *   request can fall back to PostgreSQL (cache) or decide fail-open/closed (rate limit) in microseconds.
 * The connection starts in the background; the API boots and serves even when Redis is down.
 */
export function createRedis(url: string, logger: Logger): ManagedRedis {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2_000, reconnectStrategy: reconnectDelay },
  });

  // node-redis emits 'error' on EVERY failed reconnect attempt: log once per outage, not once per attempt.
  let failing = false;
  client.on('error', (error: Error) => {
    if (failing) return;
    failing = true;
    logger.error(
      { errorName: error.name },
      'redis connection problem (cache falls back to PostgreSQL)'
    );
  });
  client.on('ready', () => {
    if (failing) logger.info('redis connection restored');
    failing = false;
  });
  client.connect().catch(() => undefined); // errors already surfaced through the 'error' event

  const redis: RedisLike = {
    get: (key) => client.get(key),
    set: async (key, value, options) =>
      (await client.set(key, value, options ?? {})) as string | null,
    getEx: (key, seconds) => client.getEx(key, { EX: seconds }),
    del: (key) => client.del(key),
    pTTL: (key) => client.pTTL(key),
    ping: () => client.ping(),
    multi() {
      const chain = client.multi();
      const wrapper: RedisMulti = {
        incr: (key) => (chain.incr(key), wrapper),
        expire: (key, seconds, mode) => (
          mode ? chain.expire(key, seconds, mode) : chain.expire(key, seconds),
          wrapper
        ),
        pTTL: (key) => (chain.pTTL(key), wrapper),
        exec: async () => (await chain.exec()) as unknown[],
      };
      return wrapper;
    },
  };
  return {
    redis,
    async close() {
      if (client.isOpen) await client.close().catch(() => undefined);
    },
  };
}

/** Readiness: a bounded PING (never waits for a reconnect). */
export async function checkRedis(
  redis: RedisLike | undefined,
  timeoutMs = 1_000
): Promise<boolean> {
  if (!redis) return false;
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    });
    return (await Promise.race([redis.ping(), timeout])) === 'PONG';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
