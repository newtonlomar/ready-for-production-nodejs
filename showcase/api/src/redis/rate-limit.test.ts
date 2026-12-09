import { describe, expect, it } from '@jest/globals';
import { apiErrorSchema, turnstilePassResponseSchema } from '@rfp-park/shared';
import request from 'supertest';
import { GLOBAL_LIMIT, createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { FakeRedis } from '../testing/fake-redis.js';
import { VISITOR_COOKIE, signVisitorId } from '../visitor.js';
import { consume } from './rate-limit.js';

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const as = (id: string) => `${VISITOR_COOKIE}=${signVisitorId(id, config.cookieSecret)}`;
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bob = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('consume (fixed window)', () => {
  it('counts, blocks over the limit, and starts a new window after the TTL', async () => {
    const redis = new FakeRedis();
    const results = [];
    for (let index = 0; index < 4; index += 1) results.push(await consume(redis, 'k', 3, 10));
    expect(results.map((r) => [r.allowed, r.remaining])).toEqual([
      [true, 2],
      [true, 1],
      [true, 0],
      [false, 0],
    ]);
    expect(results[3]?.resetSeconds).toBe(10);
    redis.advance(4_000);
    expect((await consume(redis, 'k', 3, 10)).resetSeconds).toBe(6); // later hits do not extend the window
    redis.advance(6_001);
    expect(await consume(redis, 'k', 3, 10)).toMatchObject({ allowed: true, remaining: 2 });
  });
});

describe('turnstile', () => {
  it('lets 5 through, then answers 429 with Retry-After and RateLimit-* headers', async () => {
    const redis = new FakeRedis();
    const app = createApp(config, { redis });
    for (let pass = 1; pass <= 5; pass += 1) {
      const ok = await request(app)
        .post('/api/v1/turnstile/pass')
        .set('Origin', 'http://localhost:5173')
        .set('Cookie', as(alice))
        .expect(200);
      expect(turnstilePassResponseSchema.parse(ok.body)).toMatchObject({ remaining: 5 - pass });
      expect(ok.headers['ratelimit-limit']).toBe('5');
      expect(ok.headers['ratelimit-remaining']).toBe(String(5 - pass));
    }
    const blocked = await request(app)
      .post('/api/v1/turnstile/pass')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .expect(429);
    expect(apiErrorSchema.parse(blocked.body).error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBe('10');
    expect(blocked.headers['ratelimit-remaining']).toBe('0');
    expect(blocked.headers['ratelimit-reset']).toBe('10');

    // another visitor has their own counter; the window resets with time
    await request(app)
      .post('/api/v1/turnstile/pass')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(bob))
      .expect(200);
    redis.advance(10_001);
    await request(app)
      .post('/api/v1/turnstile/pass')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .expect(200);
  });

  it('fails CLOSED when Redis is down or missing', async () => {
    const redis = new FakeRedis();
    redis.down = true;
    for (const app of [createApp(config, { redis }), createApp(config)]) {
      const response = await request(app)
        .post('/api/v1/turnstile/pass')
        .set('Origin', 'http://localhost:5173')
        .expect(503);
      expect(apiErrorSchema.parse(response.body).error.code).toBe('RATE_LIMIT_UNAVAILABLE');
      expect(JSON.stringify(response.body)).not.toMatch(/ECONN|redis:|client is/i);
    }
  });
});

describe('global per-IP limiter', () => {
  it('blocks the 301st request from one IP within a minute', async () => {
    const redis = new FakeRedis();
    const app = createApp(config, { redis });
    for (let index = 0; index < GLOBAL_LIMIT; index += 1) {
      await request(app).get('/api/v1/gate').expect(200);
    }
    const blocked = await request(app).get('/api/v1/gate').expect(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    await request(app).get('/health').expect(200); // only /api is limited
  }, 30_000);

  it('fails OPEN when Redis is down', async () => {
    const redis = new FakeRedis();
    redis.down = true;
    await request(createApp(config, { redis })).get('/api/v1/gate').expect(200);
  });
});
