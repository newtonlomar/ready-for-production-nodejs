import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import {
  PARK_EVENTS_CHANNEL,
  RIDE_GROUP,
  RIDE_STREAM,
  type RideEvent,
  rideChannel,
  rideEventSchema,
  rideKey,
} from '@rfp-park/shared';
import { createClient } from 'redis';
import { type Consumer, MAX_DELIVERIES, startConsumer } from './consumer.js';
import { type RedisClient, redisRideStore } from './redis-store.js';

const redisUrl = process.env.PARK_TEST_REDIS_URL;
const suite = redisUrl ? describe : describe.skip;
if (!redisUrl) console.warn('Skipping worker integration tests: set PARK_TEST_REDIS_URL.');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = { info: () => undefined, warn: () => undefined, error: () => undefined };

suite('worker consumer (real Redis)', () => {
  let reader: RedisClient;
  let writer: RedisClient;
  let admin: RedisClient;
  let subscriber: RedisClient;
  const consumers: Consumer[] = [];

  const connect = async (): Promise<RedisClient> => {
    const client = createClient({ url: redisUrl as string }) as unknown as RedisClient;
    await client.connect();
    return client;
  };
  /** What the API does when it accepts a ride: state first, then the job. */
  async function enqueue(rideId: string = randomUUID(), status = 'queued'): Promise<string> {
    await admin.hSet(rideKey(rideId), { visitor: 'a'.repeat(16), status, seq: '1' });
    await admin.xAdd(RIDE_STREAM, '*', {
      rideId,
      visitor: 'a'.repeat(16),
      createdAt: new Date().toISOString(),
    });
    return rideId;
  }
  const fastContext = (store = redisRideStore(writer), random?: () => number) => ({
    store,
    workerId: 'test-worker',
    sleep: async (ms: number): Promise<void> => {
      await sleep(Math.min(ms, 20));
    },
    ...(random ? { random } : {}),
  });
  const start = (name: string, staleMs = 30_000, random?: () => number): Consumer => {
    const consumer = startConsumer({
      reader,
      context: { ...fastContext(undefined, random), workerId: name },
      consumerName: name,
      staleMs,
      blockMs: 200,
      claimEveryMs: 100,
      log: quiet,
    });
    consumers.push(consumer);
    return consumer;
  };
  async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await sleep(50);
    }
    throw new Error('timeout');
  }

  beforeAll(async () => {
    [reader, writer, admin, subscriber] = await Promise.all([
      connect(),
      connect(),
      connect(),
      connect(),
    ]);
  });
  beforeEach(async () => {
    await Promise.all(consumers.splice(0).map((c) => c.stop()));
    await admin.flushDb();
  });
  afterAll(async () => {
    await Promise.all(consumers.splice(0).map((c) => c.stop()));
    await Promise.all([reader, writer, admin, subscriber].map((c) => c?.quit()));
  });

  it('enqueue -> worker -> events end with done; the entry leaves the stream; ride-done is announced', async () => {
    const rideId = randomUUID();
    const events: RideEvent[] = [];
    const parkEvents: string[] = [];
    await subscriber.subscribe(rideChannel(rideId), (m) =>
      events.push(rideEventSchema.parse(JSON.parse(m)))
    );
    await subscriber.subscribe(PARK_EVENTS_CHANNEL, (m) => parkEvents.push(m));
    await enqueue(rideId);
    start(
      'worker-a',
      30_000,
      (() => {
        const rolls = [0, 0.1, 0, 0.9];
        return () => rolls.shift() ?? 0.9;
      })()
    );
    await waitFor(async () => events.some((e) => e.type === 'done'));
    expect(events.map((e) => e.type)).toEqual(['picked', 'attempt', 'retry', 'attempt', 'done']);
    expect(events.map((e) => e.seq)).toEqual([2, 3, 4, 5, 6]); // 1 was the API's `queued`
    expect(events[0]).toMatchObject({ workerId: 'worker-a' });
    expect(await admin.hGet(rideKey(rideId), 'status')).toBe('done');
    expect(JSON.parse((await admin.hGet(rideKey(rideId), 'last')) as string).type).toBe('done');
    expect(await admin.ttl(rideKey(rideId))).toBeGreaterThan(800);
    await waitFor(async () => (await admin.xLen(RIDE_STREAM)) === 0);
    expect((await admin.xPending(RIDE_STREAM, RIDE_GROUP)).pending).toBe(0);
    expect(parkEvents.map((m) => JSON.parse(m).kind)).toEqual(['ride-done']);
    expect(Object.keys(JSON.parse(parkEvents[0] as string)).sort()).toEqual(['at', 'kind']);
  }, 20_000);

  it('skips a ride that is already done: acked and deleted, nothing emitted', async () => {
    const rideId = await enqueue(randomUUID(), 'done');
    const events: string[] = [];
    await subscriber.subscribe(rideChannel(rideId), (m) => events.push(m));
    start('worker-b');
    await waitFor(async () => (await admin.xLen(RIDE_STREAM)) === 0);
    await sleep(100);
    expect(events).toEqual([]);
  });

  it('drops a malformed job instead of redelivering it forever', async () => {
    await admin.xAdd(RIDE_STREAM, '*', { rideId: 'not-a-uuid' });
    start('worker-c');
    await waitFor(async () => (await admin.xLen(RIDE_STREAM)) === 0);
  });

  it('XAUTOCLAIM: a ride left pending by a dead consumer is recovered and finished by a live one', async () => {
    const rideId = await enqueue();
    await admin
      .xGroupCreate(RIDE_STREAM, RIDE_GROUP, '0', { MKSTREAM: true })
      .catch(() => undefined);
    const dead = await admin.xReadGroup(
      RIDE_GROUP,
      'dead-worker',
      { key: RIDE_STREAM, id: '>' },
      { COUNT: 1 }
    );
    expect(dead?.[0]?.messages).toHaveLength(1);
    start('live-worker', 400, () => 0.9);
    await waitFor(async () => (await admin.hGet(rideKey(rideId), 'status')) === 'done', 10_000);
    expect(
      JSON.parse((await admin.hGet(rideKey(rideId), 'last')) as string).workerId ?? 'live-worker'
    ).toBe('live-worker');
    await waitFor(async () => (await admin.xLen(RIDE_STREAM)) === 0);
    expect((await admin.xPending(RIDE_STREAM, RIDE_GROUP)).pending).toBe(0);
  }, 20_000);

  it('a job that always throws is given up after MAX_DELIVERIES: failed event, acked and deleted', async () => {
    const rideId = await enqueue();
    const events: RideEvent[] = [];
    await subscriber.subscribe(rideChannel(rideId), (m) =>
      events.push(rideEventSchema.parse(JSON.parse(m)))
    );
    let attempts = 0;
    const broken = {
      ...redisRideStore(writer),
      status: async (): Promise<string | undefined> => {
        attempts += 1;
        throw new Error('deterministic failure');
      },
    };
    const consumer = startConsumer({
      reader,
      context: { ...fastContext(broken), workerId: 'poison-worker' },
      consumerName: 'poison-worker',
      staleMs: 50,
      blockMs: 100,
      claimEveryMs: 100,
      log: quiet,
    });
    consumers.push(consumer);
    await waitFor(async () => (await admin.xLen(RIDE_STREAM)) === 0, 15_000);
    expect(attempts).toBe(MAX_DELIVERIES);
    expect(events.map((e) => e.type)).toEqual(['failed']);
    expect(await admin.hGet(rideKey(rideId), 'status')).toBe('failed');
    expect((await admin.xPending(RIDE_STREAM, RIDE_GROUP)).pending).toBe(0);
  }, 20_000);

  it('graceful stop: finishes the ride in progress, then stops reading', async () => {
    const first = await enqueue();
    const consumer = start('worker-d', 30_000, () => 0.9);
    await waitFor(
      async () =>
        (await admin.hGet(rideKey(first), 'status')) === 'riding' ||
        (await admin.hGet(rideKey(first), 'status')) === 'done'
    );
    await consumer.stop();
    expect(await admin.hGet(rideKey(first), 'status')).toBe('done'); // finished, not abandoned
    const second = await enqueue();
    await sleep(500);
    expect(await admin.hGet(rideKey(second), 'status')).toBe('queued'); // nobody is reading any more
  }, 20_000);

  it('two workers share the line: every ride is ridden exactly once', async () => {
    start('worker-e', 30_000, () => 0.9);
    start('worker-f', 30_000, () => 0.9);
    const ids = await Promise.all([1, 2, 3, 4].map(() => enqueue()));
    await waitFor(async () => (await admin.xLen(RIDE_STREAM)) === 0, 15_000);
    for (const id of ids) {
      expect(await admin.hGet(rideKey(id), 'status')).toBe('done');
      expect(Number(await admin.hGet(rideKey(id), 'seq'))).toBe(4); // queued, picked, attempt, done: once each
    }
  }, 30_000);
});
