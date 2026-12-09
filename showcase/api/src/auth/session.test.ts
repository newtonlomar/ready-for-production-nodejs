import { describe, expect, it } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { FakeRedis } from '../testing/fake-redis.js';
import { csrfGuard } from './csrf.js';
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  SESSION_TTL_SECONDS,
  cookieFlags,
  createSession,
  destroySession,
  readSession,
  requireSession,
  rotateSession,
  sessionKey,
} from './session.js';

const data = { accountId: 'a1', username: 'zoe', role: 'guest' as const };

describe('sessions in Redis', () => {
  it('stores under the hash of the id with a sliding TTL', async () => {
    const redis = new FakeRedis();
    const id = await createSession(redis, data);
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(redis.keys()).toEqual([sessionKey(id)]);
    expect(redis.keys()[0]).not.toContain(id);
    expect(await redis.pTTL(sessionKey(id))).toBe(SESSION_TTL_SECONDS * 1000);
    redis.advance(20 * 60_000);
    expect(await readSession(redis, id)).toMatchObject(data);
    redis.advance(20 * 60_000); // 40 min since login, but only 20 since the last use
    expect(await readSession(redis, id)).not.toBeNull();
    redis.advance(31 * 60_000);
    expect(await readSession(redis, id)).toBeNull();
  });

  it('expires after the absolute lifetime even when constantly used', async () => {
    const redis = new FakeRedis();
    const id = await createSession(redis, {
      ...data,
      createdAt: Date.now() - (SESSION_MAX_AGE_SECONDS + 1) * 1000,
    });
    expect(await readSession(redis, id)).toBeNull();
    expect(redis.keys()).toEqual([]);
  });

  it('rotation issues a new id and kills the old one; destroy logs out', async () => {
    const redis = new FakeRedis();
    const old = await createSession(redis, data);
    const fresh = await rotateSession(redis, old, { ...data, role: 'vip' });
    expect(fresh).not.toBe(old);
    expect(await readSession(redis, old)).toBeNull();
    expect((await readSession(redis, fresh))?.role).toBe('vip');
    await destroySession(redis, fresh);
    expect(await readSession(redis, fresh)).toBeNull();
  });

  it('ignores malformed ids without touching Redis', async () => {
    const redis = new FakeRedis();
    expect(await readSession(redis, 'nope')).toBeNull();
    expect(redis.commands).toEqual([]);
  });

  it('cookie flags: Secure only over https', () => {
    expect(cookieFlags(false)).toEqual(['HttpOnly', 'SameSite=Lax', 'Path=/api']);
    expect(cookieFlags(true)).toEqual(['HttpOnly', 'SameSite=Lax', 'Secure', 'Path=/api']);
  });
});

describe('requireSession', () => {
  const build = (redis: FakeRedis | undefined) => {
    const app = express();
    app.get('/x', requireSession(redis), (req, res) => res.json({ user: req.session?.username }));
    return app;
  };
  it('401 without a session, 200 with one (and re-sets the cookie), 503 when Redis is down', async () => {
    const redis = new FakeRedis();
    const id = await createSession(redis, data);
    await request(build(redis)).get('/x').expect(401);
    const ok = await request(build(redis))
      .get('/x')
      .set('Cookie', `${SESSION_COOKIE}=${id}`)
      .expect(200);
    expect(ok.body.user).toBe('zoe');
    expect(String(ok.headers['set-cookie'])).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
    redis.down = true;
    await request(build(redis)).get('/x').set('Cookie', `${SESSION_COOKIE}=${id}`).expect(503);
    await request(build(undefined)).get('/x').expect(503);
  });
});

describe('csrfGuard', () => {
  const allowed = new Set(['https://park.example']);
  const app = express();
  app.use(csrfGuard(allowed));
  app.post('/v1/wristband/login', (_req, res) => res.json({ ok: true }));
  app.put('/v1/lockers/me', (_req, res) => res.json({ ok: true }));
  app.get('/v1/lockers/me', (_req, res) => res.json({ ok: true }));
  const withSession = `${SESSION_COOKIE}=${'a'.repeat(43)}`;

  it('requires an allowed Origin or Sec-Fetch-Site: same-origin on state-changing session requests', async () => {
    await request(app).put('/v1/lockers/me').set('Cookie', withSession).expect(403);
    await request(app)
      .put('/v1/lockers/me')
      .set('Cookie', withSession)
      .set('Origin', 'https://evil.example')
      .expect(403);
    await request(app)
      .put('/v1/lockers/me')
      .set('Cookie', withSession)
      .set('Origin', 'null')
      .expect(403);
    await request(app)
      .put('/v1/lockers/me')
      .set('Cookie', withSession)
      .set('Sec-Fetch-Site', 'cross-site')
      .expect(403);
    await request(app)
      .put('/v1/lockers/me')
      .set('Cookie', withSession)
      .set('Origin', 'https://park.example')
      .expect(200);
    await request(app)
      .put('/v1/lockers/me')
      .set('Cookie', withSession)
      .set('Sec-Fetch-Site', 'same-origin')
      .expect(200);
  });
  it('an evil Origin is refused even if Sec-Fetch-Site claims same-origin', async () => {
    await request(app)
      .put('/v1/lockers/me')
      .set('Cookie', withSession)
      .set('Origin', 'https://evil.example')
      .set('Sec-Fetch-Site', 'same-origin')
      .expect(403);
  });
  it('guards every unsafe request, with or without a session, whatever the path casing', async () => {
    const forged = await request(app)
      .post('/v1/wristband/login')
      .set('Origin', 'https://evil.example')
      .expect(403);
    expect(forged.body.error.code).toBe('CSRF_REJECTED');
    // Express routes case-insensitively, so the guard must not depend on the spelling of the path.
    await request(app)
      .post('/v1/WRISTBAND/login')
      .set('Origin', 'https://evil.example')
      .expect(403);
    // The visitor cookie authorises writes too: no session cookie does not mean no check.
    await request(app).put('/v1/lockers/me').expect(403);
    await request(app).put('/v1/lockers/me').set('Sec-Fetch-Site', 'cross-site').expect(403);
    await request(app)
      .post('/v1/wristband/login')
      .set('Origin', 'https://park.example')
      .expect(200);
    await request(app).put('/v1/lockers/me').set('Origin', 'https://park.example').expect(200);
    await request(app).get('/v1/lockers/me').expect(200);
  });
});
