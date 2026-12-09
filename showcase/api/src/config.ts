import { z } from 'zod';

const DEVELOPMENT_COOKIE_SECRET = 'development-only-cookie-secret-change-me';

const environmentSchema = z.object({
  // Connection string of the NON-superuser app role (park_api). Never logged. Without it, DB routes answer 503.
  DATABASE_URL: z.string().trim().min(1).optional(),
  // Redis connection string (carries the password). Never logged. Without it the cache is bypassed and /ready fails.
  REDIS_URL: z.string().trim().min(1).optional(),
  // HMAC key for the signed visitor cookie. Required in production; a fixed dev key is used otherwise.
  COOKIE_SECRET: z.string().min(32, 'COOKIE_SECRET must be at least 32 characters').optional(),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Interface to listen on. Loopback by default so a dev server is never exposed to the LAN; containers set 0.0.0.0.
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  // Express "trust proxy" setting: 'loopback' (Caddy on the same host), a hop count, or a CIDR list.
  TRUST_PROXY: z.string().trim().min(1).default('loopback'),
});

export type Config = Omit<z.output<typeof environmentSchema>, 'TRUST_PROXY' | 'COOKIE_SECRET'> & {
  cookieSecret: string;
  corsOrigins: ReadonlySet<string>;
  trustProxy: boolean | number | string;
};

export function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): Config {
  const { TRUST_PROXY, COOKIE_SECRET, ...parsed } = environmentSchema.parse(environment);
  if (parsed.NODE_ENV === 'production' && COOKIE_SECRET === undefined) {
    throw new Error('COOKIE_SECRET is required in production');
  }
  if (parsed.NODE_ENV === 'production' && /change-me|replace-me/i.test(COOKIE_SECRET ?? '')) {
    throw new Error(
      'COOKIE_SECRET is still a placeholder (change-me / replace-me): set a real secret'
    );
  }
  const corsOrigins = new Set(
    parsed.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  );

  return {
    ...parsed,
    cookieSecret: COOKIE_SECRET ?? DEVELOPMENT_COOKIE_SECRET,
    corsOrigins,
    trustProxy: parseTrustProxy(TRUST_PROXY),
  };
}
