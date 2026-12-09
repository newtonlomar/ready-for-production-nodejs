import { describe, expect, it } from '@jest/globals';
import { apiErrorSchema, popcornResponseSchema } from '@rfp-park/shared';
import type pg from 'pg';
import request from 'supertest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { POPCORN_BUDGET_LIMIT, POPCORN_KEY, POPCORN_TTL_SECONDS } from './popcorn.js';
import { FakeRedis } from './testing/fake-redis.js';
import { VISITOR_COOKIE, signVisitorId } from './visitor.js';

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const cacheLockKey = 'v1:park:popcorn:lock';
const me = '11111111-1111-4111-8111-111111111111';
const cookie = `${VISITOR_COOKIE}=${signVisitorId(me, config.cookieSecret)}`;

/** Pool whose heavy query takes `delayMs` and is counted. Locker writes answer with a canned row. */
function countingPool(delayMs = 60) {
  const state = { heavyQueries: 0 };
  const lockerRow = {
    nickname: 'Zoe',
    car_color: '#ff0000',
    created_at: new Date('2026-01-01T00:00:00Z'),
    updated_at: new Date('2026-01-02T00:00:00Z'),
  };
  const pool = {
    query: async (sql: string) => {
      if (!sql.includes('pg_sleep')) return { rows: [{ '?column?': 1 }] };
      state.heavyQueries += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return {
        rows: [
          { car_color: '#ff0000', lockers: 3 },
          { car_color: '#00ff00', lockers: 1 },
        ],
      };
    },
    connect: async () => ({
      query: async (sql: string) => ({
        rows: sql.startsWith('INSERT INTO lockers') ? [lockerRow] : [],
      }),
      release: () => undefined,
    }),
  } as unknown as pg.Pool;
  return { pool, state };
}

const leaderboard = (app: ReturnType<typeof createApp>) =>
  request(app).get('/api/v1/popcorn/leaderboard');

