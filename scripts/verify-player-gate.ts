/**
 * Verify the matcher's player-agreement gate.
 *
 *   npx tsx scripts/verify-player-gate.ts
 *
 * The tier ladder used to key only on (number, variant) or number alone, never
 * on WHO the card is of. That is correct where a card number identifies one
 * player and catastrophic where numbering collides: on 2025 Panini Donruss
 * Football, 2,959 of 9,112 number-only bindings (32%) landed on the wrong
 * person, and the harness counted 2,978 wrong-player bindings in total.
 *
 * playerNamesAgree is deliberately identical in semantics to the comparison in
 * check_data_invariants()'s no_wrong_player_ch_binding. These cases pin BOTH,
 * so tightening one without the other breaks this test — which is the point.
 */
import { playerNamesAgree } from '../lib/card-knowledge/player-name-agreement';

let fail = 0;
const bad = (m: string) => { fail++; console.log('FAIL:', m); };

// Same person, written differently. The matcher MUST still bind these.
const AGREE: Array<[string, string]> = [
  ['Carlos Virahonda', 'Carlos Virahonda'],
  ['José Ramírez', 'Jose Ramirez'],                 // diacritics folded
  ['Luka Dončić', 'Luka Doncic'],
  // The cases that separate NFD folding from a translate()-style character
  // list. A hand-written list of accented chars misses ć/ë, [^a-z] then drops
  // them outright, and "nikolatopi" no longer equals "nikolatopic" — which is
  // how an ad-hoc audit query manufactured 414 false wrong-player bindings on
  // 2026-12-02 before the real count (2,978, all Donruss) was confirmed.
  ['Nikola Topić', 'Nikola Topic'],
  ['Egor Dëmin', 'Egor Demin'],
  ['Alperen Şengün', 'Alperen Sengun'],
  ['Kristaps Porziņģis', 'Kristaps Porzingis'],
  ['C.J. Stroud', 'CJ Stroud'],                     // punctuation dropped
  ["Ja'Marr Chase", 'JaMarr Chase'],
  ['Ken Griffey', 'Ken Griffey Jr.'],               // containment: suffix
  ['Amon-Ra St. Brown', 'AmonRa St Brown'],
  ['Shohei Ohtani', 'Shohei Ohtani'],
  ['Ronald Acuña Jr.', 'Ronald Acuna Jr'],
  // Empty on either side is not evidence of disagreement — CH sometimes sends
  // no player_name, and blocking there would strand an otherwise fine row.
  ['Mike Trout', ''],
  ['', 'Mike Trout'],
];

// Different people. These are the bindings the gate exists to refuse.
const DISAGREE: Array<[string, string]> = [
  ['Russell Wilson', 'Sam Darnold'],                // the Haiku substitution class
  ['Joe Burrow', 'Ja\'Marr Chase'],
  ['Caleb Williams', 'Jayden Daniels'],
  ['Henry Lalane', 'Konnor Griffin'],
  ['Bryce Young', 'Bryce Underwood'],               // shared first name only
  ['Michael Penix Jr.', 'Michael Pittman Jr.'],     // shared first + suffix
  ['Tre Harris', 'Tre Tucker'],
  ['Marvin Harrison Jr.', 'Marvin Mims Jr.'],
];

for (const [a, b] of AGREE) {
  if (!playerNamesAgree(a, b)) bad(`should AGREE: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  if (!playerNamesAgree(b, a)) bad(`not symmetric: ${JSON.stringify(b)} vs ${JSON.stringify(a)}`);
}
for (const [a, b] of DISAGREE) {
  if (playerNamesAgree(a, b)) bad(`should DISAGREE: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  if (playerNamesAgree(b, a)) bad(`not symmetric: ${JSON.stringify(b)} vs ${JSON.stringify(a)}`);
}

// The documented loose end, pinned ON PURPOSE. Containment is what lets
// "Ken Griffey" match "Ken Griffey Jr.", and the same rule admits a genuine
// prefix pair. It is the harness's tolerance too, so a false agree here is
// invisible rather than inconsistent. If this case ever flips, BOTH the
// matcher and no_wrong_player_ch_binding must change together.
if (!playerNamesAgree('Joe Ray', 'Joe Rayburn')) {
  bad('containment tolerance changed in the matcher but (presumably) not in the SQL invariant');
}

if (fail === 0) {
  console.log(`player-gate: ALL PASS (${AGREE.length + DISAGREE.length} pairs, both directions)`);
  process.exit(0);
}
console.log(`player-gate: ${fail} FAILURE(S)`);
process.exit(1);
