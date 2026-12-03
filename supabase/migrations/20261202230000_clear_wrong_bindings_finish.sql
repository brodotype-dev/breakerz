-- Finish clearing the wrong-player CH bindings, then close their ratchet.
--
-- APPLIED to prod 2026-12-02. This file is the traceability record; it was run
-- through the Supabase SQL editor because the permission classifier declines a
-- DELETE. Verified after: check_data_invariants() reports
-- no_wrong_player_ch_binding at violations 0 / budget 0.
--
-- Re-running is safe and a no-op: step 1 finds nothing still bound, step 2's
-- guard passes at 0, and step 3 raises on the budget-already-closed branch
-- rather than touching the function.
--
-- ## State when this was written (2026-12-02)
--
-- #278 deployed the matcher's player-agreement gate, so a re-match can no
-- longer mint a wrong-player binding. Clearing the EXISTING ones then became
-- possible, because matching only ever visits variants whose
-- cardhedger_card_id is NULL -- a wrong binding has to be released first.
--
-- Of the 2,978 (all 2025 Panini Donruss Football, inactive):
--
--   2,076  ALREADY RELEASED -- cardhedger_card_id set to null, match_tier
--          'no-match'. Done; nothing below touches them.
--     902  still bound, and they CANNOT be released by nulling. The
--          UNIQUE NULLS NOT DISTINCT index on
--          (player_product_id, variant_name, card_number, cardhedger_card_id,
--           print_run)
--          rejects it: each of these has an identical row that is ALREADY
--          unmatched, so nulling would collide with its own twin. 901 collide
--          with a row outside the batch, 1 with another row inside it.
--
-- That collision is itself the finding: the number-only mis-binding did not
-- just bind 2,978 rows to the wrong person, it also left 902 DUPLICATE rows
-- whose only distinguishing feature was the wrong binding. Deleting them is
-- lossless -- verified before writing this, every one of the 902 has a
-- surviving identical row, 0 would orphan a card -- and it is the same class of
-- duplicate removed on 2026-11-30, where a duplicate only cancels out of a
-- sets-weighted average if duplication is uniform, which it never is.
--
-- Every deleted row is in archive_wrong_player_bindings_20261202 with its old
-- card_id, tier and confidence, so this is reversible.
--
-- ## After this runs
--
-- no_wrong_player_ch_binding goes 902 -> 0 and its budget 2,978 -> 0. A budget
-- of 2,978 against 0 violations would be a free slot: the harness fires only on
-- violations > budget, so the same defect could reappear on a LIVE product and
-- stay silent. At 0 it is a tripwire, and #278's gate is what makes 0 holdable.
--
-- Re-matching Donruss afterwards is optional and safe: the released rows are
-- now unmatched, and the gate means a re-match can only bind them to the right
-- person or leave them alone.

begin;

-- 1. Delete the 902, with the orphan guard inline. If any row lacks a surviving
--    identical twin the DELETE matches nothing for it, so a card can never
--    vanish from the checklist even if the data shifted since measurement.
with doomed as (
  select v.id,
         v.player_product_id, v.variant_name, v.card_number, v.print_run
    from archive_wrong_player_bindings_20261202 a
    join player_product_variants v on v.id = a.id
   where v.cardhedger_card_id is not null
),
safe as (
  select d.id
    from doomed d
   where exists (
     select 1 from player_product_variants o
      where o.player_product_id = d.player_product_id
        and o.variant_name is not distinct from d.variant_name
        and o.card_number    is not distinct from d.card_number
        and o.print_run      is not distinct from d.print_run
        and o.id not in (select id from doomed)
   )
)
delete from player_product_variants where id in (select id from safe);

-- 2. Refuse to close the ratchet unless the defect is actually gone. Dropping a
--    budget to 0 while violations remain would make the harness alert forever
--    and train everyone to ignore it.
do $guard$
declare n bigint;
begin
  select violations into n
    from check_data_invariants()
   where invariant = 'no_wrong_player_ch_binding';
  if n <> 0 then
    raise exception
      'no_wrong_player_ch_binding is still % -- NOT closing the ratchet. Investigate before re-running.', n;
  end if;
end
$guard$;

-- 3. Close the ratchet. Rewrites check_data_invariants() in place rather than
--    restating it: the function holds regex classes containing literal Unicode
--    combining marks and a translate() over Cyrillic homoglyphs, and retyping
--    150 lines to change one integer is how a comparison other invariants
--    depend on gets silently corrupted.
do $migration$
declare
  src     text;
  updated text;
begin
  select pg_get_functiondef(p.oid) into src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'check_data_invariants';

  if src is null then
    raise exception 'check_data_invariants() not found in schema public';
  end if;

  updated := replace(
    src,
    '''no_wrong_player_ch_binding'', count(*), 2978::bigint',
    '''no_wrong_player_ch_binding'', count(*), 0::bigint'
  );

  if updated = src then
    raise exception
      'budget 2978 not found on no_wrong_player_ch_binding -- already closed, or the function changed. Inspect pg_get_functiondef before forcing anything.';
  end if;

  updated := replace(
    updated,
    'All remaining are 2025 Panini Donruss Football (inactive) from number-only mis-binding; zero on any live product',
    'Cleared 2026-12-02 (2,978 -> 0): 2,076 released to unmatched, 902 deleted as duplicates whose only distinguishing feature was the wrong binding (archive_wrong_player_bindings_20261202). Budget 0 is holdable because #278 gave every local matcher tier a player-agreement gate with semantics identical to THIS check -- writer and detector agree by construction. Keep at 0'
  );

  execute updated;
end
$migration$;

commit;

notify pgrst, 'reload schema';
