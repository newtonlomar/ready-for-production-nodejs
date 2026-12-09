import { randomUUID } from 'node:crypto';
import { describe, expect, it } from '@jest/globals';
import { RIDE_STATE_TTL_SECONDS } from '@rfp-park/shared';
import express from 'express';
import request from 'supertest';
import type { RedisStreams } from '../redis/client.js';
import { FakeRedis } from '../testing/fake-redis.js';
import { createCoasterRouter } from './rides.js';

describe('enqueue ride state', () => {
  it('writes the ride hash and its TTL in ONE command, never hSet then expire separately', async () => {
    const calls: string[] = [];
    const streams = {
      xLen: async () => 0,
      xAdd: async () => '0-1',
      hSet: async () => {
        calls.push('hSet');
        return 0;
      },
      expire: async () => {
        calls.push('expire');
        return true;
      },
      hSetWithTtl: async (_key: string, _fields: unknown, seconds: number) => {
        calls.push(`hSetWithTtl:${seconds}`);
        return [];
      },
    } as unknown as RedisStreams;
    const app = express();
    app.use((req, _res, next) => {
      req.visitorId = randomUUID();
      next();
    });
    app.use(createCoasterRouter({ redis: new FakeRedis(), streams }));

    await request(app).post('/coaster/rides').set('Idempotency-Key', randomUUID()).expect(202);
    expect(calls).toEqual([`hSetWithTtl:${RIDE_STATE_TTL_SECONDS}`]);
  });
});
