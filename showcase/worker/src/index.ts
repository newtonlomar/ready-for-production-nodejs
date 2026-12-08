import pg from 'pg';
import pino from 'pino';
import { createClient } from 'redis';
import { loadConfig } from './config.js';
import { startConsumer } from './consumer.js';
import { createHealthServer } from './health.js';
import { type RedisClient, redisRideStore } from './redis-store.js';
import { startPurgeSchedule } from './scheduler.js';

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL, base: { worker: config.WORKER_NAME } });

// The reader blocks in XREADGROUP, so everything else (state, publish) uses a second connection.
const reader = createClient({
  url: config.REDIS_URL,
  socket: {
    connectTimeout: 2_000,
    reconnectStrategy: (retries) => Math.min(50 * 2 ** retries, 2_000),
  },
});
const writer = reader.duplicate();
// node-redis' generic client types differ between createClient() and duplicate(); both are the same runtime client.
const asClient = (client: unknown): RedisClient => client as RedisClient;
let failing = false;
for (const client of [reader, writer]) {
  client.on('error', (error: Error) => {
    if (failing) return; // one log line per outage, not per reconnect attempt
    failing = true;
    log.error({ errorName: error.name }, 'redis connection problem');
  });
  client.on('ready', () => {
    if (failing) log.info('redis connection restored');
    failing = false;
  });
}
await Promise.all([reader.connect(), writer.connect()]);

const pool = config.DATABASE_URL
  ? new pg.Pool({
      connectionString: config.DATABASE_URL,
      max: 2,
      connectionTimeoutMillis: 3_000,
      statement_timeout: 10_000,
      application_name: 'rfp-park-worker',
    })
  : undefined;
pool?.on('error', () => undefined);
if (!pool) log.warn('DATABASE_URL is not set: the hourly retention purge is disabled');
const stopSchedule = pool ? startPurgeSchedule(pool, log) : undefined;

const consumer = startConsumer({
  reader: asClient(reader),
  consumerName: config.WORKER_NAME,
  staleMs: config.STALE_MS,
  log,
  context: {
    store: redisRideStore(asClient(writer)),
    workerId: config.WORKER_NAME,
    log: (message, fields) => log.info(fields, message),
  },
});

const health = createHealthServer({
  host: config.HOST,
  port: config.HEALTH_PORT,
  alive: () => Date.now() - consumer.lastBeat() < 30_000,
  ready: async () => (await writer.ping()) === 'PONG',
});
health.listen(config.HEALTH_PORT, config.HOST, () => {
  log.info({ host: config.HOST, port: config.HEALTH_PORT }, 'worker started');
});

let shuttingDown = false;
async function shutDown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal }, 'shutting down: finishing the current ride');
  // Force exit if something hangs (Kubernetes SIGKILLs after terminationGracePeriodSeconds anyway).
  setTimeout(() => process.exit(1), 15_000).unref();
  stopSchedule?.();
  await consumer.stop(); // stops reading, waits for the ride in progress
  health.close();
  await Promise.allSettled([reader.close(), writer.close(), pool?.end()]);
  process.exit(0);
}
process.once('SIGTERM', (signal) => void shutDown(signal));
process.once('SIGINT', (signal) => void shutDown(signal));
