import { RIDE_GROUP, RIDE_STREAM, type RideJob, rideJobSchema } from '@rfp-park/shared';
import type { RedisClient } from './redis-store.js';
import { type RideContext, processRide } from './ride-processor.js';

export interface ConsumerOptions {
  /** Connection used for the blocking XREADGROUP (and the other stream commands). */
  reader: RedisClient;
  context: RideContext;
  consumerName: string;
  staleMs: number;
  blockMs?: number;
  /** How often to look for crashed workers' pending rides. */
  claimEveryMs?: number;
  log: {
    info(fields: Record<string, unknown>, message: string): void;
    warn(fields: Record<string, unknown>, message: string): void;
    error(fields: Record<string, unknown>, message: string): void;
  };
}

export interface Consumer {
  /** Stops reading new rides, lets the current ride finish, then resolves. */
  stop(): Promise<void>;
  /** Milliseconds timestamp of the last loop turn: the health check reads it. */
  lastBeat(): number;
}

type Entry = { id: string; message: Record<string, string> };

/** A job whose processing keeps throwing is given up on after this many deliveries (first read + claims). */
export const MAX_DELIVERIES = 5;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function startConsumer(options: ConsumerOptions): Consumer {
  const { reader, context, consumerName, staleMs, log } = options;
  const blockMs = options.blockMs ?? 2_000;
  const claimEveryMs = options.claimEveryMs ?? 10_000;
  let stopping = false;
  let beat = Date.now();

  /** Ack AND delete: the API sizes the queue by XLEN, so finished entries must leave the stream. */
  async function finish(id: string): Promise<void> {
    await reader.xAck(RIDE_STREAM, RIDE_GROUP, id);
    await reader.xDel(RIDE_STREAM, id);
  }

  /** Times Redis has delivered this entry (XREADGROUP = 1, every XAUTOCLAIM +1). */
  async function deliveryCount(id: string): Promise<number> {
    const [info] = await reader.xPendingRange(RIDE_STREAM, RIDE_GROUP, id, id, 1);
    return info?.deliveriesCounter ?? 0;
  }

  /** Poison job: emit the terminal `failed` event, then ack + delete so it is not redelivered forever. */
  async function giveUpIfExhausted(id: string, job: RideJob): Promise<void> {
    try {
      const deliveries = await deliveryCount(id);
      if (deliveries < MAX_DELIVERIES) return;
      log.warn({ rideId: job.rideId, deliveries }, 'ride failed on every delivery, giving up');
      await context.store.emit(job.rideId, {
        type: 'failed',
        reason: 'the ride could not be processed',
        attempts: deliveries,
      });
      await finish(id);
    } catch (error) {
      // Redis hiccup: stay pending, the next claim tries again.
      log.error({ rideId: job.rideId, err: error }, 'could not give up on a failing ride');
    }
  }

  async function handle(entry: Entry, claimed: boolean): Promise<void> {
    const parsed = rideJobSchema.safeParse(entry.message);
    if (!parsed.success) {
      log.warn({ entryId: entry.id }, 'dropping a malformed job');
      await finish(entry.id); // a poison message must not be redelivered forever
      return;
    }
    const job: RideJob = parsed.data;
    log.info({ rideId: job.rideId, claimed }, claimed ? 'claimed a stale ride' : 'ride picked');
    try {
      const outcome = await processRide(context, job);
      log.info({ rideId: job.rideId, outcome }, 'ride finished');
    } catch (error) {
      // Not acked on purpose: the entry stays pending and is claimed again after STALE_MS, up to MAX_DELIVERIES.
      log.error({ rideId: job.rideId, err: error }, 'ride processing failed, left pending');
      await giveUpIfExhausted(entry.id, job);
      return;
    }
    await finish(entry.id);
  }

  async function claimStale(): Promise<void> {
    let cursor = '0-0';
    do {
      const result = await reader.xAutoClaim(
        RIDE_STREAM,
        RIDE_GROUP,
        consumerName,
        staleMs,
        cursor,
        {
          COUNT: 5,
        }
      );
      cursor = result.nextId;
      for (const entry of result.messages) {
        if (entry && !stopping) await handle(entry as Entry, true);
      }
    } while (cursor !== '0-0' && !stopping);
  }

  async function run(): Promise<void> {
    while (!stopping) {
      try {
        // MKSTREAM + id '0': the group sees entries added before the worker first started. BUSYGROUP = exists.
        await reader
          .xGroupCreate(RIDE_STREAM, RIDE_GROUP, '0', { MKSTREAM: true })
          .catch((error: Error) => {
            if (!String(error.message).includes('BUSYGROUP')) throw error;
          });
        break;
      } catch (error) {
        log.error({ err: error }, 'could not create the consumer group, retrying');
        beat = Date.now();
        await pause(1_000);
      }
    }
    let lastClaim = 0;
    while (!stopping) {
      beat = Date.now();
      try {
        if (Date.now() - lastClaim >= claimEveryMs) {
          lastClaim = Date.now();
          await claimStale();
        }
        if (stopping) break;
        const read = await reader.xReadGroup(
          RIDE_GROUP,
          consumerName,
          { key: RIDE_STREAM, id: '>' },
          { COUNT: 1, BLOCK: blockMs }
        );
        for (const stream of read ?? []) {
          for (const entry of stream.messages) await handle(entry as Entry, false);
        }
      } catch (error) {
        log.error({ err: error }, 'consumer loop error');
        await pause(1_000);
      }
    }
  }

  const running = run();
  return {
    async stop() {
      stopping = true;
      await running;
    },
    lastBeat: () => beat,
  };
}
