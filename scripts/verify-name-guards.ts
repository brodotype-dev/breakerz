/**
 * Verify the import-time player-name guards (normalizePlayerName /
 * isNonPlayerName) in lib/checklist-aggregates.ts.
 *
 * Run: npx tsx scripts/verify-name-guards.ts
 *
 * These guards stop checklist imports from creating junk player rows — section
 * headers ("BASEBALL STARS AUTOGRAPHS"), card-number-prefixed names
 * ("1 Jacob Wilson"), stray numbers ("221"), subset codes ("90CAS-DO") — that
 * the /admin/players directory surfaced (2026-06-03). Keep this green.
 */
import {
  normalizePlayerName,
  isNonPlayerName,
  isMultiPlayerName,
  hasSuspiciousNameChars,
} from '../lib/checklist-aggregates';

// Real names: normalize must be a no-op AND not rejected.
// The mixed-caps entries are the regression guard for repairShoutedCaps — all
// of these are correctly cased already and must survive untouched.
const KEEP = [
  'Jacob Wilson', 'Roki Sasaki', 'José Ramírez', 'A.J. Causey', 'Ichiro',
  'Aaron Civale', 'C.J. Stroud', 'Shohei Ohtani', 'Luka Dončić',
  'DeMar DeRozan', 'Kiyomi McMiller', 'Ja\'Marr Chase', 'LeBron James',
  'Connor McDavid', 'Amon-Ra St. Brown', 'T.J. Watt', 'JuJu Smith-Schuster',
];
// Card-number-prefixed real players: strip the prefix, then keep.
const STRIP: Array<[string, string]> = [
  ['1 Jacob Wilson', 'Jacob Wilson'],
  ['12 Roki Sasaki', 'Roki Sasaki'],
  ['62 Chase Dollander', 'Chase Dollander'],
  ['360 Owen Caissie', 'Owen Caissie'],
];
// Junk: must be rejected (after normalization).
const REJECT = [
  'BASEBALL STARS AUTOGRAPHS', 'HEAVY LUMBER AUTOGRAPH RELICS',
  'CITY CONNECT SWATCH COLLECTION', 'WORLD CHAMPION DUAL AUTOGRAPH CARDS',
  '1990 TOPPS BASEBALL ALL STAR AUTOGRAPH CARDS',
  '2025 TOPPS FLAGSHIP AUTOGRAPH PATCH CARDS',
  '90CAS-DO', 'MLMDA2-X', 'B25-AL', '221', '3D-37',
  // Accented capital — the ASCII-only class let this through as a fake player
  // on 2025 Bowman's Best (2026-11-29).
  'B25-ÉP',
  // Lowercase tail — slipped past the caps-only suffix and was live in a slot
  // at $8 on 2025-26 Topps 3 Basketball.
  'TP-Td', 'SG-Jb',
  // MIXED-CASE codes. These are the cases the all-caps spellings above cannot
  // cover: a code carrying a lowercase letter does NOT short-circuit at
  // repairShoutedCaps' `!/[a-z]/` guard, so it reaches the caps repair, which
  // rewrote "90CAS-Do" to "90Cas-Do" — no longer matching the caps-only
  // prefix in CARD_SUBSET_CODE_RE, and so admitted as a player. Caught in
  // review 2026-12-01; the whole-name guard in repairShoutedCaps is the fix.
  '90CAS-Do', 'MLMDA2-Xy', 'TFAP2-Ab', 'HLAR2-Dj',
  // Placeholder rows. setchecklists.com ships a literal "TBA" row on a
  // checklist published before the roster was final; without this it imports
  // as a player and rents a slot. Caught 2026-12-02.
  'TBA', 'TBD', 'N/A', 'UNKNOWN',
];

// Multi-player rows joined with "&" rather than "/". setchecklists.com uses
// the ampersand for dual autographs where Beckett/Topps use a slash, and
// "Joe Burrow & Ja'Marr Chase" was already in `players` as a person before
// isMultiPlayerName learned to see it. These must be FLAGGED (insert_only),
// not rejected — they are real cards, just not real individuals.
const FLAG_MULTI = ["Joe Burrow & Ja'Marr Chase", 'Josh Allen & Jim Kelly'];

