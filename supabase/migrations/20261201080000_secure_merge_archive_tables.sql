-- SECURITY: three archive tables were readable AND writable by anyone holding
-- the public anon key.
--
-- Applied to prod 2026-12-01 as secure_merge_archive_tables.
--
-- Created during the 2026-11-29 player merge with no explicit grants, so they
-- inherited Supabase's default: SELECT, INSERT, UPDATE, DELETE and TRUNCATE to
-- both `anon` and `authenticated`, with RLS never enabled. The anon key ships
-- in the browser bundle, so this was open to the internet.
--
-- The data itself is low value — athlete names and card rows, all public
-- information — so the exposure that matters is WRITE, not read: anyone could
-- have truncated or rewritten the only record of what the merge moved, which is
-- precisely what makes the merge reversible.
--
-- This is CLAUDE.md gotcha #12's "admin-only / internal" case, which the merge
-- migration forgot. Both halves of the fix are applied, because either alone
-- suffices and the combination is what the gotcha prescribes: revoke the
-- grants, AND enable RLS with no policy so PostgREST returns nothing even if a
-- grant is ever restored by accident.
revoke all on archive_merged_players_20261129   from anon, authenticated;
revoke all on archive_merged_pps_20261129       from anon, authenticated;
revoke all on archive_merged_variants_20261129  from anon, authenticated;

alter table archive_merged_players_20261129  enable row level security;
alter table archive_merged_pps_20261129      enable row level security;
alter table archive_merged_variants_20261129 enable row level security;

-- Deliberately NO policy. service_role bypasses RLS, so supabaseAdmin keeps
-- full access; every other role gets zero rows. That is the intended end state
-- for an internal table, and it is what the ten tables the linter reports as
-- "RLS enabled, no policy" already are — those are correct, not findings.

notify pgrst, 'reload schema';
