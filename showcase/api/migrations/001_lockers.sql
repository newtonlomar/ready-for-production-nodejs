-- Locker: one private row per anonymous visitor, isolated by Row-Level Security.
CREATE TABLE lockers (
  visitor_id uuid PRIMARY KEY,
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 2 AND 24),
  car_color text NOT NULL CHECK (car_color ~ '^#[0-9a-f]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE lockers ENABLE ROW LEVEL SECURITY;
-- FORCE: even the table owner is subject to the policy (superusers and BYPASSRLS roles still bypass).
ALTER TABLE lockers FORCE ROW LEVEL SECURITY;

-- The app sets app.visitor_id per transaction (set_config(..., true)). Unset => NULL => no rows.
-- NULLIF: after a transaction-local set_config the pooled session keeps an EMPTY string, and ''::uuid would error.
CREATE POLICY visitor_isolation ON lockers
  USING (visitor_id = NULLIF(current_setting('app.visitor_id', true), '')::uuid)
  WITH CHECK (visitor_id = NULLIF(current_setting('app.visitor_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON lockers TO park_app;
