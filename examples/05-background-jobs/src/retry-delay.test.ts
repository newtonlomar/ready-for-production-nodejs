import { describe, expect, it } from '@jest/globals';
import { retryDelay } from './retry-delay.js';
describe('retryDelay', () => {
  it('backs off and caps retries', () => {
    expect(retryDelay(1)).toBe(1000);
    expect(retryDelay(10)).toBe(30_000);
    expect(retryDelay(10, { maximumMs: 5_000 })).toBe(5_000);
  });
  it('applies full jitter within the capped backoff', () => {
    expect(retryDelay(3, { random: () => 0 })).toBe(0);
    expect(retryDelay(3, { random: () => 0.5 })).toBe(2_000);
    expect(retryDelay(10, { random: () => 0.999 })).toBeLessThan(30_000);
  });
});
