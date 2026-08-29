import { describe, expect, it } from 'vitest';
import { safeLine } from './line.js';
describe('safeLine', () => {
  it('removes record injection', () => expect(safeLine('a\nb\r')).toBe('ab'));
});
