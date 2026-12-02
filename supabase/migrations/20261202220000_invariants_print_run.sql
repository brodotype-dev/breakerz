-- Two new invariants around print_run, plus the ratchets they start at.
--
-- The defect they detect ran unobserved from 2026-04-29 to 2026-12-02. The
-- `print_run <= 1` filter in lib/pricing-refresh.ts was written for the Austin
-- Reaves bug, shipped, documented as done, and never once excluded a
-- SuperFractor -- because Topps and Bowman publish print run in no parsed
-- column, every 1/1 was stored NULL, and the filter keeps NULLs. 2,019 players
-- across 9 active products carried an inflated EV for eight months with no
-- signal of any kind. That absence of a signal is the real root cause, which is
-- what these two invariants fix.
--
--   no_unnumbered_one_of_one  -- a 1/1 parallel with no print_run. Budget 0
--                                AFTER the backfill; the whole point is that a
--                                re-hydrate or a fresh import must not silently
--                                re-create them. A staleness-keyed cron cannot
--                                repair freshly-written wrong data
--                                (docs/data-semantics.md), so this has to fail
--                                loudly rather than wait to be noticed.
--
--   no_nonpositive_print_run  -- print_run <= 0. A card with a print run of zero
--                                does not exist, and storing one is worse than
--                                storing nothing: `print_run <= 1` reads 0 as a
--                                1/1 and DROPS the card from EV. CardHedger's
--                                catalog for 2026 Topps Chrome Baseball carries
--                                the literal variant "FrozenFractor -5/0", which
--                                the "/N" parser stored as 0, excluding 178 real
--                                parallels (avg EV $175) on a LIVE product.
--
-- Both start at budget 0 and are meant to stay there. Unlike
-- live_product_has_ch_bindings (budget 1 = a CardHedger gap we do not control)
-- there is no external party here: both conditions are entirely ours to hold at
-- zero, so any violation is a regression in our own write paths.
--
-- The name list is kept in SQL deliberately rather than read from TypeScript,
-- and must stay in step with ONE_OF_ONE_PARALLELS in
-- lib/card-knowledge/print-run.ts. Same contract as playerNamesAgree and
-- no_wrong_player_ch_binding: the writer and the detector agree by
-- construction, and widening one without the other is caught by the other.
--
-- Rewrites check_data_invariants() in place rather than restating it. The
-- function holds regex classes containing literal Unicode combining marks and a
-- translate() over Cyrillic homoglyphs; retyping 150 lines to add two branches
-- is how a comparison other invariants depend on gets silently corrupted.
-- It refuses rather than guessing if the text it expects is absent.

do $migration$
declare
  src     text;
  updated text;
  addition text := $addition$
  union all
  select 'no_unnumbered_one_of_one', count(*), 0::bigint,
         'a 1/1 parallel (SuperFractor / Padparadscha) with print_run NULL is INCLUDED in the sets-weighted EV, which is the Austin Reaves bug the print_run <= 1 filter was written for. Topps/Bowman publish print run in no parsed column, so this cannot be fixed by a parser -- lib/card-knowledge/print-run.ts holds the names. Keep this list in step with ONE_OF_ONE_PARALLELS. Budget 0: a re-hydrate or fresh import must not silently re-create these'
    from player_product_variants
   where print_run is null
     and (variant_name ~* '\msuper\s*fractor\M' or variant_name ~* '\mpadparadscha\M')
  union all
  select 'no_nonpositive_print_run', count(*), 0::bigint,
         'print_run <= 0 is a parse artifact, never a real card, and it is worse than NULL: print_run <= 1 reads 0 as a 1/1 and DROPS the card from EV. Source case is CardHedger''s literal variant string "FrozenFractor -5/0" on 2026 Topps Chrome Baseball. Store NULL instead -- the true print run is not recoverable from that string, so do NOT infer 5'
    from player_product_variants
   where print_run is not null and print_run <= 0
$addition$;
begin
  select pg_get_functiondef(p.oid) into src
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'check_data_invariants';

  if src is null then
    raise exception 'check_data_invariants() not found in schema public';
  end if;

  if position('no_unnumbered_one_of_one' in src) > 0 then
    raise exception 'no_unnumbered_one_of_one already present -- this migration already ran';
  end if;

  -- Splice before the final statement's terminator. The body ends with the
  -- no_orphan_extra_player_ids branch; anchor on its closing predicate so a
  -- later-added invariant does not silently change where this lands.
  if position('where not exists (select 1 from player_products pp where pp.id = x.pp_id);' in src) = 0 then
    raise exception
      'anchor not found -- check_data_invariants() body changed. Inspect pg_get_functiondef and re-point this splice before forcing anything.';
  end if;

  updated := replace(
    src,
    'where not exists (select 1 from player_products pp where pp.id = x.pp_id);',
    'where not exists (select 1 from player_products pp where pp.id = x.pp_id)' || addition || ';'
  );

  execute updated;
end
$migration$;

notify pgrst, 'reload schema';
