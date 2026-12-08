import { describe, expect, it } from '@jest/globals';
import { objectKey } from './object-key.js';
describe('objectKey', () => {
  it('uses a tenant-scoped server key', () =>
    expect(objectKey('tenant_a', '00000000-0000-0000-0000-000000000000')).toContain(
      'tenants/tenant_a/'
    ));
});
