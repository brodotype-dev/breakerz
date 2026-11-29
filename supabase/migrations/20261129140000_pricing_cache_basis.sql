-- Record WHICH rung produced each cached price.
--
-- `pricing_cache` stores a number but not where it came from, and the refresh
-- has five quite different ways of producing one. At the time of writing,
-- 4,180 of 6,316 priced rows (66%) were NOT computed from their own product's
-- CardHedger cards — they were copied from the same player in a different
-- product, looked up by a bare name search, or floored at $8. None of that is
-- visible to a reader: `lib/pricing-read.ts` reports `pricingSource: 'cached'`
-- for every cache hit, and `PlayerWithPricing.pricingSource` already has
-- 'cross-product' and 'default' values that the read path could never emit.
--
-- `variants_priced` half-encodes this already (null = a fallback rung), but it
-- cannot tell a cross-product copy from a floor, and nothing reads it.
--
-- Note this is a DIFFERENT axis from `confidence`, and both are needed.
-- Confidence is CardHedger's certainty in a price. Basis is whose price it is.
-- A cross-product copy can be perfectly confident and still be the wrong
-- product's number.
--
-- Values, in descending order of "this is actually about this product":
--   variant_aggregated — aggregated across this player_product's own variants
--   single_card        — one CH card bound to this player_product
--   name_search        — CH 90-day raw lookup by player name only, NOT scoped
--                        to the product
--   cross_product      — this player's EV copied from a DIFFERENT product
--                        (the siblingPricing rung)
--   default_floor      — a rank/line floor or the legacy $15/$8 default; no
--                        market data at all
--
-- Nullable: every row written before this migration has an unknown basis, and
-- readers must treat null as unknown rather than assuming the good case.

alter table public.pricing_cache
  add column if not exists pricing_basis text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pricing_cache_pricing_basis_check'
  ) then
    alter table public.pricing_cache
      add constraint pricing_cache_pricing_basis_check
      check (pricing_basis is null or pricing_basis in (
        'variant_aggregated','single_card','name_search','cross_product','default_floor'
      ));
  end if;
end $$;

comment on column public.pricing_cache.pricing_basis is
  'Which refresh rung produced this price. NULL = written before 2026-11-29, basis unknown. Distinct from `confidence`: basis is whose data this is, confidence is CardHedger''s certainty in it.';

-- Readers filter on this to find prices that are not about their own product.
create index if not exists pricing_cache_basis_idx
  on public.pricing_cache (pricing_basis)
  where pricing_basis is not null;

notify pgrst, 'reload schema';
