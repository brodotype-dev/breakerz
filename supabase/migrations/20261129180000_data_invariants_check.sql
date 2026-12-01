-- check_data_invariants(): one row per data invariant with its violation count.
-- Applied to prod 2026-11-29 via MCP; recorded here for history.
--
-- Every defect found in the 2026-11-29 audit was silent -- nothing failed,
-- nothing logged, a user just saw a wrong number. This makes the invariants
-- continuously assertable instead of audit-discoverable. Driven by
-- scripts/verify-data-invariants.ts; see
-- docs/plans/2026-11-29-variant-dedupe-and-data-repair.md.
--
-- Purpose-built rather than a generic SQL executor on purpose: a generic one
-- would be an arbitrary-query surface even service-role-only.
--
-- The `budget` column is the violation count accepted at the time of writing.
-- Over budget = regression. Lowering a budget after a fix is part of the fix.

create or replace function public.check_data_invariants()
returns table (invariant text, violations bigint, budget bigint, note text)
language sql stable security invoker
set search_path = public, pg_temp
as $$
  select 'ev_legs_ordered', count(*), 0::bigint,
         'ev_low/ev_mid/ev_high render as a range on the consumer player table'
    from pricing_cache where ev_low > ev_mid or ev_mid > ev_high
  union all
  select 'no_duplicate_variants', coalesce(sum(c - 1), 0), 34200::bigint,
         'sets-weighted average; duplication is non-uniform so it does not cancel'
    from (select count(*) c from player_product_variants
           group by player_product_id, variant_name, card_number, cardhedger_card_id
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
