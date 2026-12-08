import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createPool } from './db/pool.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const pool = config.DATABASE_URL ? createPool(config.DATABASE_URL) : undefined;
if (!pool)
  console.warn('DATABASE_URL is not set: locker routes answer 503 and /ready reports unavailable');
const server = createServer(createApp(config, { pool }));

server.listen(config.PORT, () => {
  console.log(`Park API listening on port ${config.PORT}`);
});

function shutDown(signal: NodeJS.Signals): void {
  console.log(`${signal} received, closing server`);
  server.close((error) => {
    void pool?.end();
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
