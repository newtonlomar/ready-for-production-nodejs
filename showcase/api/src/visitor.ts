import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export const VISITOR_COOKIE = 'rfp_vid';
export const VISITOR_COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

declare module 'express-serve-static-core' {
  interface Request {
    /** Anonymous visitor id from the signed `rfp_vid` cookie (set by `visitorIdentity`). */
    visitorId: string;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function sign(visitorId: string, secret: string): string {
  return createHmac('sha256', secret).update(visitorId).digest('base64url');
}

/** `<uuid>.<base64url HMAC-SHA256>` */
export function signVisitorId(visitorId: string, secret: string): string {
  return `${visitorId}.${sign(visitorId, secret)}`;
}

/** Returns the visitor id when the signature is valid, otherwise null. Constant-time compare. */
export function verifyVisitorCookie(value: string | undefined, secret: string): string | null {
  if (value === undefined || value.length > 128) return null;
  const separator = value.indexOf('.');
  if (separator !== 36) return null;
  const visitorId = value.slice(0, separator);
  if (!UUID_PATTERN.test(visitorId)) return null;
  const given = Buffer.from(value.slice(separator + 1));
  const expected = Buffer.from(sign(visitorId, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return visitorId;
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

/** Sets `req.visitorId`, issuing a fresh signed cookie when the incoming one is missing or tampered with. */
export function visitorIdentity(secret: string): RequestHandler {
  return (request, response, next) => {
    const existing = verifyVisitorCookie(
      readCookie(request.headers.cookie, VISITOR_COOKIE),
      secret
    );
    if (existing) {
      request.visitorId = existing;
      return next();
    }
    const visitorId = randomUUID();
    request.visitorId = visitorId;
    const attributes = [
      `${VISITOR_COOKIE}=${signVisitorId(visitorId, secret)}`,
      'Path=/',
      `Max-Age=${VISITOR_COOKIE_MAX_AGE_SECONDS}`,
      'HttpOnly',
      'SameSite=Lax',
    ];
    if (request.secure) attributes.push('Secure');
    response.append('Set-Cookie', attributes.join('; '));
    next();
  };
}
