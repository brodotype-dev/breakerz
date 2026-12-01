-- Remove 31,740 duplicate player_product_variants rows and make them
-- unrepeatable.
--
-- WHY THIS IS SAFE (verified on prod 2026-11-30, not assumed):
-- The test was not "does the key look right" but "inside each would-be
-- duplicate group, does any column NOT in the key vary?" Run NULL-aware
-- (count(distinct) silently skips NULLs, which made a first pass read clean
-- when it wasn't):
--
--   duplicate groups                                     30,679
--   excess rows                                          31,740
--   groups varying in ANY price-affecting column              0   <-- the point
--     (hobby_sets, bd_only_sets, jumbo_sets, is_sp,
--      hobby_odds, breaker_odds, jumbo_odds)
--   groups varying only in provenance                       202
--     (match_tier, match_confidence)
--
-- So no price input can be lost. Also verified: zero groups key on a NULL
-- card_number, and no table has a foreign key onto this one.
--
-- WHY print_run IS IN THE KEY. Without it, GROUP BY's NULL-equality collapses
-- O-Pee-Chee's base card into its own parallels and destroys 2,460 real rows:
--
--   variant_name='Base', card_number='E-191', print_run=NULL   <- base
--   variant_name='Base', card_number='E-191', print_run=50     <- /50
--   variant_name='Base', card_number='E-191', print_run=199    <- /199
--
-- OPC is pre-release with no CH-matched variants, so that loss would have
-- surfaced silently the day it went live, unrecoverable.
--
-- WHY THE SURVIVOR IS CHOSEN, NOT ARBITRARY. The 202 provenance-varying
-- groups are two-writer pairs with no constraint to stop either writer:
-- `ch-native` (confidence 1.0) from lib/variants-from-catalog.ts and
-- `exact-variant` (0.98) from the match-cardhedger admin pass, both bound to
-- the same CH card. Ordering by confidence DESC NULLS LAST keeps ch-native,
-- and keeps `no-match` (0) over NULL on OPC's three.
--
-- WHY THE INDEX SHIPS IN THE SAME MIGRATION. Without it the duplicates come
-- back on the next import. UNIQUE NULLS NOT DISTINCT (PG15+; prod is 17.6)
-- is what makes the constraint match the dedupe's NULL-equality semantics
-- exactly -- a plain UNIQUE treats NULLs as distinct and would let every
-- unmatched OPC row duplicate again.

-- 1. Archive every row about to be deleted, so this is reversible.
create table if not exists archive_variant_dupes_20261130 (
  like player_product_variants including defaults
);
alter table archive_variant_dupes_20261130
  add column if not exists archived_at timestamptz not null default now(),
  add column if not exists dup_rank    integer,
  add column if not exists kept_id     uuid;

with ranked as (
  select v.*,
         row_number() over w as rn,
         first_value(v.id)  over w as keeper
  from player_product_variants v
  window w as (
    partition by v.player_product_id, v.variant_name, v.card_number,
                 v.cardhedger_card_id, v.print_run
    order by v.match_confidence desc nulls last,
             v.match_tier nulls last,
             v.created_at asc,
             v.id asc
  )
)
insert into archive_variant_dupes_20261130 (
  id, player_product_id, variant_name, cardhedger_card_id, hobby_sets,
  bd_only_sets, card_number, is_sp, print_run, hobby_odds, breaker_odds,
  match_confidence, created_at, match_tier, jumbo_sets, jumbo_odds,
  dup_rank, kept_id
)
select id, player_product_id, variant_name, cardhedger_card_id, hobby_sets,
       bd_only_sets, card_number, is_sp, print_run, hobby_odds, breaker_odds,
       match_confidence, created_at, match_tier, jumbo_sets, jumbo_odds,
       rn, keeper
from ranked
where rn > 1;

-- 2. Delete exactly the archived rows -- no second evaluation of the window,
--    so the delete cannot disagree with the archive.
delete from player_product_variants v
where exists (
  select 1 from archive_variant_dupes_20261130 a where a.id = v.id
);

-- 3. Make it unrepeatable. NULLS NOT DISTINCT is load-bearing: see header.
create unique index if not exists player_product_variants_identity_uniq
  on player_product_variants (
    player_product_id, variant_name, card_number, cardhedger_card_id, print_run
  ) nulls not distinct;

-- 4. Gotcha #12: admin-only table, reachable only through supabaseAdmin.
revoke all on archive_variant_dupes_20261130 from anon, authenticated;

-- Gotcha #10: grants changed, so PostgREST's cached schema must be reloaded.
notify pgrst, 'reload schema';
