/**
 * Regression cases for break-level clustering of market-delta observations.
 *
 *   npx tsx scripts/verify-delta-clustering.ts
 *   npm run verify:clustering
 *
 * Pure functions, no database and no network.
 *
 * What this protects: the Market Delta verdict keys its confidence off the
 * number of rows it is handed. Slots inside one break are a single pricing
 * decision applied across teams, so feeding it slots instead of breaks makes
 * it confident on evidence it does not have — one verified shop archive is
 * 2,954 slots but 88 decisions.
 */

import { clusterByBreak, median, type ClusterableRow } from '../lib/delta-clustering';

let failures = 0;

function check(label: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label} -> ${g}${ok ? '' : ` (want ${w})`}`);
}

function row(cluster: string, delta: number, product = 'p1'): ClusterableRow {
  return {
    delta_pct: delta,
    product_key: product,
    product_name: product,
    cluster_key: cluster,
  };
}

console.log('--- median ---');
check('median([])', median([]), 0);
check('median([5])', median([5]), 5);
check('median([1,2,3])', median([1, 2, 3]), 2);
check('median([1,2,3,4])', median([1, 2, 3, 4]), 2.5);
check('median unsorted', median([30, -10, 5]), 5);

console.log('\n--- one break of 30 slots collapses to one row ---');
{
  const slots = Array.from({ length: 30 }, (_, i) => row('break-A', i - 10));
  const r = clusterByBreak(slots);
  check('clusterCount', r.clusterCount, 1);
  check('slotCount', r.slotCount, 30);
  check('multiSlotClusters', r.multiSlotClusters, 1);
  check('rows length', r.rows.length, 1);
  // deltas are -10..19; median of an even-length run is the mean of the middle two
  check('cluster delta is the median', r.rows[0].delta_pct, 4.5);
}

console.log('\n--- the chase team must not drag the break ---');
{
  // 29 slots near zero, one wild outlier. A mean would be pulled ~+10;
  // the median should barely move. This is why it is a median.
  const slots = [...Array.from({ length: 29 }, () => row('break-B', 2)), row('break-B', 300)];
  const r = clusterByBreak(slots);
  check('cluster delta (median, not mean)', r.rows[0].delta_pct, 2);
  const mean = slots.reduce((s, x) => s + x.delta_pct, 0) / slots.length;
  check('a mean would have been much higher', mean > 10, true);
}

console.log('\n--- the sample-size claim this exists to fix ---');
{
  // Three boards: 187 + 30 + 30 slots. Slot-counting says 247 observations
  // and clears the verdict's n>=10 bar comfortably; break-counting says 3,
  // which is the honest answer and correctly reads as "too thin".
  const slots = [
    ...Array.from({ length: 187 }, (_, i) => row('pyp-board', (i % 20) - 10)),
    ...Array.from({ length: 30 }, (_, i) => row('pyt-board-1', (i % 10) - 5)),
    ...Array.from({ length: 30 }, (_, i) => row('pyt-board-2', (i % 10) - 5)),
  ];
  const r = clusterByBreak(slots);
  check('slotCount (what it used to count)', r.slotCount, 247);
  check('clusterCount (what it counts now)', r.clusterCount, 3);
  check('slot count would pass n>=10', r.slotCount >= 10, true);
  check('break count correctly does NOT', r.clusterCount >= 10, false);
  // One 187-slot board must not outweigh two 30-slot boards.
  check('each break contributes exactly one row', r.rows.length, 3);
}

console.log('\n--- legacy rows cannot be clustered, so each stands alone ---');
{
  // No break_ref on any of the 573 legacy /break-price rows, so the caller
  // passes the row id and every row is its own cluster. Nothing is merged
  // that should not be.
  const slots = [row('obs-1', 10), row('obs-2', 20), row('obs-3', 30)];
  const r = clusterByBreak(slots);
  check('clusterCount', r.clusterCount, 3);
  check('multiSlotClusters', r.multiSlotClusters, 0);
  check('deltas pass through untouched', r.rows.map(x => x.delta_pct).sort((a, b) => a - b), [10, 20, 30]);
}

console.log('\n--- mixed: one shop board plus loose legacy rows ---');
{
  const slots = [
    ...Array.from({ length: 30 }, () => row('break-X', 50)),
    row('legacy-1', -20),
    row('legacy-2', -10),
  ];
  const r = clusterByBreak(slots);
  check('clusterCount', r.clusterCount, 3);
  check('slotCount', r.slotCount, 32);
  check('multiSlotClusters', r.multiSlotClusters, 1);
  // The 30-slot board is now one vote of +50, not thirty.
  check('board contributes one row', r.rows.filter(x => x.delta_pct === 50).length, 1);
}

console.log('\n--- product attribution survives clustering ---');
{
  const slots = [row('b1', 5, 'bowman'), row('b1', 7, 'bowman'), row('b2', 9, 'chrome')];
  const r = clusterByBreak(slots);
  check('clusterCount', r.clusterCount, 2);
  check(
    'product keys preserved',
    r.rows.map(x => x.product_key).sort(),
    ['bowman', 'chrome'],
  );
}

console.log('\n--- empty input ---');
{
  const r = clusterByBreak([]);
  check('clusterCount', r.clusterCount, 0);
  check('slotCount', r.slotCount, 0);
  check('rows', r.rows, []);
}

console.log(failures === 0 ? '\nall cases passed' : `\n${failures} failing case(s)`);
process.exit(failures > 0 ? 1 : 0);
