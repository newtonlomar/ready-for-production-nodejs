import {
  type MeResponse,
  type WristbandResponse,
  loginRequestSchema,
  registerRequestSchema,
  upgradeRequestSchema,
} from '@rfp-park/shared';
import { type Request, type Response, Router } from 'express';
import type pg from 'pg';
import { createAccount, lookupForLogin, upgradeAccount } from '../db/accounts.js';
import { sendError } from '../http.js';
import { cacheKey, hashSegment } from '../redis/cache-key.js';
import type { RedisLike, RedisStreams } from '../redis/client.js';
import { publishParkEvent } from '../park-events.js';
import { type RateLimitResult, consume, setRateLimitHeaders } from '../redis/rate-limit.js';
import { HASH_FORMAT, hashPassword, verifyPassword } from './password.js';
import { passwordProblems } from './policy.js';
import {
  SESSION_TTL_SECONDS,
  clearSessionCookie,
  cookieFlags,
  destroySession,
  requireSession,
  rotateSession,
  sessionIdFromRequest,
  setSessionCookie,
} from './session.js';

const FIFTEEN_MINUTES = 15 * 60;
export const LOGIN_PER_USER_LIMIT = 5;
export const LOGIN_PER_IP_LIMIT = 20;
/** Per account, from ANY IP: slows distributed guessing that stays under the per-IP budgets. */
export const LOGIN_PER_ACCOUNT_LIMIT = 30;
const REGISTER_PER_IP_LIMIT = 10;
const UPGRADE_LIMIT = 5;

export interface AuthDependencies {
  /** Only used to announce `wristband-issued` on the park event channel. */
  streams?: RedisStreams | undefined;
  redis: RedisLike | undefined;
  getPool: () => pg.Pool;
}

/** Verified against when the username does not exist, so "no such user" costs the same time as "wrong password". */
let dummyHash: Promise<string> | undefined;
const getDummyHash = (): Promise<string> => {
  dummyHash ??= hashPassword('dummy password for timing parity').catch((error: unknown) => {
    dummyHash = undefined; // do not cache a failure
    throw error;
  });
  return dummyHash;
};

class AuthUnavailableError extends Error {}

/** Counts one attempt. Redis failing means we can not limit guessing, so sign-in is closed (503). */
async function limited(
  deps: AuthDependencies,
  response: Response,
  name: string,
  identity: string,
  limit: number
): Promise<boolean> {
  let result: RateLimitResult;
  try {
    if (!deps.redis) throw new AuthUnavailableError();
    result = await consume(
      deps.redis,
      cacheKey('park', `rl-${name}`, hashSegment(identity)),
      limit,
      FIFTEEN_MINUTES
    );
  } catch {
    sendError(response, 503, {
      code: 'AUTH_UNAVAILABLE',
      message: 'Sign-in is temporarily unavailable',
    });
    return true;
  }
  if (result.allowed) return false;
  setRateLimitHeaders(response, result);
  response.set('Retry-After', String(result.resetSeconds));
  sendError(response, 429, {
    code: 'RATE_LIMITED',
    message: `Too many attempts: try again in ${Math.ceil(result.resetSeconds / 60)} minutes`,
  });
  return true;
}

function demo(request: Request, hashMs: number): WristbandResponse['demo'] {
  return {
    hashFormat: HASH_FORMAT,
    hashMs,
    sessionTtlSeconds: SESSION_TTL_SECONDS,
    cookieFlags: cookieFlags(request.secure),
  };
}

const timed = async <T>(task: () => Promise<T>): Promise<{ value: T; ms: number }> => {
  const start = performance.now();
  const value = await task();
  return { value, ms: Math.round(performance.now() - start) };
};

const invalidCredentials = (response: Response): void =>
  sendError(response, 401, {
    code: 'INVALID_CREDENTIALS',
    message: 'Wrong username or password',
  });

