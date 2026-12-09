import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import pg from 'pg';
import { type TestDatabase, INTEGRATION_ENV, createTestDatabase } from '../testing/database.js';
import { createAccount, lookupForLogin, upgradeAccount } from './accounts.js';
import { createPool } from './pool.js';

const superuserUrl = process.env[INTEGRATION_ENV];
const suite = superuserUrl ? describe : describe.skip;
const alice = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bob = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const hash = `scrypt$N=131072,r=8,p=1$${'c2FsdHNhbHQ='}$${'a'.repeat(86)}==`;

suite('accounts (PostgreSQL)', () => {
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

  it('creates an account and finds it by username from any visitor (login lookup)', async () => {
    const created = await createAccount(pool, alice, 'alice_1', hash);
    expect(created?.role).toBe('guest');
    const found = await lookupForLogin(pool, 'ALICE_1');
    expect(found).toMatchObject({
      accountId: created?.accountId,
      username: 'alice_1',
      role: 'guest',
    });
    expect(await lookupForLogin(pool, 'nobody')).toBeNull();
  });

  it('rejects a duplicate username and a second account for the same visitor', async () => {
    expect(await createAccount(pool, bob, 'alice_1', hash)).toBeNull();
    expect(await createAccount(pool, alice, 'another', hash)).toBeNull();
  });

  it('RLS: a visitor sees only their own account row; the app role can not change rows directly', async () => {
    await createAccount(pool, bob, 'bob_2', hash);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.visitor_id', $1, true)", [alice]);
      const mine = await client.query('SELECT username FROM accounts');
      expect(mine.rows).toEqual([{ username: 'alice_1' }]);
      const other = await client.query("SELECT * FROM accounts WHERE username = 'bob_2'");
      expect(other.rowCount).toBe(0);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    await expect(pool.query("UPDATE accounts SET role = 'vip'")).rejects.toThrow(/permission/i);
    await expect(pool.query('TRUNCATE accounts')).rejects.toThrow(/permission/i);
    expect((await pool.query('SELECT * FROM accounts')).rowCount).toBe(0); // no context: nothing
  });

  it('upgrades through the function and purges old accounts', async () => {
    const found = await lookupForLogin(pool, 'bob_2');
    expect(await upgradeAccount(pool, found?.accountId as string)).toBe('vip');
    expect((await lookupForLogin(pool, 'bob_2'))?.role).toBe('vip');
    expect(await upgradeAccount(pool, '00000000-0000-4000-8000-000000000001')).toBeNull();

    await admin.query(
      "UPDATE accounts SET created_at = now() - interval '8 days' WHERE username = 'bob_2'"
    );
    const purged = await pool.query('SELECT park_purge_old_accounts() AS n');
    expect(purged.rows[0].n).toBe(1);
    expect(await lookupForLogin(pool, 'bob_2')).toBeNull();
    expect(await lookupForLogin(pool, 'alice_1')).not.toBeNull();
  });

  it('the functions are SECURITY DEFINER with a pinned search_path', async () => {
    const result = await admin.query(
      `SELECT proname, prosecdef, proconfig::text AS config FROM pg_proc
       WHERE proname IN ('park_login_lookup','park_upgrade_account','park_purge_old_accounts') ORDER BY 1`
    );
    expect(result.rows).toHaveLength(3);
    for (const row of result.rows) {
      expect(row.prosecdef).toBe(true);
      expect(row.config).toContain('search_path=pg_catalog, public, pg_temp');
    }
  });
});
