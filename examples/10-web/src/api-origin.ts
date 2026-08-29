export function apiOrigin(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost')
    throw new Error('API origin must use HTTPS');
  return url;
}
