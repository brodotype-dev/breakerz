-- Turn two ratchets down now that Sapphire is fixed.
--
-- WHAT A BUDGET IS, and why slack is dangerous: the alert fires only when
-- violations > budget, so a budget ABOVE the true count is a FREE SLOT. A new
-- product can break, the count rises into the slack, and nobody hears.
-- live_product_has_ch_bindings sat at 2 with 1 real violation — which is
-- exactly the hole 2026 Bowman Sapphire Baseball sat in (0 of 345 variants
-- bound, 150 players priced off the name-search fallback rung) for six months.
--
-- Tightening THIS invariant costs no false alarms, because it counts products
-- rather than measuring anything: it cannot flutter. That is the opposite of
-- no_overnight_ev_collapse, whose budget of 25 is a detection threshold over
-- real churn and whose own note says not to ratchet it down. It also adds no
-- onboarding friction: the scope is `is_active AND live`, and the Break Feed
-- Prepare button deliberately creates products INACTIVE until they are
-- priceable, so a product mid-hydrate never counts.
--
-- 1. live_product_has_ch_bindings: 2 -> 1
--
--    O-Pee-Chee Platinum Hockey is the one that remains, and it is NOT our
--    defect: CardHedger ships a 4-card shell for its 2025 set, so 0 of 8,398
--    variants can bind. Accepted debt with a named owner — the same shape as
--    no_truncate_granted_to_client's "drop to 0 after the hygiene revokes".
--
--    THE COST, written into the note so the next person inherits it: a budget
--    pinned to a known-blocked product has to be RE-TIGHTENED when that
--    product clears. The day CH ships the OPC set the count drops to 0 while
--    the budget stays 1, and the free slot silently reopens. A ratchet only
--    ratchets if somebody turns it.
--
-- 2. pricing_not_stale: 1 -> 0, by refusing to double-count one root cause
--
--    Its only violation was ALSO O-Pee-Chee, for a reason strictly downstream
--    of #1: a product with zero CH bindings cannot be priced at all, so
--    "never priced" is not independent evidence of a staleness problem. One
--    defect was raising two alerts, and the second alert was spending the
--    budget that should protect the other ten products.
--
--    Excluding that case lets this one go to 0 — which needs no later
--    re-tightening and leaves no free slot at all. Coverage is NOT reduced: a
--    product with at least one binding that goes stale still fires here, and a
--    zero-binding product is already counted by #1.
--
--    The exclusion is deliberately NARROW — `live` with zero bindings, the
--    exact set #1 covers. Writing it as "any zero-binding product" would have
--    opened a real hole, because #1 only looks at `live`: an active DORMANT
--    product with no bindings would then have been invisible to both.
--
-- Dry-run against prod before applying: 1 (budget 1) and 0 (budget 0).
-- No NOTIFY pgrst needed (gotcha #10) — the signature is unchanged, so
-- PostgREST's schema cache does not go stale.
create or replace function public.check_data_invariants()
returns table(invariant text, violations bigint, budget bigint, note text)
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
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
         'a BATCH of >50% overnight EV drops means a run wrote numbers it did not finish computing. 25 is a DETECTION THRESHOLD (~2.5x observed churn), not accepted debt — do not ratchet it down'
    from player_product_ev_snapshots s
    join player_product_ev_snapshots p
      on p.player_product_id = s.player_product_id
     and p.captured_on = s.captured_on - 1
   where s.captured_on = (select max(captured_on) from player_product_ev_snapshots)
     and p.ev_mid > 0
     and s.ev_mid < p.ev_mid * 0.5
  union all
  select 'no_wrong_player_ch_binding', count(*), 2978::bigint,
         'variant bound to a CardHedger card for a DIFFERENT person. All remaining are 2025 Panini Donruss Football (inactive) from number-only mis-binding; zero on any live product'
    from (
      select regexp_replace(lower(regexp_replace(normalize(pl.name, NFD), '[̀-ͯ]', '', 'g')), '[^a-z]', '', 'g') as our_k,
             regexp_replace(lower(regexp_replace(normalize(c.player_name, NFD), '[̀-ͯ]', '', 'g')), '[^a-z]', '', 'g') as ch_k
        from player_product_variants v
        join player_products pp on pp.id = v.player_product_id
        join players pl on pl.id = pp.player_id
        join products p on p.id = pp.product_id
        join ch_set_cache c on c.card_id = v.cardhedger_card_id
                           and c.ch_set_name = p.ch_set_name
       where v.cardhedger_card_id is not null
         and coalesce(c.player_name, '') <> ''
    ) n
   where our_k <> ch_k
     and position(ch_k in our_k) = 0
     and position(our_k in ch_k) = 0
  union all
  -- Budget 1 = O-Pee-Chee ONLY, and that is CardHedger's gap, not ours.
  -- RE-TIGHTEN TO 0 the day CH ships the set, or the slack becomes a free slot.
  select 'live_product_has_ch_bindings', count(*), 1::bigint,
         'an ACTIVE LIVE product with zero CH-bound variants is serving prices off the fallback rung, not off any card. pre_release is correctly exempt — synthesis is its path. Budget 1 = O-Pee-Chee (CH ships a 4-card shell for its 2025 set, so 0 of 8,398 can bind); DROP TO 0 once CH ships it, or the slack becomes a free slot'
    from products p
   where p.is_active and p.lifecycle_status = 'live'
     and not exists (select 1 from player_product_variants v
                     join player_products pp on pp.id = v.player_product_id
                     where pp.product_id = p.id and v.cardhedger_card_id is not null)
  union all
  select 'active_pre_release_has_baseline', count(*), 0::bigint,
         'the pre_release mirror of live_product_has_ch_bindings: with no pre_release_base_ev the whole roster renders at $0'
    from products p
   where p.is_active and p.lifecycle_status = 'pre_release'
     and not exists (select 1 from player_products pp
                     where pp.product_id = p.id and pp.pre_release_base_ev is not null)
  union all
  -- Budget 0. A LIVE product with zero CH bindings CANNOT be priced, so its
  -- never-priced state is not independent evidence of staleness — it is
  -- already counted above. Excluding exactly that set (live + zero bindings,
  -- no wider) stops one root cause raising two alerts.
  select 'pricing_not_stale', count(*), 0::bigint,
         'active live/dormant product whose newest pricing_cache write is older than its refresh cadence (30h live, 17d dormant). Never-priced counts as stale. pre_release skips the pricing crons by design. A LIVE product with zero CH bindings is excluded because it CANNOT be priced and live_product_has_ch_bindings already counts it — one defect, one alert'
    from products p
   where p.is_active and p.lifecycle_status in ('live', 'dormant')
     and not (p.lifecycle_status = 'live'
              and not exists (select 1 from player_product_variants v
                              join player_products pp on pp.id = v.player_product_id
                              where pp.product_id = p.id
                                and v.cardhedger_card_id is not null))
     and coalesce((select max(pc.fetched_at) from pricing_cache pc
                   join player_products pp on pp.id = pc.player_product_id
                   where pp.product_id = p.id),
                  '1970-01-01'::timestamptz)
         < now() - (case when p.lifecycle_status = 'dormant' then interval '17 days'
                         else interval '30 hours' end)
  union all
  select 'no_truncate_granted_to_client', count(*), 34::bigint,
         'RLS does not gate TRUNCATE; PostgREST never needs it. Drop budget to 0 after the hygiene revokes'
    from information_schema.role_table_grants
   where table_schema='public' and grantee in ('anon','authenticated')
     and privilege_type='TRUNCATE'
  union all
  select 'no_unprotected_public_table', count(*), 0::bigint,
         'public table with RLS off AND a grant to anon/authenticated — gotcha #12'
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind='r' and not c.relrowsecurity
     and exists (select 1 from information_schema.role_table_grants g
                 where g.table_schema='public' and g.table_name=c.relname
                   and g.grantee in ('anon','authenticated'))
  union all
  select 'no_permissive_insert_policy', count(*), 0::bigint,
         'INSERT policy with WITH CHECK (true) trusts every column, status and invite_code included'
    from pg_policies
   where schemaname='public' and cmd='INSERT' and with_check='true'
  union all
  select 'no_client_writable_billing_cols', count(*), 0::bigint,
         'a client role can UPDATE a billing column on profiles — RLS gates rows, grants gate columns'
    from information_schema.role_column_grants
   where table_schema='public' and table_name='profiles'
     and grantee in ('anon','authenticated') and privilege_type='UPDATE'
     and column_name in ('subscription_plan','subscription_status','analyses_used',
                         'analyses_reset_at','stripe_customer_id',
                         'stripe_subscription_id','current_period_end')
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
  select 'no_colliding_player_names', count(*), 99::bigint,
         'UNIQUE(name,sport_id) misses accents, case, punctuation, NFC/NFD twins and Cyrillic homoglyphs'
    from (select 1 from players p join sports s on s.id = p.sport_id
           where p.name not like '%/%'
           group by s.id, lower(regexp_replace(
             translate(normalize(p.name, NFD),
                       'асеёіјорѕухАСЕЁІЈОРЅУХ',
                       'aceeijopsyxACEEIJOPSYX'),
             '[^A-Za-z ]', '', 'g'))
          having count(*) > 1) x
  union all
  select 'active_products_have_autos', count(*), 11::bigint,
         'computePlayerPyp bails on null hobby_autos_per_case, hiding PYP with no error'
    from products where is_active and hobby_autos_per_case is null
  union all
  select 'no_stale_pre_release', count(*), 0::bigint,
         'lifecycle drives the 1.40x pre-release markup. Floor is 0 — a product past its own release date while still flagged pre_release is a defect'
    from products where is_active and lifecycle_status = 'pre_release' and release_date < current_date
  union all
  select 'no_orphan_extra_player_ids', count(*), 0::bigint,
         'UUID[] with no FK; a dangling id is silently dropped in lib/analysis.ts'
    from user_breaks ub, unnest(ub.extra_player_product_ids) as x(pp_id)
   where not exists (select 1 from player_products pp where pp.id = x.pp_id);
$function$;
