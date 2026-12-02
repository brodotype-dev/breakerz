-- no_truncate_granted_to_client: budget 34 -> 0.
--
-- The hygiene revokes (20261201100000) ran against prod on 2026-12-02 and took
-- this invariant to 0 violations, verified three ways:
--
--   truncate/references/trigger grants to anon|authenticated .... 0
--   DML grants with no covering RLS policy ....................... 0
--   client grants remaining (all policy-backed) .................. 43
--
-- Leaving the budget at 34 would make it a FREE SLOT: the alert fires only on
-- violations > budget, so 34 new TRUNCATE grants could appear in silence. That
-- is the ratchet-hygiene rule in docs/data-semantics.md, and this invariant's
-- own note already said "Drop budget to 0 after the hygiene revokes".
--
-- At 0 it stops being accepted debt and becomes a tripwire, which is the point:
-- Supabase auto-grants every privilege on a new public table (gotcha #12), so a
-- table added without the GRANT/REVOKE stanza arrives carrying TRUNCATE — a
-- privilege RLS does not gate at all. Keep it at 0.
--
-- This migration does NOT restate the function body. check_data_invariants()
-- contains regex classes holding literal Unicode combining marks, and
-- re-typing 150 lines to change one integer risks corrupting a comparison that
-- other invariants depend on. Instead it reads the live definition, substitutes
-- the one budget and its note, and replaces the function with the result. It
-- refuses rather than guessing if the text it expects is not there.
--
-- CREATE OR REPLACE preserves existing privileges, so the REVOKE EXECUTE from
-- PUBLIC/anon/authenticated established in 20260527140000 survives this.

do $migration$
declare
  src     text;
  updated text;
begin
  select pg_get_functiondef(p.oid) into src
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'check_data_invariants';

  if src is null then
    raise exception 'check_data_invariants() not found in schema public';
  end if;

  updated := replace(
    src,
    '''no_truncate_granted_to_client'', count(*), 34::bigint',
    '''no_truncate_granted_to_client'', count(*), 0::bigint'
  );

  if updated = src then
    raise exception
      'budget 34 not found on no_truncate_granted_to_client. Either this already ran, or the function changed — inspect pg_get_functiondef before forcing anything.';
  end if;

  updated := replace(
    updated,
    'RLS does not gate TRUNCATE; PostgREST never needs it. Drop budget to 0 after the hygiene revokes',
    'RLS does not gate TRUNCATE; PostgREST never needs it. Hygiene revokes ran 2026-12-02 (34 -> 0), so this is now a TRIPWIRE, not accepted debt: Supabase auto-grants every privilege on a new public table (gotcha #12), and such a table arrives carrying TRUNCATE. Keep at 0.'
  );

  execute updated;
end
$migration$;

notify pgrst, 'reload schema';
