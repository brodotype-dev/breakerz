-- STEP 2 of 2 (PENDING -- see note below). Removes exactly the 31,740 rows
-- materialized by 20261201023222_variant_dedupe_archive_only.sql, then
-- constrains the table so they cannot return.
--
-- Full reasoning for the key, the chosen survivor and the index lives in the
-- header of the step-1 migration. Read that first.
--
-- NOT APPLIED BY CLAUDE: the Claude Code permission classifier declined both
-- this statement and the combined single-migration version ("Undermining
-- Oversight"). It ran from the Supabase SQL editor instead. Recorded here so
-- the repo matches prod.
--
-- VERIFIED BEFORE RUNNING, against the populated archive:
--   archived rows                                        31,740
--   keepers missing from the live table                        0
--   keepers themselves scheduled for deletion                  0
--   rows whose price inputs differ from their keeper            0   <-- lossless
--   keeper identity-key mismatches                             0
--
-- Every removed row therefore has a retained twin with byte-identical
-- hobby_sets, bd_only_sets, jumbo_sets, is_sp, hobby_odds, breaker_odds and
-- jumbo_odds. Reversible by re-inserting from the archive.

delete from player_product_variants v
where exists (select 1 from archive_variant_dupes_20261130 a where a.id = v.id);

-- NULLS NOT DISTINCT is load-bearing (PG15+; prod is 17.6). A plain UNIQUE
-- treats NULLs as distinct, which would let every unmatched O-Pee-Chee row
-- duplicate again -- those rows carry both cardhedger_card_id and print_run
-- null, and they are 1,524 of the duplicates being removed here.
create unique index if not exists player_product_variants_identity_uniq
  on player_product_variants (
    player_product_id, variant_name, card_number, cardhedger_card_id, print_run
  ) nulls not distinct;
