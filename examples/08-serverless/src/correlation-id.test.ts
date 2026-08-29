import { describe, expect, it } from 'vitest';
import { correlationId } from './correlation-id.js';
describe('correlationId', () => {
  it('preserves a valid incoming ID', () =>
    expect(correlationId({ 'x-request-id': 'request_123' })).toBe('request_123'));
});
