import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import pg from 'pg';
import { type TestDatabase, INTEGRATION_ENV, createTestDatabase } from '../testing/database.js';
import { migrate } from './migrate.js';

const superuserUrl = process.env[INTEGRATION_ENV];
const suite = superuserUrl ? describe : describe.skip;
if (!superuserUrl) {
  console.warn(`Skipping migration integration tests: set ${INTEGRATION_ENV} to a superuser URL.`);
}

suite('migrations (PostgreSQL)', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    database = await createTestDatabase(superuserUrl as string);
  });
  afterAll(async () => {
    await database.drop();
  });

  it('is idempotent: a second run applies nothing', async () => {
    const admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
    try {
      const again = await migrate(admin, undefined, database.appPassword);
      expect(again.applied).toEqual([]);
      expect(again.skipped).toEqual([
        '000_roles.sql',
        '001_lockers.sql',
        '002_mascot_locker.sql',
        '003_popcorn_leaderboard.sql',
        '004_wristbands.sql',
        '005_purge_old_lockers.sql',
        '006_harden_definer_search_path.sql',
      ]);
      const { rows } = await admin.query('SELECT count(*)::int AS n FROM schema_migrations');
      expect(rows[0].n).toBe(7);
    } finally {
      await admin.end();
    }
  });

  it('pins pg_catalog first in the search_path of every SECURITY DEFINER function, and PUBLIC can not CREATE in public', async () => {
    const admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
    try {
      const definers = await admin.query(
        `SELECT proname, proconfig FROM pg_proc
          WHERE prosecdef AND pronamespace = 'public'::regnamespace ORDER BY proname`
      );
      expect(definers.rows.map((row) => row.proname)).toEqual([
        'park_color_counts',
        'park_login_lookup',
        'park_purge_old_accounts',
        'park_purge_old_lockers',
        'park_upgrade_account',
      ]);
      for (const row of definers.rows) {
        expect(row.proconfig).toEqual(['search_path=pg_catalog, public, pg_temp']);
      }
      const create = await admin.query(
        "SELECT has_schema_privilege('park_app', 'public', 'CREATE') AS can_create"
      );
      expect(create.rows[0].can_create).toBe(false);
    } finally {
      await admin.end();
    }
  });

  it('enables and forces RLS with the visitor_isolation policy', async () => {
    const admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
    try {
      const table = await admin.query(
        "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'lockers'"
      );
      expect(table.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
      const policy = await admin.query(
        "SELECT polname, polroles = '{0}'::oid[] AS everyone FROM pg_policy WHERE polrelid = 'lockers'::regclass ORDER BY polname"
      );
      // owner_aggregate is scoped to the migrating role only: it never applies to park_api
      expect(policy.rows).toEqual([
        { polname: 'owner_aggregate', everyone: false },
        { polname: 'owner_purge_delete', everyone: false },
        { polname: 'owner_purge_select', everyone: false },
        { polname: 'visitor_isolation', everyone: true },
      ]);
      const role = await admin.query(
        "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'park_api'"
      );
      expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
      // the aggregate door: park_api may call it, yet still sees only its own rows through the table
      const app = new pg.Client({ connectionString: database.appUrl });
      await app.connect();
      try {
        const counts = await app.query('SELECT car_color, lockers FROM park_color_counts()');
        expect(counts.rows).toEqual([{ car_color: '#ffb3a7', lockers: 1 }]); // the mascot, invisible by SELECT
        expect((await app.query('SELECT * FROM lockers')).rowCount).toBe(0);
      } finally {
        await app.end();
      }
    } finally {
      await admin.end();
    }
  });

  it('refuses a migration file that changed after being applied', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const directory = await mkdtemp(`${tmpdir()}/park-mig-`);
    await writeFile(`${directory}/000_roles.sql`, 'SELECT 1;');
    const admin = new pg.Client({ connectionString: database.adminUrl });
    await admin.connect();
    try {
      await expect(migrate(admin, directory)).rejects.toThrow(/modified after being applied/);
    } finally {
      await admin.end();
    }
  });
});
