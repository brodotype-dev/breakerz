// Replay eval for the Discord /insight parser.
//
// The dataset was not built for this and is better for it: `pending_insights`
// has stored `source_text` -> `parsed_updates` -> human verdict on every
// capture since 2026-04-30. That is an input, an output and a label per row,
// which is exactly the asset a prompt-eval tool spends months helping you
// accumulate. 42 rows are usable.
//
// What this measures, and what it refuses to
// ------------------------------------------
// Grading an LLM output by equality is how evals become noise. Three fields
// drift legitimately on every run and are deliberately NOT compared:
// `note` / `source_note` wording, `confidence`, and update ORDER.
//
// What IS compared is entity resolution — the set of (kind, target) pairs —
// because that is where every real incident lived:
//
//   Wemby resolved to Cooper Flagg (roster query capped at 5,000 rows, #140)
//   Russell Wilson resolved to Sam Darnold (Haiku associative substitution)
//   Dylan Harper resolved to "3D-37" (a card code in the players table, #113)
//
// None of those would be caught by a pass rate over prose. All of them are a
// changed target, which is why `mismatch` is its own verdict and the one to
// read first.
//
// Replayability
// -------------
// Only text-only rows can be replayed, and the exclusions are not arbitrary:
//
//   image-backed rows        `source_attachments` holds Discord CDN URLs that
//                            expire in ~24h — the input is simply gone
//   tracked_source_scrape    `source_text` is a URL whose live content has
//                            changed since; re-scraping grades the parser
//                            against different input than the human saw
//
// Both are excluded by the loader rather than scored against stale input,
// because a confident number computed from the wrong input is worse than no
// number.

import { supabaseAdmin } from '@/lib/supabase';
import { parseInsights, type ParsedUpdate, type ClaudeEffort } from '@/lib/insights-parser';
import { MODELS, EFFORT } from '@/lib/models';
import { insightPromptFingerprint } from '@/lib/prompts/insight-prompt';
import { gradeCase, type CaseVerdict } from '@/lib/evals/grading';
import { fromJson } from '@/lib/json';

// Grading lives in lib/evals/grading.ts so it can be tested without a
// Supabase client — see the note at the top of that file.
export { gradeCase, targetKey, type CaseVerdict } from '@/lib/evals/grading';

export const INSIGHT_REPLAY_SUITE = 'insight_replay';

export interface ReplayCase {
  pendingInsightId: string;
  sourceKind: string;
  approvedStatus: string;
  sourceText: string;
  expected: ParsedUpdate[];
}

export interface CaseResult {
  pendingInsightId: string;
  sourceKind: string;
  approvedStatus: string;
  sourceText: string;
  expected: ParsedUpdate[];
  actual: ParsedUpdate[];
  verdict: CaseVerdict;
  diff: string[];
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  error?: string;
}

export interface RunOptions {
  /** Cap the number of cases. Start small — every case is a real API call. */
  limit?: number;
  /** Override the model under test. Defaults to MODELS.matcher. */
  model?: string;
  /** Override the effort under test. Defaults to EFFORT.matcher. */
  effort?: ClaudeEffort;
  /** Include rows the human DISCARDED. Default true — see gradeCase. */
  includeDiscarded?: boolean;
  notes?: string;
}

/**
 * The stable identity of one update: what kind of claim, about which entity.
 *
 * Built from ids, never names, so a display-name change cannot read as a
 * regression. Falls back to a name only when an update carries no id.
 */


/** Source kinds whose `source_text` is self-contained and therefore replayable. */
const REPLAYABLE_KINDS = ['insight'] as const;



// ---------------------------------------------------------------------------
// Dataset
// ---------------------------------------------------------------------------

export async function loadReplayCases(options: RunOptions = {}): Promise<ReplayCase[]> {
  const statuses = options.includeDiscarded === false
    ? ['applied']
    : ['applied', 'discarded'];

  const { data, error } = await supabaseAdmin
    .from('pending_insights')
    .select('id, source_kind, status, source_text, parsed_updates, source_attachments, created_at')
    .in('status', statuses)
    .in('source_kind', [...REPLAYABLE_KINDS])
    // Stable order (CLAUDE.md gotcha #14) and newest-first so a `limit` takes
    // the most recent cases rather than an arbitrary slice.
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });
  if (error) throw error;

  const rows = (data ?? []).map((r) => ({
    ...r,
    parsed_updates: fromJson<ParsedUpdate[] | null>(r.parsed_updates),
    source_attachments: fromJson<unknown[] | null>(r.source_attachments),
  })) as Array<{
    id: string;
    source_kind: string;
    status: string;
    source_text: string | null;
    parsed_updates: ParsedUpdate[] | null;
    source_attachments: unknown[] | null;
  }>;

  const cases: ReplayCase[] = [];
  for (const r of rows) {
    // Image-backed rows are unreplayable: the Discord CDN URLs behind
    // source_attachments expire in ~24h, so the input no longer exists.
    const attachments = Array.isArray(r.source_attachments) ? r.source_attachments : [];
    if (attachments.length > 0) continue;

    const text = (r.source_text ?? '').trim();
    if (!text) continue;
    if (!Array.isArray(r.parsed_updates) || r.parsed_updates.length === 0) continue;

    cases.push({
      pendingInsightId: r.id,
      sourceKind: r.source_kind,
      approvedStatus: r.status,
      sourceText: text,
      expected: r.parsed_updates,
    });
  }

  return typeof options.limit === 'number' ? cases.slice(0, options.limit) : cases;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

