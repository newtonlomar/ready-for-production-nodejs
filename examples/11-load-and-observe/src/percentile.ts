/**
 * Nearest-rank percentile. `sorted` must already be in ascending order.
 * `p` is a fraction between 0 and 1 (0.95 means the 95th percentile).
 */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) throw new Error('Cannot compute a percentile of an empty sample');
  if (!Number.isFinite(p) || p < 0 || p > 1) throw new Error('p must be a number from 0 to 1');
  const index = Math.max(Math.ceil(p * sorted.length) - 1, 0);
  return sorted[index]!;
}
