import { describe, expect, it, vi } from 'vitest';
import { IdempotencyGuard } from './idempotency.js';

describe('IdempotencyGuard', () => {
  it('does not run a completed job twice', async () => {
    const guard = new IdempotencyGuard();
    const action = vi.fn().mockResolvedValue('sent');
    await expect(guard.run('email:123', action)).resolves.toEqual({
      replayed: false,
      value: 'sent',
    });
    await expect(guard.run('email:123', action)).resolves.toEqual({ replayed: true });
    expect(action).toHaveBeenCalledTimes(1);
  });
});
