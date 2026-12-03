/**
 * Regression cases for eval grading.
 *
 *   npx tsx scripts/verify-eval-grading.ts
 *   npm run verify:evals
 *
 * Pure functions, no database and no API calls — which is the point. The
 * eval runner itself cannot execute locally (it needs the prod roster and a
 * real Anthropic key), but the grader decides what every future run MEANS,
 * so it is the piece that has to be right and the piece that is cheap to test.
 *
 * A grader that scores prose equality produces a pass rate that moves on
 * every run and tells you nothing. These cases pin the three decisions that
 * keep it meaningful:
 *
 *   1. entity identity is what's compared (ids, not display names)
 *   2. note wording / confidence / ordering are explicitly ignored
 *   3. a REJECTED case inverts — reproducing output a human threw out is bad
 */

import { targetKey, gradeCase } from '../lib/evals/grading';
import type { ParsedUpdate } from '../lib/insights-parser';

let failures = 0;

function check(label: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label} -> ${g}${ok ? '' : ` (want ${w})`}`);
}

function sentiment(playerId: string, score: number, note = 'n', conf = 0.8): ParsedUpdate {
  return {
    kind: 'sentiment',
    player_id: playerId,
    player_name: 'Someone',
    scope: 'global',
    score,
    note,
    confidence: conf,
  } as ParsedUpdate;
}

function risk(playerId: string, flag = 'trade'): ParsedUpdate {
  return {
    kind: 'risk_flag',
    player_id: playerId,
    player_name: 'Someone',
    flag_type: flag,
    note: 'n',
    confidence: 0.7,
  } as unknown as ParsedUpdate;
}

function ask(productId: string, low: number, high: number): ParsedUpdate {
  return {
    kind: 'asking_price',
    product_id: productId,
    product_name: 'P',
    scope_type: 'product',
    composition: { hobby: null },
    price_low: low,
    price_high: high,
    source: 'social_post',
    source_note: 'n',
    confidence: 0.9,
  } as ParsedUpdate;
}

console.log('--- targetKey: identity is kind + entity id ---');
check('sentiment keys on player_id', targetKey(sentiment('p1', 0.25)), 'sentiment:p1');
check('risk_flag keys on player_id', targetKey(risk('p1')), 'risk_flag:p1');
check('asking_price keys on product_id', targetKey(ask('prod1', 10, 10)), 'asking_price:prod1');
check(
  'same player, different kind = different target',
  targetKey(sentiment('p1', 0.25)) === targetKey(risk('p1')),
  false,
);

console.log('\n--- what is deliberately IGNORED ---');
{
  // Same target, same score, different note wording and confidence. A grader
  // that compared these would report drift on every single run.
  const expected = [sentiment('p1', 0.25, 'hot streak', 0.8)];
  const actual = [sentiment('p1', 0.25, 'player is running hot right now', 0.62)];
  check('note wording + confidence ignored', gradeCase(expected, actual, 'applied').verdict, 'match');
}
{
  const expected = [sentiment('p1', 0.25), risk('p2')];
  const actual = [risk('p2'), sentiment('p1', 0.25)];
  check('update order ignored', gradeCase(expected, actual, 'applied').verdict, 'match');
}
{
  // 1% tolerance: a price that moved by a rounding step is the same answer.
  check(
    'price within 1% is a match',
    gradeCase([ask('prod1', 650, 650)], [ask('prod1', 652, 652)], 'applied').verdict,
    'match',
  );
  check(
    'price beyond 1% is drift',
    gradeCase([ask('prod1', 650, 650)], [ask('prod1', 900, 900)], 'applied').verdict,
    'drift',
  );
}

console.log('\n--- the failure class this exists to catch ---');
{
  // The Wemby / Russell-Wilson shape: right kind, confidently wrong player.
  const expected = [sentiment('wemby', 0.5)];
  const actual = [sentiment('cooper-flagg', 0.5)];
  const r = gradeCase(expected, actual, 'applied');
  check('wrong player resolved = mismatch', r.verdict, 'mismatch');
  check(
    'diff names both sides',
    r.diff.some(d => d.includes('wemby')) && r.diff.some(d => d.includes('cooper-flagg')),
    true,
  );
}
{
  const expected = [sentiment('p1', 0.25)];
  const actual = [sentiment('p1', 0.25), risk('p9')];
  const r = gradeCase(expected, actual, 'applied');
  check('an extra unapproved target = mismatch', r.verdict, 'mismatch');
}
{
  const expected = [sentiment('p1', 0.25), risk('p2')];
  const actual = [sentiment('p1', 0.25)];
  check('a dropped target = mismatch', gradeCase(expected, actual, 'applied').verdict, 'mismatch');
}
{
  check(
    'same target, different score = drift not mismatch',
    gradeCase([sentiment('p1', 0.25)], [sentiment('p1', -0.5)], 'applied').verdict,
    'drift',
  );
}

console.log('\n--- empty output ---');
check(
  'nothing returned on an approved case = empty',
  gradeCase([sentiment('p1', 0.25)], [], 'applied').verdict,
  'empty',
);

console.log('\n--- rejected cases invert ---');
{
  // The human threw this output away. Reproducing it means NOT fixed.
  const rejected = [sentiment('wrong-player', 0.25)];
  check(
    'reproducing rejected output reads as match (i.e. still broken)',
    gradeCase(rejected, rejected, 'discarded').verdict,
    'match',
  );
  check(
    'no longer reproducing it reads as drift (i.e. fixed)',
    gradeCase(rejected, [sentiment('right-player', 0.25)], 'discarded').verdict,
    'drift',
  );
  check(
    'returning nothing on a rejected case is also drift, not empty',
    gradeCase(rejected, [], 'discarded').verdict,
    'drift',
  );
}

console.log(failures === 0 ? '\nall cases passed' : `\n${failures} failing case(s)`);
process.exit(failures > 0 ? 1 : 0);
