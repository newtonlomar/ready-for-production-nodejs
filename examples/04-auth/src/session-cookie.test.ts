import { describe, expect, it } from '@jest/globals';
import { sessionCookie } from './session-cookie.js';
describe('sessionCookie', () => {
  it('sets browser session protections', () =>
    expect(sessionCookie('sid', 'abc', true)).toContain('HttpOnly; SameSite=Lax; Secure'));
  it('rejects header injection', () =>
    expect(() => sessionCookie('sid', 'a;bad')).toThrow('Invalid'));
});
