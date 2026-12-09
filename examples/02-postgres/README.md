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

The executable migration is [001_tenant_rls.sql](migrations/001_tenant_rls.sql). It grants the table only to a non-superuser, `NOBYPASSRLS` application role. Application code must run `SELECT set_config('app.tenant_id', $1, true)` with a bound parameter inside every transaction before touching `projects`; the third argument (`true`) makes it transaction-local, like `SET LOCAL`, so tenant context cannot leak across pooled connections, and the bound parameter avoids building SQL from strings. An empty or missing setting means no tenant, so no rows match. The migration is re-runnable and revokes all table access from `PUBLIC`. `app_user` is a `NOLOGIN` role: grant it to a login role (for example `GRANT app_user TO app_login`) that your application connects as.

Further reading: [TypeORM migrations](https://typeorm.io/docs/advanced-topics/migrations/), [PostgreSQL transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html), and [OWASP database security](https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html).
