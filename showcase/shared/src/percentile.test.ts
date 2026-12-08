import { describe, expect, it } from '@jest/globals';
import { latencySummary, percentile } from './percentile.js';

describe('percentile (nearest rank)', () => {
  it('matches the example from examples/11', () => {
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(40);
  });
  it('picks the right rank', () => {
    const sorted = Array.from({ length: 100 }, (_unused, index) => index + 1);
    expect(percentile(sorted, 0.5)).toBe(50);
    expect(percentile(sorted, 0.95)).toBe(95);
    expect(percentile(sorted, 0.99)).toBe(99);
    expect(percentile(sorted, 1)).toBe(100);
    expect(percentile([7], 0.5)).toBe(7);
  });
  it('p = 0 returns the minimum instead of reading before the array', () => {
    expect(percentile([3, 5, 9], 0)).toBe(3);
  });
  it('rejects empty samples and out-of-range p', () => {
    expect(() => percentile([], 0.5)).toThrow();
    expect(() => percentile([1], -0.1)).toThrow();
    expect(() => percentile([1], 1.1)).toThrow();
  });
  it('summarizes an unsorted sample without mutating it', () => {
    const samples = [50, 10, 90, 30, 70];
    expect(latencySummary(samples)).toEqual({ p50: 50, p95: 90, p99: 90, max: 90 });
    expect(samples).toEqual([50, 10, 90, 30, 70]);
  });
});
