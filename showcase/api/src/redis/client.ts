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

/** Lua: delete KEYS[1] only if it still holds ARGV[1] (a lock is released only by its owner). Returns 1 or 0. */
export const COMPARE_AND_DELETE_SCRIPT = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`;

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
  /** Releases a lock: deletes `key` only when it still holds `token`. Resolves whether it deleted. */
  deleteIfEquals(key: string, token: string): Promise<boolean>;
  /** MULTI/EXEC: queued commands run atomically. */
  multi(): RedisMulti;
}

/** Streams, hashes, sorted sets and pub/sub: what the coaster, ferris wheel and park events need. */
export interface RedisStreams {
  xAdd(key: string, fields: Record<string, string>): Promise<string>;
  xLen(key: string): Promise<number>;
  hSet(key: string, fields: Record<string, string>): Promise<number>;
  hGetAll(key: string): Promise<Record<string, string>>;
  expire(key: string, seconds: number): Promise<unknown>;
  /** HSET + EXPIRE in one MULTI: a crash between them can not leave a hash that never expires. */
  hSetWithTtl(key: string, fields: Record<string, string>, seconds: number): Promise<unknown>;
  publish(channel: string, message: string): Promise<number>;
  zAdd(key: string, score: number, member: string): Promise<number>;
  zRemRangeByScore(key: string, min: number, max: number): Promise<number>;
  zCard(key: string): Promise<number>;
  zRem(key: string, member: string): Promise<number>;
  /** Uses a dedicated subscriber connection. Several listeners per channel are fine. */
  subscribe(channel: string, listener: (message: string) => void): Promise<void>;
  unsubscribe(channel: string, listener: (message: string) => void): Promise<void>;
}

export interface ManagedRedis {
  redis: RedisLike;
  streams: RedisStreams;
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

  // Pub/sub needs its own connection: a subscribed connection can not run normal commands.
  const subscriber = client.duplicate();
  subscriber.on('error', () => undefined); // the main connection already reports outages
  subscriber.connect().catch(() => undefined);
  const streams: RedisStreams = {
    xAdd: (key, fields) => client.xAdd(key, '*', fields),
    xLen: (key) => client.xLen(key),
    hSet: (key, fields) => client.hSet(key, fields),
    hGetAll: (key) => client.hGetAll(key) as Promise<Record<string, string>>,
    expire: (key, seconds) => client.expire(key, seconds),
    hSetWithTtl: (key, fields, seconds) =>
      client.multi().hSet(key, fields).expire(key, seconds).exec(),
    publish: (channel, message) => client.publish(channel, message),
    zAdd: (key, score, member) => client.zAdd(key, { score, value: member }),
    zRemRangeByScore: (key, min, max) => client.zRemRangeByScore(key, min, max),
    zCard: (key) => client.zCard(key),
    zRem: (key, member) => client.zRem(key, member),
    async subscribe(channel, listener) {
      await subscriber.subscribe(channel, listener);
    },
    async unsubscribe(channel, listener) {
      await subscriber.unsubscribe(channel, listener);
    },
  };

  const redis: RedisLike = {
    get: (key) => client.get(key),
    set: async (key, value, options) =>
      (await client.set(key, value, options ?? {})) as string | null,
    getEx: (key, seconds) => client.getEx(key, { EX: seconds }),
    del: (key) => client.del(key),
    pTTL: (key) => client.pTTL(key),
    ping: () => client.ping(),
    deleteIfEquals: async (key, token) =>
      (await client.eval(COMPARE_AND_DELETE_SCRIPT, { keys: [key], arguments: [token] })) === 1,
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
    streams,
    async close() {
      if (subscriber.isOpen) await subscriber.close().catch(() => undefined);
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
