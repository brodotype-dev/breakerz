-- Remembers which Break Feed coverage gaps we have already told someone about.
--
-- Applied to prod 2026-12-01 as break_feed_gap_notices.
--
-- Without this the nightly cron emails the same gap every night forever, which
-- trains the recipient to filter it — the failure mode of every alert nobody
-- asked to receive twice. One row per gap phrase, written the first time the
-- gap is observed to be ONBOARDABLE (CardHedger carries the set AND a checklist
-- exists AND we know the sport), with `notified_at` stamped once mail goes out.
--
-- Keyed on the phrase rather than a product id precisely because no product
-- exists yet — that is what makes it a gap.
create table if not exists break_feed_gap_notices (
  phrase                 text primary key,
  sport                  text,
  ask_dollars            numeric,
  break_count            integer,
  ch_set_name            text,
  checklist_cards        integer,
  became_actionable_at   timestamptz not null default now(),
  notified_at            timestamptz
);

comment on table break_feed_gap_notices is
  'One row per break-feed coverage gap that has become onboardable. Exists so the nightly notification fires once per gap, not once per night.';

-- Gotcha #12: admin/cron only, reached solely through supabaseAdmin. Never a
-- consumer read.
revoke all on break_feed_gap_notices from anon, authenticated;

notify pgrst, 'reload schema';
