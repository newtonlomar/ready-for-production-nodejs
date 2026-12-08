import { RIDE_MAX_ATTEMPTS, type RideEvent, type RideJob } from '@rfp-park/shared';
import { retryDelay } from './retry-delay.js';

/** What the processor needs from Redis. The real one is `redisRideStore`; tests use an in-memory one. */
export interface RideStore {
  /** Current status of the ride hash: undefined when it does not exist (expired or never created). */
  status(rideId: string): Promise<string | undefined>;
  /** Allocates the next seq, stores the event as the ride's latest state, and publishes it live. */
  emit(rideId: string, body: EventBody): Promise<void>;
  /** Anonymous park-wide event (Ferris Wheel). */
  parkEvent(kind: 'ride-done'): Promise<void>;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
export type EventBody = DistributiveOmit<RideEvent, 'rideId' | 'seq' | 'at'>;

export interface RideContext {
  store: RideStore;
  workerId: string;
  /** Random number in [0, 1). Injectable so tests are deterministic. */
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Overrides retry backoff in tests. */
  backoff?: (attempt: number) => number;
  log?: (message: string, fields: Record<string, unknown>) => void;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** First attempt is flaky (30%) so visitors see a retry; later ones rarely fail, so "failed" is possible but rare. */
export const failureProbability = (attempt: number): number => (attempt === 1 ? 0.3 : 0.1);

export type RideOutcome = 'done' | 'failed' | 'skipped';

/**
 * Runs one ride. Idempotent: a ride whose state is already `done` or `failed` is skipped, so a message delivered
 * twice (redelivery after a crash, a claim race) never rides twice and never emits a second `done`.
 */
export async function processRide(context: RideContext, job: RideJob): Promise<RideOutcome> {
  const random = context.random ?? Math.random;
  const sleep = context.sleep ?? wait;
  const backoff = context.backoff ?? retryDelay;
  const log = context.log ?? (() => undefined);
  const { store, workerId } = context;

  const status = await store.status(job.rideId);
  if (status === undefined) {
    log('ride state is gone, dropping the job', { rideId: job.rideId });
    return 'skipped';
  }
  if (status === 'done' || status === 'failed') {
    log('ride already finished, skipping', { rideId: job.rideId, status });
    return 'skipped';
  }

  const startedAt = Date.now();
  await store.emit(job.rideId, { type: 'picked', workerId });

  for (let attempt = 1; attempt <= RIDE_MAX_ATTEMPTS; attempt += 1) {
    await sleep(1_200 + Math.floor(random() * 800)); // the ride itself takes 1.2 to 2.0 s
    if (random() >= failureProbability(attempt)) {
      await store.emit(job.rideId, { type: 'attempt', n: attempt, ok: true });
      await store.emit(job.rideId, {
        type: 'done',
        result: `Ride complete after ${attempt} ${attempt === 1 ? 'attempt' : 'attempts'}`,
        durationMs: Date.now() - startedAt,
      });
      await store.parkEvent('ride-done');
      return 'done';
    }
    await store.emit(job.rideId, {
      type: 'attempt',
      n: attempt,
      ok: false,
      reason: 'safety bar check failed',
    });
    if (attempt < RIDE_MAX_ATTEMPTS) {
      const delayMs = backoff(attempt);
      await store.emit(job.rideId, { type: 'retry', delayMs });
      await sleep(delayMs);
    }
  }
  await store.emit(job.rideId, {
    type: 'failed',
    reason: 'safety bar check failed on every attempt',
    attempts: RIDE_MAX_ATTEMPTS,
  });
  return 'failed';
}
