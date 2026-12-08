import type { PopcornEntry } from '@rfp-park/shared';
import type pg from 'pg';

/**
 * ARTIFICIALLY SLOW, ON PURPOSE. A real "colors leaderboard" over a handful of rows takes about a millisecond,
 * which would make the cache invisible. `pg_sleep(1.8)` inside a CTE stands in for a genuinely expensive query
 * (a big aggregation, a slow join, a report), so a visitor can SEE the difference between a MISS (~1.8 s) and a
 * HIT (a few ms). The sleep is the only fake part: the aggregate is real. MATERIALIZED makes sure it executes.
 * Never ship an artificial delay in a real endpoint.
 */
export const POPCORN_SQL = `WITH popped AS MATERIALIZED (SELECT pg_sleep(1.8))
SELECT c.car_color, c.lockers
FROM park_color_counts() c, popped
ORDER BY c.lockers DESC, c.car_color
LIMIT 10`;

export async function loadLeaderboard(
  pool: pg.Pool
): Promise<{ data: PopcornEntry[]; sourceMs: number }> {
  const start = performance.now();
  const result = await pool.query<{ car_color: string; lockers: number }>(POPCORN_SQL);
  return {
    data: result.rows.map((row) => ({ carColor: row.car_color, lockers: row.lockers })),
    sourceMs: Math.round(performance.now() - start),
  };
}
