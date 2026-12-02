/**
 * Print-run knowledge for variants whose checklist source will never supply it.
 *
 * No imports on purpose — both write paths and the regression test use this, and
 * the test must run without a populated environment.
 *
 * ## Why this exists
 *
 * `lib/pricing-refresh.ts` drops variants with `print_run <= 1` from a player's
 * sets-weighted EV. That filter was added 2026-04-29 for the Austin Reaves bug,
 * where one $2,200 SuperFractor sale pulled his slot to $4,400. It keeps NULLs —
 * correctly, since NULL means "unknown", not "common" — and `print_run` is NULL
 * on every SuperFractor and Padparadscha in the database: 7,154 rows across 20
 * products. So the filter has never once excluded a 1/1, and the bug it was
 * written for is still live. Measured 2026-12-02: 2,019 players on 9 active
 * products carry an inflated EV, average +7% to +48% by product, worst +2,612%.
 * Because `slotCost = breakCost x (w_i / sum w_j)` is a weight SHARE, that also
 * drags every OTHER slot in those breaks in the opposite direction.
 *
 * The gap is manufacturer-shaped, which is why it cannot be fixed by a better
 * parser. Only three of twenty products have any print_run at all:
 *
 *   O-Pee-Chee Platinum Hockey ... 59%   Beckett XLSX `#'d` column
 *   2025 Panini Donruss Football . 52%   Master Checklist `SEQUENCE` column
 *   2026 Topps Chrome Baseball ...  2%   (all of it a parse artifact, see below)
 *
 * Panini publishes SEQUENCE and Upper Deck publishes `#'d`, so those parse.
 * Topps and Bowman publish print run in NO parsed column — the only recovery is
 * a trailing "/N" in the variant label, and Topps writes "Superfractor", never
 * "Superfractor /1". The source will not start supplying it, so the fact has to
 * live here as manufacturer knowledge.
 *
 * ## Why the list is deliberately short
 *
 * Only parallels that are 1/1 across the ENTIRE Topps/Bowman Chrome family are
 * listed. A SuperFractor has been the single 1/1 of every Chrome-family set
 * since 2006 Bowman Chrome; Padparadscha is the 1/1 of the Sapphire sets.
 *
 * Deliberately NOT listed:
 *   - Bowman "Red"      — /5, not 1/1.
 *   - Panini "Black"    — often 1/1, but Panini SUPPLIES it via SEQUENCE, so
 *                         guessing would override observed data with a guess.
 *   - "Gold Vinyl", "Printing Plate", etc. — set-dependent; add only with
 *                         evidence, and prefer a per-product `anchor_strategy`
 *                         over widening this list.
 *
 * A wrong entry here moves real money, so the bar is "true for the whole family
 * by definition", not "usually true".
 */

/** Parallels that are 1/1 by definition across the Topps/Bowman Chrome family. */
export const ONE_OF_ONE_PARALLELS: readonly RegExp[] = [
  // "SuperFractor", "Superfractor", "Super Fractor" — CH and Beckett disagree on
  // casing and spacing, and both spellings are live in ch_set_cache today.
  /\bsuper\s*fractor\b/i,
  // Sapphire's 1/1. 181 rows on 2026 Bowman Sapphire Baseball, 478 on Topps
  // Chrome Sapphire Basketball, 300 on Bowman Basketball Sapphire.
  /\bpadparadscha\b/i,
];

export function isOneOfOneVariant(variantName: string): boolean {
  const v = variantName ?? '';
  return ONE_OF_ONE_PARALLELS.some(re => re.test(v));
}

/**
 * Decide the print run to store for one variant row.
 *
 * Precedence is the point: an OBSERVED print run always wins over knowledge.
 * We never overwrite a number the checklist actually published — that is the
 * "never substitute a multiplier for an observed price" rule from
 * docs/data-semantics.md, applied to print runs.
 *
 * `0` and negatives are rejected as parse artifacts rather than stored. A card
 * with a print run of zero does not exist, and storing it is worse than storing
 * nothing: `print_run <= 1` reads 0 as a 1/1 and EXCLUDES the card from EV. That
 * is live today — CardHedger's catalog for 2026 Topps Chrome Baseball carries
 * the literal variant string "FrozenFractor -5/0", which the "/N" parser read as
 * print run 0, and all 178 of those real parallels (avg EV $175) are being
 * dropped from the aggregate on a live product. Returning null puts them back as
 * honestly unknown. We do NOT infer 5 from the "-5": the true print run is not
 * recoverable from that string, and guessing it would be inventing data.
 */
export function resolvePrintRun(
  variantName: string,
  parsed: number | null | undefined,
): number | null {
  if (parsed != null && Number.isFinite(parsed) && parsed > 0) return parsed;
  if (isOneOfOneVariant(variantName)) return 1;
  return null;
}
