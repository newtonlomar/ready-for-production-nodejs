import { describe, expect, it } from '@jest/globals';
import { databaseUrl } from './database-url.js';

describe('databaseUrl', () => {
  it('accepts PostgreSQL URLs', () =>
    expect(databaseUrl({ DATABASE_URL: 'postgres://user:pass@localhost:5432/app' })).toContain(
      'postgres://'
    ));
  it('rejects a missing or wrong database URL', () => {
    expect(() => databaseUrl({})).toThrow('required');
    expect(() => databaseUrl({ DATABASE_URL: 'mysql://localhost/app' })).toThrow('PostgreSQL');
  });
  it('does not leak the password when the URL is invalid', () => {
    const password = 'hunter2-secret';
    let error: Error | undefined;
    try {
      databaseUrl({ DATABASE_URL: `postgres://user:${password}@[bad/app` });
    } catch (caught) {
      error = caught as Error;
    }
    expect(error?.message).toBe('DATABASE_URL is not a valid URL');
    const properties = Object.getOwnPropertyNames(error).map((key) =>
      String((error as unknown as Record<string, unknown>)[key])
    );
    expect(properties.join(' ')).not.toContain(password);
  });
});
