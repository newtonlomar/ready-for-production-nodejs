import { scryptSync } from 'node:crypto';
import { describe, expect, it, jest } from '@jest/globals';
import { hashPassword, needsRehash, verifyPassword } from './password.js';

jest.setTimeout(30_000);

const password = 'correct horse battery staple';
const salt64 = Buffer.alloc(16, 1).toString('base64');
const key64 = Buffer.alloc(64, 2).toString('base64');

describe('password hashing', () => {
  it('uses a unique salt, stores parameters, and verifies only the correct password', async () => {
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^scrypt\$N=131072,r=8,p=1\$/);
    await expect(verifyPassword(password, first)).resolves.toBe(true);
    await expect(verifyPassword('wrong password value', first)).resolves.toBe(false);
    expect(needsRehash(first)).toBe(false);
  });

  it('still verifies legacy hashes and flags them for rehash', async () => {
    const salt = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const legacy = `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
    await expect(verifyPassword(password, legacy)).resolves.toBe(true);
    await expect(verifyPassword('wrong password value', legacy)).resolves.toBe(false);
    expect(needsRehash(legacy)).toBe(true);
  });

  it('flags weaker stored parameters for rehash', () => {
    expect(needsRehash(`scrypt$N=16384,r=8,p=1$${salt64}$${key64}`)).toBe(true);
  });

  it('rejects malformed hashes without throwing', async () => {
    const bad = [
      '',
      'garbage',
      ':',
      'abc:',
      'abc:zz',
      'abc:abcd',
      'scrypt$',
      `scrypt$N=131072,r=8,p=1$${salt64}`,
      `scrypt$N=131072,r=8,p=1$${salt64}$${key64}$extra`,
      `scrypt$N=131073,r=8,p=1$${salt64}$${key64}`,
      `scrypt$N=abc,r=8,p=1$${salt64}$${key64}`,
      `scrypt$N=131072,r=8,p=1$***$${key64}`,
      `scrypt$N=131072,r=8,p=1$${salt64}$${Buffer.alloc(8).toString('base64')}`,
    ];
    for (const value of bad) {
      await expect(verifyPassword(password, value)).resolves.toBe(false);
    }
  });

  it('rejects N above the cap before doing any work', async () => {
    const huge = `scrypt$N=${2 ** 21},r=8,p=1$${salt64}$${key64}`;
    const started = Date.now();
    await expect(verifyPassword(password, huge)).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
