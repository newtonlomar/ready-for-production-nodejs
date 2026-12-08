import { describe, expect, it } from '@jest/globals';
import { cacheKey } from './cache-key.js';
describe('cacheKey', () => {
  it('namespaces tenant data', () =>
    expect(cacheKey('tenant-a', 'project', '42')).toBe('v1:tenant-a:project:42'));
  it('rejects delimiter injection', () =>
    expect(() => cacheKey('tenant:a', 'project', '42')).toThrow('invalid'));
});
