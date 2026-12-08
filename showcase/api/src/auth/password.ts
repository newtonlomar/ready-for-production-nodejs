/**
 * Password hashing with scrypt, adapted from examples/04-auth/src/password.ts (same parameters and encoding).
 * Copied instead of imported: the examples are teaching workspaces without a build output, and the API Docker
 * image only contains showcase/*. Differences: the legacy `<salt>:<key>` format is dropped (the park has no
 * legacy hashes), and hashing runs through a small queue (see `withSlot`).
 *
 * Encoding: `scrypt$N=131072,r=8,p=1$<salt b64>$<key b64>`. The parameters travel with the hash, so they can be
 * raised later and old hashes are detected with `needsRehash`.
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer | string,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

// OWASP Password Storage Cheat Sheet minimum for scrypt: N=2^17, r=8, p=1 (about 128 MiB per hash).
export const CURRENT_PARAMS = { N: 2 ** 17, r: 8, p: 1 } as const;
/** Shape of a stored hash with the secret parts replaced: safe to show to visitors. */
export const HASH_FORMAT = `scrypt$N=${CURRENT_PARAMS.N},r=${CURRENT_PARAMS.r},p=${CURRENT_PARAMS.p}$<salt>$<key>`;

const keyLength = 64;
const saltLength = 16;
// Upper bounds on stored parameters so a tampered row cannot trigger huge allocations.
const MAX_N = 2 ** 20;
const MAX_R = 16;
const MAX_P = 4;
const MAX_SCRYPT_MEMORY = 512 * 1024 * 1024;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

type Params = { N: number; r: number; p: number };
type Parsed = { params: Params; salt: Buffer; key: Buffer };

function maxmemFor({ N, r }: Params): number {
  return 128 * N * r * 2;
}

function derive(password: string, salt: Buffer, params: Params): Promise<Buffer> {
  return scrypt(password, salt, keyLength, { ...params, maxmem: maxmemFor(params) });
}

/**
 * Each hash needs ~128 MiB and the API pod has a small memory limit: an attacker firing parallel logins must not
 * be able to allocate N x 128 MiB. One hash runs at a time per process; at most MAX_WAITING more wait, the rest
 * are refused (the route answers 503) instead of queueing without bound.
 */
const MAX_WAITING = 8;
let running = false;
const waiting: Array<() => void> = [];

export class HashingBusyError extends Error {}

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  if (running) {
    if (waiting.length >= MAX_WAITING) throw new HashingBusyError('Too many hashes queued');
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running = true;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next)
      next(); // hand the slot over: `running` stays true
    else running = false;
  }
}

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

function parse(encoded: string): Parsed | null {
  if (typeof encoded !== 'string' || encoded.length > 512 || !encoded.startsWith('scrypt$'))
    return null;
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

export async function hashPassword(password: string): Promise<string> {
  if (password.length < PASSWORD_MIN_LENGTH) throw new Error('Password is too short');
  if (password.length > PASSWORD_MAX_LENGTH) throw new Error('Password is too long');
  return withSlot(async () => {
    const salt = randomBytes(saltLength);
    const key = await derive(password, salt, CURRENT_PARAMS);
    const { N, r, p } = CURRENT_PARAMS;
    return `scrypt$N=${N},r=${r},p=${p}$${salt.toString('base64')}$${key.toString('base64')}`;
  });
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parsed = parse(encoded);
  // Callers cap the length first; this guards the CPU cost anyway.
  if (!parsed || password.length > PASSWORD_MAX_LENGTH) return false;
  return withSlot(async () => {
    try {
      const key = await derive(password, parsed.salt, parsed.params);
      return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
    } catch {
      return false;
    }
  });
}

/** True when the stored hash is malformed or uses weaker parameters than current. */
export function needsRehash(encoded: string): boolean {
  const parsed = parse(encoded);
  if (!parsed) return true;
  const { N, r, p } = parsed.params;
  return N < CURRENT_PARAMS.N || r < CURRENT_PARAMS.r || p < CURRENT_PARAMS.p;
}