/** Published Sonnet 5.5 / Haiku 5.5 rates, per million tokens. */
const RATES: Record<string, { in: number; out: number }> = {
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'claude-opus-5-5': { in: 4, out: 20 },
};

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const rate = RATES[model];
  if (!rate) return null;
  return (inputTokens / 1_000_000) * rate.in + (outputTokens / 1_000_000) * rate.out;
}

export interface RunSummary {
  runId: string;
  model: string;
  effort: string;
  totalCases: number;
  matched: number;
  drift: number;
  mismatched: number;
  emptyCases: number;
  errored: number;
  inputTokens: number;
  outputTokens: number;
  estCostUsd: number | null;
  durationMs: number;
  cases: CaseResult[];
}

/**
 * Run the suite and persist it.
 *
 * Serial on purpose. These are real API calls against a ~2,900-player roster
 * prompt, and the point is a comparable measurement rather than speed; firing
 * 42 concurrent requests would also risk rate-limit errors that score as
 * `error` and pollute the result.
 *
 * The run row is written BEFORE the cases so a crash leaves a `running` row
 * with a timestamp rather than no trace at all.
 */
export async function runInsightReplay(options: RunOptions = {}): Promise<RunSummary> {
  const model = options.model ?? MODELS.matcher;
  const effort = (options.effort ?? EFFORT.matcher) as ClaudeEffort;
  const startedAt = Date.now();

  const cases = await loadReplayCases(options);

  const { data: runRow, error: runError } = await supabaseAdmin
    .from('eval_runs')
    .insert({
      suite: INSIGHT_REPLAY_SUITE,
      model,
      effort,
      // Which prompt produced this pass rate, and which code around it.
      // Without these a run before a prompt edit and a run after it differ
      // only by timestamp. The fingerprint is the wording; the sha covers
      // max_tokens, streaming, the grader and the roster query, any of which
      // moves a measurement without moving the wording.
      prompt_fingerprint: insightPromptFingerprint(),
      git_sha: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      status: 'running',
      total_cases: cases.length,
      notes: options.notes ?? null,
    })
    .select('id')
    .single();
  if (runError) throw runError;
  const runId = (runRow as { id: string }).id;

  const results: CaseResult[] = [];
  let inputTokens = 0;
  let outputTokens = 0;

  for (const c of cases) {
    const caseStart = Date.now();
    try {
      const parsed = await parseInsights({
        narrative: c.sourceText,
        modelOverride: model,
        effortOverride: effort,
      });
      const { verdict, diff } = gradeCase(c.expected, parsed.updates, c.approvedStatus);
      inputTokens += parsed.debug.inputTokens ?? 0;
      outputTokens += parsed.debug.outputTokens ?? 0;
      results.push({
        ...c,
        actual: parsed.updates,
        verdict,
        diff,
        inputTokens: parsed.debug.inputTokens,
        outputTokens: parsed.debug.outputTokens,
        durationMs: Date.now() - caseStart,
      });
    } catch (err) {
      results.push({
        ...c,
        actual: [],
        verdict: 'error',
        diff: [],
        durationMs: Date.now() - caseStart,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const tally = (v: CaseVerdict) => results.filter(r => r.verdict === v).length;
  const durationMs = Date.now() - startedAt;
  const estCostUsd = estimateCostUsd(model, inputTokens, outputTokens);

  // 200-row chunks (CLAUDE.md gotcha #11).
  for (let i = 0; i < results.length; i += 200) {
    const slice = results.slice(i, i + 200).map(r => ({
      run_id: runId,
      pending_insight_id: r.pendingInsightId,
      source_kind: r.sourceKind,
      approved_status: r.approvedStatus,
      verdict: r.verdict,
      source_text: r.sourceText.slice(0, 4000),
      expected: r.expected,
      actual: r.actual,
      diff: r.diff,
      input_tokens: r.inputTokens ?? null,
      output_tokens: r.outputTokens ?? null,
      duration_ms: r.durationMs,
      error: r.error ?? null,
    }));
    const { error } = await supabaseAdmin.from('eval_cases').insert(slice);
    if (error) throw error;
  }

  const summary: RunSummary = {
    runId,
    model,
    effort,
    totalCases: results.length,
    matched: tally('match'),
    drift: tally('drift'),
    mismatched: tally('mismatch'),
    emptyCases: tally('empty'),
    errored: tally('error'),
    inputTokens,
    outputTokens,
    estCostUsd,
    durationMs,
    cases: results,
  };

  await supabaseAdmin
    .from('eval_runs')
    .update({
      status: 'complete',
      total_cases: summary.totalCases,
      matched: summary.matched,
      drift: summary.drift,
      mismatched: summary.mismatched,
      empty_cases: summary.emptyCases,
      errored: summary.errored,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      est_cost_usd: estCostUsd,
      duration_ms: durationMs,
      finished_at: new Date().toISOString(),
    })
    .eq('id', runId);

  return summary;
}
