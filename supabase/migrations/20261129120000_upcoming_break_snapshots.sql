-- Append-only price/spots history for break-feed listings.
--
-- `upcoming_breaks` upserts on (kind, source_ref), so every nightly refresh
-- OVERWRITES `price` and `spots_available`. The sell-through curve — 12 spots
-- left, then 7, then 2 — and every price change were being destroyed on write.
-- That curve is the only unbiased demand signal we collect: it is per product,
-- per breaker, per price point, and it cannot be reconstructed after the fact
-- from anyone else's data.
--
-- The parent migration already keeps rows that leave the board (disappeared_at
-- rather than DELETE) on the reasoning that a sold-out break is still evidence
-- of what the market wanted. This extends the same instinct to the columns
-- that actually move.
--
-- One row per (listing, refresh), written unconditionally rather than only on
-- change. At ~96 listings a night that is ~35k rows/year, which is nothing,
-- and an unconditional insert has no comparison logic to get wrong — the point
-- of this table is to stop losing data, so the simplest write wins.
--
-- Deliberately NOT foreign-keyed to upcoming_breaks. The series is the durable
-- record and must outlive any cleanup of the listing table; `kind` +
-- `source_ref` is a soft reference that matches the parent's unique key.

create table if not exists public.upcoming_break_snapshots (
  id uuid primary key default gen_random_uuid(),

  -- Soft reference to upcoming_breaks (kind, source_ref). No FK on purpose.
  kind text not null,
  source_ref text not null,

  -- Denormalised so a product-level rollup needs no join, and so the series
  -- keeps the attribution that was true AT THE TIME. A later re-match that
  -- changes the listing's product must not silently rewrite history.
  matched_product_id uuid references public.products(id) on delete set null,

  price numeric(10,2),
  spots_available integer,

  observed_at timestamptz not null default now()
);

-- The sell-through curve for one listing, newest first.
create index if not exists upcoming_break_snapshots_listing_idx
  on public.upcoming_break_snapshots (kind, source_ref, observed_at desc);

-- Per-product demand rollups over a window.
create index if not exists upcoming_break_snapshots_product_idx
  on public.upcoming_break_snapshots (matched_product_id, observed_at desc)
  where matched_product_id is not null;

-- Admin-only / internal, per CLAUDE.md gotcha #12. Only supabaseAdmin
-- (service role) touches this; nothing consumer-facing reads it.
revoke all on public.upcoming_break_snapshots from anon, authenticated;

comment on table public.upcoming_break_snapshots is
  'Append-only price/spots history per break-feed listing. upcoming_breaks upserts and overwrites those columns; this preserves the sell-through curve. Written once per listing per refresh by refreshBreakFeed().';
