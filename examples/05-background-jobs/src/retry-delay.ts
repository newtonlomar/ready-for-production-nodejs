export interface RetryDelayOptions {
  maximumMs?: number;
  /** Full jitter: when set, the delay is random() * the capped backoff. Inject for tests. */
  random?: () => number;
}

export function retryDelay(
  attempt: number,
  { maximumMs = 30_000, random }: RetryDelayOptions = {}
): number {
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error('Attempt must be positive');
  const ceiling = Math.min(1_000 * 2 ** (attempt - 1), maximumMs);
  return random ? Math.floor(random() * ceiling) : ceiling;
}
