-- Correct the no_duplicate_variants key, and drop its budget to 0.
--
-- The invariant grouped by (player_product_id, variant_name, card_number,
-- cardhedger_card_id) -- precisely the key the 2026-11-29 plan documented as
-- WRONG. It omits print_run, so GROUP BY's NULL-equality folds O-Pee-Chee's
-- base card into its own /50 and /199 parallels.
--
-- Consequence while it stood: the check reported those 2,460 real parallels as
-- duplicate debt. An invariant that names real data as debt is worse than no
-- invariant -- it is a standing invitation to "clean up" the exact rows the
-- plan marks unrecoverable.
--
-- With print_run added, measured violations are 0, so the budget drops from
-- 34,200 to 0. Lowering a budget after a fix is part of the fix. The
-- UNIQUE NULLS NOT DISTINCT index added in 20261201030000 now makes a future
-- violation impossible rather than merely unlikely, so 0 is a real floor.
--
-- Applied to prod 2026-12-01 as fix_duplicate_variant_invariant_key.

create or replace function public.check_data_invariants()
returns table (invariant text, violations bigint, budget bigint, note text)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  select 'ev_legs_ordered', count(*), 0::bigint,
         'ev_low/ev_mid/ev_high render as a range on the consumer player table'
    from pricing_cache where ev_low > ev_mid or ev_mid > ev_high
  union all
  select 'no_duplicate_variants', coalesce(sum(c - 1), 0), 0::bigint,
         'print_run is load-bearing in this key: without it the base card folds into its own parallels'
    from (select count(*) c from player_product_variants
           group by player_product_id, variant_name, card_number,
                    cardhedger_card_id, print_run
          having count(*) > 1) d
  union all
  select 'no_defunct_franchise_in_slot', count(*), 0::bigint,
         'slots sell by current franchise; a relocated club makes a phantom slot'
    from players pl join player_products pp on pp.player_id = pl.id
   where pp.insert_only = false and pl.team in (
     'Washington Redskins','Washington Football Team','San Diego Chargers','Houston Oilers',
     'Tennessee Oilers','Oakland Raiders','Los Angeles Raiders','St. Louis Rams','Baltimore Colts',
     'Phoenix Cardinals','Boston Patriots','Montréal Expos','California Angels','Oakland Athletics',
     'Florida Marlins','Brooklyn Dodgers','Tampa Bay Devil Rays','St. Louis Browns',
     'Kansas City Athletics','New Jersey Nets','Seattle Supersonics')
  union all
  select 'no_placeholder_team_in_slot', count(*), 0::bigint,
         'wrong-column values (RC, Hockey, Athlete) have all landed in players.team'
    from players pl join player_products pp on pp.player_id = pl.id
   where pp.insert_only = false
     and (pl.team is null or btrim(pl.team) = ''
          or pl.team in ('RC','Hockey','Athlete','Description','Card Number'))
  union all
  select 'no_colliding_player_names', count(*), 100::bigint,
         'UNIQUE(name,sport_id) misses accents, case, punctuation and NFC/NFD twins'
    from (select 1 from players p join sports s on s.id = p.sport_id
           where p.name not like '%/%'
           group by s.id, lower(regexp_replace(normalize(p.name, NFD), '[^A-Za-z ]', '', 'g'))
          having count(*) > 1) x
  union all
  select 'active_products_have_autos', count(*), 11::bigint,
         'computePlayerPyp bails on null hobby_autos_per_case, hiding PYP with no error'
    from products where is_active and hobby_autos_per_case is null
  union all
  select 'no_stale_pre_release', count(*), 1::bigint,
         'lifecycle drives the 1.40x pre-release markup'
    from products where is_active and lifecycle_status = 'pre_release' and release_date < current_date
  union all
  select 'no_orphan_extra_player_ids', count(*), 0::bigint,
         'UUID[] with no FK; a dangling id is silently dropped in lib/analysis.ts'
    from user_breaks ub, unnest(ub.extra_player_product_ids) as x(pp_id)
   where not exists (select 1 from player_products pp where pp.id = x.pp_id);
$$;

-- gotcha #12: PostgreSQL grants EXECUTE TO PUBLIC by default, which would
-- expose this at POST /rest/v1/rpc/check_data_invariants.
revoke execute on function public.check_data_invariants() from public, anon, authenticated;

notify pgrst, 'reload schema';
