import type { RequestHandler } from 'express';
import { sendError } from '../http.js';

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
 * DENY BY DEFAULT: applies to every unsafe method under /api, whatever the path or the cookies. Deciding by
 * "has a session cookie" or by a path prefix left holes (the visitor cookie also authorises writes, and Express
 * routing is case-insensitive, so a case-sensitive prefix test can be skipped with `/v1/WRISTBAND`).
 */
export function csrfGuard(allowedOrigins: ReadonlySet<string>): RequestHandler {
  return (request, response, next) => {
    if (SAFE_METHODS.has(request.method)) return next();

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
