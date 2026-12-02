/**
 * Does a CardHedger card belong to the same person as our variant row?
 *
 * This lives in its own leaf module with NO imports on purpose. The matcher
 * (lib/card-knowledge/match.ts) reaches CardHedger through lib/supabase, which
 * builds its client at module scope, so anything importing the matcher needs a
 * populated environment. The gate is pure, and its regression test
 * (scripts/verify-player-gate.ts) must be runnable without one.
 *
 * Semantics are deliberately IDENTICAL to the comparison inside
 * check_data_invariants()'s `no_wrong_player_ch_binding`: fold to NFD, strip
 * diacritics, lowercase, drop every non-letter, then accept an exact match or
 * either string containing the other. Keeping the two in lockstep means the
 * matcher cannot mint a binding the nightly harness will immediately flag —
 * the gate and the detector agree by construction.
 *
 * The containment rule is the deliberate loose end: it exists so "Ken Griffey"
 * and "Ken Griffey Jr." agree, and it will also let a genuine prefix pair
 * ("Joe Ray" / "Joe Rayburn") through. That is the same tolerance the harness
 * has always had, so a false agree is at worst invisible rather than
 * inconsistent. Tightening it is a change to BOTH places or neither.
 *
 * Empty on either side returns true: absence of a name is not evidence of
 * disagreement, and blocking there would strand rows CH simply didn't label.
 */
export function playerNamesAgree(a: string, b: string): boolean {
  const key = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  const ka = key(a ?? '');
  const kb = key(b ?? '');
  if (!ka || !kb) return true;
  if (ka === kb) return true;
  return ka.includes(kb) || kb.includes(ka);
}
