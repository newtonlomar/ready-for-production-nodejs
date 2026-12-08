import type pg from 'pg';

export interface PurgeLog {
  info(fields: Record<string, unknown>, message: string): void;
  error(fields: Record<string, unknown>, message: string): void;
}

/** Runs the two retention functions (SECURITY DEFINER, migrations 004 and 005) as the unprivileged park_api. */
export async function purgeOnce(
  pool: pg.Pool,
  log: PurgeLog
): Promise<{ accounts: number; lockers: number } | null> {
  try {
    const accounts = await pool.query<{ n: number }>('SELECT park_purge_old_accounts() AS n');
    const lockers = await pool.query<{ n: number }>('SELECT park_purge_old_lockers() AS n');
    const result = { accounts: accounts.rows[0]?.n ?? 0, lockers: lockers.rows[0]?.n ?? 0 };
    log.info(result, 'retention purge finished');
    return result;
  } catch (error) {
    log.error({ err: error }, 'retention purge failed');
    return null;
  }
}

/** First run shortly after start, then every hour. Idempotent, so several replicas doing it is harmless. */
export function startPurgeSchedule(
  pool: pg.Pool,
  log: PurgeLog,
  intervalMs = 60 * 60 * 1000,
  firstDelayMs = 30_000
): () => void {
  const first = setTimeout(() => void purgeOnce(pool, log), firstDelayMs);
  const timer = setInterval(() => void purgeOnce(pool, log), intervalMs);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
