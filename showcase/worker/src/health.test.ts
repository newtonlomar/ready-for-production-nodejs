import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from '@jest/globals';
import type { Server } from 'node:http';
import { createHealthServer } from './health.js';
import { purgeOnce } from './scheduler.js';
import type pg from 'pg';

let server: Server | undefined;
afterEach(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  server = undefined;
});

async function start(alive: boolean, ready: boolean) {
  server = createHealthServer({
    host: '127.0.0.1',
    port: 0,
    alive: () => alive,
    ready: async () => ready,
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
}

describe('health server', () => {
  it('liveness reflects the consumer loop, readiness reflects Redis', async () => {
    const good = await start(true, true);
    expect((await fetch(`${good}/health`)).status).toBe(200);
    expect((await fetch(`${good}/ready`)).status).toBe(200);
    await server?.close();
    const bad = await start(false, false);
    expect((await fetch(`${bad}/health`)).status).toBe(503);
    const notReady = await fetch(`${bad}/ready`);
    expect(notReady.status).toBe(503);
    expect(await notReady.json()).toEqual({ status: 'unavailable' });
  });
  it('serves nothing else', async () => {
    const url = await start(true, true);
    expect((await fetch(`${url}/metrics`)).status).toBe(404);
    expect((await fetch(`${url}/health`, { method: 'POST' })).status).toBe(405);
  });
});

describe('purgeOnce', () => {
  const log = { info: () => undefined, error: () => undefined };
  it('runs both retention functions and reports counts', async () => {
    const calls: string[] = [];
    const pool = {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [{ n: sql.includes('accounts') ? 2 : 5 }] };
      },
    } as unknown as pg.Pool;
    expect(await purgeOnce(pool, log)).toEqual({ accounts: 2, lockers: 5 });
    expect(calls).toEqual([
      'SELECT park_purge_old_accounts() AS n',
      'SELECT park_purge_old_lockers() AS n',
    ]);
  });
  it('swallows failures (the next hour tries again)', async () => {
    const pool = { query: async () => Promise.reject(new Error('db down')) } as unknown as pg.Pool;
    expect(await purgeOnce(pool, log)).toBeNull();
  });
});
