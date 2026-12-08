import type { ApiError } from '@rfp-park/shared';
import type { Request, RequestHandler, Response } from 'express';
import { cacheKey, hashSegment } from './cache-key.js';
import type { RedisLike } from './client.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  /** Hits left in the current window (0 when blocked). */
  remaining: number;
  /** Whole seconds until the window ends and the counter starts again. */
  resetSeconds: number;
}

/**
 * Fixed-window counter: `INCR key`, `EXPIRE key window NX`, `PTTL key` in ONE MULTI/EXEC, so the counter and its
 * TTL can never be separated (a crash between INCR and EXPIRE would otherwise leave an immortal key that blocks
 * a visitor forever). `NX` sets the TTL only on the first hit: later hits do not extend the window.
 *
 * Trade-off, chosen for clarity: a fixed window lets a client send up to 2x the limit around a window boundary
 * (limit at the end of one window + limit at the start of the next). A sliding log or token bucket is smoother
 * but needs more state/Lua. For a demo budget and a DoS backstop, the fixed window is the easiest to reason about.
 *
 * Throws when Redis is unavailable: the caller decides fail-open vs fail-closed.
 */
export async function consume(
  redis: RedisLike,
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const reply = await redis.multi().incr(key).expire(key, windowSeconds, 'NX').pTTL(key).exec();
  const count = Number(reply[0]);
  const ttlMs = Number(reply[2]);
  if (!Number.isFinite(count)) throw new Error('Unexpected rate limit reply');
  const resetSeconds = ttlMs > 0 ? Math.ceil(ttlMs / 1000) : windowSeconds;
  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetSeconds,
  };
}

export interface RateLimitOptions {
  /** `undefined` means Redis is not configured, which is handled like an outage. */
  redis: RedisLike | undefined;
  /** Short [a-zA-Z0-9_-] name: part of the Redis key and of the error text. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** What is being limited: visitor id, IP... Hashed before it reaches Redis. */
  identify: (request: Request) => string;
  /**
   * What to do when Redis is down.
   * - 'closed': refuse with 503. For routes whose whole point is the limit (the turnstile demo) or that are
   *   expensive: without the counter we can not tell a visitor from an attacker.
   * - 'open': let the request through and log. For the global per-IP backstop: Redis being down must not take
   *   the whole API down with it (a rate limiter is protection, not a dependency of correctness).
   */
  failure: 'open' | 'closed';
}

declare module 'express-serve-static-core' {
  interface Locals {
    rateLimit?: RateLimitResult;
  }
}

function sendError(response: Response, status: number, error: ApiError['error']): void {
  response.status(status).json({ error } satisfies ApiError);
}

export function setRateLimitHeaders(response: Response, result: RateLimitResult): void {
  response.set({
    'RateLimit-Limit': String(result.limit),
    'RateLimit-Remaining': String(result.remaining),
    'RateLimit-Reset': String(result.resetSeconds),
  });
}

/** Express middleware factory. On success it leaves the result in `response.locals.rateLimit`. */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  let lastWarningAt = 0;
  return async (request, response, next) => {
    let result: RateLimitResult;
    try {
      if (!options.redis) throw new Error('Redis is not configured');
      const key = cacheKey('park', `rl-${options.name}`, hashSegment(options.identify(request)));
      result = await consume(options.redis, key, options.limit, options.windowSeconds);
    } catch {
      if (options.failure === 'open') {
        // At most one warning per 10 s per limiter: an outage must not also flood the logs.
        if (Date.now() - lastWarningAt > 10_000) {
          lastWarningAt = Date.now();
          request.log.warn({ limiter: options.name }, 'rate limiter unavailable: failing open');
        }
        return next();
      }
      response.set('Retry-After', '5');
      return sendError(response, 503, {
        code: 'RATE_LIMIT_UNAVAILABLE',
        message: 'The rate limiter is unavailable, so this route is closed for now',
      });
    }
    setRateLimitHeaders(response, result);
    response.locals.rateLimit = result;
    if (!result.allowed) {
      response.set('Retry-After', String(result.resetSeconds));
      return sendError(response, 429, {
        code: 'RATE_LIMITED',
        message: `Too many requests: try again in ${result.resetSeconds} seconds`,
      });
    }
    return next();
  };
}
