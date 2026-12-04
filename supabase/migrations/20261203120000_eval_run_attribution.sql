-- Attribute an eval run to the prompt that produced it.
--
-- eval_runs recorded `model` and `effort` -- "so a run is evidence about that
-- pair", per its own comment -- but nothing identifying the PROMPT. Run the
-- suite, edit the prompt, run it again, and the two rows were distinguishable
-- only by `started_at`, which makes a pass rate unattributable and undercuts
-- the reason the surface exists.
--
-- Two columns, because they answer different questions and neither covers the
-- other:
--
--   prompt_fingerprint  the wording. A hash of the prompt template rendered
--                       with placeholder inputs, so it moves when the template
--                       is edited and NOT when the roster grows or the eval
--                       case changes. See insightPromptFingerprint() in
--                       lib/prompts/insight-prompt.ts.
--   git_sha             everything else about the run's code: max_tokens, the
--                       streaming choice, the grader, the roster query. All of
--                       those move a measurement without touching the prompt's
--                       wording.
--
-- Both nullable. git_sha comes from VERCEL_GIT_COMMIT_SHA and is absent on a
-- local run; a fingerprint is absent for a future suite over a prompt that has
-- no builder yet. Null means "not recorded", which is honest -- backfilling a
-- guess onto the 2026-12-02 runs would assert something nobody measured.

alter table public.eval_runs
  add column if not exists prompt_fingerprint text,
  add column if not exists git_sha            text;

comment on column public.eval_runs.prompt_fingerprint is
  'Hash of the prompt WORDING (template rendered with placeholder roster/case inputs), so it changes on a prompt edit but not as the catalog grows. Null = not recorded.';
comment on column public.eval_runs.git_sha is
  'VERCEL_GIT_COMMIT_SHA of the deployment that ran the suite. Covers what the fingerprint cannot: max_tokens, streaming, the grader, the roster query. Null on a local run.';

create index if not exists eval_runs_attribution_idx
  on public.eval_runs (suite, prompt_fingerprint, started_at desc);

-- Gotcha #12: admin-only / internal, unchanged by this migration. Re-stated
-- because a column add is exactly when a table's exposure gets forgotten.
revoke all on public.eval_runs from anon, authenticated;

notify pgrst, 'reload schema';
