-- Does this user run breaks themselves, or only buy into them?
--
-- The audience question, asked directly. See
-- docs/strategy/audience-and-pivot-analysis.md: lib/engine.ts already computes
-- case-cost-share (the breaker's break-even price sheet) alongside the buyer's
-- fair value, so the same engine serves both sides. This flag is what picks
-- which number a user is shown.
--
-- Deliberately NULLABLE, not `default false`. Three states matter:
--   NULL  -> never asked (every profile that predates this migration)
--   false -> asked, buys only
--   true  -> asked, runs breaks
-- A `default false` would silently assert "not a breaker" for the existing
-- users we have never asked, which is the exact question this column exists to
-- answer. Readers must treat NULL as unknown and fall back to the buyer view.
--
-- No GRANT needed (gotcha #12): `profiles` is an existing table with its grants
-- and RLS already in place, and this adds a column rather than a relation.

alter table public.profiles
  add column if not exists runs_breaks boolean;

comment on column public.profiles.runs_breaks is
  'Self-reported in onboarding: does this user run breaks (seller) as well as buy into them? NULL = never asked; readers must default to the buyer view.';

-- PostgREST caches the column list, and app code that writes this column can
-- ship in the same window as the migration. Gotcha #10 scopes the NOTIFY
-- requirement to function-adding migrations; it is harmless here and removes a
-- real "column not found" failure mode on the first write.
notify pgrst, 'reload schema';
