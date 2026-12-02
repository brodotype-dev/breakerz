-- Merge the "Alperun Sengun" typo onto the correct "Alperen Sengun".
--
-- PENDING — the permission classifier declines DELETEs, so this runs from the
-- Supabase SQL editor.
--
-- Found by the new no_wrong_player_ch_binding invariant: 16 variants on
-- 2025-26 Topps Cosmic Chrome Basketball were bound to CardHedger cards whose
-- player_name reads "Alperen Sengun" while ours read "Alperun". CardHedger is
-- right; the typo is ours. Notably the matcher bound the CORRECT card anyway,
-- because it keys on card number rather than name.
--
-- THIS IS A MERGE, NOT A RENAME, and the shape is the trap from 2026-11-29:
-- both spellings exist as players, both hold a player_product on the SAME live
-- product, and the valuable data sits on the WRONG spelling.
--
--   Alperun Sengun (typo)    pp 43f0c43f  insert_only=false  15 variants  1 cached
--   Alperen Sengun (correct) pp 56b689c9  insert_only=true    1 variant   0 cached
--
-- Renaming or deleting the typo row would therefore have destroyed card #44's
-- base plus all 14 ch-native parallels on a live product. UNIQUE(player_id,
-- product_id) also blocks a plain re-point, since the correct player already
-- holds a row for that product.
--
-- Checked before touching anything:
--   * the two variant sets do not overlap on (variant_name, card_number), so
--     moving the stub's variant cannot violate the identity index added
--     2026-12-01;
--   * EVERY foreign key onto players is ON DELETE CASCADE — user_chase_list,
--     player_risk_flags, breakerz_sentiment_history, prospect_rankings — and
--     all four hold ZERO rows for the typo player, so the delete carries
--     nothing with it. That check is the whole difference between this and the
--     delete that was nearly run on 2026-11-29.

-- 1. Move the stub's lone autograph variant onto the keeper, so nothing is lost.
update player_product_variants
   set player_product_id = '43f0c43f-5ec1-489b-a7fa-9885fc4a6509'
 where player_product_id = '56b689c9-5c37-48b6-a271-a292e0fd985e';

-- 2. Carry its card number across. hydrateVariantsFromCatalog scopes CH
--    attachment by this array, so dropping ESS-AS would orphan that card on the
--    next re-hydrate.
update player_products
   set checklist_card_numbers = array(
         select distinct unnest(checklist_card_numbers || array['ESS-AS'])
       )
 where id = '43f0c43f-5ec1-489b-a7fa-9885fc4a6509';

-- 3. The now-empty stub goes. insert_only stays false on the keeper, which is
--    correct: he has a base card, so he belongs in team filters.
delete from player_products
 where id = '56b689c9-5c37-48b6-a271-a292e0fd985e';

-- 4. Re-point the keeper at the correctly-spelled player. pricing_cache is
--    keyed on player_product_id, which does not change, so the cached EV
--    survives untouched.
update player_products
   set player_id = '23967ece-2bd0-4c73-af51-005cfa7b9eed'
 where id = '43f0c43f-5ec1-489b-a7fa-9885fc4a6509';

-- 5. Retire the typo identity.
delete from players
 where id = '53d4de31-c46f-4eba-b03e-4ccb67b28dcd'
   and name = 'Alperun Sengun';
