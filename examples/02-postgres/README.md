# 02 — PostgreSQL persistence

This layer introduces a real database boundary. Migrations own schema changes; application code never relies on automatic production synchronization.

```mermaid
flowchart LR
  API[REST API] --> R[Repository]
  R --> T[Transaction]
  T --> PG[(PostgreSQL)]
  M[Versioned migrations] --> PG
```

Use `DATABASE_URL=postgres://cookbook:...@localhost:5432/cookbook`; Docker Compose provides the local PostgreSQL service. Start with URL validation and explicit configuration, then add entities and migrations—not `synchronize: true`.

`data-source.ts` is the TypeORM boundary: it accepts only PostgreSQL URLs and keeps `synchronize` disabled. Schema changes are reviewed migrations, never an ORM side effect at application startup.

## Focused RLS scenarios

This example will use Row-Level Security only where tenant isolation benefits from database enforcement: a tenant-scoped `projects` table, a member reading their tenant’s rows, and an administrator cross-tenant reporting role. It will explicitly demonstrate role setup, `FORCE ROW LEVEL SECURITY`, transaction-scoped tenant context, and tests that prove isolation. RLS complements application authorization; it does not replace it.

The executable migration is [001_tenant_rls.sql](migrations/001_tenant_rls.sql). It grants the table only to a non-superuser, `NOBYPASSRLS` application role. Application code must set `SET LOCAL app.tenant_id = '...'` inside every transaction before touching `projects`; `SET LOCAL` prevents tenant context from leaking across pooled connections.

Further reading: [TypeORM migrations](https://typeorm.io/docs/advanced-topics/migrations/), [PostgreSQL transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html), and [OWASP database security](https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html).
