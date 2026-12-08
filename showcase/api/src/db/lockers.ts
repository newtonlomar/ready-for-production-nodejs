import type { LockerDemo, LockerRequest, LockerResponse } from '@rfp-park/shared';
import type pg from 'pg';
import { withVisitor } from './pool.js';

/** The exact statements sent to Postgres. They are also shown to visitors as the lesson. */
export const SELECT_LOCKER_SQL =
  'SELECT nickname, car_color, created_at, updated_at FROM lockers WHERE visitor_id = $1::uuid';
export const UPSERT_LOCKER_SQL = `INSERT INTO lockers (visitor_id, nickname, car_color)
VALUES ($1::uuid, $2, $3)
ON CONFLICT (visitor_id) DO UPDATE
  SET nickname = EXCLUDED.nickname, car_color = EXCLUDED.car_color, updated_at = now()
RETURNING nickname, car_color, created_at, updated_at`;

interface LockerRow {
  nickname: string;
  car_color: string;
  created_at: Date;
  updated_at: Date;
}

/** Only the first 8 characters of an id are ever shown. */
export const redact = (visitorId: string): string => `${visitorId.slice(0, 8)}…`;

async function timed(
  client: pg.PoolClient,
  sql: string,
  params: unknown[]
): Promise<{ rows: LockerRow[]; dbMs: number }> {
  const start = performance.now();
  const result = await client.query<LockerRow>(sql, params);
  return { rows: result.rows, dbMs: Number((performance.now() - start).toFixed(2)) };
}

function toResponse(row: LockerRow, demo: LockerDemo): LockerResponse {
  return {
    nickname: row.nickname,
    carColor: row.car_color,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    demo,
  };
}

export async function saveLocker(
  pool: pg.Pool,
  visitorId: string,
  input: LockerRequest
): Promise<LockerResponse> {
  return withVisitor(pool, visitorId, async (client) => {
    const { rows, dbMs } = await timed(client, UPSERT_LOCKER_SQL, [
      visitorId,
      input.nickname,
      input.carColor,
    ]);
    const demo = {
      sql: UPSERT_LOCKER_SQL,
      params: [redact(visitorId), input.nickname, input.carColor],
      dbMs,
    };
    return toResponse(rows[0] as LockerRow, demo);
  });
}

export async function findLocker(pool: pg.Pool, visitorId: string): Promise<LockerResponse | null> {
  return withVisitor(pool, visitorId, async (client) => {
    const { rows, dbMs } = await timed(client, SELECT_LOCKER_SQL, [visitorId]);
    const demo = { sql: SELECT_LOCKER_SQL, params: [redact(visitorId)], dbMs };
    return rows[0] ? toResponse(rows[0], demo) : null;
  });
}

/** Runs the same SELECT for ANOTHER id while the RLS context is the caller's. Returns only the row count. */
export async function peekLocker(
  pool: pg.Pool,
  callerId: string,
  otherVisitorId: string
): Promise<{ rowsReturned: number; demo: LockerDemo }> {
  return withVisitor(pool, callerId, async (client) => {
    const { rows, dbMs } = await timed(client, SELECT_LOCKER_SQL, [otherVisitorId]);
    return {
      rowsReturned: rows.length,
      demo: { sql: SELECT_LOCKER_SQL, params: [redact(otherVisitorId)], dbMs },
    };
  });
}

export async function checkDatabase(pool: pg.Pool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
