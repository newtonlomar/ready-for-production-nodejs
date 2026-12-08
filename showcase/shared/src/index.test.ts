import { describe, expect, it } from '@jest/globals';
import {
  apiErrorSchema,
  gateResponseSchema,
  ticketRequestSchema,
  ticketResponseSchema,
} from './index.js';

const parseName = (visitorName: string) =>
  ticketRequestSchema.safeParse({ visitorName, rideCount: 1 });

describe('ticketRequestSchema', () => {
  it.each(['Ana', 'João', 'Zoë', "O'Brien", 'Mary-Jane', 'Dr. Who', 'Ñandú Pérez'])(
    'accepts %s',
    (name) => {
      expect(parseName(name).success).toBe(true);
    }
  );

  it('trims and NFC-normalizes the name', () => {
    const result = parseName('  João  ');
    expect(result.success && result.data.visitorName).toBe('João');
  });

  it.each(['<script>', 'a', '', '   ', 'Ana 🎢', 'x'.repeat(25), '1234', '-Ana', "Ana'; DROP"])(
    'rejects %j',
    (name) => {
      expect(parseName(name).success).toBe(false);
    }
  );

  it('accepts exactly 24 characters', () => {
    expect(parseName('a'.repeat(24)).success).toBe(true);
  });

  it.each([0, 11, 1.5, '3', null])('rejects rideCount %j', (rideCount) => {
    expect(ticketRequestSchema.safeParse({ visitorName: 'Ana', rideCount }).success).toBe(false);
  });

  it('accepts rideCount bounds', () => {
    expect(ticketRequestSchema.safeParse({ visitorName: 'Ana', rideCount: 1 }).success).toBe(true);
    expect(ticketRequestSchema.safeParse({ visitorName: 'Ana', rideCount: 10 }).success).toBe(true);
  });
});

describe('ticketResponseSchema', () => {
  it('accepts a valid ticket and rejects a bad id', () => {
    const ticket = {
      id: '3f2b8a52-6f0e-4b8e-9a43-8a7c5d1e2f10',
      visitorName: 'Ana',
      rideCount: 2,
      issuedAt: new Date().toISOString(),
    };
    expect(ticketResponseSchema.safeParse(ticket).success).toBe(true);
    expect(ticketResponseSchema.safeParse({ ...ticket, id: 'nope' }).success).toBe(false);
  });
});

describe('gateResponseSchema', () => {
  const gate = { protocol: 'https', tlsVersion: 'TLSv1.3', httpVersion: '2', headers: {} };

  it('accepts whitelisted headers and null tlsVersion', () => {
    const result = gateResponseSchema.safeParse({
      ...gate,
      tlsVersion: null,
      headers: { 'x-frame-options': 'SAMEORIGIN' },
    });
    expect(result.success).toBe(true);
  });

  it('rejects headers outside the whitelist', () => {
    expect(gateResponseSchema.safeParse({ ...gate, headers: { cookie: 'secret' } }).success).toBe(
      false
    );
  });
});

describe('apiErrorSchema', () => {
  it('accepts an error with and without details', () => {
    expect(apiErrorSchema.safeParse({ error: { code: 'X', message: 'y' } }).success).toBe(true);
    expect(
      apiErrorSchema.safeParse({
        error: { code: 'X', message: 'y', details: [{ path: 'a.b', message: 'bad' }] },
      }).success
    ).toBe(true);
  });

  it('rejects a malformed error', () => {
    expect(apiErrorSchema.safeParse({ error: { code: 'X' } }).success).toBe(false);
  });
});
