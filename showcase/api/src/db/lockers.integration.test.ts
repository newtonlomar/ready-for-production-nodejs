import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PARK_MASCOT_VISITOR_ID, lockerResponseSchema, peekResponseSchema } from '@rfp-park/shared';
import pg from 'pg';
import request from 'supertest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { type TestDatabase, INTEGRATION_ENV, createTestDatabase } from '../testing/database.js';
import { VISITOR_COOKIE, signVisitorId } from '../visitor.js';
import { createPool } from './pool.js';

const superuserUrl = process.env[INTEGRATION_ENV];
const suite = superuserUrl ? describe : describe.skip;
if (!superuserUrl) {
  console.warn(`Skipping locker integration tests: set ${INTEGRATION_ENV} to a superuser URL.`);
}

const config = loadConfig({ LOG_LEVEL: 'silent', NODE_ENV: 'test', COOKIE_SECRET: 's'.repeat(32) });
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bob = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const as = (id: string) => `${VISITOR_COOKIE}=${signVisitorId(id, config.cookieSecret)}`;

suite('lockers and Row-Level Security (PostgreSQL)', () => {
  let database: TestDatabase;
  let pool: pg.Pool;
  let admin: pg.Client;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await createTestDatabase(superuserUrl as string);
    pool = createPool(database.appUrl);
    app = createApp(config, { pool });
    admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await database?.drop();
  });

  it('reports the database up (Redis is not wired in this suite, so overall 503)', async () => {
    const response = await request(app).get('/ready').expect(503);
    expect(response.body.checks).toEqual({ database: 'up', redis: 'down' });
  });

  it('upserts and reads back my own locker, updating in place', async () => {
    await request(app).get('/api/v1/lockers/me').set('Cookie', as(alice)).expect(404);
    const created = await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .send({ nickname: 'Alice', carColor: '#112233' })
      .expect(200);
    expect(lockerResponseSchema.parse(created.body).nickname).toBe('Alice');
    await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .send({ nickname: 'Alice 2', carColor: '#445566' })
      .expect(200);
    const read = await request(app).get('/api/v1/lockers/me').set('Cookie', as(alice)).expect(200);
    expect(lockerResponseSchema.parse(read.body)).toMatchObject({
      nickname: 'Alice 2',
      carColor: '#445566',
    });
    const count = await admin.query(
      'SELECT count(*)::int AS n FROM lockers WHERE visitor_id = $1',
      [alice]
    );
    expect(count.rows[0].n).toBe(1);
  });

  it('peek returns RLS_FILTERED although the other row exists (checked as superuser)', async () => {
    await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(bob))
      .send({ nickname: 'Bob', carColor: '#abcdef' })
      .expect(200);
    const exists = await admin.query('SELECT nickname FROM lockers WHERE visitor_id = $1', [bob]);
    expect(exists.rows).toEqual([{ nickname: 'Bob' }]);

    const response = await request(app)
      .get(`/api/v1/lockers/peek/${bob}`)
      .set('Cookie', as(alice))
      .expect(200);
    expect(peekResponseSchema.parse(response.body)).toMatchObject({
      found: false,
      rowsReturned: 0,
      code: 'RLS_FILTERED',
    });
    expect(JSON.stringify(response.body)).not.toContain('Bob');
    expect(JSON.stringify(response.body)).not.toContain('#abcdef');
  });

  it('the seeded mascot locker exists for the superuser but peek is RLS_FILTERED', async () => {
    const seeded = await admin.query(
      'SELECT nickname, car_color FROM lockers WHERE visitor_id = $1',
      [PARK_MASCOT_VISITOR_ID]
    );
    expect(seeded.rows).toEqual([{ nickname: 'Parky', car_color: '#ffb3a7' }]);
    const response = await request(app)
      .get(`/api/v1/lockers/peek/${PARK_MASCOT_VISITOR_ID}`)
      .set('Cookie', as(alice))
      .expect(200);
    expect(peekResponseSchema.parse(response.body).code).toBe('RLS_FILTERED');
    expect(JSON.stringify(response.body)).not.toContain('Parky');
  });

  it('the app role cannot bypass RLS: no context sees nothing, a forged WHERE or write is refused', async () => {
    const direct = new pg.Client({ connectionString: database.appUrl });
    await direct.connect();
    try {
      const none = await direct.query('SELECT * FROM lockers');
      expect(none.rowCount).toBe(0);
      await expect(
        direct.query(
          "INSERT INTO lockers (visitor_id, nickname, car_color) VALUES ($1, 'Eve', '#000000')",
          [bob]
        )
      ).rejects.toThrow(/row-level security/i);

      await direct.query('BEGIN');
      await direct.query("SELECT set_config('app.visitor_id', $1, true)", [alice]);
      const mine = await direct.query('SELECT visitor_id FROM lockers');
      expect(mine.rows).toEqual([{ visitor_id: alice }]);
      const steal = await direct.query('UPDATE lockers SET nickname = $1 WHERE visitor_id = $2', [
        'pwned',
        bob,
      ]);
      expect(steal.rowCount).toBe(0);
      await direct.query('COMMIT');
      await expect(
        direct.query('ALTER TABLE lockers DISABLE ROW LEVEL SECURITY')
      ).rejects.toThrow();
      await expect(direct.query('SET row_security = off; SELECT * FROM lockers')).rejects.toThrow(
        /row-level security/i
      );
      const still = await direct.query('SELECT * FROM lockers');
      expect(still.rowCount).toBe(0);
    } finally {
      await direct.end();
    }
    const bobRow = await admin.query('SELECT nickname FROM lockers WHERE visitor_id = $1', [bob]);
    expect(bobRow.rows).toEqual([{ nickname: 'Bob' }]);
  });

  it('the context never leaks between pooled requests', async () => {
    const tiny = createPool(database.appUrl);
    try {
      const client = await tiny.connect();
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.visitor_id', $1, true)", [alice]);
      await client.query('COMMIT');
      const after = await client.query("SELECT current_setting('app.visitor_id', true) AS v");
      expect(after.rows[0].v === '' || after.rows[0].v === null).toBe(true);
      client.release();
    } finally {
      await tiny.end();
    }
  });

  it('stores a SQL injection attempt in the nickname literally', async () => {
    const nickname = "x'); DROP TABLE t;--";
    await request(app)
      .put('/api/v1/lockers/me')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', as(alice))
      .send({ nickname: nickname, carColor: '#000000' })
      .expect(200);
    const read = await request(app).get('/api/v1/lockers/me').set('Cookie', as(alice)).expect(200);
    expect(read.body.nickname).toBe(nickname);
    const stored = await admin.query('SELECT nickname FROM lockers WHERE visitor_id = $1', [alice]);
    expect(stored.rows[0].nickname).toBe(nickname);
    await expect(admin.query('SELECT 1 FROM lockers LIMIT 1')).resolves.toBeDefined();
  });
});
