import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../db/migrate.js';

export const INTEGRATION_ENV = 'PARK_TEST_DATABASE_URL';

export interface TestDatabase {
  /** Superuser connection string to the throwaway database (verification only, bypasses RLS). */
  adminUrl: string;
  /** Connection string for the `park_api` LOGIN role, exactly what the API gets in production. */
  appUrl: string;
  appPassword: string;
  drop(): Promise<void>;
}

/**
 * Creates a throwaway database from a superuser URL and runs the real migrations on it, including the
 * documented ops step (creating the `park_api` login in `park_app`) via PARK_APP_PASSWORD.
 */
export async function createTestDatabase(superuserUrl: string): Promise<TestDatabase> {
  const name = `park_it_${randomBytes(6).toString('hex')}`;
  const appPassword = randomBytes(16).toString('hex');
  const root = new pg.Client({ connectionString: superuserUrl });
  await root.connect();
  await root.query(`CREATE DATABASE ${name}`);

  const withDatabase = (url: string, user?: string): string => {
    const parsed = new URL(url);
    parsed.pathname = `/${name}`;
    if (user) {
      parsed.username = user;
      parsed.password = appPassword;
    }
    return parsed.toString();
  };
  const adminUrl = withDatabase(superuserUrl);
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await migrate(admin, undefined, appPassword);
  } finally {
    await admin.end();
  }
  return {
    adminUrl,
    appUrl: withDatabase(superuserUrl, 'park_api'),
    appPassword,
    async drop() {
      await root.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await root.end();
    },
  };
}
