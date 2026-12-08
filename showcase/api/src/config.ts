import { z } from 'zod';

const environmentSchema = z.object({
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  // Express "trust proxy" setting: 'loopback' (Caddy on the same host), a hop count, or a CIDR list.
  TRUST_PROXY: z.string().trim().min(1).default('loopback'),
});

export type Config = Omit<z.output<typeof environmentSchema>, 'TRUST_PROXY'> & {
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
  const { TRUST_PROXY, ...parsed } = environmentSchema.parse(environment);
  const corsOrigins = new Set(
    parsed.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  );

  return { ...parsed, corsOrigins, trustProxy: parseTrustProxy(TRUST_PROXY) };
}
