import { describe, expect, it } from '@jest/globals';
import { percentile } from './percentile.js';
describe('percentile', () => {
  it('reports a nearest-rank percentile', () =>
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(40));
  it('returns the smallest value for p=0 and the largest for p=1', () => {
    expect(percentile([10, 20, 30, 40], 0)).toBe(10);
    expect(percentile([10, 20, 30, 40], 1)).toBe(40);
  });
  it('rejects non-finite or out-of-range p', () => {
    expect(() => percentile([1, 2, 3], Number.NaN)).toThrow('p must be');
    expect(() => percentile([1, 2, 3], 1.1)).toThrow('p must be');
  });
  it('rejects an empty sample', () => expect(() => percentile([], 0.5)).toThrow('empty'));
});
