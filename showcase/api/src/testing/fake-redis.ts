import type { RedisLike, RedisMulti } from '../redis/client.js';

/** In-memory stand-in for the commands the park uses, with a controllable clock and an on/off switch. */
export class FakeRedis implements RedisLike {
  now = 1_000_000;
  down = false;
  readonly commands: string[] = [];
  private readonly store = new Map<string, { value: string; expiresAt: number | null }>();

  advance(ms: number): void {
    this.now += ms;
  }

  private guard(command: string): void {
    this.commands.push(command);
    if (this.down) throw new Error('The client is closed');
  }

  private live(key: string): { value: string; expiresAt: number | null } | undefined {
    const entry = this.store.get(key);
    if (entry && entry.expiresAt !== null && entry.expiresAt <= this.now) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  async get(key: string): Promise<string | null> {
    this.guard('GET');
    return this.live(key)?.value ?? null;
  }

  async set(
    key: string,
    value: string,
    options: { EX?: number; PX?: number; NX?: boolean } = {}
  ): Promise<string | null> {
    this.guard('SET');
    if (options.NX && this.live(key)) return null;
    const ttl = options.PX ?? (options.EX === undefined ? null : options.EX * 1000);
    this.store.set(key, { value, expiresAt: ttl === null ? null : this.now + ttl });
    return 'OK';
  }

  async getEx(key: string, seconds: number): Promise<string | null> {
    this.guard('GETEX');
    const entry = this.live(key);
    if (!entry) return null;
    entry.expiresAt = this.now + seconds * 1000;
    return entry.value;
  }

  /** Test helper: keys currently stored (expired ones excluded). */
  keys(): string[] {
    return [...this.store.keys()].filter((key) => this.live(key));
  }

  async del(key: string): Promise<number> {
    this.guard('DEL');
    return this.store.delete(key) ? 1 : 0;
  }

  async pTTL(key: string): Promise<number> {
    this.guard('PTTL');
    return this.pttlNow(key);
  }

  private pttlNow(key: string): number {
    const entry = this.live(key);
    if (!entry) return -2;
    return entry.expiresAt === null ? -1 : entry.expiresAt - this.now;
  }

  async deleteIfEquals(key: string, token: string): Promise<boolean> {
    this.guard('EVAL');
    if (this.live(key)?.value !== token) return false;
    this.store.delete(key);
    return true;
  }

  async ping(): Promise<string> {
    this.guard('PING');
    return 'PONG';
  }

  multi(): RedisMulti {
    const steps: Array<() => unknown> = [];
    const chain: RedisMulti = {
      incr: (key) => {
        steps.push(() => {
          const entry = this.live(key);
          const next = Number(entry?.value ?? 0) + 1;
          this.store.set(key, { value: String(next), expiresAt: entry?.expiresAt ?? null });
          return next;
        });
        return chain;
      },
      expire: (key, seconds, mode) => {
        steps.push(() => {
          const entry = this.live(key);
          if (!entry || (mode === 'NX' && entry.expiresAt !== null)) return 0;
          entry.expiresAt = this.now + seconds * 1000;
          return 1;
        });
        return chain;
      },
      pTTL: (key) => {
        steps.push(() => this.pttlNow(key));
        return chain;
      },
      exec: async () => {
        this.guard('MULTI');
        return steps.map((step) => step());
      },
    };
    return chain;
  }
}
