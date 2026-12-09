import { randomUUID } from 'node:crypto';
import {
  PARK_EVENTS_CHANNEL,
  type ParkEvent,
  type ParkVisitors,
  parkEventSchema,
} from '@rfp-park/shared';
import { Router } from 'express';
import { sendError } from './http.js';
import { cacheKey } from './redis/cache-key.js';
import type { RedisStreams } from './redis/client.js';
import { OpenCounter, openSse } from './sse.js';

export const ONLINE_KEY = cacheKey('park', 'online', 'streams');
/** Global cap of open park streams per replica: each one is a socket and a timer. */
export const MAX_PARK_STREAMS = 500;
/** Per client IP (request.ip honours trust proxy): the visitor cookie is free to rotate, the IP is not. Generous for shared NAT. */
export const MAX_PARK_STREAMS_PER_IP = 20;
export const VISITORS_TICK_MS = 5_000;
/** A connection that missed three ticks is gone (crashed replica): its score is too old and it is pruned. */
const STALE_AFTER_MS = 3 * VISITORS_TICK_MS;

/** Fire and forget: a lost park event is cosmetic, it must never fail the request that caused it. */
export function publishParkEvent(streams: RedisStreams | undefined, kind: ParkEvent['kind']): void {
  if (!streams) return;
  const event: ParkEvent = { kind, at: new Date().toISOString() };
  void streams.publish(PARK_EVENTS_CHANNEL, JSON.stringify(event)).catch(() => undefined);
}

/**
 * Number of live connections across ALL replicas: every open stream keeps one member in a sorted set, scored with
 * its last heartbeat time. Counting = drop the stale members, then ZCARD.
 */
export async function countOnline(
  streams: RedisStreams,
  now: number = Date.now()
): Promise<number> {
  await streams.zRemRangeByScore(ONLINE_KEY, 0, now - STALE_AFTER_MS);
  return streams.zCard(ONLINE_KEY);
}

export function createParkRouter(deps: {
  streams: RedisStreams | undefined;
  tickMs?: number;
}): Router {
  const router = Router();
  const tickMs = deps.tickMs ?? VISITORS_TICK_MS;
  const byVisitor = new Map<string, { close(): void }>();
  const byIp = new OpenCounter();
  let open = 0;

  router.get('/park/events', async (request, response) => {
    const { streams } = deps;
    if (!streams) {
      return sendError(response, 503, {
        code: 'EVENTS_UNAVAILABLE',
        message: 'Events are unavailable',
      });
    }
    if (open >= MAX_PARK_STREAMS && !byVisitor.has(request.visitorId)) {
      response.set('Retry-After', '10');
      return sendError(response, 503, { code: 'TOO_MANY_STREAMS', message: 'The park is full' });
    }
    const ip = request.ip ?? 'unknown';
    if (byIp.count(ip) >= MAX_PARK_STREAMS_PER_IP && !byVisitor.has(request.visitorId)) {
      response.set('Retry-After', '10');
      return sendError(response, 429, {
        code: 'TOO_MANY_STREAMS',
        message: 'Too many streams from your network',
      });
    }
    byVisitor.get(request.visitorId)?.close(); // one stream per visitor: the new one replaces the old

    const connectionId = randomUUID();
    let timer: NodeJS.Timeout | undefined;
    let subscribed = false;
    const listener = (message: string): void => {
      try {
        const event = parkEventSchema.parse(JSON.parse(message));
        sse.send('event', event); // re-serialized from the schema: only kind and at, never a stray field
      } catch {
        /* not ours: ignore */
      }
    };
    const tick = async (): Promise<void> => {
      try {
        await streams.zAdd(ONLINE_KEY, Date.now(), connectionId);
        const body: ParkVisitors = { online: await countOnline(streams) };
        sse.send('visitors', body);
      } catch {
        /* Redis hiccup: skip this beat */
      }
    };
    open += 1;
    byIp.increment(ip);
    const handle = {
      close: (): void => sse.close(),
    };
    byVisitor.set(request.visitorId, handle);
    const sse = openSse(request, response, () => {
      open -= 1;
      byIp.decrement(ip);
      if (byVisitor.get(request.visitorId) === handle) byVisitor.delete(request.visitorId);
      if (timer) clearInterval(timer);
      void streams.zRem(ONLINE_KEY, connectionId).catch(() => undefined);
      if (subscribed)
        void streams.unsubscribe(PARK_EVENTS_CHANNEL, listener).catch(() => undefined);
    });

    try {
      await streams.subscribe(PARK_EVENTS_CHANNEL, listener);
      subscribed = true;
      if (sse.closed) {
        void streams.unsubscribe(PARK_EVENTS_CHANNEL, listener).catch(() => undefined);
        return;
      }
      await tick();
      timer = setInterval(() => void tick(), tickMs);
      if (sse.closed) clearInterval(timer);
    } catch {
      sse.send('error', { code: 'STREAM_UNAVAILABLE' });
      sse.close();
    }
  });

  return router;
}
