// Eval grading — pure, and deliberately kept free of any Supabase import.
//
// Split out of insight-replay.ts because that module builds a Supabase client
// at module scope, which made the grader unimportable from a test: the
// "pure functions, no database" claim was false the moment you tried to run
// it. Same reason lib/observation-ranking.ts exists.
//
// Everything here is a decision about what an eval RESULT means, so it is the
// part that has to be right and the part that is cheap to pin down.
// See scripts/verify-eval-grading.ts.

import type { ParsedUpdate } from '@/lib/insights-parser';

/** Prices this close are the same answer. */
const PRICE_TOLERANCE = 0.01; // 1%

export type CaseVerdict = 'match' | 'drift' | 'mismatch' | 'empty' | 'error';

export function targetKey(u: ParsedUpdate): string {
  const anyU = u as unknown as Record<string, unknown>;
  const kind = String(anyU.kind ?? 'unknown');

  const id =
    (anyU.player_id as string | undefined) ??
    (anyU.scope_player_id as string | undefined) ??
    (anyU.product_id as string | undefined) ??
    (anyU.scope_team as string | undefined) ??
    (anyU.player_name as string | undefined) ??
    (anyU.product_name as string | undefined) ??
    '∅';

  return `${kind}:${id}`;
}

/** Numeric fields worth comparing once the targets already agree. */
function numericSignature(u: ParsedUpdate): Record<string, number | string | undefined> {
  const a = u as unknown as Record<string, unknown>;
  switch (a.kind) {
    case 'sentiment':
      return { score: a.score as number, scope: a.scope as string };
    case 'asking_price':
      return {
        price_low: a.price_low as number,
        price_high: a.price_high as number,
        source: a.source as string,
      };
    case 'hype_tag':
      return { tag: a.tag as string, strength: a.strength as number };
    case 'risk_flag':
      return { flag_type: a.flag_type as string };
    case 'odds_observation':
      return { observed_odds_per_case: a.observed_odds_per_case as number };
    default:
      return {};
  }
}

function sameNumber(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    if (a === b) return true;
    const scale = Math.max(Math.abs(a), Math.abs(b), 1);
    return Math.abs(a - b) / scale <= PRICE_TOLERANCE;
  }
  return a === b;
}

/**
 * Grade one replay.
 *
 * `applied` rows are positive labels — the human approved that output, so a
 * changed target is a regression.
 *
 * `discarded` rows are negative labels, and they are graded the other way
 * round: the human REJECTED that output, so reproducing it is the bad outcome.
 * A discarded case therefore reports `match` when the parser still produces
 * the rejected answer (meaning: not fixed) and `drift` when it no longer
 * does. The UI labels the column accordingly — without that inversion a
 * 17-row negative set would silently inflate the pass rate.
 */
export function gradeCase(
  expected: ParsedUpdate[],
  actual: ParsedUpdate[],
  approvedStatus: string,
): { verdict: CaseVerdict; diff: string[] } {
  const diff: string[] = [];

  if (actual.length === 0) {
    return {
      verdict: approvedStatus === 'discarded' ? 'drift' : 'empty',
      diff: ['parser returned no updates'],
    };
  }

  const expectedKeys = new Set(expected.map(targetKey));
  const actualKeys = new Set(actual.map(targetKey));

  const missing = [...expectedKeys].filter(k => !actualKeys.has(k));
  const added = [...actualKeys].filter(k => !expectedKeys.has(k));

  if (missing.length > 0 || added.length > 0) {
    for (const m of missing) diff.push(`no longer produces ${m}`);
    for (const a of added) diff.push(`newly produces ${a}`);
    // A changed target on a DISCARDED row is the fix working, not a failure.
    return { verdict: approvedStatus === 'discarded' ? 'drift' : 'mismatch', diff };
  }

  // Targets agree. Compare the numbers that carry meaning.
  const byKeyExpected = new Map(expected.map(u => [targetKey(u), u]));
  for (const u of actual) {
    const key = targetKey(u);
    const exp = byKeyExpected.get(key);
    if (!exp) continue;
    const a = numericSignature(u);
    const e = numericSignature(exp);
    for (const field of Object.keys(e)) {
      if (!sameNumber(e[field], a[field])) {
        diff.push(`${key} ${field}: ${JSON.stringify(e[field])} -> ${JSON.stringify(a[field])}`);
      }
    }
  }

  if (diff.length > 0) return { verdict: 'drift', diff };
  return { verdict: 'match', diff: [] };
}
