export class IdempotencyGuard {
  private readonly completed = new Set<string>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  async run<T>(key: string, action: () => Promise<T>): Promise<{ replayed: boolean; value?: T }> {
    if (this.completed.has(key)) return { replayed: true };
    // Concurrent callers with the same key share one execution.
    const running = this.inFlight.get(key);
    if (running) return { replayed: false, value: (await running) as T };

    const promise = action();
    this.inFlight.set(key, promise);
    try {
      const value = await promise;
      this.completed.add(key);
      return { replayed: false, value };
    } finally {
      // On failure the key is not completed, so it can be retried.
      this.inFlight.delete(key);
    }
  }
}
