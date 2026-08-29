import { describe, expect, it } from 'vitest';
import { retryDelay } from './retry-delay.js';
describe('retryDelay', () => {
  it('backs off and caps retries', () => {
    expect(retryDelay(1)).toBe(1000);
    expect(retryDelay(10)).toBe(30_000);
  });
});
