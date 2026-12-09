import { randomUUID } from 'node:crypto';
import { type PopcornEntry, type PopcornResponse, popcornEntrySchema } from '@rfp-park/shared';
import type pg from 'pg';
import { z } from 'zod';
import { loadLeaderboard } from './db/popcorn.js';
import { cacheKey, hashSegment } from './redis/cache-key.js';
import type { RedisLike } from './redis/client.js';
import { type RateLimitResult, consume } from './redis/rate-limit.js';

export const POPCORN_KEY = cacheKey('park', 'popcorn', 'leaderboard');
const LOCK_KEY = cacheKey('park', 'popcorn', 'lock');
export const POPCORN_TTL_SECONDS = 30;
/** At most this many heavy (MISS) queries per IP per window. HITs are free: they never touch PostgreSQL. */
export const POPCORN_BUDGET_LIMIT = 6;
export const POPCORN_BUDGET_WINDOW_SECONDS = 60;
/** The lock outlives the query (pool statement_timeout is 3 s), so it can not expire while we still compute. */
const LOCK_MS = 5_000;
const WAIT_FOR_LEADER_MS = 3_500;
const POLL_MS = 100;

const storedSchema = z.object({ data: z.array(popcornEntrySchema), sourceMs: z.number() });

export type PopcornOutcome =
  | { kind: 'ok'; body: PopcornResponse }
  /** This IP spent its heavy-query budget. */
  | { kind: 'rate-limited'; budget: RateLimitResult }
  /** Another request is computing the batch and did not finish in time: ask the client to retry. */
  | { kind: 'busy' };

type Attempt<T> = { ok: true; value: T } | { ok: false };

/** Redis may fail; PostgreSQL is the source of truth. Redis errors become `{ok:false}`, DB errors still throw. */
async function attempt<T>(operation: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch {
    return { ok: false };
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Popcorn Stand: cache-aside over an artificially heavy query (see POPCORN_SQL).
 *
 * 1. HIT: the batch is in Redis, served in milliseconds, TTL counting down.
 * 2. MISS: nobody has it. Exactly ONE request becomes the leader: it takes `SET lock NX PX`, spends one unit of
 *    its IP's heavy-query budget, runs the 1.8 s query and stores the batch with a TTL. Without the lock, N
 *    concurrent MISSes would run N identical heavy queries (a cache stampede), which is how a cache expiry takes
 *    a database down. The others wait briefly (polling the key) and are served the leader's batch as a HIT; if
 *    the leader does not finish in time they get 503 + Retry-After instead of piling onto PostgreSQL.
 * 3. BYPASS: Redis is unreachable, so we answer from PostgreSQL anyway (the cache must never decide availability).
 *    No lock or budget is possible without Redis, so the process itself keeps at most ONE heavy query in flight
 *    and concurrent callers share its result.
 */
export function createPopcorn(deps: { getPool: () => pg.Pool; redis: RedisLike | undefined }) {
  let localFlight: Promise<{ data: PopcornEntry[]; sourceMs: number }> | undefined;

  const body = (
    started: number,
    cache: PopcornResponse['demo']['cache'],
    stored: { data: PopcornEntry[]; sourceMs: number },
    ttlRemainingSeconds: number | null
  ): PopcornOutcome => ({
    kind: 'ok',
    body: {
      data: stored.data,
      demo: {
        cache,
        ttlRemainingSeconds,
        sourceMs: stored.sourceMs,
        totalMs: Math.round(performance.now() - started),
        key: POPCORN_KEY,
      },
    },
  });

  async function readBatch(
    redis: RedisLike
  ): Promise<Attempt<{ stored: z.infer<typeof storedSchema>; ttl: number } | null>> {
    const raw = await attempt(() => redis.get(POPCORN_KEY));
    if (!raw.ok) return { ok: false };
    if (raw.value === null) return { ok: true, value: null };
    let stored: z.infer<typeof storedSchema>;
    try {
      stored = storedSchema.parse(JSON.parse(raw.value));
    } catch {
      return { ok: true, value: null }; // unreadable batch: treat as a miss and overwrite it
    }
    const ms = await attempt(() => redis.pTTL(POPCORN_KEY));
    const ttl = ms.ok && ms.value > 0 ? Math.ceil(ms.value / 1000) : 0;
    return { ok: true, value: { stored, ttl } };
  }

  function bypass(started: number): Promise<PopcornOutcome> {
    localFlight ??= loadLeaderboard(deps.getPool()).finally(() => {
      localFlight = undefined;
    });
    return localFlight.then((stored) => body(started, 'BYPASS', stored, null));
  }

  return async function leaderboard(clientIp: string): Promise<PopcornOutcome> {
    const started = performance.now();
    const { redis } = deps;
    if (!redis) return bypass(started);

    const first = await readBatch(redis);
    if (!first.ok) return bypass(started);
    if (first.value) return body(started, 'HIT', first.value.stored, first.value.ttl);

    // Random token: only the owner may release the lock, a slow leader can not delete the next leader's.
    const lockToken = randomUUID();
    const lock = await attempt(() => redis.set(LOCK_KEY, lockToken, { NX: true, PX: LOCK_MS }));
    if (!lock.ok) return bypass(started);

    if (lock.value === 'OK') {
      try {
        const budgetKey = cacheKey('park', 'rl-popcorn', hashSegment(clientIp));
        const budget = await attempt(() =>
          consume(redis, budgetKey, POPCORN_BUDGET_LIMIT, POPCORN_BUDGET_WINDOW_SECONDS)
        );
        if (budget.ok && !budget.value.allowed) {
          return { kind: 'rate-limited', budget: budget.value };
        }
        const stored = await loadLeaderboard(deps.getPool());
        // A failed write only means the next request is a MISS again: the answer is still correct.
        await attempt(() =>
          redis.set(POPCORN_KEY, JSON.stringify(stored), { EX: POPCORN_TTL_SECONDS })
        );
        return body(started, 'MISS', stored, POPCORN_TTL_SECONDS);
      } finally {
        await attempt(() => redis.deleteIfEquals(LOCK_KEY, lockToken));
      }
    }

    // Someone else holds the lock: wait for their batch instead of hitting PostgreSQL ourselves.
    const deadline = Date.now() + WAIT_FOR_LEADER_MS;
    while (Date.now() < deadline) {
      await sleep(POLL_MS);
      const next = await readBatch(redis);
      if (!next.ok) return bypass(started);
      if (next.value) return body(started, 'HIT', next.value.stored, next.value.ttl);
    }
    return { kind: 'busy' };
  };
}

/**
 * The data behind the batch changed, so throw the batch away; the next request recomputes it. Returns whether a
 * batch existed. Best effort: if Redis is down the batch is gone anyway or will expire within the TTL. A MISS
 * that was already computing may still store the pre-update batch afterwards; the TTL bounds that staleness.
 */
export async function discardPopcornBatch(redis: RedisLike | undefined): Promise<boolean> {
  if (!redis) return false;
  const deleted = await attempt(() => redis.del(POPCORN_KEY));
  return deleted.ok && deleted.value > 0;
}
