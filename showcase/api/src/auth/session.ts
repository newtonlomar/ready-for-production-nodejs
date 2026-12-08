import { createHash, randomBytes } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { sendError } from '../http.js';
import { cacheKey } from '../redis/cache-key.js';
import type { RedisLike } from '../redis/client.js';
import { readCookie } from '../visitor.js';

export const SESSION_COOKIE = 'rfp_sid';
/** Idle timeout. Every authenticated request pushes it forward (sliding expiry). */
export const SESSION_TTL_SECONDS = 30 * 60;
/** Absolute lifetime: sliding expiry alone would let a stolen, constantly used session live forever. */
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

const sessionSchema = z.object({
  accountId: z.string(),
  username: z.string(),
  role: z.enum(['guest', 'vip']),
  createdAt: z.number(),
});
export type Session = z.infer<typeof sessionSchema>;

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by `requireSession`. */
    session?: Session;
    sessionId?: string;
  }
}

/** The browser holds a random id; Redis is keyed by its SHA-256, so a Redis dump contains no usable ids. */
export function sessionKey(sessionId: string): string {
  return cacheKey('park', 'sess', createHash('sha256').update(sessionId).digest('hex'));
}

/** 32 random bytes (256 bits) as base64url: 43 characters, unguessable, carries no information. */
export function newSessionId(): string {
  return randomBytes(32).toString('base64url');
}

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function createSession(
  redis: RedisLike,
  data: Omit<Session, 'createdAt'> & { createdAt?: number }
): Promise<string> {
  const id = newSessionId();
  const session: Session = { ...data, createdAt: data.createdAt ?? Date.now() };
  await redis.set(sessionKey(id), JSON.stringify(session), { EX: SESSION_TTL_SECONDS });
  return id;
}

/** Reads a session and slides its idle TTL. Throws when Redis fails; returns null when absent/expired/invalid. */
export async function readSession(redis: RedisLike, sessionId: string): Promise<Session | null> {
  if (!SESSION_ID_PATTERN.test(sessionId)) return null;
  const raw = await redis.getEx(sessionKey(sessionId), SESSION_TTL_SECONDS);
  if (raw === null) return null;
  let session: Session;
  try {
    session = sessionSchema.parse(JSON.parse(raw));
  } catch {
    await redis.del(sessionKey(sessionId));
    return null;
  }
  if (Date.now() - session.createdAt > SESSION_MAX_AGE_SECONDS * 1000) {
    await redis.del(sessionKey(sessionId));
    return null;
  }
  return session;
}

export async function destroySession(redis: RedisLike, sessionId: string): Promise<void> {
  if (SESSION_ID_PATTERN.test(sessionId)) await redis.del(sessionKey(sessionId));
}

/**
 * Session fixation defense: whenever the privilege level changes (login, role change) a NEW id is issued and the
 * old one is destroyed, so an id an attacker planted or observed before that moment is worthless afterwards.
 */
export async function rotateSession(
  redis: RedisLike,
  oldSessionId: string | undefined,
  data: Omit<Session, 'createdAt'> & { createdAt?: number }
): Promise<string> {
  const id = await createSession(redis, data);
  if (oldSessionId) await destroySession(redis, oldSessionId).catch(() => undefined);
  return id;
}

/** `Secure` only on https, otherwise the browser would drop the cookie on plain-http dev. */
export function cookieFlags(secure: boolean): string[] {
  return ['HttpOnly', 'SameSite=Lax', ...(secure ? ['Secure'] : []), 'Path=/api'];
}

/** Adds the session cookie, replacing any `rfp_sid` already queued on this response (slide, then rotate). */
function putSessionCookie(response: Response, cookie: string): void {
  const header = response.getHeader('Set-Cookie');
  const queued = header === undefined ? [] : Array.isArray(header) ? header : [String(header)];
  response.setHeader('Set-Cookie', [
    ...queued.filter((entry) => !entry.startsWith(`${SESSION_COOKIE}=`)),
    cookie,
  ]);
}

export function setSessionCookie(request: Request, response: Response, sessionId: string): void {
  putSessionCookie(
    response,
    [
      `${SESSION_COOKIE}=${sessionId}`,
      `Max-Age=${SESSION_TTL_SECONDS}`,
      ...cookieFlags(request.secure),
    ].join('; ')
  );
}

export function clearSessionCookie(request: Request, response: Response): void {
  putSessionCookie(
    response,
    [`${SESSION_COOKIE}=`, 'Max-Age=0', ...cookieFlags(request.secure)].join('; ')
  );
}

export function sessionIdFromRequest(request: Request): string | undefined {
  const value = readCookie(request.headers.cookie, SESSION_COOKIE);
  return value && SESSION_ID_PATTERN.test(value) ? value : undefined;
}

/**
 * Loads the session for routes that need one. Fails CLOSED: without Redis nobody can be authenticated, so the
 * answer is 503 (not 401, which would tell a logged-in visitor to log in again, and not a silent guest).
 */
export function requireSession(redis: RedisLike | undefined): RequestHandler {
  return async (request, response, next) => {
    let session: Session | null = null;
    const sessionId = sessionIdFromRequest(request);
    try {
      if (!redis) throw new Error('Redis is not configured');
      if (sessionId) session = await readSession(redis, sessionId);
    } catch {
      return sendError(response, 503, {
        code: 'AUTH_UNAVAILABLE',
        message: 'Sign-in is temporarily unavailable',
      });
    }
    if (!session || !sessionId) {
      return sendError(response, 401, {
        code: 'UNAUTHENTICATED',
        message: 'You are not signed in',
      });
    }
    request.session = session;
    request.sessionId = sessionId;
    setSessionCookie(request, response, sessionId); // slide the cookie together with the Redis TTL
    return next();
  };
}