// Smart punctuation must fold to ASCII. A curly apostrophe is invisible beside
// a straight one and UNIQUE(name, sport_id) treats them as different players —
// setchecklists.com ships BOTH "Dont'e Thornton Jr." spellings in one file.
const FOLD_PUNCTUATION: Array<[string, string]> = [
  ['Dont\u2019e Thornton Jr.', "Dont'e Thornton Jr."],
  ['Ja\u2019Marr Chase', "Ja'Marr Chase"],
  ['Raheim \u201cRocket\u201d Sanders', 'Raheim "Rocket" Sanders'],
];

// Hyphenated REAL names, the false-positive guard for CARD_SUBSET_CODE_RE.
// Each has a lowercase letter before the hyphen, which is what spares them.
const KEEP_HYPHENATED = [
  'Amon-Ra St. Brown', 'Smith-Schuster', 'Jean-Luc Grand-Pierre', 'Jaire Alexander-Walker',
];

// PDF shouted part of the name, creating a DUPLICATE of an existing player.
// normalizePlayerName must repair the casing so the row dedupes against the
// clean entry instead of forking a second one.
const REPAIR_CAPS: Array<[string, string]> = [
  ['DeMAR DeROZAN', 'DeMar DeRozan'],
  ['Kiyomi McMILLER', 'Kiyomi McMiller'],
  ['Patrick MAHOMES', 'Patrick Mahomes'],
  // Suffixes and short tokens must survive the all-caps branch.
  ['Robert Griffin III', 'Robert Griffin III'],
  ['Ken Griffey JR.', 'Ken Griffey JR.'],
  ['Marvin Harrison Jr.', 'Marvin Harrison Jr.'],
  // Ambiguous caps prefix: "MCDAVID" could be McDavid or Mcdavid. Guessing
  // trades one duplicate for another, so it is left for the duplicate report.
  ['Connor MCDAVID', 'Connor MCDAVID'],
  // A caps run ANCHORED AT INDEX 0 is unrecoverable and must be left alone.
  // "LAVine" is really "LaVine" (capital V mid-token); lowercasing the run
  // gives "Lavine", a DIFFERENT wrong spelling. Zach LaVine already has three
  // rows in `players`, so repairing onto the wrong twin strands the right one.
  ['Zach LAVine', 'Zach LAVine'],
  ['LAMelo Ball', 'LAMelo Ball'],
  ['DeAndre AYTON', 'DeAndre Ayton'],
  // Slash-joined rows arrive as one token ("III/Golden") after space-split,
  // so the roman-numeral guard has to work mid-token too.
  ['Golden Tate III/Golden Tate III', 'Golden Tate III/Golden Tate III'],
  ['Kenneth Walker III/Kenneth Walker III', 'Kenneth Walker III/Kenneth Walker III'],
  // Capitals after a hyphen or apostrophe must survive. The all-caps branch
  // used to lowercase everything past index 0, producing "Smith-njigba" and
  // "Ja'marr" — which forks a NEW duplicate identity instead of consolidating
  // one, the exact harm these guards exist to prevent. Caught in review
  // 2026-12-01.
  ['Jaxon SMITH-NJIGBA', 'Jaxon Smith-Njigba'],
  ["JA'MARR Chase", "Ja'Marr Chase"],
  // "O" is only an ambiguous caps prefix WITH an apostrophe (O'Brien). A bare
  // leading O has no hidden internal capital, so OHTANI is recoverable and was
  // being skipped for nothing.
  ['Shohei OHTANI', 'Shohei Ohtani'],
  // An apostrophe fixes where the next capital goes, so this is deterministic
  // rather than ambiguous — which is why "O" was removed from
  // AMBIGUOUS_CAPS_PREFIX rather than extended to "O'".
  ["Kevin O'CONNELL", "Kevin O'Connell"],
  ["Shaquille O'NEAL", "Shaquille O'Neal"],
];

