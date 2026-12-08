import { describe, expect, it } from '@jest/globals';
import { type RideEvent, rideEventSchema } from '@rfp-park/shared';
import { retryDelay } from './retry-delay.js';
import { type EventBody, type RideStore, processRide } from './ride-processor.js';

const job = {
  rideId: '0a1b2c3d-0000-4000-8000-000000000001',
  visitor: 'a'.repeat(16),
  createdAt: new Date().toISOString(),
};

function memoryStore(initial: string | null = 'queued') {
  const events: RideEvent[] = [];
  const park: string[] = [];
  let status: string | undefined = initial ?? undefined;
  const store: RideStore = {
    status: async () => status,
    emit: async (rideId, body: EventBody) => {
      const event = rideEventSchema.parse({
        ...body,
        rideId,
        seq: events.length + 2,
        at: new Date().toISOString(),
      });
      events.push(event);
      if (event.type === 'done' || event.type === 'failed') status = event.type;
    },
    parkEvent: async (kind) => {
      park.push(kind);
    },
  };
  return { store, events, park };
}

/** Deterministic: the sequence of random() answers, then 0.99 forever (never fails). */
const rolls = (...values: number[]) => {
  const queue = [...values];
  return () => queue.shift() ?? 0.99;
};
const slept: number[] = [];
const sleep = async (ms: number) => void slept.push(ms);

describe('retryDelay (same as examples/05)', () => {
  it('doubles from one second and is capped', () => {
    expect([1, 2, 3, 4].map((n) => retryDelay(n))).toEqual([1_000, 2_000, 4_000, 8_000]);
    expect(retryDelay(20)).toBe(30_000);
    expect(() => retryDelay(0)).toThrow();
  });
});

describe('processRide', () => {
  it('rides once: picked, attempt ok, done, and announces ride-done', async () => {
    const { store, events, park } = memoryStore();
    // roll 1 = ride duration, roll 2 = failure check (0.9 >= 0.3: success)
    const outcome = await processRide(
      { store, workerId: 'w1', random: rolls(0.5, 0.9), sleep },
      job
    );
    expect(outcome).toBe('done');
    expect(events.map((e) => e.type)).toEqual(['picked', 'attempt', 'done']);
    expect(events[0]).toMatchObject({ workerId: 'w1' });
    expect(events[1]).toMatchObject({ n: 1, ok: true });
    expect(park).toEqual(['ride-done']);
  });

  it('a failed first attempt shows a retry with backoff, then succeeds', async () => {
    const { store, events } = memoryStore();
    slept.length = 0;
    const outcome = await processRide(
      { store, workerId: 'w1', random: rolls(0, 0.1, 0, 0.9), sleep },
      job
    );
    expect(outcome).toBe('done');
    expect(events.map((e) => e.type)).toEqual(['picked', 'attempt', 'retry', 'attempt', 'done']);
    expect(events[1]).toMatchObject({ n: 1, ok: false, reason: 'safety bar check failed' });
    expect(events[2]).toMatchObject({ delayMs: 1_000 });
    expect(slept).toEqual([1_200, 1_000, 1_200]); // ride, backoff, ride (random()=0 gives the 1.2 s minimum)
    expect(events[4]).toMatchObject({ type: 'done', result: 'Ride complete after 2 attempts' });
  });

  it('gives up after 3 attempts with a failed event', async () => {
    const { store, events, park } = memoryStore();
    const outcome = await processRide(
      { store, workerId: 'w1', random: rolls(0, 0, 0, 0, 0, 0), sleep, backoff: () => 1 },
      job
    );
    expect(outcome).toBe('failed');
    expect(events.map((e) => e.type)).toEqual([
      'picked',
      'attempt',
      'retry',
      'attempt',
      'retry',
      'attempt',
      'failed',
    ]);
    expect(events.at(-1)).toMatchObject({ type: 'failed', attempts: 3 });
    expect(park).toEqual([]);
  });

  it('is idempotent: a finished ride is skipped, a vanished one dropped, nothing is emitted', async () => {
    for (const status of ['done', 'failed', null]) {
      const { store, events, park } = memoryStore(status);
      expect(await processRide({ store, workerId: 'w1', sleep }, job)).toBe('skipped');
      expect(events).toEqual([]);
      expect(park).toEqual([]);
    }
  });

  it('processing the same job twice emits done once', async () => {
    const { store, events } = memoryStore();
    const context = { store, workerId: 'w1', random: rolls(0.5, 0.9), sleep };
    expect(await processRide(context, job)).toBe('done');
    expect(await processRide(context, job)).toBe('skipped');
    expect(events.filter((e) => e.type === 'done')).toHaveLength(1);
  });
});
