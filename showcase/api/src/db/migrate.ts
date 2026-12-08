import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../../migrations', import.meta.url));
/** Constant key for pg_advisory_lock so concurrent runners serialize. */
const LOCK_KEY = 7_265_001;
const APP_LOGIN_ROLE = 'park_api';

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export function checksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

/** Applies every `NNN_name.sql` in `directory` not yet recorded. Throws if an applied file changed. */
export async function migrate(
  client: pg.ClientBase,
  directory: string = MIGRATIONS_DIRECTORY,
  appLoginPassword?: string
): Promise<MigrationResult> {
  const files = (await readdir(directory)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort();
  const result: MigrationResult = { applied: [], skipped: [] };

  await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const recorded = new Map(
      (
        await client.query<{ name: string; checksum: string }>(
          'SELECT name, checksum FROM schema_migrations'
        )
      ).rows.map((row) => [row.name, row.checksum])
    );

    for (const file of files) {
      const sql = await readFile(`${directory}/${file}`, 'utf8');
      const digest = checksum(sql);
      const previous = recorded.get(file);
      if (previous !== undefined) {
        if (previous !== digest) {
          throw new Error(`Migration ${file} was modified after being applied`);
        }
        result.skipped.push(file);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
          file,
          digest,
        ]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      }
      result.applied.push(file);
    }

    if (appLoginPassword) await ensureAppLogin(client, appLoginPassword);
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  }
  return result;
}

/** Creates (or re-passwords) the `park_api` LOGIN role as a member of `park_app`. The password is %L-quoted by Postgres. */
async function ensureAppLogin(client: pg.ClientBase, password: string): Promise<void> {
  const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_LOGIN_ROLE]);
  const verb = exists.rowCount
    ? 'ALTER ROLE %I LOGIN PASSWORD %L'
    : 'CREATE ROLE %I LOGIN PASSWORD %L';
  const statement = await client.query<{ sql: string }>(
    'SELECT format($1, $2::text, $3::text) AS sql',
    [verb, APP_LOGIN_ROLE, password]
  );
  await client.query(statement.rows[0]?.sql ?? '');
  await client.query(`GRANT park_app TO ${APP_LOGIN_ROLE}`);
}

/** Postgres may still be starting (k8s has no depends_on): retry for up to ~60 s. */
async function connectWithRetry(url: string, attempts = 30): Promise<pg.Client> {
  for (let attempt = 1; ; attempt++) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
    try {
      await client.connect();
      return client;
    } catch (error) {
      client.on('error', () => undefined);
      await client.end().catch(() => undefined);
      if (attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
}

async function main(): Promise<void> {
  const url = process.env.MIGRATIONS_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('MIGRATIONS_DATABASE_URL (or DATABASE_URL) is required');
  const client = await connectWithRetry(url);
  try {
    const result = await migrate(
      client,
      MIGRATIONS_DIRECTORY,
      process.env.PARK_APP_PASSWORD || undefined
    );
    console.log(
      `migrations: applied=[${result.applied.join(', ')}] already-applied=${result.skipped.length}`
    );
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    // Never print the connection string: only the message.
    console.error(`migration failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    process.exit(1);
  });
}
