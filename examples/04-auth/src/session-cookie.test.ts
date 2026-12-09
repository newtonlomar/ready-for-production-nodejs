import { describe, expect, it } from '@jest/globals';
import { sessionCookie } from './session-cookie.js';
describe('sessionCookie', () => {
  it('is Secure, HttpOnly and SameSite by default', () =>
    expect(sessionCookie('__Host-sid', 'abc')).toBe(
      '__Host-sid=abc; Path=/; HttpOnly; SameSite=Lax; Secure'
    ));
  it('allows opting out of Secure for local development', () =>
    expect(sessionCookie('sid', 'abc', { secure: false })).toBe(
      'sid=abc; Path=/; HttpOnly; SameSite=Lax'
    ));
  it('supports Max-Age in whole seconds', () =>
    expect(sessionCookie('sid', 'abc', { maxAge: 3600 })).toContain('; Max-Age=3600'));
  it('rejects invalid Max-Age values', () => {
    for (const maxAge of [0, -1, 1.5, Number.NaN]) {
      expect(() => sessionCookie('sid', 'abc', { maxAge })).toThrow('Invalid');
    }
  });
  it('rejects values outside the RFC 6265 cookie-octet set', () => {
    for (const value of ['a;bad', 'a b', 'a,b', 'a"b', 'a\\b', 'a\r\nb', 'a\u0000b', 'caf\u00e9']) {
      expect(() => sessionCookie('sid', value)).toThrow('Invalid');
    }
  });
  it('does not allow the __Host- prefix without Secure', () =>
    expect(() => sessionCookie('__Host-sid', 'abc', { secure: false })).toThrow('Invalid'));
});
