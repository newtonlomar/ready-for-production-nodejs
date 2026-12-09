import { describe, expect, it, jest } from '@jest/globals';
import type pg from 'pg';
import { withVisitor } from './pool.js';

function fakePool(failOn: string | null) {
  const release = jest.fn<(destroy?: boolean) => void>();
  const client = {
    query: jest.fn(async (sql: string) => {
      if (sql === failOn) throw new Error(`${sql} failed`);
      return { rows: [] };
    }),
    release,
  };
  const pool = { connect: async () => client } as unknown as pg.Pool;
  return { pool, release };
}

describe('withVisitor connection hygiene', () => {
  it('returns a healthy connection to the pool after a rolled back error', async () => {
    const { pool, release } = fakePool(null);
    await expect(
      withVisitor(pool, 'v', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(release).toHaveBeenCalledWith(false);
  });

  it('destroys the connection when ROLLBACK itself fails', async () => {
    const { pool, release } = fakePool('ROLLBACK');
    await expect(
      withVisitor(pool, 'v', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(release).toHaveBeenCalledWith(true);
  });
});
