import { randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_HEADER,
  RIDE_QUEUE_CAP,
  RIDE_STATE_TTL_SECONDS,
  RIDE_STREAM,
  type RideEnqueueResponse,
  type RideEvent,
  idempotencyKeySchema,
  isTerminalRideEvent,
  rideChannel,
  rideEventSchema,
  rideKey,
} from '@rfp-park/shared';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { sendError } from '../http.js';
import { cacheKey, hashSegment } from '../redis/cache-key.js';
import type { RedisLike, RedisStreams } from '../redis/client.js';
import { consume } from '../redis/rate-limit.js';
import { OpenCounter, openSse } from '../sse.js';

const IDEMPOTENCY_TTL_SECONDS = 10 * 60;
export const RIDES_PER_MINUTE = 5;
export const MAX_STREAMS_PER_VISITOR = 3;
/** Per client IP: the visitor cookie is free to rotate. Generous for shared NAT. */
export const MAX_STREAMS_PER_IP = 10;

/** Key remembering which ride an Idempotency-Key produced, per visitor so one visitor can not probe another's keys. */
export function idempotencyRedisKey(visitorHash: string, key: string): string {
  return cacheKey('park', `idem-${visitorHash}`, key);
}

/** Parses the header. A missing or malformed key is a client error: the whole point is that retries are safe. */
export function readIdempotencyKey(request: Request): string | null {
  const parsed = idempotencyKeySchema.safeParse(request.get(IDEMPOTENCY_HEADER)?.trim());
  return parsed.success ? parsed.data.toLowerCase() : null;
}

