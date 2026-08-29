export function retryDelay(attempt: number, maximumMs = 30_000): number {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error('Attempt must be positive');
  return Math.min(1_000 * 2 ** (attempt - 1), maximumMs);
}
