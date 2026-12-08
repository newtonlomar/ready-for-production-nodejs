import { describe, expect, it } from '@jest/globals';
import { FakeRedis } from '../testing/fake-redis.js';
import { checkRedis, reconnectDelay, type RedisLike } from './client.js';

describe('reconnectDelay', () => {
  it('backs off exponentially and is capped at 2 s', () => {
    expect([0, 1, 2, 3].map(reconnectDelay)).toEqual([50, 100, 200, 400]);
    expect(reconnectDelay(6)).toBe(2_000);
    expect(reconnectDelay(10_000)).toBe(2_000);
  });
});

describe('checkRedis', () => {
  it('is true on PONG, false when absent, failing or hanging', async () => {
    const fake = new FakeRedis();
    expect(await checkRedis(fake)).toBe(true);
    expect(await checkRedis(undefined)).toBe(false);
    fake.down = true;
    expect(await checkRedis(fake)).toBe(false);
    const hanging = { ping: () => new Promise<string>(() => undefined) } as unknown as RedisLike;
    expect(await checkRedis(hanging, 20)).toBe(false);
  });
});
