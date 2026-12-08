import { describe, expect, it } from '@jest/globals';
import {
  CURRENT_PARAMS,
  HASH_FORMAT,
  hashPassword,
  needsRehash,
  verifyPassword,
} from './password.js';
import { passwordProblems } from './policy.js';

describe('password hashing', () => {
  it('hashes with the current scrypt params, verifies, and salts every hash', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).toMatch(/^scrypt\$N=131072,r=8,p=1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse battery', first)).toBe(true);
    expect(await verifyPassword('correct horse batterz', first)).toBe(false);
    expect(needsRehash(first)).toBe(false);
    expect(HASH_FORMAT).toBe('scrypt$N=131072,r=8,p=1$<salt>$<key>');
    expect(CURRENT_PARAMS.N).toBe(2 ** 17);
  });

  it('serializes concurrent hashes instead of allocating them all at once', async () => {
    const hashes = await Promise.all(
      Array.from({ length: 3 }, () => hashPassword('parallel password 1'))
    );
    expect(new Set(hashes).size).toBe(3);
  });

  it('rejects malformed, oversized or weakened stored hashes without throwing', async () => {
    const good = await hashPassword('another long password');
    expect(await verifyPassword('x', 'garbage')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$N=3,r=8,p=1$c2FsdHNhbHQ=$AAAA')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$N=1048576,r=16,p=4$c2FsdHNhbHQ=$AAAA')).toBe(false);
    expect(await verifyPassword('x'.repeat(129), good)).toBe(false);
    expect(needsRehash('garbage')).toBe(true);
    expect(needsRehash(good.replace('N=131072', 'N=16384'))).toBe(true);
    await expect(hashPassword('short')).rejects.toThrow();
    await expect(hashPassword('x'.repeat(129))).rejects.toThrow();
  });
});

describe('password policy', () => {
  it('accepts a long unique password', () => {
    expect(passwordProblems('purple elephants dance quietly', 'newton')).toEqual([]);
  });
  it.each([
    ['short1', 'newton', /at least 12/],
    ['x'.repeat(129), 'newton', /at most 128/],
    ['Password12345', 'newton', /too common/],
    ['QWERTYUIOP12', 'newton', /too common/],
    ['aaaaaaaaaaaaaaa', 'newton', /repeat/],
    ['my-NEWTON-secret-1', 'newton', /username/],
  ])('rejects %s', (password, username, message) => {
    expect(passwordProblems(password, username).join(' ')).toMatch(message);
  });
  it('allows a username that is too short to be a useful needle', () => {
    expect(passwordProblems('purple elephants ab dance', 'ab')).toEqual([]);
  });
});
