import { describe, expect, it } from '@jest/globals';

const migration = await import('node:fs/promises').then((fs) =>
  fs.readFile(new URL('./001_tenant_rls.sql', import.meta.url), 'utf8')
);

describe('tenant RLS migration', () => {
  it('forces row security and scopes policies to transaction context', () => {
    expect(migration).toContain('FORCE ROW LEVEL SECURITY');
    expect(migration).toContain("NULLIF(current_setting('app.tenant_id', true), '')");
    expect(migration).toContain('NOBYPASSRLS');
  });
});