export function createAuthRouter(deps: AuthDependencies): Router {
  const router = Router();
  const needSession = requireSession(deps.redis);
  // Warm the dummy hash now: computed lazily it made the FIRST unknown-user login slower than the rest (a timing oracle).
  void getDummyHash().catch(() => undefined);

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/wristband/register', async (request, response) => {
    const input = registerRequestSchema.parse(request.body);
    const problems = passwordProblems(input.password, input.username);
    if (problems.length > 0) {
      return sendError(response, 400, {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: problems.map((message) => ({ path: 'password', message })),
      });
    }
    // Hashing costs ~130 ms and 128 MiB: budget it per IP before doing it.
    if (await limited(deps, response, 'register', request.ip ?? 'unknown', REGISTER_PER_IP_LIMIT))
      return;
    const { value: hash, ms } = await timed(() => hashPassword(input.password));
    const account = await createAccount(deps.getPool(), request.visitorId, input.username, hash);
    if (!account) {
      return sendError(response, 409, {
        code: 'USERNAME_TAKEN',
        message: 'That username is taken, or this browser already has a wristband',
      });
    }
    const sessionId = await rotateSession(deps.redis as RedisLike, sessionIdFromRequest(request), {
      accountId: account.accountId,
      username: input.username,
      role: account.role,
    });
    setSessionCookie(request, response, sessionId);
    publishParkEvent(deps.streams, 'wristband-issued');
    const body: WristbandResponse = {
      username: input.username,
      role: account.role,
      demo: demo(request, ms),
    };
    return response.status(201).json(body);
  });

  router.post('/wristband/login', async (request, response) => {
    const input = loginRequestSchema.parse(request.body);
    const ip = request.ip ?? 'unknown';
    // Three budgets: one account from one IP (5), many accounts from one IP (20), one account from anywhere (30).
    if (
      await limited(deps, response, 'login-user', `${ip}|${input.username}`, LOGIN_PER_USER_LIMIT)
    )
      return;
    if (await limited(deps, response, 'login-ip', ip, LOGIN_PER_IP_LIMIT)) return;
    if (await limited(deps, response, 'login-account', input.username, LOGIN_PER_ACCOUNT_LIMIT))
      return;

    const row = await lookupForLogin(deps.getPool(), input.username);
    const { value: ok, ms } = await timed(async () =>
      verifyPassword(input.password, row?.passwordHash ?? (await getDummyHash()))
    );
    if (!row || !ok) return invalidCredentials(response);

    // Fresh id on every login: a session id planted before login (fixation) never becomes authenticated.
    const sessionId = await rotateSession(deps.redis as RedisLike, sessionIdFromRequest(request), {
      accountId: row.accountId,
      username: row.username,
      role: row.role,
    });
    setSessionCookie(request, response, sessionId);
    const body: WristbandResponse = {
      username: row.username,
      role: row.role,
      demo: demo(request, ms),
    };
    return response.status(200).json(body);
  });

  router.post('/wristband/logout', async (request, response) => {
    const sessionId = sessionIdFromRequest(request);
    if (sessionId) {
      try {
        if (!deps.redis) throw new AuthUnavailableError();
        await destroySession(deps.redis, sessionId);
      } catch {
        return sendError(response, 503, {
          code: 'AUTH_UNAVAILABLE',
          message: 'Sign-in is temporarily unavailable',
        });
      }
    }
    clearSessionCookie(request, response);
    return response.status(204).end();
  });

  router.get('/wristband/me', needSession, (request, response) => {
    const session = request.session;
    if (!session) throw new Error('Session missing');
    const body: MeResponse = { username: session.username, role: session.role };
    return response.status(200).json(body);
  });

  // Re-authentication: changing privilege requires the password again, and issues a NEW session id.
  router.post('/wristband/upgrade', needSession, async (request, response) => {
    const session = request.session;
    if (!session) throw new Error('Session missing');
    const input = upgradeRequestSchema.parse(request.body);
    if (await limited(deps, response, 'upgrade', session.accountId, UPGRADE_LIMIT)) return;
    const row = await lookupForLogin(deps.getPool(), session.username);
    const { value: ok, ms } = await timed(async () =>
      verifyPassword(input.password, row?.passwordHash ?? (await getDummyHash()))
    );
    if (!row || !ok) return invalidCredentials(response);
    const role = (await upgradeAccount(deps.getPool(), row.accountId)) ?? row.role;
    const sessionId = await rotateSession(deps.redis as RedisLike, request.sessionId, {
      accountId: row.accountId,
      username: row.username,
      role,
      createdAt: session.createdAt,
    });
    setSessionCookie(request, response, sessionId);
    const body: WristbandResponse = { username: row.username, role, demo: demo(request, ms) };
    return response.status(200).json(body);
  });

  router.get('/vip/lounge', needSession, (request, response) => {
    if (request.session?.role !== 'vip') {
      return sendError(response, 403, {
        code: 'FORBIDDEN',
        message: 'The VIP lounge is for VIP wristbands only',
      });
    }
    return response
      .status(200)
      .json({ message: 'Welcome to the VIP lounge. Help yourself to the popcorn.' });
  });

  return router;
}
