import {
  PARK_EVENTS_CHANNEL,
  RIDE_STATE_TTL_SECONDS,
  type RideEvent,
  rideChannel,
  rideEventSchema,
  rideKey,
} from '@rfp-park/shared';
import type { createClient } from 'redis';
import type { RideStore } from './ride-processor.js';

export type RedisClient = ReturnType<typeof createClient>;

/** RideStore over node-redis. Use a connection that is NOT blocked in XREADGROUP. */
export function redisRideStore(client: RedisClient): RideStore {
  return {
    async status(rideId) {
      return (await client.hGet(rideKey(rideId), 'status')) ?? undefined;
    },
    async emit(rideId, body) {
      // HINCRBY is atomic: even two workers touching one ride (a claim race) never produce the same seq.
      const seq = await client.hIncrBy(rideKey(rideId), 'seq', 1);
      const event: RideEvent = rideEventSchema.parse({
        ...body,
        rideId,
        seq,
        at: new Date().toISOString(),
      });
      const status = event.type === 'done' ? 'done' : event.type === 'failed' ? 'failed' : 'riding';
      await client
        .multi()
        .hSet(rideKey(rideId), { status, last: JSON.stringify(event) })
        .expire(rideKey(rideId), RIDE_STATE_TTL_SECONDS)
        .exec();
      // State is stored BEFORE publishing: a subscriber that connects now still reads the same state.
      await client.publish(rideChannel(rideId), JSON.stringify(event));
    },
    async parkEvent(kind) {
      await client.publish(
        PARK_EVENTS_CHANNEL,
        JSON.stringify({ kind, at: new Date().toISOString() })
      );
    },
  };
}
