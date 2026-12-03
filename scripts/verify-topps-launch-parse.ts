/**
 * Verify the Topps launch-page parser (lib/topps-launch-parse.ts).
 *
 * Run: npx tsx scripts/verify-topps-launch-parse.ts
 *
 * Every case here is a real shape measured on launches.topps.com 2026-12-02,
 * and most are bugs the first version of this parser actually had. Keep green.
 */
import {
  extractDocsFromHtml,
  classifyDoc,
  publishedAtFromUrl,
  toppsUrlKey,
  titleFromSlug,
} from '../lib/topps-launch-parse';

let fail = 0;
const bad = (m: string) => { fail++; console.log('FAIL:', m); };
const eq = (got: unknown, want: unknown, what: string) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    bad(`${what}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  }
};

// ── The field is PLAIN TEXT, not HTML ────────────────────────────────────────
// The first version of this parser only read <a href> and silently returned
// ZERO docs from 319 launches. This is the shape that actually ships.
{
  const text = [
    '8 packs per box - 4 cards per pack',
    '',
    'Checklist: https://www.topps.com/media/pdf/CHP2319-UEFACheckList.pdf',
    '',
    'Odds: https://www.topps.com/media/pdf/odds/2023ToppsUEFAOdds.pdf',
  ].join('\n');
  const docs = extractDocsFromHtml(text);
  eq(docs.length, 2, 'plain-text: both PDFs found');
  eq(classifyDoc(docs[0]?.label ?? null, docs[0]?.url ?? ''), 'checklist', 'plain-text checklist');
  eq(classifyDoc(docs[1]?.label ?? null, docs[1]?.url ?? ''), 'odds', 'plain-text odds');
}

// ── Classify by LABEL, never by filename ─────────────────────────────────────
// Both of these are real files whose names lie.
eq(classifyDoc('Checklist:', 'https://cdn.shopify.com/s/files/1/x/files/Cheklist_chrome_black.pdf'),
  'checklist', 'typo filename "Cheklist" still classifies by label');
eq(classifyDoc('Download Odds:', 'https://cdn.shopify.com/s/files/1/y/files/Premier_League_Royalty_Odd_Sheet.pdf'),
  'odds', '"Odd Sheet" filename still classifies by label');
// Sanity content hashes carry no information at all — only the label can work.
eq(classifyDoc('Download odds', 'https://cdn.sanity.io/hj34sz77/production/027e8f71.pdf'),
  'odds', 'content-hash filename classifies by label');
eq(classifyDoc(null, 'https://cdn.sanity.io/hj34sz77/production/027e8f71.pdf'),
  'other', 'content-hash with no label is honestly "other"');
// Case varies in the wild: "Download checklist" and "Download Checklist" both occur.
for (const l of ['Download checklist', 'Download Checklist', 'View Checklist', 'Checklist']) {
  eq(classifyDoc(l, 'x.pdf'), 'checklist', `label ${JSON.stringify(l)}`);
}
for (const l of ['Download odds', 'Download Odds', 'Odds']) {
  eq(classifyDoc(l, 'x.pdf'), 'odds', `label ${JSON.stringify(l)}`);
}
// An Education Sheet is neither, and must not be forced into a bucket.
eq(classifyDoc('Education Sheet:', 'https://cdn.shopify.com/s/files/1/x/files/Bowman_Education_Sheet.pdf'),
  'other', 'Education Sheet is "other"');

// ── Two URLs on one line: the label must not become the previous URL ─────────
// Measured bug — the text before the second URL was the FIRST URL, whose
// filename contained "Odds", which nearly classified an Education Sheet as odds.
{
  const text =
    'Odds: https://cdn.shopify.com/s/files/1/x/files/25-26_Bowman_Basketball_Odds.pdf?v=1776281698 ' +
    'https://cdn.shopify.com/s/files/1/x/files/2025-26_Bowman_Basketball_Education_Sheet.pdf';
  const docs = extractDocsFromHtml(text);
  eq(docs.length, 2, 'two URLs on one line: both found');
  const edu = docs.find(d => d.url.includes('Education_Sheet'));
  if (edu && edu.label && /\.pdf/i.test(edu.label)) {
    bad(`label for the 2nd URL is a URL: ${JSON.stringify(edu.label)}`);
  }
  eq(classifyDoc(edu?.label ?? null, edu?.url ?? ''), 'other',
    'Education Sheet after an Odds URL is still "other"');
}

// ── Trailing prose punctuation is not part of the URL ────────────────────────
{
  const docs = extractDocsFromHtml('See the odds here: https://www.topps.com/media/pdf/a.pdf.');
  eq(docs[0]?.url, 'https://www.topps.com/media/pdf/a.pdf', 'trailing period stripped');
}

// ── ?v= is the publish timestamp (Shopify asset clock) ───────────────────────
// Verified against filenames that carry their own date.
eq(publishedAtFromUrl('https://x/2026-09-28_Cosmic_Odds.pdf?v=1790610132').publishedAt?.slice(0, 10),
  '2026-09-28', 'v= decodes to the date in the filename');
eq(publishedAtFromUrl('https://x/a.pdf').publishedAt, null, 'no v= -> no publish date');
// Out-of-range must be null, not a coerced date: a bogus date drives a false
// staleness flag, which is the one thing this feature must not do.
eq(publishedAtFromUrl('https://x/a.pdf?v=1').publishedAt, null, 'absurdly small v= rejected');
eq(publishedAtFromUrl('https://x/a.pdf?v=99999999999').publishedAt, null, 'absurdly large v= rejected');

// ── URL key drops the query so a republish updates one row ───────────────────
eq(toppsUrlKey('https://x/a.pdf?v=123'), 'https://x/a.pdf', 'url key strips query');
eq(toppsUrlKey('https://x/a.pdf?v=999'), toppsUrlKey('https://x/a.pdf?v=123'),
  'a republish keys to the SAME row');

// ── Slug -> product title: packaging is not product ──────────────────────────
// "…-hobby-box" and "…-hobby-box-sealed-case" are two SKUs of one release and
// must not look like two different products.
eq(titleFromSlug('2026-topps-inception-football-hobby-box'),
  titleFromSlug('2026-topps-inception-football-hobby-box-sealed-case'),
  'box and sealed-case resolve to the same title');
eq(titleFromSlug('2026-topps-mint-disney-hobby-box'), '2026 Topps Mint Disney', 'slug -> title');

// ── Body copy is NOT a label ─────────────────────────────────────────────────
// Measured: when a URL sits alone on its own line, the preceding line is often
// marketing prose. Trusting it meant a sentence containing "odds" could
// mislabel a checklist. Every real label observed is under 20 characters.
{
  const text = [
    'This set is as unpredictable, hilarious, and collectible as the Merc with a Mouth himself.',
    'https://cdn.shopify.com/s/files/1/x/files/2025_Topps_Chrome_Deadpool_Odds.pdf?v=1',
  ].join('\n');
  const d = extractDocsFromHtml(text)[0];
  if (d?.label && /Merc|unpredictable/.test(d.label)) {
    bad(`body copy used as label: ${JSON.stringify(d.label)}`);
  }
  eq(classifyDoc(d?.label ?? null, d?.url ?? ''), 'odds', 'falls back to filename when prose rejected');
}
{
  // The dangerous direction: prose containing "odds" in front of a CHECKLIST.
  const text = [
    'Check the odds of pulling an autograph before you buy. All sales are final.',
    'https://cdn.shopify.com/s/files/1/x/files/2025_Chrome_Football_Checklist.pdf?v=1',
  ].join('\n');
  const d = extractDocsFromHtml(text)[0];
  eq(classifyDoc(d?.label ?? null, d?.url ?? ''), 'checklist',
    'prose containing "odds" must NOT mislabel a checklist');
}
{
  // And the real labels must still survive the length guard.
  for (const lbl of ['Download checklist:', 'Odds:', 'View Checklist:', 'Download Odds:']) {
    const d = extractDocsFromHtml(`${lbl} https://x/a.pdf`)[0];
    eq(d?.label, lbl.replace(/:$/, ''), `real label survives: ${lbl}`);
  }
}

if (fail === 0) {
  console.log('topps-launch-parse: ALL PASS');
  process.exit(0);
} else {
  console.log(`topps-launch-parse: ${fail} FAILURE(S)`);
  process.exit(1);
}
