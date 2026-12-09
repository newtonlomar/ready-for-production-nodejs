import { describe, expect, it, jest } from '@jest/globals';
import {
  apiErrorSchema,
  lockerRequestSchema,
  lockerResponseSchema,
  peekResponseSchema,
  readinessResponseSchema,
} from '@rfp-park/shared';
import type pg from 'pg';
import request from 'supertest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { FakeRedis } from './testing/fake-redis.js';
import { SELECT_LOCKER_SQL, UPSERT_LOCKER_SQL } from './db/lockers.js';
import { VISITOR_COOKIE, signVisitorId } from './visitor.js';

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const me = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const cookie = `${VISITOR_COOKIE}=${signVisitorId(me, config.cookieSecret)}`;

type Call = { sql: string; params: unknown[] | undefined };

/** A pool whose client records every statement and answers `rows` to the locker statements. */
function fakePool(rows: unknown[] = []) {
  const calls: Call[] = [];
  const client = {
    query: jest.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      const isLocker = sql.startsWith('SELECT nickname') || sql.startsWith('INSERT INTO lockers');
      return { rows: isLocker ? rows : [], rowCount: isLocker ? rows.length : 0 };
    }),
    release: jest.fn(),
  };
  const pool = {
    connect: jest.fn(async () => client),
    query: jest.fn(async () => ({ rows: [{ '?column?': 1 }] })),
  } as unknown as pg.Pool;
  return { pool, calls, client };
}

const row = {
  nickname: 'Zoe',
  car_color: '#ff0000',
  created_at: new Date('2026-01-01T00:00:00Z'),
  updated_at: new Date('2026-01-02T00:00:00Z'),
};

describe('locker validation (no database)', () => {
  it('accepts quotes and SQL text but normalizes color case', () => {
    const parsed = lockerRequestSchema.parse({
      nickname: " Bob'); DROP TABLE t;-- ",
      carColor: '#FF00aa',
    });
    expect(parsed.carColor).toBe('#ff00aa');
    expect(parsed.nickname).toBe("Bob'); DROP TABLE t;--");
  });
  it.each([
    [{ nickname: 'a', carColor: '#ffffff' }],
    [{ nickname: 'x'.repeat(25), carColor: '#ffffff' }],
    [{ nickname: 'ok\u0000', carColor: '#ffffff' }],
    [{ nickname: 'okay', carColor: 'red' }],
    [{ nickname: 'okay', carColor: '#fff' }],
    [{ nickname: 'okay' }],
  ])('rejects %j', (body) => {
    expect(lockerRequestSchema.safeParse(body).success).toBe(false);
  });

  it('returns 400 with details for a bad body and for a bad peek id', async () => {
    const { pool } = fakePool();
    const app = createApp(config, { pool, redis: new FakeRedis() });
    const bad = await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .send({ nickname: 'a', carColor: 'x' })
      .expect(400);
    expect(apiErrorSchema.parse(bad.body).error.details?.length).toBe(2);
    await request(app).get('/api/v1/lockers/peek/not-a-uuid').expect(400);
    await request(app).get(`/api/v1/lockers/peek/${me}`).set('Cookie', cookie).expect(400);
  });
});

