/**
 * Verify the /insight prompt builder and its fingerprint.
 *
 * Run: npx tsx scripts/verify-insight-prompt.ts   (or npm run verify:insight-prompt)
 *
 * Pure — lib/prompts/insight-prompt.ts imports nothing with a side effect, so
 * this needs no env, no database and no API key. That is the reason the
 * template was extracted into a leaf module, the same reason
 * lib/evals/grading.ts was split out of insight-replay.ts.
 *
 * The property that matters is INVARIANCE. A fingerprint that moved when the
 * roster grew, or differed per eval case, would be worse than no fingerprint:
 * every run would look like it tested a different prompt, and the column on
 * eval_runs would be noise that reads as signal.
 */
import {
  buildInsightPrompt,
  insightPromptFingerprint,
  type InsightPromptArgs,
} from '../lib/prompts/insight-prompt';

let fail = 0;
const bad = (m: string) => { fail++; console.log('FAIL:', m); };
const eq = (got: unknown, want: unknown, what: string) => {
  if (got !== want) bad(`${what}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

const base: InsightPromptArgs = {
  webSource: false,
  productLines: '- 2026 Bowman Baseball [id: p1]',
  playerLines: '- Victor Wembanyama (SAS, Basketball) [id: v1]',
  riskOnlyCount: 0,
  hadNarrative: true,
  narrativeText: 'Wemby orange ref going wild',
  hadImage: false,
  imageCount: 0,
};

// ── The builder puts the live blocks in verbatim ─────────────────────────────
// The roster block is the whole reason rendering is worth doing: it is the part
// no file contains, and the Wemby misattribution was a roster query cap
// silently dropping him from exactly this list.
{
  const p = buildInsightPrompt(base);
  if (!p.includes(base.playerLines)) bad('roster block missing from the prompt');
  if (!p.includes(base.productLines)) bad('product block missing from the prompt');
  if (!p.includes(base.narrativeText)) bad('narrative missing from the prompt');
}

// ── Fingerprint: INVARIANT to the roster, the products and the case ──────────
{
  const fp = insightPromptFingerprint();
  eq(typeof fp, 'string', 'fingerprint is a string');
  eq(fp.length, 12, 'fingerprint length');
  eq(/^[0-9a-f]+$/.test(fp), true, 'fingerprint is lowercase hex');
  // Called twice in one process and across arguments — it takes none, which is
  // the mechanism: it hashes a canonical render, never a live one.
  eq(insightPromptFingerprint(), fp, 'fingerprint is deterministic');
}

// ── Prompt text DOES change with the inputs (so the two are not confused) ────
// If the render were insensitive to its arguments the invariance above would be
// trivially true and meaningless.
{
  const a = buildInsightPrompt(base);
  const b = buildInsightPrompt({ ...base, playerLines: '- Someone Else (XXX, Football) [id: z9]' });
  if (a === b) bad('render ignored a changed roster — invariance test would be vacuous');

  const withImage = buildInsightPrompt({ ...base, hadImage: true, imageCount: 2 });
  if (withImage === a) bad('render ignored the image block');
  if (!withImage.includes('Screenshots: 2 image')) {
    bad('image count did not interpolate (the imageList.length -> imageCount rename)');
  }
  // Singular/plural on one image, which the original template handled and the
  // rename had to preserve.
  const oneImage = buildInsightPrompt({ ...base, hadImage: true, imageCount: 1 });
  if (!oneImage.includes('Screenshots: 1 image attached')) bad('singular image wording lost');
}

// ── Scaffold branches are inside the fingerprint's reach ─────────────────────
// Both of these change the prompt's RULES, not its data, so an edit to either
// block must be able to move the fingerprint. FINGERPRINT_ARGS sets
// riskOnlyCount to 1 for exactly this reason.
{
  const noTier = buildInsightPrompt({ ...base, riskOnlyCount: 0 });
  const withTier = buildInsightPrompt({ ...base, riskOnlyCount: 3 });
  if (noTier === withTier) bad('TWO-TIER ROSTER block does not depend on riskOnlyCount');
  if (!withTier.includes('TWO-TIER ROSTER')) bad('TWO-TIER ROSTER block missing when tier present');
  if (noTier.includes('TWO-TIER ROSTER')) {
    bad('TWO-TIER ROSTER block present at riskOnlyCount 0 — FINGERPRINT_ARGS could use 0');
  }

  const web = buildInsightPrompt({ ...base, webSource: true });
  if (web === base.narrativeText || web === buildInsightPrompt(base)) {
    bad('webSource framing does not change the prompt');
  }
  if (!web.includes('SCRAPED WEB SOURCE')) bad('webSource framing missing');
}

// ── Optional blocks appear only when supplied ────────────────────────────────
{
  const plain = buildInsightPrompt(base);
  if (plain.includes('Contributor notes')) bad('notes block rendered with no notes');
  if (plain.includes('CONTRIBUTOR CORRECTION')) bad('correction block rendered with no correction');

  const withNotes = buildInsightPrompt({ ...base, notes: '  from Kyle\'s stream  ' });
  if (!withNotes.includes("from Kyle's stream")) bad('notes not interpolated (trimmed)');

  // Whitespace-only must behave as absent — the template guards on
  // `notes?.trim()`, not on truthiness, and that distinction is load-bearing
  // for a Discord option the contributor left blank but spaced.
  const blankNotes = buildInsightPrompt({ ...base, notes: '   ' });
  if (blankNotes.includes('Contributor notes')) bad('whitespace-only notes rendered a block');
  const blankFix = buildInsightPrompt({ ...base, refineCorrection: '  ' });
  if (blankFix.includes('CONTRIBUTOR CORRECTION')) bad('whitespace-only correction rendered a block');
}

console.log(`\ncurrent prompt fingerprint: ${insightPromptFingerprint()}`);
console.log(fail === 0 ? 'insight-prompt: ALL PASS' : `insight-prompt: ${fail} FAILURE(S)`);
process.exit(fail === 0 ? 0 : 1);
