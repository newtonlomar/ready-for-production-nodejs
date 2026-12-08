import { describe, expect, it } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { VISITOR_COOKIE, readCookie, signVisitorId, verifyVisitorCookie } from './visitor.js';
import { visitorIdentity } from './visitor.js';

const secret = 'a'.repeat(32);
const id = '123e4567-e89b-42d3-a456-426614174000';

function appWith(trustProxy = true) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(visitorIdentity(secret));
  app.get('/who', (req, res) => res.json({ id: req.visitorId }));
  return app;
}

describe('visitor cookie signing', () => {
  it('round-trips a signed id', () => {
    expect(verifyVisitorCookie(signVisitorId(id, secret), secret)).toBe(id);
  });
  it('rejects a wrong secret, tampered id, tampered signature and junk', () => {
    const value = signVisitorId(id, secret);
    expect(verifyVisitorCookie(value, 'b'.repeat(32))).toBeNull();
    expect(verifyVisitorCookie(value.replace('4', '5'), secret)).toBeNull();
    expect(verifyVisitorCookie(`${value}x`, secret)).toBeNull();
    expect(verifyVisitorCookie(id, secret)).toBeNull();
    expect(verifyVisitorCookie('', secret)).toBeNull();
    expect(verifyVisitorCookie(undefined, secret)).toBeNull();
    expect(verifyVisitorCookie(`not-a-uuid-not-a-uuid-not-a-uuid-xx.sig`, secret)).toBeNull();
  });
  it('parses a cookie header', () => {
    expect(readCookie('a=1; rfp_vid=xyz; b=2', 'rfp_vid')).toBe('xyz');
    expect(readCookie(undefined, 'rfp_vid')).toBeUndefined();
  });
});

describe('visitorIdentity middleware', () => {
  it('issues a hardened cookie when missing', async () => {
    const response = await request(appWith()).get('/who').expect(200);
    const cookie = String(response.headers['set-cookie']?.[0]);
    expect(cookie).toMatch(new RegExp(`^${VISITOR_COOKIE}=`));
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=604800');
    expect(cookie).not.toContain('Secure');
    const value = cookie.split(';')[0]?.split('=').slice(1).join('=');
    expect(verifyVisitorCookie(value, secret)).toBe(response.body.id);
  });
  it('adds Secure behind an https proxy', async () => {
    const response = await request(appWith()).get('/who').set('X-Forwarded-Proto', 'https');
    expect(String(response.headers['set-cookie']?.[0])).toContain('Secure');
  });
  it('keeps a valid cookie and does not re-issue it', async () => {
    const response = await request(appWith())
      .get('/who')
      .set('Cookie', `${VISITOR_COOKIE}=${signVisitorId(id, secret)}`)
      .expect(200);
    expect(response.body.id).toBe(id);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
  it('replaces a forged cookie with a new identity', async () => {
    const response = await request(appWith())
      .get('/who')
      .set('Cookie', `${VISITOR_COOKIE}=${id}.forged`)
      .expect(200);
    expect(response.body.id).not.toBe(id);
    expect(response.headers['set-cookie']).toBeDefined();
  });
});
