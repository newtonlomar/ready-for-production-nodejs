import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer | string,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

// OWASP Password Storage Cheat Sheet minimum for scrypt: N=2^17, r=8, p=1.
export const CURRENT_PARAMS = { N: 2 ** 17, r: 8, p: 1 } as const;
// Legacy hashes (`<hex salt>:<hex key>`) were produced with Node's defaults.
const LEGACY_PARAMS = { N: 16384, r: 8, p: 1 } as const;

const keyLength = 64;
const saltLength = 16;
// Upper bounds on stored parameters so a tampered row cannot trigger huge allocations.
const MAX_N = 2 ** 20;
const MAX_R = 16;
const MAX_P = 4;
// Combined cap: individually valid N and r must not multiply into a huge allocation (512 MiB).
const MAX_SCRYPT_MEMORY = 512 * 1024 * 1024;

type Params = { N: number; r: number; p: number };
type Parsed = { params: Params; salt: Buffer | string; key: Buffer };

// scrypt needs about 128 * N * r bytes; allow 2x headroom and set it explicitly.
function maxmemFor({ N, r }: Params): number {
  return 128 * N * r * 2;
}

function derive(password: string, salt: Buffer | string, params: Params): Promise<Buffer> {
  return scrypt(password, salt, keyLength, { ...params, maxmem: maxmemFor(params) });
}

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

function parse(encoded: string): Parsed | null {
  if (typeof encoded !== 'string' || encoded.length > 512) return null;

  if (encoded.startsWith('scrypt$')) {
    const parts = encoded.split('$');
    if (parts.length !== 4) return null;
    const match = /^N=(\d{1,8}),r=(\d{1,3}),p=(\d{1,3})$/.exec(parts[1] ?? '');
    if (!match) return null;
    const params = { N: Number(match[1]), r: Number(match[2]), p: Number(match[3]) };
    if (!isPowerOfTwo(params.N) || params.N > MAX_N) return null;
    if (params.r < 1 || params.r > MAX_R || params.p < 1 || params.p > MAX_P) return null;
    if (128 * params.N * params.r > MAX_SCRYPT_MEMORY) return null;
    const b64 = /^[A-Za-z0-9+/]+={0,2}$/;
    if (!b64.test(parts[2] ?? '') || !b64.test(parts[3] ?? '')) return null;
    const salt = Buffer.from(parts[2] as string, 'base64');
    const key = Buffer.from(parts[3] as string, 'base64');
    if (salt.length < 8 || key.length !== keyLength) return null;
    return { params, salt, key };
  }

  const [salt, expected, ...rest] = encoded.split(':');
  if (rest.length > 0 || !salt || !expected || !/^[a-f0-9]+$/i.test(expected)) return null;
  const key = Buffer.from(expected, 'hex');
  if (key.length !== keyLength) return null;
  return { params: LEGACY_PARAMS, salt, key };
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12) throw new Error('Password must be at least 12 characters');
  const salt = randomBytes(saltLength);
  const key = await derive(password, salt, CURRENT_PARAMS);
  const { N, r, p } = CURRENT_PARAMS;
  return `scrypt$N=${N},r=${r},p=${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parsed = parse(encoded);
  if (!parsed) return false;
  try {
    const key = await derive(password, parsed.salt, parsed.params);
    return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
  } catch {
    return false;
  }
}

/** True when the stored hash is malformed, legacy, or uses weaker parameters than current. */
export function needsRehash(encoded: string): boolean {
  const parsed = parse(encoded);
  if (!parsed) return true;
  const { N, r, p } = parsed.params;
  return N < CURRENT_PARAMS.N || r < CURRENT_PARAMS.r || p < CURRENT_PARAMS.p;
}
