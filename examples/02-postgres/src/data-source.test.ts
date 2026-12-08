import { describe, expect, it } from '@jest/globals';
import { createDataSource } from './data-source.js';

describe('TypeORM data source', () => {
  it('requires a migration-first PostgreSQL configuration', () => {
    const dataSource = createDataSource({
      DATABASE_URL: 'postgres://user:pass@localhost:5432/app',
    });
    expect(dataSource.options.type).toBe('postgres');
    expect(dataSource.options.synchronize).toBe(false);
  });
});
