/**
 * Nearest-rank percentile of an ASCENDING sorted sample, `p` in [0, 1].
 * Same logic as examples/11-load-and-observe/src/percentile.ts, copied so the browser and the API share it.
 */
export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length || p < 0 || p > 1) throw new Error('Invalid sample');
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] as number;
}

/** Convenience for the High Striker: sorts a copy and returns the usual latency percentiles. */
export function latencySummary(samples: readonly number[]): {
  p50: number;
  p95: number;
  p99: number;
  max: number;
} {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: percentile(sorted, 1),
  };
}
