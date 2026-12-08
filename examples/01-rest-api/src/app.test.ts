import { describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const app = createApp(
  loadConfig({ CORS_ORIGINS: 'https://app.example.test', LOG_LEVEL: 'silent', NODE_ENV: 'test' })
);

describe('REST API', () => {
  it('reports a health status', async () => {
    await request(app).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('validates and creates a todo', async () => {
    const response = await request(app)
      .post('/api/v1/todos')
      .send({ title: 'Ship safely' })
      .expect(201);
    expect(response.body.data).toMatchObject({ title: 'Ship safely' });
    expect(response.headers.location).toMatch(/^\/api\/v1\/todos\//);
  });

  it('rejects malformed input', async () => {
    await request(app).post('/api/v1/todos').send({ title: '' }).expect(400);
  });

  it('does not grant credentialed CORS access to unknown origins', async () => {
    const response = await request(app)
      .get('/health')
      .set('Origin', 'https://untrusted.example')
      .expect(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});
