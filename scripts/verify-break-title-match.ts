/**
 * Regression cases for break-title -> product matching.
 *
 *   npx tsx scripts/verify-break-title-match.ts
 *   npm run verify:titles
 *
 * Pure function tests, no database and no network — `matchBreakTitle` takes
 * the product list as an argument, so the real catalog is inlined here.
 *
 * The rule this guards, and why it is asymmetric-looking:
 *
 *   A false POSITIVE is much worse than a miss. A miss shows up as a coverage
 *   gap to review. A false positive silently claims we can price something we
 *   cannot, and then averages a different product's asks into our delta math.
 *
 * Two kinds of near-miss exist, and until 2026-12-01 only one was caught:
 *
 *   intruder   a foreign token INSIDE the matched span
 *              "2025 Topps Chrome BLACK Football" vs "Topps Chrome Football"
 *   qualifier  a sub-line name immediately AFTER the span
 *              "2026 Topps Chrome Baseball LOGOFRACTOR Edition"
 *
 * The second slipped through on word order alone and matched 14 Logofractor
 * boards to base Topps Chrome Baseball.
 */

import { matchBreakTitle, type MatchableProduct } from '../lib/break-feed-match';

/** The 11 active products as of 2026-12-01. */
const PRODUCTS: MatchableProduct[] = [
  ['2025 Topps Chrome Football', '2025-topps-chrome-football'],
  ['2025 Topps Cosmic Chrome Football', '2025-topps-cosmic-chrome-football'],
  ['2025-26 Bowman Basketball Sapphire', '2026-bowman-basketball-sapphire'],
  ['2025-26 Topps Chrome Basketball', '2025-26-topps-chrome-basketball'],
  ['2025-26 Topps Chrome Cactus Jack Basketball', '2025-26-topps-chrome-cactus-jack-basketball'],
  ['2025-26 Topps Cosmic Chrome® Basketball', '2025-26-topps-cosmic-chrome-basketball'],
  ['2025-26 Topps Motif Basketball', '2025-26-topps-motif-basketball'],
  ['2026 Bowman Baseball', '2026-bowman-baseball'],
  ['2026 Bowman Sapphire Baseball', '2026-bowman-sapphire-baseball'],
  ['2026 Topps Chrome Baseball', '2026-topps-chrome-baseball'],
  // Onboarded 2026-12-02 off a Break Feed coverage gap.
  ['2026 Bowman Chrome Baseball', '2026-bowman-chrome-baseball'],
  ['O-Pee-Chee Platinum Hockey', 'o-pee-chee-platinum-hockey'],
].map(([name, slug], i) => ({ id: `p${i}`, name, slug }));

/** null expectation = must NOT match any product. */
type Case = [title: string, expected: string | null, why: string];

