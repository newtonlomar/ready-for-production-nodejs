export function databaseUrl(environment: NodeJS.ProcessEnv = process.env): string {
  const value = environment.DATABASE_URL;
  if (!value) throw new Error('DATABASE_URL is required');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // The original error carries the raw input (including the password), so do not chain it.
    throw new Error('DATABASE_URL is not a valid URL');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol))
    throw new Error('DATABASE_URL must use PostgreSQL');
  return value;
}
