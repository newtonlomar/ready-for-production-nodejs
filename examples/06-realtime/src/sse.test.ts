import { describe, expect, it } from '@jest/globals';
import { sseEvent } from './sse.js';
describe('sseEvent', () => {
  it('encodes a framed event', () =>
    expect(sseEvent('project_updated', { id: '1' })).toBe(
      'event: project_updated\ndata: {"id":"1"}\n\n'
    ));
  it('rejects control characters', () =>
    expect(() => sseEvent('bad\nname', {})).toThrow('Invalid'));
});