describe('locker write limiter', () => {
  const put = (app: ReturnType<typeof createApp>, visitor = cookie) =>
    request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', visitor)
      .send({ nickname: 'Zoe', carColor: '#ff0000' });

  it('answers 429 with Retry-After after 10 writes per IP, even when the visitor cookie rotates', async () => {
    const { pool } = fakePool([row]);
    const app = createApp(config, { pool, redis: new FakeRedis() });
    for (let write = 0; write < 10; write += 1) await put(app).expect(200);
    const rotated = `${VISITOR_COOKIE}=${signVisitorId(other, config.cookieSecret)}`;
    const blocked = await put(app, rotated).expect(429);
    expect(apiErrorSchema.parse(blocked.body).error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBe('60');
  });

  it('fails closed (503) when Redis is missing', async () => {
    const { pool } = fakePool([row]);
    const response = await put(createApp(config, { pool })).expect(503);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('RATE_LIMIT_UNAVAILABLE');
  });
});

describe('locker routes with a recording pool', () => {
  it('upserts inside a transaction with the visitor RLS context and shows the real SQL', async () => {
    const { pool, calls } = fakePool([row]);
    const response = await request(createApp(config, { pool, redis: new FakeRedis() }))
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie)
      .send({ nickname: 'Zoe', carColor: '#FF0000' })
      .expect(200);
    expect(calls.map((call) => call.sql.split('\n')[0])).toEqual([
      'BEGIN',
      "SELECT set_config('app.visitor_id', $1, true)",
      UPSERT_LOCKER_SQL.split('\n')[0],
      'COMMIT',
    ]);
    expect(calls[1]?.params).toEqual([me]);
    expect(calls[2]?.params).toEqual([me, 'Zoe', '#ff0000']);
    const body = lockerResponseSchema.parse(response.body);
    expect(body.demo.sql).toBe(UPSERT_LOCKER_SQL);
    expect(body.demo.params).toEqual(['11111111…', 'Zoe', '#ff0000']);
    expect(JSON.stringify(body)).not.toContain(me);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers 404 when the locker does not exist', async () => {
    const { pool } = fakePool([]);
    const response = await request(createApp(config, { pool }))
      .get('/api/v1/lockers/me')
      .set('Cookie', cookie)
      .expect(404);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('LOCKER_NOT_FOUND');
  });

  it('peek runs the same SELECT for the other id under MY context and reveals nothing', async () => {
    const { pool, calls } = fakePool([]);
    const response = await request(createApp(config, { pool }))
      .get(`/api/v1/lockers/peek/${other}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(calls[1]?.params).toEqual([me]);
    expect(calls[2]).toEqual({ sql: SELECT_LOCKER_SQL, params: [other] });
    const body = peekResponseSchema.parse(response.body);
    expect(body).toMatchObject({ found: false, rowsReturned: 0, code: 'RLS_FILTERED' });
    expect(body.demo.params).toEqual(['22222222…']);
    expect(JSON.stringify(body)).not.toContain(other);
  });

  it('fails closed if a foreign row were ever returned', async () => {
    const { pool } = fakePool([row]);
    const response = await request(createApp(config, { pool }))
      .get(`/api/v1/lockers/peek/${other}`)
      .set('Cookie', cookie)
      .expect(500);
    expect(JSON.stringify(response.body)).not.toContain('Zoe');
  });

  it('rolls back and returns a generic 500 when the database fails', async () => {
    const { pool, calls, client } = fakePool();
    client.query.mockImplementationOnce(async () => ({ rows: [], rowCount: 0 })); // BEGIN
    client.query.mockImplementationOnce(async () => {
      throw new Error('boom: connection string postgres://u:secret@h/db');
    });
    const response = await request(createApp(config, { pool }))
      .get('/api/v1/lockers/me')
      .set('Cookie', cookie)
      .expect(500);
    expect(JSON.stringify(response.body)).not.toContain('secret');
    expect(calls.at(-1)?.sql).toBe('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });
});

describe('without a database', () => {
  const app = createApp(config);
  it('lockers answer 503 and /ready reports unavailable', async () => {
    await request(app).get('/api/v1/lockers/me').expect(503);
    const ready = await request(app).get('/ready').expect(503);
    expect(readinessResponseSchema.parse(ready.body).checks.database).toBe('down');
  });
  it('/ready is 200 when SELECT 1 works and 503 when it throws', async () => {
    const { pool } = fakePool();
    const redis = new FakeRedis();
    const ok = await request(createApp(config, { pool, redis })).get('/ready').expect(200);
    expect(readinessResponseSchema.parse(ok.body)).toEqual({
      status: 'ready',
      checks: { database: 'up', redis: 'up' },
    });
    (pool.query as jest.Mock<() => Promise<never>>).mockRejectedValueOnce(new Error('down'));
    const dbDown = await request(createApp(config, { pool, redis })).get('/ready').expect(503);
    expect(dbDown.body.checks).toEqual({ database: 'down', redis: 'up' });
  });
  it('/ready is 503 naming only redis when Redis fails, without internals', async () => {
    const { pool } = fakePool();
    const redis = new FakeRedis();
    redis.down = true;
    const response = await request(createApp(config, { pool, redis })).get('/ready').expect(503);
    expect(response.body).toEqual({
      status: 'unavailable',
      checks: { database: 'up', redis: 'down' },
    });
  });
});

describe('graceful shutdown', () => {
  it('/ready answers 503 once the process is shutting down, even with healthy dependencies', async () => {
    const { pool } = fakePool();
    let shuttingDown = false;
    const app = createApp(config, {
      pool,
      redis: new FakeRedis(),
      isShuttingDown: () => shuttingDown,
    });
    await request(app).get('/ready').expect(200);
    shuttingDown = true;
    const response = await request(app).get('/ready').expect(503);
    expect(readinessResponseSchema.parse(response.body).status).toBe('unavailable');
  });
});