const CASES: Case[] = [
  // ---- the bug this file exists for -------------------------------------
  [
    '2026 Topps Chrome Baseball Logofractor Edition 10 Box Break #19 - PICK YOUR TEAM',
    null,
    'Logofractor Edition is its own line, not base Topps Chrome Baseball',
  ],
  [
    '2026 Topps Chrome Baseball Logofractor Edition 10 Box Break #1 - PICK YOUR TEAM',
    null,
    'same, second board',
  ],

  // ---- the intruder case that already worked, kept so it cannot regress --
  [
    '2025 Topps Chrome Black Football Hobby 12 Box Case Break #36 - PICK YOUR TEAM',
    null,
    'Chrome Black is a different line; "black" sits inside the span',
  ],

  // ---- a sub-line we DO carry must not be claimed by its base -----------
  [
    '2025/26 Topps Chrome Basketball Cactus Jack Hobby 12 Box Case Break #15',
    '2025-26 Topps Chrome Cactus Jack Basketball',
    'all Cactus Jack core tokens present, so the specific product wins',
  ],

  // ---- real prod titles that currently match; these must keep matching ---
  [
    '2025-26 Topps Cosmic Chrome Basketball Hobby Box Random Division Group Break #40 - Brett',
    '2025-26 Topps Cosmic Chrome® Basketball',
    'live Steel City title; "hobby" follows the span',
  ],
  [
    '2026 Bowman Chrome Baseball Sapphire Edition Box Random Pack Group Break #4 - Steve',
    '2026 Bowman Sapphire Baseball',
    'alias match; "edition" is span filler',
  ],

  // ---- configuration copy after the name must still be allowed ----------
  [
    '2026 Bowman Baseball Jumbo 6 Box Case Break #12 - PICK YOUR TEAM',
    '2026 Bowman Baseball',
    'jumbo is a format, not a line',
  ],
  [
    '2026 Bowman Baseball Breakers Delight 6 Box Case Break #3',
    '2026 Bowman Baseball',
    'Breakers Delight is a format; this is the case the fix had to not break',
  ],
  [
    '2025 Topps Chrome Football Jumbo 8 Box Case Break #25 - PICK YOUR TEAM',
    '2025 Topps Chrome Football',
    'Layton archive title, one of 17 on this product',
  ],
  [
    '2026 Topps Chrome Baseball Hobby 12 Box Case Break #7',
    '2026 Topps Chrome Baseball',
    'base product with plain hobby config',
  ],
  [
    '2026 Bowman Baseball PYT w/ Steve',
    '2026 Bowman Baseball',
    'minimal config copy',
  ],
  [
    '2026 Bowman Baseball',
    '2026 Bowman Baseball',
    'bare product name, nothing after the span',
  ],

  // ---- aliases ----------------------------------------------------------
  [
    '2025-26 O-Pee-Chee Platinum Hockey Hobby Box Break #2',
    'O-Pee-Chee Platinum Hockey',
    'hyphenated alias, "hobby" follows',
  ],

  // ---- season handling, unchanged --------------------------------------
  [
    '2024 Topps Chrome Baseball Hobby 12 Box Case Break #4',
    null,
    'same tokens, different season',
  ],
  [
    '2025-26 Topps Chrome Basketball Hobby 12 Box Case Break #9',
    '2025-26 Topps Chrome Basketball',
    'matching season',
  ],

  // ---- sport-prefixed titles (shop storefronts) -------------------------
  //
  // These are the reason checkSpan sweeps minimal windows instead of taking
  // each token's FIRST occurrence. "baseball" appears at index 0 here, so a
  // first-occurrence span ran 0..5 and swallowed "break" and the listing
  // number as intruders — every title from this shop was unmatchable.
  [
    'Baseball Break 1056 - 2026 Bowman Chrome Baseball Hobby 12 Box Full Case Pick Your Player',
    '2026 Bowman Chrome Baseball',
    'sport-prefixed title; the real product name is the tighter window',
  ],
  [
    '2026 Bowman Chrome Baseball Hobby 12 Box Full Case Pick Your Player',
    '2026 Bowman Chrome Baseball',
    'same title without the prefix, for contrast',
  ],
  [
    'Baseball Break 1055 - 2026 Topps Series 2 Baseball Jumbo 6 Box Full Case PYT',
    null,
    'prefixed, but Series 2 is not onboarded — the prefix must not create a match either',
  ],

  // ---- multi-product mixers --------------------------------------------
  //
  // A two-product break\'s slot prices reflect both products, so attributing
  // them to either alone is a false positive. The minimal-window sweep makes
  // these reachable, hence the explicit guard.
  [
    '4x Case Break - 2026 Topps Pristine & Topps Chrome Baseball Hobby #1 - PICK YOUR PLAYER',
    null,
    'Pristine + Chrome mixer; our product is the second of two',
  ],
  [
    '2026 Topps Chrome Baseball & Topps Pristine Hobby Case Break #2',
    null,
    'same mixer, reverse order; our product is the first of two',
  ],

  // ---- products we do not carry ----------------------------------------
  [
    '2026 Topps Update Series Baseball Jumbo 6 Box Case Break #19 - PICK YOUR TEAM',
    null,
    'Update Series is not onboarded',
  ],
  [
    '2026 Topps Five Star Baseball Hobby 3 Box Case Break #38 - PICK YOUR TEAM',
    null,
    'Five Star is not onboarded',
  ],
  [
    '2025/26 Topps Stadium Club Basketball Members Only 6 Box Case Break #4',
    null,
    'Stadium Club is not onboarded',
  ],
];

function main() {
  let failures = 0;

  for (const [title, expected, why] of CASES) {
    const got = matchBreakTitle(title, PRODUCTS);
    const actual = got.productName;
    const ok = actual === expected;
    if (!ok) failures++;

    const verdict = ok ? 'ok  ' : 'FAIL';
    const shown = actual === null ? 'no match' : actual;
    console.log(`${verdict} ${shown}`);
    console.log(`     ${title}`);
    console.log(`     ${why}`);
    if (!ok) {
      console.log(`     EXPECTED ${expected === null ? 'no match' : expected}`);
      console.log(`     reason given: ${got.reason}`);
    }
    console.log('');
  }

  console.log(`${CASES.length - failures}/${CASES.length} passed`);
  if (failures > 0) {
    console.error(`${failures} failing case(s)`);
    process.exit(1);
  }
}

main();
