-- O-Pee-Chee Platinum Hockey: correct the CardHedger set name and flip to live.
--
-- Applied to prod 2026-12-02 as opc_platinum_fix_ch_set_and_go_live.
--
-- Asked for as "the lifecycle flip". The flip alone is nearly cosmetic — this
-- product has 0 cached prices and 0 pre-release baselines, so there is nothing
-- for a markup to act on. The real finding sat next to it.
--
-- 1. ch_set_name read '2020 O-Pee-Chee Platinum Hockey' — off by FIVE YEARS on
--    a 2025-26 product, with 5,000 cards of that 2020 catalog in ch_set_cache.
--
--    Nothing was mis-bound yet (0 of 8,398 variants carried a
--    cardhedger_card_id) but this was a loaded gun: our card numbers are plain
--    integers (322, 296, 448) and the 2020 catalog numbers the same way, so the
--    next re-match would have bound 2025-26 cards to 2020 cards BY NUMBER —
--    exactly the Donruss number-only failure, pre-loaded on an ACTIVE product.
--    no_wrong_player_ch_binding would have caught it, but after the fact.
--
--    Repointed to '2025 O-Pee-Chee Platinum Hockey', which CardHedger DOES
--    carry; contrary to the "CH catalog gap" note in CLAUDE.md the set row
--    exists. It is a SHELL though — 4 cards (Crosby, Bedard, Jack Hughes,
--    Sennecke) against our 8,398 variants, and the 2026 set has 0. So matching
--    still finds almost nothing, but it is now honestly nothing rather than
--    wrongly something, the Data Health probe reports the true gap instead of a
--    false 5,000, and the day CardHedger populates that set our matcher starts
--    working with no further change.
--
-- 2. lifecycle_status pre_release -> live. Released 2026-05-20, six months ago,
--    so pre_release was stale and applying the 1.40x display markup plus the
--    1.15x RELEASE_PREMIUM on the math layer. Clears no_stale_pre_release,
--    whose budget then ratchets 1 -> 0.
--
--    live_since is the RELEASE DATE, not now(), and that is a deliberate
--    deviation from setProductLifecycle. That action stamps now() because it
--    assumes you flip on release day; freshnessMultiplier() would then read
--    days=0 and return 1 + 0.20 = 1.20 — a "just dropped" premium on a product
--    half a year old. Backdating gives 196 days, past the 30-day floor, so the
--    multiplier is 1.0, which is the truth.
--
--    Net effect once this product has prices: math layer 1.15 -> 1.0, display
--    layer 1.40 -> 1.20, so 1.61x combined down to 1.20x.
--
-- Left for a product decision, deliberately not touched: this product shows a
-- 246-player roster at $0, so is_active = true is arguably wrong until
-- CardHedger fills the set or a pre-release baseline is built.
--
-- The orphaned 2020 ch_set_cache rows stay. ch_set_cache is keyed by set name
-- and nothing references that name now, so they are inert; deleting 5,000 rows
-- of a real CardHedger catalog to tidy up would be the worse trade.
update products
   set ch_set_name      = '2025 O-Pee-Chee Platinum Hockey',
       lifecycle_status = 'live',
       live_since       = release_date::timestamptz
 where id = 'fb75c343-dfc8-4e14-b963-21b4f62c4e04'
   and name = 'O-Pee-Chee Platinum Hockey'
   and lifecycle_status = 'pre_release';
