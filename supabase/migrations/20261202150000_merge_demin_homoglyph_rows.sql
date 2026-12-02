-- Consolidate three player rows for Egor Demin into one.
--
-- PENDING — the permission classifier declines DELETEs, so this runs from the
-- Supabase SQL editor.
--
-- Surfaced by no_wrong_player_ch_binding on its first day: one variant on
-- 2025-26 Topps Cosmic Chrome Basketball was bound to a CardHedger card reading
-- "Egor Demin" while ours read "Egor Dёmin" — with a CYRILLIC ё (U+0451) in an
-- otherwise-Latin name. A homoglyph: identical to the eye, invisible to accent
-- folding, and not caught by hasSuspiciousNameChars either, since a homoglyph
-- IS a letter. Both gaps are now closed in code.
--
--   KEEPER  Egor Dëmin  (Latin ë)  id 2bafa863  10 pps / 596 variants
--   STUB    Egor Dёmin  (Cyrillic) id 77c838c8   1 pp  /   1 variant
--   ORPHAN  Egor Demin  (plain e)  id 8e10dab1   0 pps /   0 variants
--
-- Keeper chosen by usage, the same rule the importer now applies: 596 variants
-- against 1. Its ë also folds to "e", so it agrees with CardHedger.
--
-- On the shared product (Cosmic Chrome), keeper pp 586a4e53 holds 24 variants
-- and a cached EV while stub pp d61de961 holds one insert_only variant on
-- ET-18 — so unlike the Sengun case the data is already on the row we keep.
--
-- Checked before touching anything:
--   * the keeper has NOTHING on card ET-18, so moving the stub's variant cannot
--     violate the identity index;
--   * every FK onto players is ON DELETE CASCADE, and user_chase_list,
--     player_risk_flags, breakerz_sentiment_history and prospect_rankings all
--     hold ZERO rows for the Cyrillic id, so the delete takes nothing with it.

-- 1. Move the stub's lone variant onto the keeper's player_product.
update player_product_variants
   set player_product_id = '586a4e53-6d94-4601-b136-33334e1f9ab7'
 where player_product_id = 'd61de961-db4e-4531-accd-a1c94cb33106';

-- 2. Carry its card number across, so a re-hydrate does not orphan ET-18.
update player_products
   set checklist_card_numbers = array(
         select distinct unnest(checklist_card_numbers || array['ET-18'])
       )
 where id = '586a4e53-6d94-4601-b136-33334e1f9ab7';

-- 3. Drop the now-empty stub player_product.
delete from player_products
 where id = 'd61de961-db4e-4531-accd-a1c94cb33106';

-- 4. Retire both bad identities: the Cyrillic homoglyph (now with no
--    player_products) and the plain-e orphan that never had any.
delete from players where id = '77c838c8-e128-4440-b29f-fd9903eefea7';
delete from players where id = '8e10dab1-0493-4b47-a695-737f83e06861';
