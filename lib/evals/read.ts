// Read-side helpers for /admin/evals. Pure cache reads — no API calls.

import { supabaseAdmin } from '@/lib/supabase';
import { loadReplayCases, type CaseVerdict } from '@/lib/evals/insight-replay';

export interface EvalRunRow {
  id: string;
  suite: string;
  model: string;
  effort: string;
  /** Hash of the prompt wording. Null on runs from before attribution landed. */
  prompt_fingerprint: string | null;
  /** Deploy that ran it. Null on a local run, and on pre-attribution runs. */
  git_sha: string | null;
  status: string;
  total_cases: number;
  matched: number;
  drift: number;
  mismatched: number;
  empty_cases: number;
  errored: number;
  input_tokens: number;
  output_tokens: number;
  est_cost_usd: number | null;
  duration_ms: number | null;
  notes: string | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface EvalCaseRow {
  id: string;
  run_id: string;
  pending_insight_id: string | null;
  source_kind: string | null;
  approved_status: string | null;
  verdict: CaseVerdict;
  source_text: string | null;
  expected: unknown;
  actual: unknown;
  diff: string[] | null;
  input_tokens: number | null;
  output_tokens: number | null;
  duration_ms: number | null;
  error: string | null;
}

export async function getEvalRuns(limit = 20): Promise<EvalRunRow[]> {
  const { data, error } = await supabaseAdmin
    .from('eval_runs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as EvalRunRow[];
}

/**
 * Cases for one run, worst first.
 *
 * A `mismatch` is a changed entity target — the class every real incident
 * belonged to — so it sorts above everything else. Nobody opens this page to
 * read the passes.
 */
const VERDICT_ORDER: Record<CaseVerdict, number> = {
  mismatch: 0,
  error: 1,
  empty: 2,
  drift: 3,
  match: 4,
};

export async function getEvalCases(runId: string): Promise<EvalCaseRow[]> {
  const { data, error } = await supabaseAdmin
    .from('eval_cases')
    .select('*')
    .eq('run_id', runId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as EvalCaseRow[];
  return rows.sort((a, b) => VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict]);
}

export interface DatasetStats {
  replayable: number;
  applied: number;
  discarded: number;
  /** Rows that exist but cannot be replayed, with the reason. */
  excluded: Array<{ reason: string; rows: number }>;
}

/**
 * What the dataset actually contains, including what it cannot cover.
 *
 * The exclusions are shown deliberately. A pass rate over 42 cases means
 * something different if you know 16 more rows exist and are unreplayable —
 * and the alternative, quietly reporting the 42 as "the dataset", is how a
 * number stops being honest.
 */
export async function getDatasetStats(): Promise<DatasetStats> {
  const cases = await loadReplayCases();

  const { data, error } = await supabaseAdmin
    .from('pending_insights')
    .select('source_kind, status, source_attachments');
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    source_kind: string;
    status: string;
    source_attachments: unknown[] | null;
  }>;

  let imageBacked = 0;
  let nonSelfContained = 0;
  let stillPending = 0;

  for (const r of rows) {
    const attachments = Array.isArray(r.source_attachments) ? r.source_attachments : [];
    if (r.status === 'pending') {
      stillPending++;
      continue;
    }
    if (r.source_kind !== 'insight') {
      nonSelfContained++;
      continue;
    }
    if (attachments.length > 0) imageBacked++;
  }

  const excluded = [
    {
      reason: 'image-backed — Discord CDN URLs expire in ~24h, so the input is gone',
      rows: imageBacked,
    },
    {
      reason: 'source_text is a URL whose live content has since changed (tracked_source_scrape, break_price sheets)',
      rows: nonSelfContained,
    },
    { reason: 'still pending — no human label yet', rows: stillPending },
  ].filter(e => e.rows > 0);

  return {
    replayable: cases.length,
    applied: cases.filter(c => c.approvedStatus === 'applied').length,
    discarded: cases.filter(c => c.approvedStatus === 'discarded').length,
    excluded,
  };
}
