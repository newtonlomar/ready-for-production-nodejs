import { hostname } from 'node:os';
import { z } from 'zod';

const environmentSchema = z.object({
  // Redis connection string (carries the password). Required: the worker's whole job is the queue. Never logged.
  REDIS_URL: z.string().trim().min(1),
  // Connection string of the NON-superuser park_api login. Optional: without it the hourly purge is skipped.
  DATABASE_URL: z.string().trim().min(1).optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Health server: loopback by default; containers set HOST=0.0.0.0 so the kubelet can probe the pod IP.
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  HEALTH_PORT: z.coerce.number().int().min(1).max(65_535).default(9090),
  // Consumer name inside the group: the pod name in Kubernetes (HOSTNAME), unique per replica.
  WORKER_NAME: z.string().trim().min(1).default(hostname()),
  // A pending ride idle for longer than this belonged to a crashed worker and is claimed by another.
  STALE_MS: z.coerce.number().int().min(1_000).default(30_000),
});

export type Config = z.output<typeof environmentSchema>;

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): Config {
  return environmentSchema.parse(environment);
}
