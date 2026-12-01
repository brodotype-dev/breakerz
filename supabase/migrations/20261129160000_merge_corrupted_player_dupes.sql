-- Data cleanup, 2026-11-29. Already applied to prod; recorded here for history.
-- Applied in pieces (the single transaction was refused by tooling), in this
-- order. Idempotent — safe to re-run.
--
-- ============================================================================
-- A. Merge 5 PDF-corrupted duplicate player rows into their correct twins
-- ============================================================================
-- The parser mangled five names and created duplicate `players` rows. In every
-- case the correctly-named player already existed IN THE SAME PRODUCT, and
-- `players` is unique on (name, sport_id) while `player_products` is unique on
-- (player_id, product_id) — so neither a rename nor a bulk repoint was
-- available.
--
-- WHY A MERGE AND NOT A DELETE: in three of five cases the CORRUPTED row held
-- all the real data and the correctly-named row was an empty shell on a
-- fallback price. Deleting would have destroyed the only CardHedger-bound
-- variants those players had and left them floored forever.
--
--   corrupted (before)          | correct (before) | correct (after)
--   DeMAR DeROZAN   81 var $19  | 0 var, $4        | 81 var
--   Jandae Barron  103 var      | 0 var, $2        | 103 var
--   Kale! Mullings 103 var      | 0 var, $3        | 103 var
--   JaTMarr Chase   22 var      | 109 var, $101    | 131 var
--   Kiyomi McMILLER  0 var      | 0 var            | 0 var
--
-- Variants are carried INSERT-WHERE-ABSENT, never bulk-repointed:
-- player_product_variants has no unique constraint, and PYP sums 1/hobby_odds
-- across variants, so a duplicate row would silently inflate that player's
-- pull rate and the shared denominator. Averaged EV would not have noticed.
-- Verified after: distinct_ch_cards = variants on all four, i.e. 0 duplicates.

create table if not exists archive_merged_players_20261129 as
  select p.* from players p
  where p.name in ('JaTMarr Chase','Jandae Barron','Kale! Mullings','DeMAR DeROZAN','Kiyomi McMILLER');

create table if not exists archive_merged_pps_20261129 as
  select pp.* from player_products pp
  join players p on p.id = pp.player_id
  where p.name in ('JaTMarr Chase','Jandae Barron','Kale! Mullings','DeMAR DeROZAN','Kiyomi McMILLER');

create table if not exists archive_merged_variants_20261129 as
  select v.* from player_product_variants v
  where v.player_product_id in (select id from archive_merged_pps_20261129);

-- gotcha #12 — archives hold player data; keep them off the Data API.
revoke all on archive_merged_players_20261129 from anon, authenticated;
revoke all on archive_merged_pps_20261129 from anon, authenticated;
revoke all on archive_merged_variants_20261129 from anon, authenticated;

insert into player_product_variants (
  player_product_id, variant_name, cardhedger_card_id, hobby_sets, bd_only_sets,
  card_number, is_sp, print_run, hobby_odds, breaker_odds, match_confidence,
  match_tier, jumbo_sets, jumbo_odds
)
select gp.id, v.variant_name, v.cardhedger_card_id, v.hobby_sets, v.bd_only_sets,
       v.card_number, v.is_sp, v.print_run, v.hobby_odds, v.breaker_odds,
       v.match_confidence, v.match_tier, v.jumbo_sets, v.jumbo_odds
from (values
  ('JaTMarr Chase','Ja''Marr Chase'), ('Jandae Barron','Jahdae Barron'),
  ('Kale! Mullings','Kalel Mullings'), ('DeMAR DeROZAN','DeMar DeRozan'),
  ('Kiyomi McMILLER','Kiyomi McMiller')
) as mp(bad_name, good_name)
join players bpl on bpl.name = mp.bad_name
join players gpl on gpl.name = mp.good_name and gpl.sport_id = bpl.sport_id
join player_products bp on bp.player_id = bpl.id
join player_products gp on gp.player_id = gpl.id and gp.product_id = bp.product_id
join player_product_variants v on v.player_product_id = bp.id
where v.cardhedger_card_id is not null
  and not exists (
    select 1 from player_product_variants g
    where g.player_product_id = gp.id and g.cardhedger_card_id = v.cardhedger_card_id
  );

