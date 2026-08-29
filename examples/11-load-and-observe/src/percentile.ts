export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length || p < 0 || p > 1) throw new Error('Invalid sample');
  return sorted[Math.ceil(p * sorted.length) - 1]!;
}
