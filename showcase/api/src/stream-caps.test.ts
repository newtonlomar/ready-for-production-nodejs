import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from '@jest/globals';
import express from 'express';
import { createFlumeRouter, MAX_FLUMES_PER_IP } from './flume.js';
import { createParkRouter, MAX_PARK_STREAMS_PER_IP } from './park-events.js';
import type { RedisStreams } from './redis/client.js';
import { OpenCounter, openSse } from './sse.js';

const streams: RedisStreams = {
  xAdd: async () => '0-1',
  xLen: async () => 0,
  hSet: async () => 0,
  hGetAll: async () => ({}),
  expire: async () => true,
  hSetWithTtl: async () => [],
  publish: async () => 0,
  zAdd: async () => 1,
  zRemRangeByScore: async () => 0,
  zCard: async () => 1,
  zRem: async () => 1,
  subscribe: async () => undefined,
  unsubscribe: async () => undefined,
};

const servers: http.Server[] = [];
const requests: http.ClientRequest[] = [];
afterEach(() => {
  for (const r of requests.splice(0)) r.destroy();
  for (const s of servers.splice(0)) s.close();
});

async function listen(mount: (app: express.Express) => void): Promise<number> {
  const app = express();
  // Every request comes from the same IP (loopback) but may carry a different, freely chosen visitor id.
  app.use((request, _response, next) => {
    request.visitorId = String(request.headers['x-vid']);
    next();
  });
  mount(app);
  const server = http.createServer(app);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

function get(port: number, path: string, visitor: string): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers: { 'x-vid': visitor } }, resolve);
    requests.push(req);
    req.on('error', reject);
  });
}

describe('per-IP stream caps (rotating the visitor cookie does not help)', () => {
  it('park events: one IP can not open more than MAX_PARK_STREAMS_PER_IP streams', async () => {
    const port = await listen((app) => app.use(createParkRouter({ streams, tickMs: 60_000 })));
    for (let index = 0; index < MAX_PARK_STREAMS_PER_IP; index += 1) {
      expect((await get(port, '/park/events', `v${index}`)).statusCode).toBe(200);
    }
    const refused = await get(port, '/park/events', 'one-more');
    expect(refused.statusCode).toBe(429);
  });

  it('flume: a second visitor id from the same IP is refused after MAX_FLUMES_PER_IP', async () => {
    const port = await listen((app) => app.use(createFlumeRouter()));
    // slow, never-read responses keep each flume open
    for (let index = 0; index < MAX_FLUMES_PER_IP; index += 1) {
      const response = await get(port, '/flume?rows=50000&slow=1', `v${index}`);
      response.pause();
      expect(response.statusCode).toBe(200);
    }
    const refused = await get(port, '/flume?rows=5000', 'fresh-cookie');
    expect(refused.statusCode).toBe(429);
  });
});

describe('SSE lifetime and counters', () => {
  it('closes a stream after its max lifetime, running the cleanup once', async () => {
    let cleanups = 0;
    const port = await listen((app) =>
      app.get('/s', (request, response) => {
        openSse(request, response, () => (cleanups += 1), 60_000, 50);
      })
    );
    const response = await get(port, '/s', 'v');
    response.resume();
    await new Promise<void>((resolve) => response.on('end', resolve));
    expect(cleanups).toBe(1);
  });

  it('OpenCounter never goes negative and forgets empty keys', () => {
    const counter = new OpenCounter();
    counter.increment('a');
    counter.decrement('a');
    counter.decrement('a');
    expect(counter.count('a')).toBe(0);
  });
});
