import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createPool } from './db/pool.js';
import { loadConfig } from './config.js';
import pino from 'pino';
import { createRedis } from './redis/client.js';

const config = loadConfig();
const pool = config.DATABASE_URL ? createPool(config.DATABASE_URL) : undefined;
if (!pool)
  console.warn('DATABASE_URL is not set: locker routes answer 503 and /ready reports unavailable');
const managedRedis = config.REDIS_URL
  ? createRedis(config.REDIS_URL, pino({ level: config.LOG_LEVEL }))
  : undefined;
if (!managedRedis)
  console.warn(
    'REDIS_URL is not set: the cache is bypassed, rate limits are off and /ready reports unavailable'
  );
const server = createServer(
  createApp(config, {
    pool,
    redis: managedRedis?.redis,
    streams: managedRedis?.streams,
  })
);

server.listen(config.PORT, config.HOST, () => {
  console.log(`Park API listening on ${config.HOST}:${config.PORT}`);
});

function shutDown(signal: NodeJS.Signals): void {
  console.log(`${signal} received, closing server`);
  server.close((error) => {
    void pool?.end();
    void managedRedis?.close();
    if (error) {
      console.error({ error, signal }, 'graceful shutdown failed');
      process.exitCode = 1;
    }
  });
  server.closeIdleConnections();
  // Force exit if keep-alive connections never drain.
  setTimeout(() => process.exit(process.exitCode ?? 0), 10_000).unref();
}

process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
