-- Add a ninth invariant: did last night's pricing run collapse a batch of EVs?
--
-- Applied to prod 2026-12-01 as invariant_overnight_ev_collapse.
--
-- This is the only invariant that reads HISTORY rather than a single row, and
-- it closes a class the other eight cannot see. `player_product_ev_snapshots`
-- has held a daily ev_mid per player_product since 2026-09-17 (174,952 rows
-- over 76 days) and nothing read it for verification until now.
--
-- The class: a refresh killed mid-run averages each player's EV over whichever
-- fraction of variants returned, and writes that to pricing_cache as if it were
-- finished. Every per-row check passes — legs ordered, nothing null, no
-- duplicates — and the number is simply wrong.
--
-- WHY A COUNT, NOT A PER-PLAYER RULE. A legitimate correction is
-- indistinguishable from a collapse at row level: on 2026-12-01 Maxime Raynaud
-- fell 2950 -> 334 because deriveEvLegs dropped a fabricated psa9 of exactly
-- 5000, which is the fix working. What distinguishes a bug is the BATCH.
-- Measured day-over-day across the 11 days to 2026-12-01, players dropping
-- below half their previous EV ran 0-10 per day (median 4; that day 6,
-- including Raynaud and Chris Paul). Budget 25 is ~2.5x the observed ceiling.
--
-- BACK-TESTED against the full 76-day series before shipping, which is the only
-- reason to trust the threshold. It would have alerted on SIX nights, not one:
--
--   2026-10-29   154 players   <- the incident documented in gotcha #15
--   2026-11-04   103
--   2026-10-23    77
--   2026-10-30    61
--   2026-11-05    47
--   2026-11-06    39
--
-- So the collapse recurred at least six times and was noticed once. All six
-- cluster before the 36h-TTL fix and none appear after it, which independently
-- confirms that fix held.
--
-- Consecutive days only: a gap in the series (a night the cron did not run)
-- would otherwise compare across a week and read as a collapse.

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
  select 'no_overnight_ev_collapse', count(*), 25::bigint,
         'a BATCH of >50% overnight EV drops means a run wrote numbers it did not finish computing'
    from player_product_ev_snapshots s
    join player_product_ev_snapshots p
      on p.player_product_id = s.player_product_id
     and p.captured_on = s.captured_on - 1
   where s.captured_on = (select max(captured_on) from player_product_ev_snapshots)
     and p.ev_mid > 0
     and s.ev_mid < p.ev_mid * 0.5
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
