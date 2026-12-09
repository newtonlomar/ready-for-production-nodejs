-- Hardening for the SECURITY DEFINER functions of 003, 004 and 005 (never edit an applied migration: add one).
--
-- They pinned `search_path = public, pg_temp`. Put pg_catalog first and explicit so a hostile object in `public`
-- or in the temp schema can never shadow a built-in function or operator used inside a function that runs with
-- the owner's privileges. ALTER FUNCTION ... SET replaces the whole setting, so this is safe to run again.
ALTER FUNCTION park_color_counts() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION park_login_lookup(text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION park_upgrade_account(uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION park_purge_old_accounts(interval) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION park_purge_old_lockers(interval) SET search_path = pg_catalog, public, pg_temp;

-- PostgreSQL 15+ already does this by default; older clusters let every role create objects in `public`,
-- which is what makes a search_path attack possible. A no-op when already revoked.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
