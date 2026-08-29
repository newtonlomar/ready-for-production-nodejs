import { describe, expect, it, vi } from 'vitest';
import { cacheAside, type Cache } from './cache-aside.js';

describe('cacheAside', () => {
  it('returns cached data without calling the loader', async () => {
    const cache: Cache = { get: vi.fn().mockResolvedValue('{"id":"1"}'), set: vi.fn() };
    const load = vi.fn();
    await expect(cacheAside(cache, 'key', 60, load)).resolves.toEqual({ id: '1' });
    expect(load).not.toHaveBeenCalled();
  });

  it('returns source data when Redis is unavailable', async () => {
    const cache: Cache = {
      get: vi.fn().mockRejectedValue(new Error('offline')),
      set: vi.fn().mockRejectedValue(new Error('offline')),
    };
    await expect(cacheAside(cache, 'key', 60, async () => ({ id: '1' }))).resolves.toEqual({
      id: '1',
    });
  });
});
