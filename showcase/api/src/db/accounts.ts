import type pg from 'pg';
import { withVisitor } from './pool.js';

export type Role = 'guest' | 'vip';

export interface LoginRow {
  accountId: string;
  username: string;
  passwordHash: string;
  role: Role;
}

/** Creates the visitor's account under RLS. Returns null when the username (or this visitor's account) exists. */
export async function createAccount(
  pool: pg.Pool,
  visitorId: string,
  username: string,
  passwordHash: string
): Promise<{ accountId: string; role: Role } | null> {
  try {
    return await withVisitor(pool, visitorId, async (client) => {
      const result = await client.query<{ id: string; role: Role }>(
        'INSERT INTO accounts (visitor_id, username, password_hash) VALUES ($1::uuid, $2, $3) RETURNING id, role',
        [visitorId, username, passwordHash]
      );
      const row = result.rows[0] as { id: string; role: Role };
      return { accountId: row.id, role: row.role };
    });
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return null; // unique_violation
    throw error;
  }
}

/** Finds an account by username across visitors, via the SECURITY DEFINER function (RLS would hide it). */
export async function lookupForLogin(pool: pg.Pool, username: string): Promise<LoginRow | null> {
  const result = await pool.query<{
    account_id: string;
    username: string;
    password_hash: string;
    role: Role;
  }>('SELECT account_id, username, password_hash, role FROM park_login_lookup($1)', [username]);
  const row = result.rows[0];
  return row
    ? {
        accountId: row.account_id,
        username: row.username,
        passwordHash: row.password_hash,
        role: row.role,
      }
    : null;
}

export async function upgradeAccount(pool: pg.Pool, accountId: string): Promise<Role | null> {
  const result = await pool.query<{ park_upgrade_account: Role | null }>(
    'SELECT park_upgrade_account($1::uuid)',
    [accountId]
  );
  return result.rows[0]?.park_upgrade_account ?? null;
}
