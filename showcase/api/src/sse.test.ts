import { describe, expect, it } from '@jest/globals';
import { parseRideEvent, readIdempotencyKey } from './coaster/rides.js';
import { sseEvent, sseHeartbeat } from './sse.js';
import type { Request } from 'express';

describe('SSE formatting', () => {
  it('formats a named event with an id and JSON data on one line', () => {
    expect(sseEvent('done', { a: 1 }, 7)).toBe('id: 7\nevent: done\ndata: {"a":1}\n\n');
    expect(sseEvent('visitors', { online: 2 })).toBe('event: visitors\ndata: {"online":2}\n\n');
  });
  it('can not be broken out of by newlines in data or ids, and rejects odd event names', () => {
    const framed = sseEvent('retry', { text: 'a\n\nevent: evil' }, 'x\ny');
    expect(framed.split('\n\n')).toHaveLength(2); // exactly one frame (plus the empty tail)
    expect(framed).toContain('id: xy\n');
    expect(() => sseEvent('bad name', {})).toThrow();
    expect(() => sseEvent('a\nb', {})).toThrow();
  });
  it('heartbeat is a comment', () => {
    expect(sseHeartbeat.startsWith(':')).toBe(true);
  });
});

describe('idempotency key and ride event parsing', () => {
  const fake = (value: string | undefined) => ({ get: () => value }) as unknown as Request;
  it('accepts a UUID (lowercased) and refuses everything else', () => {
    expect(readIdempotencyKey(fake('0A1B2C3D-0000-4000-8000-000000000001'))).toBe(
      '0a1b2c3d-0000-4000-8000-000000000001'
    );
    expect(readIdempotencyKey(fake(undefined))).toBeNull();
    expect(readIdempotencyKey(fake('not-a-uuid'))).toBeNull();
    expect(readIdempotencyKey(fake('1; DROP TABLE x'))).toBeNull();
  });
  it('drops malformed events instead of forwarding them', () => {
    const ok = {
      type: 'picked',
      rideId: '0a1b2c3d-0000-4000-8000-000000000001',
      seq: 2,
      at: new Date().toISOString(),
      workerId: 'w1',
    };
    expect(parseRideEvent(JSON.stringify(ok))).toEqual(ok);
    expect(parseRideEvent(JSON.stringify({ ...ok, seq: 0 }))).toBeNull();
    expect(parseRideEvent('{')).toBeNull();
    expect(parseRideEvent(undefined)).toBeNull();
  });
});
