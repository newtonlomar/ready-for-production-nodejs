import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { popcornResponseSchema, turnstilePassResponseSchema } from '@rfp-park/shared';
import pino from 'pino';
import { createClient } from 'redis';
import request from 'supertest';
import { GLOBAL_LIMIT, createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createPool } from '../db/pool.js';
import { POPCORN_KEY, POPCORN_TTL_SECONDS } from '../popcorn.js';
import { type TestDatabase, INTEGRATION_ENV, createTestDatabase } from '../testing/database.js';
import { VISITOR_COOKIE, signVisitorId } from '../visitor.js';
import { type ManagedRedis, createRedis } from './client.js';

const databaseUrl = process.env[INTEGRATION_ENV];
const redisUrl = process.env.PARK_TEST_REDIS_URL;
const enabled = Boolean(databaseUrl && redisUrl);
const suite = enabled ? describe : describe.skip;
if (!enabled) {
  console.warn(`Skipping Redis integration tests: set ${INTEGRATION_ENV} and PARK_TEST_REDIS_URL.`);
}

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const as = (id: string) => `${VISITOR_COOKIE}=${signVisitorId(id, config.cookieSecret)}`;
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const silent = pino({ level: 'silent' });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite('Redis stations (PostgreSQL + Redis)', () => {
  let database: TestDatabase;
  let pool: ReturnType<typeof createPool>;
  let managed: ManagedRedis;
  let admin: ReturnType<typeof createClient>;
  let app: ReturnType<typeof createApp>;
  const latencies: Record<string, number> = {};

  beforeAll(async () => {
    database = await createTestDatabase(databaseUrl as string);
    pool = createPool(database.appUrl);
    managed = createRedis(redisUrl as string, silent);
    app = createApp(config, { pool, redis: managed.redis });
    admin = createClient({ url: redisUrl as string });
    await admin.connect();
    for (
      let attempt = 0;
      attempt < 50 && !(await managed.redis.ping().catch(() => false));
      attempt++
    )
      await sleep(100);
  });
  beforeEach(async () => {
    await admin.flushDb();
  });
  afterAll(async () => {
    console.log(`Measured latencies (ms): ${JSON.stringify(latencies)}`);
    await admin?.quit();
    await managed?.close();
    await pool?.end();
    await database?.drop();
  });

  const heavyQueries = () =>
    jest.spyOn(pool, 'query').mockName('pool.query') as unknown as {
      mock: { calls: Array<[unknown]> };
      mockRestore(): void;
    };
  const countHeavy = (spy: ReturnType<typeof heavyQueries>) =>
    spy.mock.calls.filter(([sql]) => String(sql).includes('pg_sleep')).length;

  it('is ready with both dependencies up', async () => {
    const response = await request(app).get('/ready').expect(200);
    expect(response.body.checks).toEqual({ database: 'up', redis: 'up' });
  });

  it('MISS (about 1.8 s) then HIT (milliseconds) with the TTL decreasing', async () => {
    const t0 = performance.now();
    const miss = await request(app).get('/api/v1/popcorn/leaderboard').expect(200);
    latencies.missMs = Math.round(performance.now() - t0);
    expect(miss.headers['x-cache']).toBe('MISS');
    const missDemo = popcornResponseSchema.parse(miss.body).demo;
    expect(missDemo.sourceMs).toBeGreaterThanOrEqual(1_700);
    expect(missDemo.ttlRemainingSeconds).toBe(POPCORN_TTL_SECONDS);
    expect(await admin.exists(POPCORN_KEY)).toBe(1);

    await sleep(1_200);
    const t1 = performance.now();
    const hit1 = await request(app).get('/api/v1/popcorn/leaderboard').expect(200);
    latencies.hitMs = Math.round(performance.now() - t1);
    await sleep(1_200);
    const hit2 = await request(app).get('/api/v1/popcorn/leaderboard').expect(200);
    expect(hit1.headers['x-cache']).toBe('HIT');
    const ttl1 = popcornResponseSchema.parse(hit1.body).demo.ttlRemainingSeconds as number;
    const ttl2 = popcornResponseSchema.parse(hit2.body).demo.ttlRemainingSeconds as number;
    expect(ttl1).toBeLessThan(POPCORN_TTL_SECONDS);
    expect(ttl2).toBeLessThan(ttl1);
    expect(popcornResponseSchema.parse(hit1.body).data).toEqual(
      popcornResponseSchema.parse(miss.body).data
    );
    expect(latencies.hitMs).toBeLessThan(200);
    expect(latencies.hitMs).toBeLessThan(latencies.missMs as number);
    // the mascot's locker is counted: aggregates see all rows although RLS hides them from the app role
    expect(popcornResponseSchema.parse(miss.body).data).toContainEqual({
      carColor: '#ffb3a7',
      lockers: 1,
    });
  }, 15_000);

  it('updating a locker discards the batch: the next request is a MISS with the new count', async () => {
    await request(app).get('/api/v1/popcorn/leaderboard').expect(200);
    const saved = await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .send({ nickname: 'Alice', carColor: '#ffb3a7' })
      .expect(200);
    expect(saved.body.popcornBatchDiscarded).toBe(true);
    expect(await admin.exists(POPCORN_KEY)).toBe(0);
    const next = await request(app).get('/api/v1/popcorn/leaderboard').expect(200);
    expect(next.headers['x-cache']).toBe('MISS');
    expect(popcornResponseSchema.parse(next.body).data).toContainEqual({
      carColor: '#ffb3a7',
      lockers: 2,
    });
  }, 15_000);

  it('single-flight: two concurrent requests cause ONE heavy database query', async () => {
    const spy = heavyQueries();
    try {
      const [a, b] = await Promise.all([
        request(app).get('/api/v1/popcorn/leaderboard'),
        request(app).get('/api/v1/popcorn/leaderboard'),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect([a.headers['x-cache'], b.headers['x-cache']].sort()).toEqual(['HIT', 'MISS']);
      expect(countHeavy(spy)).toBe(1);
    } finally {
      spy.mockRestore();
    }
  }, 15_000);

  it('BYPASS: serves from PostgreSQL when Redis is unreachable', async () => {
    const unreachable = createRedis('redis://:nopass@127.0.0.1:1', silent);
    try {
      const down = createApp(config, { pool, redis: unreachable.redis });
      const response = await request(down).get('/api/v1/popcorn/leaderboard').expect(200);
      expect(response.headers['x-cache']).toBe('BYPASS');
      expect(popcornResponseSchema.parse(response.body).data.length).toBeGreaterThan(0);
      await request(down).get('/ready').expect(503);
      await request(down)
        .post('/api/v1/turnstile/pass')
        .set('Origin', 'http://localhost:5173')
        .expect(503); // fails closed
      await request(down).get('/api/v1/gate').expect(200); // global limiter fails open
    } finally {
      await unreachable.close();
    }
  }, 15_000);

  it('turnstile: the 6th pass in 10 s is a 429 with the rate limit headers', async () => {
    for (let pass = 1; pass <= 5; pass += 1) {
      const ok = await request(app)
        .post('/api/v1/turnstile/pass')
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', as(alice))
        .expect(200);
      expect(turnstilePassResponseSchema.parse(ok.body).remaining).toBe(5 - pass);
    }
    const blocked = await request(app)
      .post('/api/v1/turnstile/pass')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .expect(429);
    expect(blocked.headers['retry-after']).toMatch(/^([1-9]|10)$/);
    expect(blocked.headers['ratelimit-limit']).toBe('5');
    expect(blocked.headers['ratelimit-remaining']).toBe('0');
    expect(blocked.headers['ratelimit-reset']).toBe(blocked.headers['retry-after']);
    // the counter really lives in Redis with a TTL (never an immortal key)
    const keys = await admin.keys('v1:park:rl-turnstile:*');
    expect(keys).toHaveLength(1);
    expect(await admin.pTTL(keys[0] as string)).toBeGreaterThan(0);
  });

  it('global limiter: request 301 from one IP in a minute is a 429', async () => {
    for (let index = 0; index < GLOBAL_LIMIT; index += 1) {
      await request(app).get('/api/v1/gate').expect(200);
    }
    const blocked = await request(app).get('/api/v1/gate').expect(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  }, 30_000);
});
