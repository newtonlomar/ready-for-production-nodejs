import type { RequestHandler } from 'express';
import { sendError } from '../http.js';
import { readCookie } from '../visitor.js';
import { SESSION_COOKIE } from './session.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defense for cookie-authenticated, state-changing requests.
 *
 * The browser attaches cookies to a forged cross-site form post, so the cookie alone proves nothing about who
 * sent the request. Browsers however always tell the truth about where a request came from:
 * - `Origin` (sent on cross-origin and on all POST/PUT/DELETE): must be one of OUR origins;
 * - `Sec-Fetch-Site: same-origin` (a header scripts can not forge) is accepted when `Origin` is absent.
 * Anything else, including no signal at all, is refused. `SameSite=Lax` on the cookie is the second layer
 * (it already withholds the cookie on cross-site POSTs in modern browsers); this check does not depend on it.
 *
 * Applies to unsafe methods when the request carries a session cookie, and always to the wristband routes
 * (login and registration have no session yet, but must not be triggerable from another site either).
 */
export function csrfGuard(allowedOrigins: ReadonlySet<string>): RequestHandler {
  return (request, response, next) => {
    if (SAFE_METHODS.has(request.method)) return next();
    const hasSession = readCookie(request.headers.cookie, SESSION_COOKIE) !== undefined;
    if (!hasSession && !request.path.startsWith('/v1/wristband')) return next();

    const origin = request.headers.origin;
    if (typeof origin === 'string') {
      if (allowedOrigins.has(origin)) return next();
    } else if (request.headers['sec-fetch-site'] === 'same-origin') {
      return next();
    }
    return sendError(response, 403, {
      code: 'CSRF_REJECTED',
      message: 'This request did not come from this site',
    });
  };
}
