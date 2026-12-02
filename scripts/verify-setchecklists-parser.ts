/**
 * Regression test for the setchecklists.com CSV dialect.
 *
 *   npm run verify:setchecklists
 *
 * Runs against a committed fixture of real rows, NOT the live site. We have no
 * agreement with setchecklists and no stability guarantee from them, so the
 * point of this test is to fail when their format changes — which a test that
 * fetched live would do too, but only while their server is up, and it would
 * also fail for unrelated network reasons.
 *
 * The fixture deliberately includes the three shapes that break parsers here:
 * the UTF-8 BOM on the header, "RC" in the Rookie column, and dual-autograph
 * rows whose Name AND Team cells both contain " / ".
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseSetchecklistsCsv } from '../lib/checklist-parser';

let fail = 0;
const bad = (msg: string) => {
  fail++;
  console.log('FAIL:', msg);
};
const eq = (label: string, got: unknown, want: unknown) => {
  if (got !== want) bad(`${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
};

const fixture = fs.readFileSync(
  path.join(process.cwd(), 'scripts/fixtures/setchecklists-sample.csv'),
  'utf8',
);

const parsed = parseSetchecklistsCsv(fixture);
const cards = parsed.sections.flatMap(s => s.cards);

// The BOM is the first thing that breaks this file. If it is not stripped it
// ends up inside the first header name, the "Set" column lookup misses, and
// productName comes back empty while everything else still looks fine.
eq('productName (BOM stripped)', parsed.productName, '2025 Topps Chrome Football');

if (cards.length === 0) bad('parsed zero cards');
if (parsed.sections.length === 0) bad('parsed zero sections');

// Every row must carry a card number — the importer keys variant identity on
// it, and a silently-missing number collapses distinct cards together.
const noNumber = cards.filter(c => !c.cardNumber);
eq('cards missing cardNumber', noNumber.length, 0);

const noName = cards.filter(c => !c.playerName);
eq('cards missing playerName', noName.length, 0);

// "RC" in the Rookie column must set isRookie. is_rookie feeds the rank-tiered
// pre-release base EV floor, so getting it wrong moves a price.
const rookies = cards.filter(c => c.isRookie);
if (rookies.length === 0) bad('no rookie rows detected — the Rookie column is not being read');
for (const r of rookies) {
  if (!/,RC,|,RC$/.test(r.rawLine)) bad(`isRookie set on a row with no RC marker: ${r.playerName}`);
}

// Dual-autograph rows must survive the parser UNCHANGED. The parser is not
// where multi-player rows get handled — isMultiPlayerName in the importer
// flags them insert_only so they stay out of team filters. If the parser
// "helpfully" split or dropped them, that guard would never see them.
const slash = cards.filter(c => c.playerName.includes('/'));
if (slash.length === 0) {
  bad('fixture should contain dual-autograph rows with "/" in the name');
}
for (const c of slash) {
  if (c.playerName.trim() !== c.playerName) bad(`slash name not preserved verbatim: ${c.playerName}`);
}

// A multi-TEAM cell ("Las Vegas Raiders / Indianapolis Colts") must also pass
// through untouched rather than being guessed down to one team.
const multiTeam = cards.filter(c => (c.team ?? '').includes('/'));
if (multiTeam.length === 0) bad('fixture should contain a row whose Team cell holds two teams');

// Sections come from the Subset column and are what the importer names the
// single fallback variant after.
const names = parsed.sections.map(s => s.sectionName);
if (!names.includes('Base Cards')) bad(`expected a "Base Cards" section, got: ${names.join(', ')}`);
for (const s of parsed.sections) {
  if (!s.sectionName.trim()) bad('section with an empty name');
}

// Print runs and parallels are NOT this file's job — they live in the sibling
// odds CSV. Asserting their absence keeps a future change from quietly
// inventing them here, where they would reach hobby_odds and PYP unreviewed.
const withPrintRun = cards.filter(c => c.printRun !== undefined);
eq('cards claiming a printRun', withPrintRun.length, 0);
const withParallels = cards.filter(c => c.parallels && c.parallels.length > 0);
eq('cards claiming parallels', withParallels.length, 0);

// A changed header must THROW, not mis-parse. This is the whole reason the
// parser validates its columns: setchecklists can rename a column any day, and
// a silent mis-parse would write a wrong roster.
try {
  parseSetchecklistsCsv('Set,Subset,Tab,Number,Player,Team\n2025 X,Base,Base,1,Someone,Team A');
  bad('a CSV missing the Name/Card # columns parsed instead of throwing');
} catch {
  /* expected */
}

// An empty or header-only file must come back empty rather than throwing —
// probeChecklist treats "no rows" as "no checklist", which is a normal state.
for (const empty of ['', '\n', 'Set,Subset,Tab,Card #,Name,Team,Rookie,Tags,Notes']) {
  try {
    const r = parseSetchecklistsCsv(empty);
    eq('empty input yields no sections', r.sections.length, 0);
  } catch (err) {
    bad(`empty input threw: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (fail === 0) {
  console.log(
    `setchecklists-parser: ALL PASS (${cards.length} cards, ${parsed.sections.length} sections, ` +
      `${rookies.length} rookie, ${slash.length} dual-auto)`,
  );
  process.exit(0);
}
console.log(`setchecklists-parser: ${fail} FAILURE(S)`);
process.exit(1);
