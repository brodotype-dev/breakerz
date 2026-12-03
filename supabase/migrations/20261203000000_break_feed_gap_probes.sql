-- Break Feed: cache what CardHedger and setchecklists actually have for each
-- coverage gap, so the board answers "can this even be onboarded?" BEFORE the
-- admin clicks Prepare.
--
-- Why a table and not a probe on render: the gap list is ~40 distinct phrases,
-- and each probe is 3 network calls (CH set search, CH card count, checklist
-- CSV). That is ~120 calls per page view against two third parties. The feed's
-- own rule already says it (docs/break-feed.md): store what we pull, never
-- fetch on render.
--
-- `ch_card_count` is the load-bearing column, NOT `ch_set_name`. Four sets we
-- looked for exist in CH as a row with 0 or 1 cards behind them (Gilded,
-- Panini Absolute FB, Stadium Club BB, Five Star BB), so a set-exists signal
-- reads green on exactly the products that cannot be priced. NULL means "we
-- could not count" (timeout, error) and is deliberately distinct from 0,
-- which means "CH has this set and it is empty".

create table if not exists break_feed_gap_probes (
  phrase_key          text primary key,
  phrase              text not null,
  sport               text,
  ch_set_name         text,
  ch_card_count       integer,
  ch_candidate_count  integer not null default 0,
  checklist_available boolean not null default false,
  checklist_cards     integer,
  checklist_url       text,
  error               text,
  probed_at           timestamptz not null default now()
);

comment on table break_feed_gap_probes is
  'Per-gap onboarding feasibility, filled by the nightly break-feed cron and the admin Re-probe button. Read by /admin/break-feed. Never written on page render.';
comment on column break_feed_gap_probes.ch_card_count is
  'Cards CardHedger holds for ch_set_name. NULL = count failed (not zero). 0/1 = set row exists but is empty — the case a set-exists check would miss.';

create index if not exists break_feed_gap_probes_probed_at_idx
  on break_feed_gap_probes (probed_at desc);

-- Admin-only / internal (CLAUDE.md gotcha #12). Only supabaseAdmin touches
-- this; nothing consumer-facing reads it, so the client roles get nothing.
alter table break_feed_gap_probes enable row level security;
revoke all on break_feed_gap_probes from anon, authenticated;

notify pgrst, 'reload schema';
