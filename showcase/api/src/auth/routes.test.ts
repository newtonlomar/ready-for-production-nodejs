import { describe, expect, it } from '@jest/globals';
import {
  apiErrorSchema,
  loungeResponseSchema,
  meResponseSchema,
  wristbandResponseSchema,
} from '@rfp-park/shared';
import type pg from 'pg';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { FakeRedis } from '../testing/fake-redis.js';
import { LOGIN_PER_ACCOUNT_LIMIT, LOGIN_PER_USER_LIMIT } from './routes.js';
import { SESSION_COOKIE, sessionKey } from './session.js';

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const origin = 'http://localhost:5173';
const goodPassword = 'purple elephants dance quietly';

/** In-memory stand-in for the accounts table and its three functions. */
function fakeAccountsPool() {
  const rows: Array<{ id: string; visitor: string; username: string; hash: string; role: string }> =
    [];
  const client = {
    query: async (sql: string, params?: string[]) => {
      if (sql.startsWith('INSERT INTO accounts')) {
        const [visitor, username, hash] = params as [string, string, string];
        if (rows.some((row) => row.username === username || row.visitor === visitor)) {
          throw Object.assign(new Error('duplicate'), { code: '23505' });
        }
        const row = {
          id: `00000000-0000-4000-8000-${String(rows.length + 1).padStart(12, '0')}`,
          visitor,
          username,
          hash,
          role: 'guest',
        };
        rows.push(row);
        return { rows: [{ id: row.id, role: row.role }] };
      }
      return { rows: [] };
    },
    release: () => undefined,
  };
  const pool = {
    connect: async () => client,
    query: async (sql: string, params?: string[]) => {
      if (sql.includes('park_login_lookup')) {
        const row = rows.find((candidate) => candidate.username === params?.[0]);
        return {
          rows: row
            ? [
                {
                  account_id: row.id,
                  username: row.username,
                  password_hash: row.hash,
                  role: row.role,
                },
              ]
            : [],
        };
      }
      if (sql.includes('park_upgrade_account')) {
        const row = rows.find((candidate) => candidate.id === params?.[0]);
        if (row) row.role = 'vip';
        return { rows: [{ park_upgrade_account: row ? 'vip' : null }] };
      }
      return { rows: [{ '?column?': 1 }] };
    },
  } as unknown as pg.Pool;
  return { pool, rows };
}

function setup() {
  const redis = new FakeRedis();
  const { pool, rows } = fakeAccountsPool();
  const app = createApp(config, { pool, redis });
  const post = (path: string) => request(app).post(path).set('Origin', origin);
  return { redis, rows, app, post };
}

const sidFrom = (response: request.Response): string => {
  const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  const match = cookies.map((c) => new RegExp(`${SESSION_COOKIE}=([^;]*)`).exec(c)).find(Boolean);
  return match?.[1] ?? '';
};
const sid = (value: string) => `${SESSION_COOKIE}=${value}`;

