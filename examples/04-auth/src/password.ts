import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const keyLength = 64;

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12) throw new Error('Password must be at least 12 characters');
  const salt = randomBytes(16).toString('hex');
  const key = (await scrypt(password, salt, keyLength)) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [salt, expected] = encoded.split(':');
  if (!salt || !expected || !/^[a-f0-9]+$/i.test(expected)) return false;
  const key = (await scrypt(password, salt, keyLength)) as Buffer;
  const expectedKey = Buffer.from(expected, 'hex');
  return expectedKey.length === key.length && timingSafeEqual(expectedKey, key);
}
