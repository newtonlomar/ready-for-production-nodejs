import { describe, expect, it, jest } from '@jest/globals';
import { IdempotencyGuard } from './idempotency.js';

describe('IdempotencyGuard', () => {
  it('does not run a completed job twice', async () => {
    const guard = new IdempotencyGuard();
    const action = jest.fn<() => Promise<string>>().mockResolvedValue('sent');
    await expect(guard.run('email:123', action)).resolves.toEqual({
      replayed: false,
      value: 'sent',
    });
    await expect(guard.run('email:123', action)).resolves.toEqual({ replayed: true });
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('shares one execution between concurrent calls with the same key', async () => {
    const guard = new IdempotencyGuard();
    const action = jest.fn<() => Promise<string>>().mockResolvedValue('sent');
    const results = await Promise.all([guard.run('email:1', action), guard.run('email:1', action)]);
    expect(action).toHaveBeenCalledTimes(1);
    expect(results.map((result) => result.value)).toEqual(['sent', 'sent']);
  });

  it('allows a retry after a failure', async () => {
    const guard = new IdempotencyGuard();
    const action = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue('sent');
    await expect(guard.run('email:2', action)).rejects.toThrow('boom');
    await expect(guard.run('email:2', action)).resolves.toEqual({ replayed: false, value: 'sent' });
    expect(action).toHaveBeenCalledTimes(2);
  });
});
