import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PARK_MASCOT_VISITOR_ID } from '@rfp-park/shared';
import pg from 'pg';
import { type TestDatabase, INTEGRATION_ENV, createTestDatabase } from '../testing/database.js';
import { createPool } from './pool.js';

const superuserUrl = process.env[INTEGRATION_ENV];
const suite = superuserUrl ? describe : describe.skip;

suite('retention purge as the worker runs it (park_api login)', () => {
  let database: TestDatabase;
  let pool: pg.Pool;
  let admin: pg.Client;

  beforeAll(async () => {
    database = await createTestDatabase(superuserUrl as string);
    pool = createPool(database.appUrl);
    admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await database?.drop();
  });

  it('removes lockers older than 7 days, keeps fresh ones and the mascot, and is callable by park_api only through the function', async () => {
    await admin.query(
      `INSERT INTO lockers (visitor_id, nickname, car_color, updated_at) VALUES
        ('11111111-1111-4111-8111-111111111111', 'Old one', '#000000', now() - interval '8 days'),
        ('22222222-2222-4222-8222-222222222222', 'Fresh', '#000000', now())`
    );
    await admin.query(
      "UPDATE lockers SET updated_at = now() - interval '30 days' WHERE visitor_id = $1",
      [PARK_MASCOT_VISITOR_ID]
    );
    const purged = await pool.query('SELECT park_purge_old_lockers() AS n');
    expect(purged.rows[0].n).toBe(1);
    const left = await admin.query('SELECT nickname FROM lockers ORDER BY nickname');
    expect(left.rows.map((row) => row.nickname)).toEqual(['Fresh', 'Parky']);
    await expect(pool.query('TRUNCATE lockers')).rejects.toThrow(/permission/i);
  });

  it('purges accounts too, in one worker run', async () => {
    await admin.query(
      `INSERT INTO accounts (visitor_id, username, password_hash, created_at)
       VALUES ('33333333-3333-4333-8333-333333333333', 'stale_user', 'x', now() - interval '9 days')`
    );
    const purged = await pool.query('SELECT park_purge_old_accounts() AS n');
    expect(purged.rows[0].n).toBe(1);
  });
});
