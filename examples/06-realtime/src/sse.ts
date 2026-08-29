export function sseEvent(event: string, data: unknown): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(event)) throw new Error('Invalid event name');
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
