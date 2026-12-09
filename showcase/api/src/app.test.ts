import { describe, expect, it } from '@jest/globals';
import { apiErrorSchema, gateResponseSchema, ticketResponseSchema } from '@rfp-park/shared';
import request from 'supertest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const app = createApp(
  loadConfig({ CORS_ORIGINS: 'https://app.example.test', LOG_LEVEL: 'silent', NODE_ENV: 'test' })
);

describe('config', () => {
  it('listens on loopback unless HOST says otherwise', () => {
    expect(loadConfig({}).HOST).toBe('127.0.0.1');
    expect(loadConfig({ HOST: '0.0.0.0' }).HOST).toBe('0.0.0.0');
  });
});

describe('park API', () => {
  it('reports a health status', async () => {
    await request(app).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('describes the gate with the headers the API itself sent', async () => {
    const response = await request(app).get('/api/v1/gate').expect(200);
    const gate = gateResponseSchema.parse(response.body);
    expect(gate.protocol).toBe('http');
    expect(gate.tlsVersion).toBeNull();
    expect(gate.httpVersion).toBe('1.1');
    expect(gate.headers['x-content-type-options']).toBe('nosniff');
    expect(gate.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('honors the proxy protocol only from a trusted proxy', async () => {
    const response = await request(app).get('/api/v1/gate').set('X-Forwarded-Proto', 'https');
    expect(response.body.protocol).toBe('https');
    const untrusted = createApp(loadConfig({ LOG_LEVEL: 'silent', TRUST_PROXY: 'false' }));
    const direct = await request(untrusted).get('/api/v1/gate').set('X-Forwarded-Proto', 'https');
    expect(direct.body.protocol).toBe('http');
  });

  it('never reflects request headers', async () => {
    const response = await request(app)
      .get('/api/v1/gate')
      .set('X-Frame-Options', 'EVIL')
      .set('Content-Security-Policy', 'evil')
      .set('Cookie', 'session=secret')
      .set('Authorization', 'Bearer secret')
      .expect(200);
    const text = JSON.stringify(response.body).toLowerCase();
    expect(text).not.toContain('evil');
    expect(text).not.toContain('secret');
    expect(response.body.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('issues a ticket', async () => {
    const response = await request(app)
      .post('/api/v1/tickets')
      .set('Origin', 'https://app.example.test')
      .send({ visitorName: '  João ', rideCount: 3 })
      .expect(201);
    const ticket = ticketResponseSchema.parse(response.body);
    expect(ticket).toMatchObject({ visitorName: 'João', rideCount: 3 });
    expect(response.headers.location).toBe(`/api/v1/tickets/${ticket.id}`);
  });

  it('serves only the swagger-ui files the docs page needs', async () => {
    await request(app).get('/docs').expect(200);
    await request(app).get('/docs/assets/swagger-ui.css').expect(200).expect('Content-Type', /css/);
    await request(app).get('/docs/assets/swagger-ui-bundle.js').expect(200);
    await request(app).get('/docs/init/swagger-init.js').expect(200);
    for (const name of [
      'package.json',
      'index.html',
      'oauth2-redirect.html',
      'swagger-ui.css.map',
    ]) {
      await request(app).get(`/docs/assets/${name}`).expect(404);
    }
  });

  it('keeps the 4xx of other body-parser errors, with a generic message', async () => {
    const response = await request(app)
      .post('/api/v1/tickets')
      .set('Origin', 'https://app.example.test')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'br-not-supported')
      .send('{"visitorName":"Ana","rideCount":1}')
      .expect(415);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(JSON.stringify(response.body)).not.toContain('br-not-supported');
  });

  it('refuses an invalid ticket with error details', async () => {
    const response = await request(app)
      .post('/api/v1/tickets')
      .set('Origin', 'https://app.example.test')
      .send({ visitorName: '<script>', rideCount: 99 })
      .expect(400);
    const body = apiErrorSchema.parse(response.body);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details?.map((detail) => detail.path).sort()).toEqual([
      'rideCount',
      'visitorName',
    ]);
  });

  it('refuses a missing body and malformed JSON', async () => {
    await request(app)
      .post('/api/v1/tickets')
      .set('Origin', 'https://app.example.test')
      .expect(400);
    const response = await request(app)
      .post('/api/v1/tickets')
      .set('Origin', 'https://app.example.test')
      .set('Content-Type', 'application/json')
      .send('{nope')
      .expect(400);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('INVALID_JSON');
  });

  it('rejects bodies larger than 16kb with 413', async () => {
    const response = await request(app)
      .post('/api/v1/tickets')
      .set('Origin', 'https://app.example.test')
      .send({ visitorName: 'Ana', rideCount: 1, padding: 'x'.repeat(17 * 1024) })
      .expect(413);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns a stable 404 for unknown routes', async () => {
    const response = await request(app).get('/nope').expect(404);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('NOT_FOUND');
  });

  it('adds Server-Timing on success and error responses', async () => {
    for (const path of ['/health', '/nope']) {
      const response = await request(app).get(path);
      expect(response.headers['server-timing']).toMatch(/^app;dur=\d+(\.\d+)?$/);
    }
  });

  it('echoes a fresh X-Request-Id and ignores a client-supplied one', async () => {
    const response = await request(app).get('/health').set('X-Request-Id', 'attacker-supplied-id');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('only allows configured CORS origins', async () => {
    const allowed = await request(app).get('/health').set('Origin', 'https://app.example.test');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.test');
    const denied = await request(app).get('/health').set('Origin', 'https://untrusted.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('API docs', () => {
  it('serves an OpenAPI 3.1 document listing every route', async () => {
    const response = await request(app).get('/openapi.json').expect(200);
    expect(response.body.openapi).toBe('3.1.0');
    expect(Object.keys(response.body.paths).sort()).toEqual([
      '/api/v1/coaster/rides',
      '/api/v1/coaster/rides/{rideId}/events',
      '/api/v1/flume',
      '/api/v1/gate',
      '/api/v1/lockers/me',
      '/api/v1/lockers/peek/{otherVisitorId}',
      '/api/v1/park/events',
      '/api/v1/popcorn/leaderboard',
      '/api/v1/tickets',
      '/api/v1/turnstile/pass',
      '/api/v1/vip/lounge',
      '/api/v1/wristband/login',
      '/api/v1/wristband/logout',
      '/api/v1/wristband/me',
      '/api/v1/wristband/register',
      '/api/v1/wristband/upgrade',
      '/health',
      '/ready',
    ]);
    expect(response.body.components.schemas.TicketRequest.properties.rideCount).toMatchObject({
      minimum: 1,
      maximum: 10,
    });
    expect(response.body.components.schemas).not.toHaveProperty('$schema');
  });

  it('serves Swagger UI with a strict CSP and no inline script', async () => {
    const response = await request(app).get('/docs').expect(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.headers['content-security-policy']).toContain("script-src 'self'");
    expect(response.headers['content-security-policy']).toMatch(/script-src 'self';/);
    expect(response.text).not.toMatch(/<script(?![^>]*\ssrc=)/);
    await request(app).get('/docs/assets/swagger-ui-bundle.js').expect(200);
    await request(app).get('/docs/init/swagger-init.js').expect(200);
  });
});

describe('visitor identity', () => {
  it('sets the signed visitor cookie on API routes only', async () => {
    const api = await request(app).get('/api/v1/gate').expect(200);
    expect(String(api.headers['set-cookie']?.[0])).toMatch(/^rfp_vid=/);
    const health = await request(app).get('/health').expect(200);
    expect(health.headers['set-cookie']).toBeUndefined();
  });

  it('refuses a short COOKIE_SECRET and requires one in production', () => {
    expect(() => loadConfig({ COOKIE_SECRET: 'short' })).toThrow();
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/COOKIE_SECRET/);
    for (const placeholder of [
      'development-only-cookie-secret-change-me',
      'REPLACE-ME'.padEnd(32, '!'),
    ]) {
      expect(() => loadConfig({ NODE_ENV: 'production', COOKIE_SECRET: placeholder })).toThrow(
        /placeholder/
      );
    }
    expect(
      loadConfig({ NODE_ENV: 'production', COOKIE_SECRET: 'x'.repeat(32) }).cookieSecret
    ).toHaveLength(32);
  });
});
