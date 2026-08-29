export function correlationId(headers: Record<string, string | undefined>): string {
  const value = headers['x-request-id'];
  return value && /^[a-zA-Z0-9_-]{8,128}$/.test(value) ? value : crypto.randomUUID();
}