// Mangled real people. These must NOT be rejected — skipping them at import
// would drop their cards — but they must be FLAGGED so the duplicate report
// (scripts/find-duplicate-players.ts) surfaces them against the clean row.
const FLAG_SUSPICIOUS = [
  'Kale! Mullings',
  'Masyn Winn, St. Louis Cardinals41 Alec Burleson',
];

// Clean names must never be flagged — these are the false-positive guards.
const NOT_SUSPICIOUS = [
  'José Ramírez', 'Luka Dončić', 'Ja\'Marr Chase', 'Amon-Ra St. Brown',
  'A.J. Causey', 'Skubal / Blanco / Valdez', 'D’Angelo Russell',
];
// Legit multi-player subset rows: NOT rejected here (caller keeps insert_only).
const KEEP_MULTI = ['Skubal / Blanco / Valdez', 'Witt Jr. / Crews'];

let fail = 0;
const bad = (msg: string) => { fail++; console.log('FAIL:', msg); };

for (const n of KEEP) {
  const norm = normalizePlayerName(n);
  if (norm !== n) bad(`keep normalize changed ${JSON.stringify(n)} -> ${JSON.stringify(norm)}`);
  if (isNonPlayerName(norm)) bad(`keep wrongly rejected ${JSON.stringify(n)}`);
}
for (const [raw, want] of STRIP) {
  const norm = normalizePlayerName(raw);
  if (norm !== want) bad(`strip ${JSON.stringify(raw)} -> ${JSON.stringify(norm)} (want ${JSON.stringify(want)})`);
  if (isNonPlayerName(norm)) bad(`stripped name wrongly rejected ${JSON.stringify(raw)}`);
}
for (const n of REJECT) {
  if (!isNonPlayerName(normalizePlayerName(n))) bad(`junk NOT rejected ${JSON.stringify(n)}`);
}
for (const n of KEEP_MULTI) {
  if (isNonPlayerName(normalizePlayerName(n))) bad(`multi-player wrongly rejected ${JSON.stringify(n)}`);
}
for (const [raw, want] of REPAIR_CAPS) {
  const norm = normalizePlayerName(raw);
  if (norm !== want) bad(`caps repair ${JSON.stringify(raw)} -> ${JSON.stringify(norm)} (want ${JSON.stringify(want)})`);
  if (isNonPlayerName(norm)) bad(`repaired name wrongly rejected ${JSON.stringify(raw)}`);
}
for (const n of FLAG_SUSPICIOUS) {
  if (!hasSuspiciousNameChars(n)) bad(`suspicious name NOT flagged ${JSON.stringify(n)}`);
  // Flagged, but still importable — these are real people.
  if (isNonPlayerName(normalizePlayerName(n))) bad(`suspicious name wrongly REJECTED (would drop the card) ${JSON.stringify(n)}`);
}
for (const n of NOT_SUSPICIOUS) {
  if (hasSuspiciousNameChars(n)) bad(`clean name wrongly flagged ${JSON.stringify(n)}`);
}
for (const n of FLAG_MULTI) {
  const norm = normalizePlayerName(n);
  if (!isMultiPlayerName(norm)) bad(`"&" multi-player row not flagged ${JSON.stringify(n)}`);
}
for (const [raw, want] of FOLD_PUNCTUATION) {
  const got = normalizePlayerName(raw);
  if (got !== want) {
    bad(`smart punctuation not folded ${JSON.stringify(raw)} -> ${JSON.stringify(got)} (want ${JSON.stringify(want)})`);
  }
}
for (const n of KEEP_HYPHENATED) {
  if (isNonPlayerName(normalizePlayerName(n))) bad(`hyphenated real name wrongly rejected ${JSON.stringify(n)}`);
}

if (fail === 0) {
  const total = KEEP.length + STRIP.length + REJECT.length + KEEP_MULTI.length
    + REPAIR_CAPS.length + FLAG_SUSPICIOUS.length + NOT_SUSPICIOUS.length + KEEP_HYPHENATED.length
    + FLAG_MULTI.length + FOLD_PUNCTUATION.length;
  console.log(`name-guards: ALL PASS (${total} cases)`);
  process.exit(0);
} else {
  console.log(`name-guards: ${fail} FAILURE(S)`);
  process.exit(1);
}
