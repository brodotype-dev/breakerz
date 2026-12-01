-- Breaker slot asks — what breakers actually charge, per slot, from their own
-- storefronts.
--
-- This is MARKET data, not catalog truth. CardHedger remains the source of
-- truth for what a card is worth; this table records what a breaker is asking
-- for a spot, which is a different quantity and frequently a wrong one. That
-- asymmetry is the whole product: the market herds, we don't, and the delta
-- between these asks and our model is the thing BreakIQ sells.
--
-- Why a table of its own rather than a column on upcoming_breaks:
--
--   upcoming_breaks carries ONE price per listing, because the sources it was
--   built for (Steel City via Alexandria, Fanatics Live via scrape) publish
--   one spot price per break. A Shopify break storefront publishes a price
--   PER TEAM — 30 of them for a PYT break, 187 for pick-your-player — and
--   that vector is the signal. Collapsing it to a min or a mean throws away
--   exactly the shape we want (Dodgers $436.99 next to Rockies $14.99 in the
--   same break is the compression curve, measured instead of assumed).
--
-- Append-only, one row per (slot, refresh). The same break's teams get
-- re-recorded on every pull until it sells out, which is deliberate: that is
-- the per-slot sell-through curve, and it tells us which teams got claimed
-- first at which price. Same reasoning as upcoming_break_snapshots — the
-- simplest write wins because the point of the table is to stop losing data.
-- ~280 rows per pull at today's board size, so ~100k/year. Nothing.
--
-- Rows are written whether or not the break matches a product we carry. At
-- time of writing ZERO of the four live Ballers Bank breaks map to an active
-- product (2026 Topps Series 2, Bowman Chrome, 2026-27 Topps Basketball,
-- Under Wraps bats — none onboarded), so a match-gated table would be empty
-- and this source would look broken when it is actually working fine and
-- telling us our catalog is behind the market. Unmatched asks are still
-- readable market structure; matched ones additionally become
-- market_observations rows that drive the delta math.

create table if not exists public.breaker_slot_asks (
  id uuid primary key default gen_random_uuid(),

  -- Soft reference to the feed source that found this. Nullable + ON DELETE
  -- SET NULL so deactivating a source never destroys its price history.
  source_id   uuid references public.break_feed_sources(id) on delete set null,
  -- Denormalised shop key ('ballers_bank') so a rollup needs no join.
  shop        text not null,

  -- The break this slot belongs to. `break_ref` is the shop's own stable id
  -- (the Shopify product id), matching upcoming_breaks.source_ref.
  break_ref   text not null,
  break_title text not null,
  break_url   text,
  -- 'pyt' (one slot per team) | 'pyp' (one slot per player) | null
  configuration text,
  sport       text,

  -- The slot itself.
  slot_type   text not null check (slot_type in ('team', 'player', 'other')),
  -- The shop's own label, kept verbatim: 'Los Angeles Dodgers',
  -- 'LAD - Shohei Ohtani', 'All Other Players (anyone not listed)'.
  slot_label  text not null,
  ask_price   numeric(10, 2) not null,
  -- Shopify's per-variant availability. False means the spot is claimed,
  -- which is the demand half of the signal.
  is_available boolean,

  -- Resolution against our catalog, denormalised because it must record what
  -- was true AT THE TIME. A later re-match that changes the mapping must not
  -- silently rewrite price history.
  matched_product_id uuid references public.products(id) on delete set null,
  resolved_team      text,
  resolved_player_id uuid references public.players(id) on delete set null,
  -- The market_observations row we projected this ask into, when it resolved.
  -- Null means "kept as raw market structure only" — either unmatched product,
  -- unresolved slot, or an unchanged repeat of an ask already observed.
  observation_id     uuid references public.market_observations(id) on delete set null,

  observed_at timestamptz not null default now()
);

-- The per-slot sell-through curve for one break, newest first.
create index if not exists breaker_slot_asks_break_idx
  on public.breaker_slot_asks (shop, break_ref, observed_at desc);

-- Dedupe lookup: "what did we last see for this exact slot?"
create index if not exists breaker_slot_asks_slot_idx
  on public.breaker_slot_asks (shop, break_ref, slot_label, observed_at desc);

-- Per-product market rollups over a window.
create index if not exists breaker_slot_asks_product_idx
  on public.breaker_slot_asks (matched_product_id, observed_at desc)
  where matched_product_id is not null;

-- The Market Delta panel's default read.
create index if not exists breaker_slot_asks_observed_idx
  on public.breaker_slot_asks (observed_at desc);

comment on table public.breaker_slot_asks is
  'Per-slot asking prices scraped from breaker storefronts. Market observation, never catalog truth — CardHedger remains the pricing source of truth. Append-only; matched rows are projected into market_observations.';

-- ---------------------------------------------------------------------------
-- Register the new feed kind.
--
-- break_feed_sources / upcoming_breaks both CHECK `kind`, so a third source
-- needs both constraints widened. Shopify break storefronts are a third
-- fidelity: like Steel City they pre-list breaks with prices, but unlike
-- Steel City the price is a per-team vector rather than one spot price.
-- ---------------------------------------------------------------------------
alter table public.break_feed_sources
  drop constraint if exists break_feed_sources_kind_check;
alter table public.break_feed_sources
  add constraint break_feed_sources_kind_check
  check (kind in ('steel_city', 'fanatics_live', 'ballers_bank'));

alter table public.upcoming_breaks
  drop constraint if exists upcoming_breaks_kind_check;
alter table public.upcoming_breaks
  add constraint upcoming_breaks_kind_check
  check (kind in ('steel_city', 'fanatics_live', 'ballers_bank'));

-- identifier is the Shopify collection handle the breaks live under.
insert into public.break_feed_sources (kind, identifier, label)
values ('ballers_bank', 'breaks', 'The Ballers Bank — Breaks (per-team asks)')
on conflict (kind, identifier) do nothing;

-- ---------------------------------------------------------------------------
-- Data API exposure (CLAUDE.md gotcha #12): admin/cron only, service role
-- only. Nothing here is consumer-facing — the consumer surface reads
-- market_observations, which already has its own grants.
-- ---------------------------------------------------------------------------
revoke all on public.breaker_slot_asks from anon, authenticated;

notify pgrst, 'reload schema';
