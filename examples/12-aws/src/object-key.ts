export function objectKey(tenantId: string, fileId: string): string {
  if (
    !/^[a-zA-Z0-9_-]+$/.test(tenantId) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(fileId)
  )
    throw new Error('Invalid object identity');
  return `tenants/${tenantId}/uploads/${fileId}`;
}
