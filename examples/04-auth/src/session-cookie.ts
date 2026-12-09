export interface SessionCookieOptions {
  /** Defaults to true. Set to false only for explicit local development over plain HTTP. */
  secure?: boolean;
  /** Lifetime in seconds (positive integer). Omit for a browser-session cookie. */
  maxAge?: number;
}

// RFC 6265 cookie-octet: printable ASCII except space, double quote, comma, semicolon, backslash.
const cookieValue = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/;

export function sessionCookie(
  name: string,
  value: string,
  { secure = true, maxAge }: SessionCookieOptions = {}
): string {
  if (!/^[A-Za-z0-9_-]+$/.test(name) || !cookieValue.test(value)) throw new Error('Invalid cookie');
  if (maxAge !== undefined && (!Number.isInteger(maxAge) || maxAge <= 0))
    throw new Error('Invalid cookie');
  if (!secure && name.startsWith('__Host-')) throw new Error('Invalid cookie');
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (secure) attributes.push('Secure');
  if (maxAge !== undefined) attributes.push(`Max-Age=${maxAge}`);
  return `${name}=${value}; ${attributes.join('; ')}`;
}
