-- Wristband accounts (Zone 4, identity). One account per anonymous visitor cookie, isolated by RLS like lockers.
CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id uuid NOT NULL UNIQUE,
  -- Always stored lowercase (the app lowercases; the CHECK enforces it), so plain UNIQUE is case-insensitive.
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,20}$'),
  -- scrypt$N=...,r=...,p=...$salt$key : never returned by any API route.
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'guest' CHECK (role IN ('guest', 'vip')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;

CREATE POLICY visitor_isolation ON accounts
  USING (visitor_id = NULLIF(current_setting('app.visitor_id', true), '')::uuid)
  WITH CHECK (visitor_id = NULLIF(current_setting('app.visitor_id', true), '')::uuid);

-- The app role may create and read its OWN row (through RLS). It can not UPDATE or DELETE directly: role changes
-- and purges go through the narrow functions below.
GRANT SELECT, INSERT ON accounts TO park_app;

-- Login happens from a browser whose visitor cookie differs from the one that registered, so RLS would hide the
-- row. These SECURITY DEFINER functions are the only doors through it, each returning the minimum. search_path is
-- pinned so a hostile schema can not shadow `accounts`. FORCE RLS binds the owner too: if the migrating role is
-- not a superuser, a policy scoped to that role alone lets the functions read, update and delete rows.
DO $$
BEGIN
  EXECUTE format('CREATE POLICY owner_functions_select ON accounts FOR SELECT TO %I USING (true)', current_user);
  EXECUTE format('CREATE POLICY owner_functions_update ON accounts FOR UPDATE TO %I USING (true)', current_user);
  EXECUTE format('CREATE POLICY owner_functions_delete ON accounts FOR DELETE TO %I USING (true)', current_user);
END
$$;

CREATE FUNCTION park_login_lookup(p_username text)
RETURNS TABLE (account_id uuid, username text, password_hash text, role text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT a.id, a.username, a.password_hash, a.role FROM accounts a WHERE a.username = lower(p_username)
$$;

-- Re-authenticated upgrade: guest -> vip. Returns the new role, or no row when the account does not exist.
CREATE FUNCTION park_upgrade_account(p_account_id uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE accounts SET role = 'vip' WHERE id = p_account_id RETURNING role
$$;

-- Data retention: accounts are demo data. The worker runs this daily; it returns how many were removed.
CREATE FUNCTION park_purge_old_accounts(p_max_age interval DEFAULT interval '7 days')
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH removed AS (DELETE FROM accounts WHERE created_at < now() - p_max_age RETURNING 1)
  SELECT count(*)::integer FROM removed
$$;

REVOKE ALL ON FUNCTION park_login_lookup(text), park_upgrade_account(uuid), park_purge_old_accounts(interval)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION park_login_lookup(text), park_upgrade_account(uuid), park_purge_old_accounts(interval)
  TO park_app;
