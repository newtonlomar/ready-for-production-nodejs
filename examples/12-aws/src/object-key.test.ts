import { describe, expect, it } from '@jest/globals';
import { objectKey } from './object-key.js';
describe('objectKey', () => {
  it('uses a tenant-scoped server key', () =>
    expect(objectKey('tenant_a', '00000000-0000-0000-0000-000000000000')).toContain(
      'tenants/tenant_a/'
    ));
  it('rejects ids that are not canonical lowercase UUIDs', () => {
    expect(() => objectKey('tenant_a', '-'.repeat(36))).toThrow('Invalid');
    expect(() => objectKey('tenant_a', '00000000-0000-0000-0000-00000000000G')).toThrow('Invalid');
    expect(() => objectKey('tenant_a', '00000000-0000-0000-0000-00000000000A')).toThrow('Invalid');
    expect(() => objectKey('tenant_a', '../../etc/passwd')).toThrow('Invalid');
  });
});