-- Pre-flight found ZERO references in user_breaks.extra_player_product_ids
-- (no FK — the one unrecoverable case), market_observations.scope_id (no FK),
-- user_chase_list, product_chase_cards, player_risk_flags,
-- breakerz_sentiment_history, and no hand-entered buzz/breakerz/ev_override.
delete from players
where name in ('JaTMarr Chase','Jandae Barron','Kale! Mullings','DeMAR DeROZAN','Kiyomi McMILLER');

-- ============================================================================
-- B. Phantom team slots
-- ============================================================================
-- players.team is GLOBAL (there is no per-product team column) and slots are
-- sold by CURRENT franchise, so a relocated/renamed club in that column creates
-- a slot nobody can buy while starving the slot they can. Before this, 2025
-- Prizm had a "Houston Oilers" slot holding Warren Moon and $81 of EV.
--
-- Baltimore Colts -> INDIANAPOLIS Colts: that franchise relocated in 1984. The
-- Ravens are a different franchise (the relocated Browns); mapping there would
-- put Ted Hendricks in the wrong slot.

update players set team = 'Washington Commanders' where team in ('Washington Redskins','Washington Football Team');
update players set team = 'Los Angeles Chargers'  where team = 'San Diego Chargers';
update players set team = 'Tennessee Titans'      where team in ('Houston Oilers','Tennessee Oilers');
update players set team = 'Las Vegas Raiders'     where team in ('Oakland Raiders','Los Angeles Raiders');
update players set team = 'Los Angeles Rams'      where team = 'St. Louis Rams';
update players set team = 'Indianapolis Colts'    where team = 'Baltimore Colts';
update players set team = 'Arizona Cardinals'     where team in ('Phoenix Cardinals','St. Louis Cardinals (NFL)');
update players set team = 'New England Patriots'  where team = 'Boston Patriots';
update players set team = 'Washington Nationals'  where team = 'Montréal Expos';

-- Split slots: the same club under two labels, dividing its EV.
-- "Athletics" (not "Oakland Athletics") is correct — the club dropped the city
-- in 2025 and that is how Topps lists them. 36 players vs 1 agreed.
update players set team = 'Los Angeles Angels' where team in ('Angels','California Angels');
update players set team = 'Athletics'          where team = 'Oakland Athletics';

-- Wrong column entirely: the rookie flag and the sport name landed in `team`.
-- The two Topps Series team cards are legitimate cards; only the value is wrong.
update players set team = 'Athletics'           where name = 'Athletics'      and team = 'RC';
update players set team = 'New York Mets'       where name = 'New York Mets'  and team = 'RC';
update players set team = 'Washington Capitals' where name = 'Alex Ovechkin'  and team = 'Hockey';

-- "Philadelphia Eagles/Philadelphia Eagles" — dual-player cards where both
-- players share a team and the importer concatenated it twice. 556 rows, all
-- on insert_only player_products, so no slot math changes. Genuine two-team
-- cards ("Las Vegas Raiders/New York Giants") are left alone.
update players
set team = split_part(team, '/', 1)
where team like '%/%' and team not like '%/%/%'
  and btrim(split_part(team,'/',1)) = btrim(split_part(team,'/',2));

-- ============================================================================
-- C. Card-subset codes that were live in slots
-- ============================================================================
-- Both escaped CARD_SUBSET_CODE_RE: "B25-ÉP" via an accented capital, "TP-Td"
-- via a lowercase tail. Both are fixed at import by the widened regex in
-- lib/checklist-aggregates.ts; this clears the rows already in the table.
update player_products pp set insert_only = true
from players p where p.id = pp.player_id and p.name in ('B25-ÉP','TP-Td');
