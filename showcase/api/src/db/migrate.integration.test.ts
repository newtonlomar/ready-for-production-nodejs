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
      expect(again.skipped).toEqual(['000_roles.sql', '001_lockers.sql', '002_mascot_locker.sql']);
      const { rows } = await admin.query('SELECT count(*)::int AS n FROM schema_migrations');
      expect(rows[0].n).toBe(3);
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
        "SELECT polname FROM pg_policy WHERE polrelid = 'lockers'::regclass"
      );
      expect(policy.rows).toEqual([{ polname: 'visitor_isolation' }]);
      const role = await admin.query(
        "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'park_api'"
      );
      expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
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