describe('popcorn stand cache-aside', () => {
  it('MISS then HIT, with the TTL counting down and the key shown', async () => {
    const redis = new FakeRedis();
    const { pool, state } = countingPool();
    const app = createApp(config, { pool, redis });

    const miss = await leaderboard(app).expect(200);
    const missBody = popcornResponseSchema.parse(miss.body);
    expect(miss.headers['x-cache']).toBe('MISS');
    expect(missBody.demo).toMatchObject({
      cache: 'MISS',
      ttlRemainingSeconds: POPCORN_TTL_SECONDS,
      key: POPCORN_KEY,
    });
    expect(missBody.data[0]).toEqual({ carColor: '#ff0000', lockers: 3 });

    redis.advance(12_000);
    const hit = await leaderboard(app).expect(200);
    const hitBody = popcornResponseSchema.parse(hit.body);
    expect(hit.headers['x-cache']).toBe('HIT');
    expect(hitBody.demo.ttlRemainingSeconds).toBe(18);
    expect(hitBody.demo.sourceMs).toBe(missBody.demo.sourceMs); // what the batch originally cost
    expect(hitBody.data).toEqual(missBody.data);
    expect(state.heavyQueries).toBe(1);

    redis.advance(18_001); // TTL over: the batch went stale
    expect((await leaderboard(app).expect(200)).headers['x-cache']).toBe('MISS');
    expect(state.heavyQueries).toBe(2);
  });

  it('updating a locker throws the batch away', async () => {
    const redis = new FakeRedis();
    const { pool, state } = countingPool();
    const app = createApp(config, { pool, redis });
    await leaderboard(app).expect(200);

    const saved = await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie)
      .send({ nickname: 'Zoe', carColor: '#ff0000' })
      .expect(200);
    expect(saved.body.popcornBatchDiscarded).toBe(true);
    expect(await redis.get(POPCORN_KEY)).toBeNull();
    expect((await leaderboard(app).expect(200)).headers['x-cache']).toBe('MISS');
    expect(state.heavyQueries).toBe(2);

    const again = await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie)
      .send({ nickname: 'Zoe', carColor: '#ff0000' })
      .expect(200);
    expect(again.body.popcornBatchDiscarded).toBe(true); // the second batch existed too
    const none = await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie)
      .send({ nickname: 'Zoe', carColor: '#ff0000' })
      .expect(200);
    expect(none.body.popcornBatchDiscarded).toBe(false); // nothing cached any more
  });

  it('single-flight: concurrent MISSes run ONE heavy query and the others are served its batch', async () => {
    const redis = new FakeRedis();
    const { pool, state } = countingPool(300);
    const app = createApp(config, { pool, redis });
    const responses = await Promise.all([leaderboard(app), leaderboard(app), leaderboard(app)]);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(responses.map((r) => r.headers['x-cache']).sort()).toEqual(['HIT', 'HIT', 'MISS']);
    expect(state.heavyQueries).toBe(1);
  });

  it('waiters get 503 + Retry-After (not a second query) when the leader never finishes', async () => {
    const redis = new FakeRedis();
    await redis.set(cacheLockKey, '1', { NX: true, PX: 60_000 });
    const { pool, state } = countingPool();
    const response = await leaderboard(createApp(config, { pool, redis })).expect(503);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('POPCORN_BUSY');
    expect(response.headers['retry-after']).toBe('2');
    expect(state.heavyQueries).toBe(0);
  }, 10_000);

  it('limits each IP to 6 heavy queries per minute (HITs are free)', async () => {
    const redis = new FakeRedis();
    const { pool, state } = countingPool(1);
    const app = createApp(config, { pool, redis });
    for (let index = 0; index < POPCORN_BUDGET_LIMIT; index += 1) {
      await redis.del(POPCORN_KEY); // force a MISS every time
      expect((await leaderboard(app).expect(200)).headers['x-cache']).toBe('MISS');
    }
    await leaderboard(app).expect(200); // HIT: costs no budget
    await redis.del(POPCORN_KEY);
    const blocked = await leaderboard(app).expect(429);
    expect(apiErrorSchema.parse(blocked.body).error.code).toBe('POPCORN_BUDGET_EXCEEDED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(state.heavyQueries).toBe(POPCORN_BUDGET_LIMIT);
    expect(await redis.get(cacheLockKey)).toBeNull(); // the lock was released
  });

  it('a slow leader does not delete the lock of the leader that replaced it', async () => {
    const redis = new FakeRedis();
    const { pool } = countingPool(150);
    const pending = leaderboard(createApp(config, { pool, redis })).then((response) => response);
    await new Promise((resolve) => setTimeout(resolve, 40));
    await redis.del(cacheLockKey); // our lock "expired"...
    await redis.set(cacheLockKey, 'next-leader', { NX: true, PX: 60_000 }); // ...and another leader took over
    await pending;
    expect(await redis.get(cacheLockKey)).toBe('next-leader');
  });

  it('BYPASS: answers from PostgreSQL when Redis is down, sharing one in-flight query', async () => {
    const redis = new FakeRedis();
    redis.down = true;
    const { pool, state } = countingPool(200);
    const app = createApp(config, { pool, redis });
    const responses = await Promise.all([leaderboard(app), leaderboard(app)]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers['x-cache']).toBe('BYPASS');
      expect(popcornResponseSchema.parse(response.body).demo.ttlRemainingSeconds).toBeNull();
    }
    expect(state.heavyQueries).toBe(1);
    // and with no Redis configured at all
    expect((await leaderboard(createApp(config, { pool })).expect(200)).headers['x-cache']).toBe(
      'BYPASS'
    );
  });

  it('a locker update still succeeds when Redis is down', async () => {
    const redis = new FakeRedis();
    redis.down = true;
    const { pool } = countingPool();
    const saved = await request(createApp(config, { pool, redis }))
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie)
      .send({ nickname: 'Zoe', carColor: '#ff0000' })
      .expect(200);
    expect(saved.body.popcornBatchDiscarded).toBe(false);
  });

  it('answers 503 (database unavailable) on a MISS with no database', async () => {
    const response = await leaderboard(createApp(config, { redis: new FakeRedis() })).expect(503);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('DATABASE_UNAVAILABLE');
  });
});
