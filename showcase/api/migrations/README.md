# Park migrations

Plain SQL files applied in filename order by `node dist/db/migrate.js` (`src/db/migrate.ts`): one transaction per
file, a SHA-256 checksum recorded in `schema_migrations` (an edited, already-applied file aborts the run), and a
session advisory lock so two runners never race. Never edit an applied file: add a new one.

Two database identities:

| Who              | Env var                   | Role                                                                 |
| ---------------- | ------------------------- | -------------------------------------------------------------------- |
| migrate runner   | `MIGRATIONS_DATABASE_URL` | owner/admin (`park`, creates schema)                                 |
| API (and worker) | `DATABASE_URL`            | `park_api`: LOGIN, member of `park_app`, not superuser, no BYPASSRLS |

`park_app` is a NOLOGIN group role created by `000_roles.sql` and granted only what the API needs. The login user is
created by ops with a secret password. Either set `PARK_APP_PASSWORD` on the migrate run (the runner then creates or
re-passwords `park_api`) or do it by hand once:

```sql
CREATE ROLE park_api LOGIN PASSWORD '<secret>' IN ROLE park_app;
```

Row-Level Security only protects against roles that do not bypass it: never point the API at a superuser.
