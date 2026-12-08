import { describe, expect, it, jest } from '@jest/globals';
import { cacheAside, type Cache } from './cache-aside.js';

describe('cacheAside', () => {
  it('returns cached data without calling the loader', async () => {
    const cache: Cache = {
      get: jest.fn<Cache['get']>().mockResolvedValue('{"id":"1"}'),
      set: jest.fn<Cache['set']>(),
    };
    const load = jest.fn<() => Promise<unknown>>();
    await expect(cacheAside(cache, 'key', 60, load)).resolves.toEqual({ id: '1' });
    expect(load).not.toHaveBeenCalled();
  });

  it('returns source data when Redis is unavailable', async () => {
    const cache: Cache = {
      get: jest.fn<Cache['get']>().mockRejectedValue(new Error('offline')),
      set: jest.fn<Cache['set']>().mockRejectedValue(new Error('offline')),
    };
    await expect(cacheAside(cache, 'key', 60, async () => ({ id: '1' }))).resolves.toEqual({
      id: '1',
    });
  });
});
