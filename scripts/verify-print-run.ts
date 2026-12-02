/**
 * Verify print-run resolution for 1/1 parallels.
 *
 *   npm run verify:print-run
 *
 * Guards the filter in lib/pricing-refresh.ts that drops `print_run <= 1` from a
 * player's sets-weighted EV. That filter was written 2026-04-29 for the Austin
 * Reaves bug and never once excluded a SuperFractor, because Topps and Bowman
 * publish print run in no parsed column and every 1/1 was stored NULL.
 *
 * Two directions matter and both are pinned below:
 *   - a known 1/1 with no published print run must resolve to 1 (so it is excluded)
 *   - a real numbered parallel must keep its number (so it is NOT excluded)
 */
import { resolvePrintRun, isOneOfOneVariant } from '../lib/card-knowledge/print-run';

let fail = 0;
const bad = (m: string) => { fail++; console.log('FAIL:', m); };
const eq = (label: string, got: unknown, want: unknown) => {
  if (got !== want) bad(`${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};

// ── 1/1 by definition, no published print run → 1 ────────────────────────────
// Casing and spacing all occur in ch_set_cache today; CH and Beckett disagree.
for (const v of ['SuperFractor', 'Superfractor', 'Super Fractor', 'superfractor',
                 'Padparadscha', 'padparadscha',
                 'Gold SuperFractor', 'Autograph Superfractor', 'Padparadscha Autograph']) {
  eq(`1/1 ${JSON.stringify(v)}`, resolvePrintRun(v, null), 1);
  eq(`1/1 ${JSON.stringify(v)} (undefined)`, resolvePrintRun(v, undefined), 1);
  if (!isOneOfOneVariant(v)) bad(`not recognized as 1/1: ${JSON.stringify(v)}`);
}

// ── An OBSERVED print run always wins over knowledge ─────────────────────────
// Never overwrite a number the checklist actually published. This is the
// "never substitute a multiplier for an observed price" rule applied to print
// runs — if a set ever ships a numbered SuperFractor, the data beats the guess.
eq('observed beats knowledge', resolvePrintRun('Superfractor', 25), 25);
eq('observed beats knowledge (1)', resolvePrintRun('Superfractor', 1), 1);
eq('observed on a normal parallel', resolvePrintRun('Gold', 50), 50);
eq('observed on a normal parallel (5)', resolvePrintRun('Red Refractor', 5), 5);

// ── Ordinary parallels stay unknown, NOT 1 ───────────────────────────────────
// A false 1 here would silently delete a real card from every EV it belongs to.
// "Red" is /5 in Bowman and "Black" is often 1/1 in Panini — but Panini SUPPLIES
// print runs via SEQUENCE, so inferring either would override observed data.
for (const v of ['Base', 'Gold', 'Green', 'Orange', 'Yellow', 'Red', 'Black',
                 'Refractor', 'Red Refractor', 'Atomic Refractor', 'Sapphire',
                 'Signature Series Black', 'Press Proof Black Die-Cut',
                 'Frozenfractor', 'FrozenFractor -5']) {
  eq(`unknown ${JSON.stringify(v)}`, resolvePrintRun(v, null), null);
  if (isOneOfOneVariant(v)) bad(`wrongly classed as 1/1: ${JSON.stringify(v)}`);
}

// ── print_run 0 and negatives are parse artifacts, never stored ──────────────
// CardHedger's catalog for 2026 Topps Chrome Baseball carries the literal
// variant "FrozenFractor -5/0". The "/N" parser read that as print run 0, and
// because `print_run <= 1` reads 0 as a 1/1, all 178 of those real parallels
// (avg EV $175) were being dropped from the aggregate on a LIVE product.
// Storing nothing is strictly better than storing a number that excludes a card.
eq('zero is not a print run', resolvePrintRun('FrozenFractor -5', 0), null);
eq('negative is not a print run', resolvePrintRun('Gold', -5), null);
eq('NaN is not a print run', resolvePrintRun('Gold', Number.NaN), null);
eq('Infinity is not a print run', resolvePrintRun('Gold', Number.POSITIVE_INFINITY), null);
// ...but a 1/1 name still resolves even when the parsed value is junk.
eq('zero on a 1/1 falls back to knowledge', resolvePrintRun('Superfractor', 0), 1);

// ── Substring safety ─────────────────────────────────────────────────────────
// \b anchors must not fire on a word that merely contains the token.
for (const v of ['Fractor', 'Refractor', 'Superfractors Insert Set', 'Supersonic']) {
  if (v === 'Superfractors Insert Set') {
    // "Superfractors" DOES contain "superfractor" followed by a word boundary at
    // the "s"? No — \b requires a non-word char, and "s" is a word char, so this
    // must NOT match. Pinned so a careless regex edit is caught.
    if (isOneOfOneVariant(v)) bad(`plural insert-set name wrongly classed as 1/1: ${JSON.stringify(v)}`);
  } else if (isOneOfOneVariant(v)) {
    bad(`substring false positive: ${JSON.stringify(v)}`);
  }
}

// ── Empty / missing input must not throw and must not claim 1/1 ──────────────
eq('empty name', resolvePrintRun('', null), null);
eq('empty name with observed', resolvePrintRun('', 10), 10);
// @ts-expect-error — exercising the runtime guard for a null name
eq('null name', resolvePrintRun(null, null), null);

if (fail === 0) {
  console.log('print-run: ALL PASS');
  process.exit(0);
}
console.log(`print-run: ${fail} FAILURE(S)`);
process.exit(1);
