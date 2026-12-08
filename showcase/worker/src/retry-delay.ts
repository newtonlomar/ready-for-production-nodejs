/**
 * Exponential backoff, same function as examples/05-background-jobs/src/retry-delay.ts:
 * 1 s, 2 s, 4 s ... capped. (Copied: the examples are teaching workspaces, not libraries.)
 */
export function retryDelay(attempt: number, maximumMs = 30_000): number {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error('Attempt must be positive');
  return Math.min(1_000 * 2 ** (attempt - 1), maximumMs);
}
