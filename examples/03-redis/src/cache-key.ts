export function cacheKey(tenantId: string, resource: string, id: string): string {
  for (const value of [tenantId, resource, id])
    if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error('Cache key segment is invalid');
  return `v1:${tenantId}:${resource}:${id}`;
}