/** Parses a ride event from the hash or the channel; anything unexpected is dropped, never forwarded. */
export function parseRideEvent(raw: string | undefined): RideEvent | null {
  if (!raw) return null;
  try {
    const parsed = rideEventSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface CoasterDependencies {
  redis: RedisLike | undefined;
  streams: RedisStreams | undefined;
}

const rideParams = z.object({ rideId: z.uuid() });

export function createCoasterRouter(deps: CoasterDependencies): Router {
  const router = Router();
  /** Open SSE streams in THIS process: per visitor, and per visitor+ride. (A per-replica cap, documented.) */
  const openByVisitor = new OpenCounter();
  const openByIp = new OpenCounter();
  const openRides = new Set<string>();

  const unavailable = (response: Parameters<typeof sendError>[0]): void =>
    sendError(response, 503, {
      code: 'QUEUE_UNAVAILABLE',
      message: 'The roller coaster is closed for maintenance',
    });

  router.post('/coaster/rides', async (request, response) => {
    response.set('Cache-Control', 'no-store');
    const key = readIdempotencyKey(request);
    if (!key) {
      return sendError(response, 400, {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: `Send a ${IDEMPOTENCY_HEADER} header with a UUID, so a retry never boards a second ride`,
      });
    }
    const { redis, streams } = deps;
    if (!redis || !streams) return unavailable(response);
    const visitorHash = hashSegment(request.visitorId);
    const idemKey = idempotencyRedisKey(visitorHash, key);

    try {
      // Replay first: a retried request must get the original answer even if the visitor is now over the limit.
      const existing = await redis.get(idemKey);
      if (existing) {
        const body: RideEnqueueResponse = {
          rideId: existing,
          position: Math.max(0, await streams.xLen(RIDE_STREAM)),
          duplicate: true,
        };
        return response.status(202).json(body);
      }

      const limit = await consume(
        redis,
        cacheKey('park', 'rl-ride', visitorHash),
        RIDES_PER_MINUTE,
        60
      );
      if (!limit.allowed) {
        response.set('Retry-After', String(limit.resetSeconds));
        return sendError(response, 429, {
          code: 'RATE_LIMITED',
          message: `The line is closed for you for ${limit.resetSeconds} seconds`,
        });
      }

      // Backpressure at the door: the worker removes finished rides, so the stream length is the backlog.
      // Refusing early (with Retry-After) beats an unbounded queue that grows until Redis runs out of memory.
      if ((await streams.xLen(RIDE_STREAM)) > RIDE_QUEUE_CAP) {
        response.set('Retry-After', '5');
        return sendError(response, 503, {
          code: 'QUEUE_FULL',
          message: 'The line is too long right now: try again in a few seconds',
        });
      }

      const rideId = randomUUID();
      // SET NX is the atomic "first one wins": two concurrent requests with the same key can not both enqueue.
      const won = await redis.set(idemKey, rideId, { NX: true, EX: IDEMPOTENCY_TTL_SECONDS });
      if (won === null) {
        const body: RideEnqueueResponse = {
          rideId: (await redis.get(idemKey)) ?? rideId,
          position: await streams.xLen(RIDE_STREAM),
          duplicate: true,
        };
        return response.status(202).json(body);
      }

      try {
        const now = new Date().toISOString();
        const queued: RideEvent = {
          type: 'queued',
          rideId,
          seq: 1,
          at: now,
          position: (await streams.xLen(RIDE_STREAM)) + 1,
        };
        // State first, job second: by the time a worker can pick the ride, its status already exists.
        await streams.hSet(rideKey(rideId), {
          visitor: visitorHash,
          status: 'queued',
          seq: '1',
          last: JSON.stringify(queued),
        });
        await streams.expire(rideKey(rideId), RIDE_STATE_TTL_SECONDS);
        await streams.xAdd(RIDE_STREAM, { rideId, visitor: visitorHash, createdAt: now });
        const body: RideEnqueueResponse = {
          rideId,
          position: queued.type === 'queued' ? queued.position : 0,
          duplicate: false,
        };
        return response.status(202).json(body);
      } catch (error) {
        await redis.del(idemKey).catch(() => undefined); // nothing was queued: let the client retry the key
        throw error;
      }
    } catch (error) {
      request.log.error({ err: error }, 'enqueue failed');
      return unavailable(response);
    }
  });

  router.get('/coaster/rides/:rideId/events', async (request, response) => {
    const { rideId } = rideParams.parse(request.params);
    const { streams } = deps;
    if (!streams) return unavailable(response);
    const visitorHash = hashSegment(request.visitorId);

    let state: Record<string, string>;
    try {
      state = await streams.hGetAll(rideKey(rideId));
    } catch {
      return unavailable(response);
    }
    // Same 404 for "no such ride" and "somebody else's ride": a ride id is not a capability.
    if (state.visitor !== visitorHash) {
      return sendError(response, 404, { code: 'RIDE_NOT_FOUND', message: 'No such ride' });
    }

    const streamKey = `${visitorHash}:${rideId}`;
    const ip = request.ip ?? 'unknown';
    if (
      openRides.has(streamKey) ||
      openByVisitor.count(visitorHash) >= MAX_STREAMS_PER_VISITOR ||
      openByIp.count(ip) >= MAX_STREAMS_PER_IP
    ) {
      return sendError(response, 429, {
        code: 'TOO_MANY_STREAMS',
        message: 'You already have this ride open, or too many streams',
      });
    }
    openRides.add(streamKey);
    openByVisitor.increment(visitorHash);
    openByIp.increment(ip);

    let lastSeq = 0;
    let subscribed = false;
    const forward = (event: RideEvent): void => {
      if (event.seq <= lastSeq) return; // already sent (state read and live message can overlap)
      lastSeq = event.seq;
      sse.send(event.type, event, event.seq);
      if (isTerminalRideEvent(event)) sse.close();
    };
    const listener = (message: string): void => {
      const event = parseRideEvent(message);
      if (event) forward(event);
    };
    const sse = openSse(request, response, () => {
      openRides.delete(streamKey);
      openByVisitor.decrement(visitorHash);
      openByIp.decrement(ip);
      if (subscribed)
        void streams.unsubscribe(rideChannel(rideId), listener).catch(() => undefined);
    });

    try {
      // Subscribe BEFORE reading the state: an event published in between is delivered live and deduped by seq.
      await streams.subscribe(rideChannel(rideId), listener);
      subscribed = true;
      if (sse.closed) {
        void streams.unsubscribe(rideChannel(rideId), listener).catch(() => undefined);
        return;
      }
      const current = parseRideEvent((await streams.hGetAll(rideKey(rideId))).last);
      if (current) forward(current);
    } catch {
      sse.send('error', { code: 'STREAM_UNAVAILABLE' });
      sse.close();
    }
  });

  return router;
}
