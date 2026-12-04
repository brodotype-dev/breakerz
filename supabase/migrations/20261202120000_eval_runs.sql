-- Prompt eval runs.
--
-- `docs/prompts.md` ends with a "No evals" section and `lib/models.ts` says
-- outright that the model and EFFORT choices are "judgement calls, not
-- measurements". This is the table that lets them become measurements.
--
-- The dataset is not synthesised: `pending_insights` has been storing
-- `source_text` -> `parsed_updates` -> human verdict since 2026-04-30, which
-- is an input, an output and a label per row. 42 of those rows are text-only
-- and therefore replayable (25 applied, 17 discarded). Image-backed rows are
-- NOT replayable — `source_attachments` holds Discord CDN URLs that expire in
-- about 24h — and `tracked_source_scrape` rows are not either, because their
-- `source_text` is a URL whose live content has since changed. Both are
-- excluded by the runner rather than silently scored against stale input.
--
-- Two tables because a run and a case have different lifetimes: a run is the
-- thing you compare over time (did the pass rate move after a prompt edit),
-- a case is the thing you read when it fails.

create table if not exists public.eval_runs (
  id uuid primary key default gen_random_uuid(),

  -- Which suite ran. One value today ('insight_replay'); the column exists so
  -- a second suite does not need a migration.
  suite text not null,

  -- What was ACTUALLY used, not what lib/models.ts said at read time. A run
  -- is evidence about a specific model + effort pair, so the pair is part of
  -- the record — that is the whole point of being able to answer the Haiku
  -- question lib/models.ts flags as untested.
  model  text not null,
  effort text not null,

  status text not null default 'running' check (status in ('running', 'complete', 'failed')),

  total_cases integer not null default 0,
  matched     integer not null default 0,
  drift       integer not null default 0,
  mismatched  integer not null default 0,
  empty_cases integer not null default 0,
  errored     integer not null default 0,

  -- Real counts off the API response, not an estimate. `message.usage` was
  -- already on every reply and was being discarded.
  input_tokens  bigint  not null default 0,
  output_tokens bigint  not null default 0,
  est_cost_usd  numeric(10, 4),

  duration_ms integer,
  notes       text,
  error       text,

  started_at  timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists eval_runs_suite_idx
  on public.eval_runs (suite, started_at desc);

create table if not exists public.eval_cases (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.eval_runs(id) on delete cascade,

  -- Soft reference. The case keeps its own copy of the input and expected
  -- output so a run stays readable after the source row expires or is
  -- cleaned up — a run is a historical record, not a view over live rows.
  pending_insight_id uuid,
  source_kind        text,
  /** 'applied' = human approved this output. 'discarded' = human rejected it. */
  approved_status    text,

  -- match     same targets, same kinds, numbers within tolerance
  -- drift     same targets, but kinds or numbers moved
  -- mismatch  DIFFERENT targets — the dangerous one, and where every real
  --           incident lived (Wemby, Russell Wilson -> Sam Darnold, 3D-37)
  -- empty     parser returned nothing
  -- error     the call failed
  verdict text not null check (verdict in ('match', 'drift', 'mismatch', 'empty', 'error')),

  source_text text,
  expected    jsonb,
  actual      jsonb,
  /** Human-readable reasons this case is not a `match`. */
  diff        jsonb,

  input_tokens  integer,
  output_tokens integer,
  duration_ms   integer,
  error         text,

  created_at timestamptz not null default now()
);

create index if not exists eval_cases_run_idx
  on public.eval_cases (run_id, verdict);

comment on table public.eval_runs is
  'One prompt-eval run. Records the model + effort actually used so a run is evidence about that pair.';
comment on table public.eval_cases is
  'Per-case result of an eval run. Keeps its own copy of input and expected output so runs stay readable after source rows expire.';

-- Data API exposure (CLAUDE.md gotcha #12): admin-only, service role only.
revoke all on public.eval_runs  from anon, authenticated;
revoke all on public.eval_cases from anon, authenticated;

notify pgrst, 'reload schema';
