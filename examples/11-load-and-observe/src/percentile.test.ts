import { describe, expect, it } from 'vitest';
import { percentile } from './percentile.js';
describe('percentile', () => {
  it('reports a nearest-rank percentile', () =>
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(40));
});
