-- Data retention for lockers, same pattern as park_purge_old_accounts (see 004): the worker runs it hourly as the
-- unprivileged park_api login. A SECURITY DEFINER function is the only way to delete rows across visitors:
-- the app role has no DELETE privilege on lockers and RLS would hide other visitors' rows anyway.
-- The mascot's locker is permanent demo data (002), so it is never purged.
CREATE FUNCTION park_purge_old_lockers(p_max_age interval DEFAULT interval '7 days')
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH removed AS (
    DELETE FROM lockers
    WHERE updated_at < now() - p_max_age
      AND visitor_id <> '00000000-0000-4000-8000-00000000c0de'
    RETURNING 1
  )
  SELECT count(*)::integer FROM removed
$$;

-- FORCE ROW LEVEL SECURITY binds the owner too (superusers bypass it): when the migrating role is a plain role,
-- let that role alone see and delete every row, which the function above needs.
DO $$
BEGIN
  EXECUTE format('CREATE POLICY owner_purge_select ON lockers FOR SELECT TO %I USING (true)', current_user);
  EXECUTE format('CREATE POLICY owner_purge_delete ON lockers FOR DELETE TO %I USING (true)', current_user);
END
$$;

REVOKE ALL ON FUNCTION park_purge_old_lockers(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION park_purge_old_lockers(interval) TO park_app;
