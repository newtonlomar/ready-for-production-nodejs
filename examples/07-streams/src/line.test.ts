import { describe, expect, it } from '@jest/globals';
import { safeLine } from './line.js';
describe('safeLine', () => {
  it('removes record injection', () => expect(safeLine('a\nb\r')).toBe('ab'));
});
