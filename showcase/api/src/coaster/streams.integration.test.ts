import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import {
  PARK_EVENTS_CHANNEL,
  RIDE_GROUP,
  RIDE_QUEUE_CAP,
  RIDE_STREAM,
  flumeLineSchema,
  rideChannel,
  rideEnqueueResponseSchema,
  rideKey,
} from '@rfp-park/shared';
import pino from 'pino';
import { createClient } from 'redis';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { ONLINE_KEY, countOnline, publishParkEvent } from '../park-events.js';
import { type ManagedRedis, createRedis } from '../redis/client.js';
import { type SseClient, openSseClient } from '../testing/sse-client.js';
import { VISITOR_COOKIE, signVisitorId } from '../visitor.js';
import { RIDES_PER_MINUTE } from './rides.js';

const redisUrl = process.env.PARK_TEST_REDIS_URL;
const suite = redisUrl ? describe : describe.skip;
if (!redisUrl) console.warn('Skipping stream integration tests: set PARK_TEST_REDIS_URL.');

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bob = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const as = (id: string) => `${VISITOR_COOKIE}=${signVisitorId(id, config.cookieSecret)}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite('coaster, ferris wheel and flume (real Redis)', () => {
  let managed: ManagedRedis;
  let admin: ReturnType<typeof createClient>;
  let server: http.Server;
  let port: number;
  let app: ReturnType<typeof createApp>;
  const open: SseClient[] = [];
  const connect = async (path: string, visitor: string): Promise<SseClient> => {
    const client = await openSseClient(port, path, as(visitor));
    open.push(client);
    return client;
  };
  const enqueue = (visitor: string, key: string = randomUUID()) =>
    request(app)
      .post('/api/v1/coaster/rides')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(visitor))
      .set('Idempotency-Key', key);

  /** Stand-in for the real worker (tested in showcase/worker): speaks the same protocol from shared. */
  async function consumeOne(workerId: string): Promise<string> {
    const reader = admin.duplicate();
    await reader.connect();
    try {
      await reader
        .xGroupCreate(RIDE_STREAM, RIDE_GROUP, '0', { MKSTREAM: true })
        .catch(() => undefined);
      const read = await reader.xReadGroup(
        RIDE_GROUP,
        workerId,
        { key: RIDE_STREAM, id: '>' },
        { COUNT: 1, BLOCK: 3000 }
      );
      const message = read?.[0]?.messages[0];
      if (!message) throw new Error('nothing to ride');
      const rideId = message.message.rideId as string;
      const emit = async (body: Record<string, unknown>): Promise<void> => {
        const seq = await reader.hIncrBy(rideKey(rideId), 'seq', 1);
        const event = { rideId, seq, at: new Date().toISOString(), ...body };
        await reader.hSet(rideKey(rideId), { last: JSON.stringify(event) });
        await reader.publish(rideChannel(rideId), JSON.stringify(event));
      };
      await emit({ type: 'picked', workerId });
      await emit({ type: 'attempt', n: 1, ok: false, reason: 'safety bar check failed' });
      await emit({ type: 'retry', delayMs: 50 });
      await sleep(50);
      await emit({ type: 'attempt', n: 2, ok: true });
      await emit({ type: 'done', result: 'Ride complete', durationMs: 120 });
      await reader.xAck(RIDE_STREAM, RIDE_GROUP, message.id);
      await reader.xDel(RIDE_STREAM, message.id);
      return rideId;
    } finally {
      await reader.quit();
    }
  }

  beforeAll(async () => {
    managed = createRedis(redisUrl as string, pino({ level: 'silent' }));
    admin = createClient({ url: redisUrl as string });
    await admin.connect();
    for (
      let attempt = 0;
      attempt < 50 && !(await managed.redis.ping().catch(() => false));
      attempt++
    )
      await sleep(100);
    app = createApp(config, { redis: managed.redis, streams: managed.streams });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    port = (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    for (const client of open.splice(0)) client.close();
    await sleep(100);
    await admin.flushDb();
  });
  afterAll(async () => {
    for (const client of open.splice(0)) client.close();
    server?.closeAllConnections();
    await new Promise((resolve) => server?.close(resolve));
    await admin?.quit();
    await managed?.close();
  });

  describe('roller coaster queue', () => {
    it('queues a ride, and a repeated Idempotency-Key returns the same ride without queueing again', async () => {
      const key = randomUUID();
      const first = await enqueue(alice, key).expect(202);
      const body = rideEnqueueResponseSchema.parse(first.body);
      expect(body).toMatchObject({ duplicate: false, position: 1 });
      const again = await enqueue(alice, key).expect(202);
      expect(rideEnqueueResponseSchema.parse(again.body)).toMatchObject({
        rideId: body.rideId,
        duplicate: true,
      });
      expect(await admin.xLen(RIDE_STREAM)).toBe(1);
      const range = (await admin.xRange(RIDE_STREAM, '-', '+')) as Array<{
        message: Record<string, string>;
      }>;
      const entry = range[0]?.message;
      expect(entry?.rideId).toBe(body.rideId);
      expect(entry?.visitor).toMatch(/^[0-9a-f]{16}$/);
      expect(JSON.stringify(entry)).not.toContain(alice);
      // another visitor reusing the same key gets their own ride
      const other = await enqueue(bob, key).expect(202);
      expect(other.body.rideId).not.toBe(body.rideId);
      expect(other.body.duplicate).toBe(false);
    });

    it('concurrent requests with one key queue exactly one ride', async () => {
      const key = randomUUID();
      const results = await Promise.all([1, 2, 3, 4].map(() => enqueue(alice, key)));
      expect(results.map((r) => r.status)).toEqual([202, 202, 202, 202]);
      expect(new Set(results.map((r) => r.body.rideId)).size).toBe(1);
      expect(results.filter((r) => r.body.duplicate === false)).toHaveLength(1);
      expect(await admin.xLen(RIDE_STREAM)).toBe(1);
    });

    it('requires a UUID Idempotency-Key', async () => {
      await request(app)
        .post('/api/v1/coaster/rides')
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', as(alice))
        .expect(400);
      await enqueue(alice, 'nope').expect(400);
    });

    it('limits a visitor to 5 new rides per minute', async () => {
      for (let ride = 0; ride < RIDES_PER_MINUTE; ride += 1) await enqueue(alice).expect(202);
      const blocked = await enqueue(alice).expect(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      await enqueue(bob).expect(202);
    });

    it('answers 503 QUEUE_FULL with Retry-After when the backlog is above the cap', async () => {
      for (let index = 0; index <= RIDE_QUEUE_CAP; index += 1) {
        await admin.xAdd(RIDE_STREAM, '*', {
          rideId: randomUUID(),
          visitor: '0'.repeat(16),
          createdAt: 'x',
        });
      }
      const full = await enqueue(alice).expect(503);
      expect(full.body.error.code).toBe('QUEUE_FULL');
      expect(full.headers['retry-after']).toBe('5');
    });

    it('streams queued, picked, attempt, retry, attempt, done in order and closes', async () => {
      const { rideId } = (await enqueue(alice).expect(202)).body as { rideId: string };
      const client = await connect(`/api/v1/coaster/rides/${rideId}/events`, alice);
      expect(client.status).toBe(200);
      expect(client.headers['content-type']).toContain('text/event-stream');
      expect(client.headers['cache-control']).toContain('no-cache');
      await client.waitFor((frames) => frames.some((f) => f.event === 'queued'));
      void consumeOne('worker-test-1');
      await client.ended;
      expect(client.frames.map((f) => f.event)).toEqual([
        'queued',
        'picked',
        'attempt',
        'retry',
        'attempt',
        'done',
      ]);
      expect(client.frames.map((f) => f.id)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(client.frames[2]?.data).toMatchObject({
        n: 1,
        ok: false,
        reason: 'safety bar check failed',
      });
      expect(client.frames[3]?.data).toMatchObject({ delayMs: 50 });
      expect(client.comments.join('')).not.toContain('evil');
    }, 20_000);

    it('a late subscriber gets the current state first, and a finished ride closes immediately', async () => {
      const { rideId } = (await enqueue(alice).expect(202)).body as { rideId: string };
      await consumeOne('worker-test-2');
      const late = await connect(`/api/v1/coaster/rides/${rideId}/events`, alice);
      await late.ended;
      expect(late.frames.map((f) => f.event)).toEqual(['done']);
      expect(await admin.ttl(rideKey(rideId))).toBeGreaterThan(800);
    }, 20_000);

    it("hides another visitor's ride (404) and caps open streams", async () => {
      const { rideId } = (await enqueue(alice).expect(202)).body as { rideId: string };
      await request(app)
        .get(`/api/v1/coaster/rides/${rideId}/events`)
        .set('Cookie', as(bob))
        .expect(404);
      await request(app)
        .get(`/api/v1/coaster/rides/${randomUUID()}/events`)
        .set('Cookie', as(alice))
        .expect(404);
      const first = await connect(`/api/v1/coaster/rides/${rideId}/events`, alice);
      expect(first.status).toBe(200);
      const second = await connect(`/api/v1/coaster/rides/${rideId}/events`, alice);
      expect(second.status).toBe(429); // one stream per visitor per ride
    });
  });

  describe('XAUTOCLAIM recovery', () => {
    it('a message held by a dead consumer is claimed by another after the idle time', async () => {
      await enqueue(alice).expect(202);
      await admin
        .xGroupCreate(RIDE_STREAM, RIDE_GROUP, '0', { MKSTREAM: true })
        .catch(() => undefined);
      const dead = await admin.xReadGroup(
        RIDE_GROUP,
        'dead-worker',
        { key: RIDE_STREAM, id: '>' },
        { COUNT: 1 }
      );
      const id = dead?.[0]?.messages[0]?.id as string;
      expect(id).toBeDefined();
      // not idle long enough yet: nothing to claim
      const early = await admin.xAutoClaim(RIDE_STREAM, RIDE_GROUP, 'live-worker', 400, '0-0');
      expect(early.messages.filter(Boolean)).toHaveLength(0);
      await sleep(450);
      const claimed = await admin.xAutoClaim(RIDE_STREAM, RIDE_GROUP, 'live-worker', 400, '0-0');
      expect(claimed.messages.filter(Boolean).map((m) => m?.id)).toEqual([id]);
      const pending = await admin.xPendingRange(RIDE_STREAM, RIDE_GROUP, '-', '+', 10);
      expect(pending[0]?.consumer).toBe('live-worker');
    });
  });

  describe('ferris wheel', () => {
    it('counts open park streams across connections, sends only kind and time, and replaces a visitor stream', async () => {
      const first = await connect('/api/v1/park/events', alice);
      expect(first.status).toBe(200);
      await first.waitFor((frames) => frames.some((f) => f.event === 'visitors'));
      expect(first.frames[0]?.data).toEqual({ online: 1 });
      const second = await connect('/api/v1/park/events', bob);
      await second.waitFor((frames) => frames.some((f) => f.event === 'visitors'));
      expect(second.frames[0]?.data).toEqual({ online: 2 });
      expect(await countOnline(managed.streams)).toBe(2);

      publishParkEvent(managed.streams, 'locker-saved');
      await admin.publish(
        PARK_EVENTS_CHANNEL,
        JSON.stringify({ kind: 'locker-saved', at: new Date().toISOString(), nickname: 'LEAK' })
      );
      await first.waitFor((frames) => frames.some((f) => f.event === 'event'));
      const event = first.frames.find((f) => f.event === 'event');
      expect(Object.keys(event?.data as object).sort()).toEqual(['at', 'kind']);
      expect(JSON.stringify(first.frames)).not.toContain('LEAK');

      // same visitor again: the old stream is closed, the count stays 2
      const replacement = await connect('/api/v1/park/events', alice);
      await first.ended;
      await replacement.waitFor((frames) => frames.some((f) => f.event === 'visitors'));
      await sleep(100);
      expect(await countOnline(managed.streams)).toBe(2);

      replacement.close();
      await sleep(300);
      expect(await countOnline(managed.streams)).toBe(1);
      expect(await admin.zCard(ONLINE_KEY)).toBe(1);
    }, 20_000);

    it('prunes connections whose heartbeat stopped', async () => {
      await admin.zAdd(ONLINE_KEY, { score: Date.now() - 60_000, value: 'crashed-replica' });
      expect(await countOnline(managed.streams)).toBe(0);
    });
  });

  describe('log flume', () => {
    const readSlowly = (path: string, visitor: string, pauseMs: number) =>
      new Promise<{ lines: string[]; status: number; headers: http.IncomingHttpHeaders }>(
        (resolve, reject) => {
          const req = http.get(
            { host: '127.0.0.1', port, path, headers: { Cookie: as(visitor) } },
            (res) => {
              let text = '';
              res.setEncoding('utf8');
              res.pause(); // a slow client: do not read for a while, so socket buffers fill and the server must wait
              setTimeout(() => res.resume(), pauseMs);
              res.on('data', (chunk: string) => (text += chunk));
              res.on('end', () =>
                resolve({
                  lines: text.split('\n').filter(Boolean),
                  status: res.statusCode ?? 0,
                  headers: res.headers,
                })
              );
              res.on('error', reject);
            }
          );
          req.on('error', reject);
        }
      );

    it('reports pausedCount > 0 for a slow reader, with the right headers and a final summary', async () => {
      const { lines, status, headers } = await readSlowly(
        '/api/v1/flume?rows=50000&slow=1',
        alice,
        1_000
      );
      expect(status).toBe(200);
      expect(headers['content-type']).toContain('application/x-ndjson');
      expect(headers['cache-control']).toBe('no-store');
      expect(headers['x-content-type-options']).toBe('nosniff');
      const parsed = lines.map((line) => flumeLineSchema.parse(JSON.parse(line)));
      expect(parsed.filter((l) => l.type === 'row')).toHaveLength(50_000);
      const summary = parsed.at(-1);
      expect(summary).toMatchObject({ type: 'summary', rowsSent: 50_000, slow: true });
      expect((summary as { pausedCount: number }).pausedCount).toBeGreaterThan(0);
      expect((summary as { pausedMs: number }).pausedMs).toBeGreaterThan(100);
      const stats = parsed.filter((l) => l.type === 'stats');
      expect(stats).toHaveLength(50);
    }, 60_000);

    it('allows one flume per visitor at a time and validates the query', async () => {
      const running = readSlowly('/api/v1/flume?rows=50000', alice, 1_000);
      await sleep(150);
      await request(app).get('/api/v1/flume?rows=1000').set('Cookie', as(alice)).expect(429);
      await request(app).get('/api/v1/flume?rows=10').set('Cookie', as(bob)).expect(400);
      await request(app).get('/api/v1/flume?rows=999999').set('Cookie', as(bob)).expect(400);
      await running;
      await request(app).get('/api/v1/flume?rows=1000').set('Cookie', as(alice)).expect(200);
    }, 60_000);
  });
});
