-- Group role every application login inherits. Role-agnostic and idempotent.
-- NOLOGIN: it can never connect. Ops creates the LOGIN user with a secret password and grants it this role
-- (the migrate runner does it when PARK_APP_PASSWORD is set; see showcase/api/migrations/README.md).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'park_app') THEN
    CREATE ROLE park_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