describe('wristband station', () => {
  it('registers a guest, sets a locked-down cookie, teaches the hash format, then /me works', async () => {
    const { post, app, rows } = setup();
    const response = await post('/api/v1/wristband/register')
      .send({ username: 'Zoe_1', password: goodPassword })
      .expect(201);
    const body = wristbandResponseSchema.parse(response.body);
    expect(body).toMatchObject({ username: 'zoe_1', role: 'guest' });
    expect(body.demo.hashFormat).toBe('scrypt$N=131072,r=8,p=1$<salt>$<key>');
    expect(body.demo.cookieFlags).toEqual(['HttpOnly', 'SameSite=Lax', 'Path=/api']);
    expect(body.demo.sessionTtlSeconds).toBe(1800);
    expect(JSON.stringify(response.body)).not.toContain(rows[0]?.hash as string);
    expect(JSON.stringify(response.body)).not.toContain(goodPassword);
    const setCookie = ([] as string[]).concat(response.headers['set-cookie'] ?? []).join('|');
    expect(setCookie).toMatch(
      /rfp_sid=[A-Za-z0-9_-]{43}; Max-Age=1800; HttpOnly; SameSite=Lax; Path=\/api/
    );
    expect(setCookie).not.toMatch(/Secure/);

    const me = await request(app)
      .get('/api/v1/wristband/me')
      .set('Cookie', sid(sidFrom(response)))
      .expect(200);
    expect(meResponseSchema.parse(me.body)).toEqual({ username: 'zoe_1', role: 'guest' });
    expect(me.headers['cache-control']).toBe('no-store');
    await request(app).get('/api/v1/wristband/me').expect(401);
  });

  it('adds Secure to the cookie behind an https proxy', async () => {
    const { post } = setup();
    const response = await post('/api/v1/wristband/register')
      .set('X-Forwarded-Proto', 'https')
      .send({ username: 'zoe_2', password: goodPassword })
      .expect(201);
    expect(wristbandResponseSchema.parse(response.body).demo.cookieFlags).toContain('Secure');
    expect(String(response.headers['set-cookie'])).toContain('; Secure;');
  });

  it('refuses weak passwords with 400 and the reasons', async () => {
    const { post } = setup();
    for (const [password, reason] of [
      ['short', /at least 12/],
      ['Password12345', /too common/],
      ['my zoe_3 password!', /username/],
    ] as const) {
      const response = await post('/api/v1/wristband/register')
        .send({ username: 'zoe_3', password })
        .expect(400);
      expect(JSON.stringify(response.body)).toMatch(reason);
    }
    await post('/api/v1/wristband/register')
      .send({ username: 'a', password: goodPassword })
      .expect(400);
  });

  it('409 on a taken username', async () => {
    const { post } = setup();
    await post('/api/v1/wristband/register')
      .send({ username: 'zoe_4', password: goodPassword })
      .expect(201);
    const again = await post('/api/v1/wristband/register')
      .set('Cookie', 'x=1')
      .send({ username: 'zoe_4', password: goodPassword })
      .expect(409);
    expect(apiErrorSchema.parse(again.body).error.code).toBe('USERNAME_TAKEN');
  });

  it('login: unknown user and wrong password are the same 401 (status, body, similar cost)', async () => {
    const { post } = setup();
    await post('/api/v1/wristband/register')
      .send({ username: 'zoe_5', password: goodPassword })
      .expect(201);
    const timings: number[] = [];
    const bodies: unknown[] = [];
    for (const credentials of [
      { username: 'zoe_5', password: 'wrong password here' },
      { username: 'ghost', password: 'wrong password here' },
    ]) {
      const start = performance.now();
      const response = await post('/api/v1/wristband/login').send(credentials).expect(401);
      timings.push(performance.now() - start);
      bodies.push(response.body);
      expect(String(response.headers['set-cookie'] ?? '')).not.toContain(SESSION_COOKIE);
    }
    expect(bodies[0]).toEqual(bodies[1]);
    expect(apiErrorSchema.parse(bodies[0]).error.code).toBe('INVALID_CREDENTIALS');
    // both paths ran one scrypt (~100+ ms): neither is near-instant
    expect(Math.min(...timings)).toBeGreaterThan(40);
  });

  it('login rotates the session id: a planted or old id is dead afterwards', async () => {
    const { post, app, redis } = setup();
    const reg = await post('/api/v1/wristband/register')
      .send({ username: 'zoe_6', password: goodPassword })
      .expect(201);
    const first = sidFrom(reg);
    const login = await post('/api/v1/wristband/login')
      .set('Cookie', sid(first))
      .send({ username: 'zoe_6', password: goodPassword })
      .expect(200);
    const second = sidFrom(login);
    expect(second).not.toBe(first);
    expect(redis.keys().filter((key) => key.includes(':sess:'))).toEqual([sessionKey(second)]);
    await request(app).get('/api/v1/wristband/me').set('Cookie', sid(first)).expect(401);
    await request(app).get('/api/v1/wristband/me').set('Cookie', sid(second)).expect(200);
  });

  it('logout deletes the session server side', async () => {
    const { post, app } = setup();
    const reg = await post('/api/v1/wristband/register')
      .send({ username: 'zoe_7', password: goodPassword })
      .expect(201);
    const id = sidFrom(reg);
    const out = await post('/api/v1/wristband/logout').set('Cookie', sid(id)).expect(204);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    await request(app).get('/api/v1/wristband/me').set('Cookie', sid(id)).expect(401);
  });

  it('VIP lounge: 401 anonymous, 403 guest, then 200 after a re-authenticated upgrade that rotates the id', async () => {
    const { post, app } = setup();
    await request(app).get('/api/v1/vip/lounge').expect(401);
    const reg = await post('/api/v1/wristband/register')
      .send({ username: 'zoe_8', password: goodPassword })
      .expect(201);
    const guest = sidFrom(reg);
    const denied = await request(app)
      .get('/api/v1/vip/lounge')
      .set('Cookie', sid(guest))
      .expect(403);
    expect(apiErrorSchema.parse(denied.body).error.code).toBe('FORBIDDEN');

    await post('/api/v1/wristband/upgrade')
      .set('Cookie', sid(guest))
      .send({ password: 'not the password!!' })
      .expect(401);
    await request(app).get('/api/v1/wristband/me').set('Cookie', sid(guest)).expect(200); // still logged in
    const up = await post('/api/v1/wristband/upgrade')
      .set('Cookie', sid(guest))
      .send({ password: goodPassword })
      .expect(200);
    expect(wristbandResponseSchema.parse(up.body).role).toBe('vip');
    const vip = sidFrom(up);
    expect(vip).not.toBe(guest);
    await request(app).get('/api/v1/vip/lounge').set('Cookie', sid(guest)).expect(401);
    const lounge = await request(app).get('/api/v1/vip/lounge').set('Cookie', sid(vip)).expect(200);
    expect(loungeResponseSchema.parse(lounge.body).message).toMatch(/VIP/);
  });

  it('rejects cross-site requests (CSRF) on register, login, logout and upgrade', async () => {
    const { app } = setup();
    for (const path of ['register', 'login', 'logout', 'upgrade']) {
      const response = await request(app)
        .post(`/api/v1/wristband/${path}`)
        .set('Origin', 'https://evil.example')
        .send({ username: 'zoe_9', password: goodPassword })
        .expect(403);
      expect(apiErrorSchema.parse(response.body).error.code).toBe('CSRF_REJECTED');
    }
    await request(app)
      .post('/api/v1/wristband/register')
      .send({ username: 'zoe_9', password: goodPassword })
      .expect(403); // no Origin, no Sec-Fetch-Site
    await request(app)
      .post('/api/v1/wristband/register')
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ username: 'zoe_9', password: goodPassword })
      .expect(201);
  });

  it('login is limited to 5 attempts per IP and username (429 + Retry-After)', async () => {
    const { post } = setup();
    for (let attempt = 0; attempt < LOGIN_PER_USER_LIMIT; attempt += 1) {
      await post('/api/v1/wristband/login')
        .send({ username: 'ghost', password: 'wrong' })
        .expect(401);
    }
    const blocked = await post('/api/v1/wristband/login')
      .send({ username: 'ghost', password: 'wrong' })
      .expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // another username from the same IP still has its own budget
    await post('/api/v1/wristband/login')
      .send({ username: 'other', password: 'wrong' })
      .expect(401);
  });

  it('login is also limited per account across many IPs (distributed guessing)', async () => {
    const proxied = loadConfig({
      LOG_LEVEL: 'silent',
      NODE_ENV: 'test',
      COOKIE_SECRET: 's'.repeat(32),
      TRUST_PROXY: 'true',
    });
    const app = createApp(proxied, { pool: fakeAccountsPool().pool, redis: new FakeRedis() });
    const attempt = (ipIndex: number) =>
      request(app)
        .post('/api/v1/wristband/login')
        .set('Origin', origin)
        .set('X-Forwarded-For', `203.0.113.${ipIndex}`)
        .send({ username: 'victim', password: 'wrong' });
    for (let index = 0; index < LOGIN_PER_ACCOUNT_LIMIT; index += 1) {
      await attempt(index + 1).expect(401); // every IP is still inside its own budgets
    }
    const blocked = await attempt(200).expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  }, 30_000);

  it('fails closed (503) when Redis is down, and never reports a server error detail', async () => {
    const { post, app, redis } = setup();
    const reg = await post('/api/v1/wristband/register')
      .send({ username: 'zoe_10', password: goodPassword })
      .expect(201);
    redis.down = true;
    for (const response of [
      await post('/api/v1/wristband/login').send({ username: 'zoe_10', password: goodPassword }),
      await post('/api/v1/wristband/register').send({ username: 'zoe_11', password: goodPassword }),
      await request(app)
        .get('/api/v1/wristband/me')
        .set('Cookie', sid(sidFrom(reg))),
      await post('/api/v1/wristband/logout').set('Cookie', sid(sidFrom(reg))),
    ]) {
      expect(response.status).toBe(503);
      expect(apiErrorSchema.parse(response.body).error.code).toBe('AUTH_UNAVAILABLE');
    }
  });
});
