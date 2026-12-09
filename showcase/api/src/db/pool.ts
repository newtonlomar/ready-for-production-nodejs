import pg from 'pg';

/** Pool for the app role. The connection string is read here only and never logged. */
export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 3_000,
    idle_in_transaction_session_timeout: 5_000,
    application_name: 'rfp-park-api',
  });
  // An idle client dying must not crash the process. The error text can contain host details but not the password.
  pool.on('error', () => undefined);
  return pool;
}

/**
 * Runs `fn` in a transaction whose RLS context is `visitorId`. `set_config(..., true)` is transaction-local,
 * so the setting can never leak to the next user of the pooled connection.
 */
export async function withVisitor<T>(
  pool: pg.Pool,
  visitorId: string,
  fn: (client: pg.PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.visitor_id', $1, true)", [visitorId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // A failed ROLLBACK leaves the connection in an unknown state: destroy it instead of pooling it.
    await client.query('ROLLBACK').catch(() => {
      broken = true;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}
