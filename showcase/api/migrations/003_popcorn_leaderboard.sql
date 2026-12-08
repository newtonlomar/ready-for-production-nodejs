-- Popcorn Stand leaderboard: how many lockers use each car color, across ALL visitors.
--
-- lockers is protected by Row-Level Security, so the app role can only ever see its own row and a plain
-- GROUP BY would count 1. This SECURITY DEFINER function runs as its owner (the migrating role) and returns
-- ONLY aggregates: no ids, nicknames or rows. It is the narrow, auditable door through RLS; the app role gets
-- EXECUTE on it and still can not SELECT other rows.
CREATE FUNCTION park_color_counts()
RETURNS TABLE (car_color text, lockers integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.car_color, count(*)::integer FROM lockers l GROUP BY l.car_color
$$;

REVOKE ALL ON FUNCTION park_color_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION park_color_counts() TO park_app;

-- lockers has FORCE ROW LEVEL SECURITY, which also binds the owner (superusers bypass it anyway). When the owner
-- is a plain role, give it, and only it, permission to read every row for the aggregate above.
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY owner_aggregate ON lockers FOR SELECT TO %I USING (true)',
    current_user
  );
END
$$;
