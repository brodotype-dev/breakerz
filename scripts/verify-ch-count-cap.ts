/**
 * Verify how CardHedger's /card-search count cap behaves.
 *
 * Run: npx tsx scripts/verify-ch-count-cap.ts   (needs CARDHEDGER_API_KEY)
 *
 * HITS LIVE CARDHEDGER -- manual only, never in CI. The thing under test is
 * CH's behaviour, not ours, so this is the probe that tells you whether the
 * cap has moved, been lifted, or started applying to search mode too.
 *
 * What it pins (measured 2026-12-03):
 *  - Pure-filter mode caps `count` at 10,000 and sets `count_capped`, and
 *    derives `pages` from the capped value, so a 51,132-card set reports
 *    100 pages at page_size 100 and pages 101+ return empty.
 *  - Sending a `search` term alongside the `set` filter lifts the cap.
 *  - Below the cap the two modes agree EXACTLY, which is what makes
 *    getSetCardCount a safe drop-in rather than a different measurement.
 *
 * Expected counts drift as CH adds cards. A count mismatch alone is not a
 * regression -- re-measure and update. The assertions that matter are the
 * capped/uncapped flags and the two modes agreeing under the cap.
 */
import { getCardsBySet, getSetCardCount } from '../lib/cardhedger';

const SETS: Array<{ set: string; approx: number }> = [
  { set: '2026 Topps Chrome Football', approx: 51_132 },
  { set: '2026 Bowman Baseball', approx: 20_458 },
  { set: '2025 Panini Donruss Football', approx: 8_650 },
  { set: '2025 Topps Pristine Baseball', approx: 9_282 },
];

let fail = 0;
const bad = (m: string) => { fail++; console.log('FAIL:', m); };

// Wrapped rather than top-level await: tsx transforms scripts/ to CJS here,
// which rejects top-level await outright.
async function main() {

  for (const { set, approx } of SETS) {
    const overCap = approx > 10_000;
    const filterMode = await getCardsBySet(set, 1, 100, { timeoutMs: 30_000 });
    const truth = await getSetCardCount(set, { timeoutMs: 30_000 });

    if (filterMode.countCapped !== overCap) {
      bad(`${set}: filter-mode countCapped=${filterMode.countCapped}, expected ${overCap}. ` +
          `CH's cap behaviour has changed -- re-read lib/cardhedger-catalog.ts's refusal.`);
    }
    if (overCap && filterMode.count !== 10_000) {
      bad(`${set}: capped count is ${filterMode.count}, expected 10000. The cap moved.`);
    }
    if (truth.capped) {
      bad(`${set}: search mode is ALSO capped at ${truth.count} — getSetCardCount can no ` +
          `longer be trusted as a total; it is now a floor.`);
    }
    if (!overCap && truth.count !== filterMode.count) {
      bad(`${set}: under the cap the modes disagree (filter ${filterMode.count} vs ` +
          `search ${truth.count}). getSetCardCount is measuring something different.`);
    }
    if (truth.count < approx * 0.5) {
      bad(`${set}: search-mode count ${truth.count} is less than half the measured ${approx}.`);
    }

    console.log(
      `${set.padEnd(32)} filter: count=${String(filterMode.count).padStart(6)} ` +
      `pages=${String(filterMode.pages).padStart(5)} capped=${String(filterMode.countCapped).padEnd(5)} ` +
      `| true=${String(truth.count).padStart(6)} (measured ${approx})`,
    );
  }

  console.log(fail === 0 ? '\nch-count-cap: ALL PASS' : `\nch-count-cap: ${fail} FAILURE(S)`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
