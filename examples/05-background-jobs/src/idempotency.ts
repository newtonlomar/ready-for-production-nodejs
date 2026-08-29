export class IdempotencyGuard {
  private readonly completed = new Set<string>();

  async run<T>(key: string, action: () => Promise<T>): Promise<{ replayed: boolean; value?: T }> {
    if (this.completed.has(key)) return { replayed: true };
    const value = await action();
    this.completed.add(key);
    return { replayed: false, value };
  }
}
