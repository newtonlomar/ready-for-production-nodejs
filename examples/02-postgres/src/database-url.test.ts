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
});
