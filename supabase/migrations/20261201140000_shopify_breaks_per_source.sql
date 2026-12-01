-- Per-source configuration for Shopify break storefronts.
--
-- The first cut hardcoded `SHOP_ORIGIN` in lib/breaker-asks.ts and registered
-- the shop as its own feed `kind` ('ballers_bank'). Both are wrong at N > 1:
-- a kind-per-shop means a CHECK-constraint migration every time we add a
-- breaker, and a module constant means a code change to do what is plainly
-- configuration.
--
-- So the kind becomes the PROTOCOL ('shopify_breaks' — any Shopify storefront
-- that sells slots as variants) and the source row names the shop. One
-- migration, N shops, each addable with an INSERT.
--
--   identifier         shop slug, stable, and what breaker_slot_asks.shop stores
--   base_url           origin to fetch from
--   collection_handle  which collection holds the breaks, or NULL
--
-- `collection_handle` is nullable because the two shops we verified expose
-- their boards differently, and that difference is load-bearing:
--
--   The Ballers Bank  → /collections/breaks/products.json  (a curated
--                        collection; completed breaks are UNPUBLISHED, so the
--                        board only ever shows what is live and a missed pull
--                        is permanently lost data)
--   Layton Sports     → /products.json?page=1..N            (no breaks
--                        collection; completed breaks STAY PUBLISHED with
--                        their full price vector, 851 of them, so history is
--                        backfillable at any time)
--
-- NULL therefore means "walk the whole catalog and keep what looks like a
-- break", which is the only way to reach an archive that is not collected.

alter table public.break_feed_sources
  add column if not exists base_url text;
alter table public.break_feed_sources
  add column if not exists collection_handle text;

comment on column public.break_feed_sources.base_url is
  'Origin to fetch from, e.g. https://theballersbank.com. Used by shopify_breaks sources.';
comment on column public.break_feed_sources.collection_handle is
  'Shopify collection holding the breaks. NULL = paginate the whole /products.json catalog (needed for shops that never collect their archive).';

-- ---------------------------------------------------------------------------
-- Retire the kind-per-shop value in favour of the protocol kind.
--
-- Rows are migrated BEFORE the constraint is tightened, so no row is ever
-- invalid. Nothing has run against 'ballers_bank' yet (last_scraped_at is
-- null and upcoming_breaks has no rows of that kind), so this rewrites
-- configuration, not history.
-- ---------------------------------------------------------------------------
alter table public.break_feed_sources
  drop constraint if exists break_feed_sources_kind_check;

update public.break_feed_sources
   set kind = 'shopify_breaks',
       identifier = 'ballers_bank',
       base_url = 'https://theballersbank.com',
       collection_handle = 'breaks',
       label = 'The Ballers Bank — breaks (live board only)'
 where kind = 'ballers_bank';

alter table public.break_feed_sources
  add constraint break_feed_sources_kind_check
  check (kind in ('steel_city', 'fanatics_live', 'shopify_breaks'));

alter table public.upcoming_breaks
  drop constraint if exists upcoming_breaks_kind_check;

update public.upcoming_breaks
   set kind = 'shopify_breaks'
 where kind = 'ballers_bank';

alter table public.upcoming_breaks
  add constraint upcoming_breaks_kind_check
  check (kind in ('steel_city', 'fanatics_live', 'shopify_breaks'));

-- ---------------------------------------------------------------------------
-- Register Layton, INACTIVE.
--
-- Verified 2026-12-01 against the live catalog: 888 per-team price vectors,
-- 851 of them fully sold out with every price still published, and 88 breaks
-- / 2,954 priced slots matching 7 of our 11 active products under our own
-- strict title matcher. That is realized clearing-price data we have no other
-- route to.
--
-- Seeded `is_active = false` on purpose: registering a source is configuration,
-- but switching one on changes what the nightly cron does. Flip it when the
-- shop-level weighting question is settled — one shop contributing 2,954 slots
-- would otherwise dominate the delta aggregates by row count.
-- ---------------------------------------------------------------------------
insert into public.break_feed_sources
  (kind, identifier, label, base_url, collection_handle, is_active)
values
  ('shopify_breaks', 'layton',
   'Layton Sports Cards — breaks (archive retains prices)',
   'https://laytonsportscards.com', null, false)
on conflict (kind, identifier) do nothing;

notify pgrst, 'reload schema';
