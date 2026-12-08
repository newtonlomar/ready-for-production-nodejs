-- The park mascot "Parky" owns one locker so visitors have a real row to try (and fail) to peek at.
-- Its id is public (PARK_MASCOT_VISITOR_ID in @rfp-park/shared): knowing an id grants nothing, RLS decides.
-- lockers has FORCE ROW LEVEL SECURITY, so even this migration (table owner) must act as the mascot to pass
-- the WITH CHECK policy. set_config(..., true) is local to this migration's transaction.
SELECT set_config('app.visitor_id', '00000000-0000-4000-8000-00000000c0de', true);

INSERT INTO lockers (visitor_id, nickname, car_color)
VALUES ('00000000-0000-4000-8000-00000000c0de', 'Parky', '#ffb3a7')
ON CONFLICT (visitor_id) DO NOTHING;
