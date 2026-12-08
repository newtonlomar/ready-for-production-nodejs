import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import pg from 'pg';
import { createClient } from 'redis';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createPool, withVisitor } from '../db/pool.js';
import { type ManagedRedis, createRedis } from '../redis/client.js';
import { type TestDatabase, INTEGRATION_ENV, createTestDatabase } from '../testing/database.js';
import { VISITOR_COOKIE, signVisitorId } from '../visitor.js';
import { LOGIN_PER_USER_LIMIT } from './routes.js';
import { SESSION_COOKIE, sessionKey } from './session.js';

const databaseUrl = process.env[INTEGRATION_ENV];
const redisUrl = process.env.PARK_TEST_REDIS_URL;
const enabled = Boolean(databaseUrl && redisUrl);
const suite = enabled ? describe : describe.skip;

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const origin = 'http://localhost:5173';
const password = 'purple elephants dance quietly';
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bob = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const visitor = (id: string) => `${VISITOR_COOKIE}=${signVisitorId(id, config.cookieSecret)}`;
const sidOf = (response: request.Response): string => {
  const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  return (
    cookies.map((c) => new RegExp(`${SESSION_COOKIE}=([^;]*)`).exec(c)).find(Boolean)?.[1] ?? ''
  );
};
const withSid = (visitorId: string, sid: string) =>
  `${visitor(visitorId)}; ${SESSION_COOKIE}=${sid}`;

suite('wristband station (PostgreSQL + Redis)', () => {
  let database: TestDatabase;
  let pool: pg.Pool;
  let admin: pg.Client;
  let managed: ManagedRedis;
  let redisAdmin: ReturnType<typeof createClient>;
  let app: ReturnType<typeof createApp>;
  let counter = 0;
  const post = (path: string, visitorId = alice) =>
    request(app)
      .post(`/api/v1/wristband/${path}`)
      .set('Origin', origin)
      .set('Cookie', visitor(visitorId));
  const register = async (visitorId: string = randomUUID(), name = `user_${(counter += 1)}`) => {
    const response = await post('register', visitorId)
      .send({ username: name, password })
      .expect(201);
    return { name, sid: sidOf(response), visitorId };
  };

  beforeAll(async () => {
    database = await createTestDatabase(databaseUrl as string);
    pool = createPool(database.appUrl);
    admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
    managed = createRedis(redisUrl as string, pino({ level: 'silent' }));
    redisAdmin = createClient({ url: redisUrl as string });
    await redisAdmin.connect();
    app = createApp(config, { pool, redis: managed.redis });
    for (
      let attempt = 0;
      attempt < 50 && !(await managed.redis.ping().catch(() => false));
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
  });
  beforeEach(async () => {
    await redisAdmin.flushDb();
  });
  afterAll(async () => {
    await redisAdmin?.quit();
    await managed?.close();
    await pool?.end();
    await admin?.end();
    await database?.drop();
  });

  it('register then /me; the hash in PostgreSQL is scrypt and Redis holds only the hash of the id', async () => {
    const { name, sid, visitorId: alice } = await register();
    const me = await request(app)
      .get('/api/v1/wristband/me')
      .set('Cookie', withSid(alice, sid))
      .expect(200);
    expect(me.body).toEqual({ username: name, role: 'guest' });
    const row = await admin.query('SELECT password_hash, role FROM accounts WHERE username = $1', [
      name,
    ]);
    expect(row.rows[0].password_hash).toMatch(/^scrypt\$N=131072,r=8,p=1\$/);
    expect(row.rows[0].password_hash).not.toContain(password);
    expect(await redisAdmin.keys('*sess*')).toEqual([sessionKey(sid)]);
    expect(await redisAdmin.ttl(sessionKey(sid))).toBeGreaterThan(1700);
  }, 20_000);

  it('login from another browser: wrong password is 401, right password works', async () => {
    const { name } = await register();
    await post('login', bob).send({ username: name, password: 'wrong password!!' }).expect(401);
    await post('login', bob).send({ username: 'nobody_here', password }).expect(401);
    const ok = await post('login', bob).send({ username: name, password }).expect(200);
    expect(ok.body).toMatchObject({ username: name, role: 'guest' });
  }, 20_000);

  it('login rate limit: the 6th attempt for one IP and username is a 429', async () => {
    for (let attempt = 0; attempt < LOGIN_PER_USER_LIMIT; attempt += 1) {
      await post('login').send({ username: 'victim_1', password: 'wrong password!!' }).expect(401);
    }
    const blocked = await post('login').send({ username: 'victim_1', password }).expect(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  }, 20_000);

  it('VIP lounge 401, 403, then 200 after upgrade; the upgrade rotates the session id', async () => {
    await request(app).get('/api/v1/vip/lounge').expect(401);
    const { sid, visitorId: alice } = await register();
    await request(app).get('/api/v1/vip/lounge').set('Cookie', withSid(alice, sid)).expect(403);
    const upgrade = await post('upgrade')
      .set('Cookie', withSid(alice, sid))
      .send({ password })
      .expect(200);
    const vipSid = sidOf(upgrade);
    expect(vipSid).not.toBe(sid);
    expect(await redisAdmin.exists(sessionKey(sid))).toBe(0);
    await request(app).get('/api/v1/vip/lounge').set('Cookie', withSid(alice, sid)).expect(401);
    await request(app).get('/api/v1/vip/lounge').set('Cookie', withSid(alice, vipSid)).expect(200);
    const stored = await admin.query('SELECT role FROM accounts WHERE visitor_id = $1', [alice]);
    expect(stored.rows[0].role).toBe('vip');
  }, 20_000);

  it('logout invalidates the session in Redis', async () => {
    const { sid, visitorId: alice } = await register();
    await post('logout').set('Cookie', withSid(alice, sid)).expect(204);
    expect(await redisAdmin.exists(sessionKey(sid))).toBe(0);
    await request(app).get('/api/v1/wristband/me').set('Cookie', withSid(alice, sid)).expect(401);
  }, 20_000);

  it('CSRF: a cross-site register is refused before anything is created', async () => {
    await request(app)
      .post('/api/v1/wristband/register')
      .set('Origin', 'https://evil.example')
      .set('Cookie', visitor(alice))
      .send({ username: 'csrf_victim', password })
      .expect(403);
    const none = await admin.query("SELECT 1 FROM accounts WHERE username = 'csrf_victim'");
    expect(none.rowCount).toBe(0);
  });

  it('RLS: one visitor can not read another visitor account row, though login still works', async () => {
    const { name, visitorId: alice } = await register();
    const exists = await admin.query('SELECT 1 FROM accounts WHERE username = $1', [name]);
    expect(exists.rowCount).toBe(1);
    const asBob = await withVisitor(pool, bob, (client) =>
      client.query('SELECT * FROM accounts WHERE username = $1', [name])
    );
    expect(asBob.rowCount).toBe(0);
    const asAlice = await withVisitor(pool, alice, (client) =>
      client.query('SELECT username FROM accounts')
    );
    expect(asAlice.rows).toEqual([{ username: name }]);
  }, 20_000);
});
