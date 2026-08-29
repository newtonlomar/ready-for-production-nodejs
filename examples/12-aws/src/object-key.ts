export function objectKey(tenantId: string, fileId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(tenantId) || !/^[a-f0-9-]{36}$/.test(fileId))
    throw new Error('Invalid object identity');
  return `tenants/${tenantId}/uploads/${fileId}`;
}
