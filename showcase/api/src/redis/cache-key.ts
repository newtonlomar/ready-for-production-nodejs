import { createHash } from 'node:crypto';

/**
 * Namespaced, versioned key: `v1:<tenant>:<resource>:<id>`. Same helper as examples/03-redis, so the park and the
 * guide agree. Segments are validated, never concatenated raw: a visitor-supplied value can not forge another
 * visitor's key or smuggle a `:` separator. Bump `v1` to invalidate every key when a cached shape changes.
 */
export function cacheKey(tenantId: string, resource: string, id: string): string {
  for (const value of [tenantId, resource, id])
    if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error('Cache key segment is invalid');
  return `v1:${tenantId}:${resource}:${id}`;
}

/** Identifiers like IPs (`::1`, `10.0.0.1`) are not valid key segments, and we prefer not to store them raw. */
export function hashSegment(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}
