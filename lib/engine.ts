import type { PlayerWithPricing, BreakConfig, BreakFormat, Signal, TeamSlot } from './types';

// Exported for use in UI components that need to display buzz signals.
// risk_score_adj / hype_score_adj / prospect_score_adj / cascade_score_adj are
// runtime modulators folded in alongside buzz + breakerz before the clamp.
// All default 0 when omitted. See lib/score-modulation.ts (risk + hype),
// lib/prospect-score.ts (Track A), lib/cascading-sentiment.ts (Track B).
export function computeEffectiveScore(
  buzzScore: number | null | undefined,
  breakerzScore: number | null | undefined,
  isIcon: boolean,
  riskScoreAdj: number | null | undefined = 0,
  hypeScoreAdj: number | null | undefined = 0,
  prospectScoreAdj: number | null | undefined = 0,
  cascadeScoreAdj: number | null | undefined = 0,
): number {
  if (isIcon) return 0;
  return Math.max(
    -0.9,
    Math.min(
      1.0,
      (buzzScore ?? 0) +
        (breakerzScore ?? 0) +
        (riskScoreAdj ?? 0) +
        (hypeScoreAdj ?? 0) +
        (prospectScoreAdj ?? 0) +
        (cascadeScoreAdj ?? 0),
    ),
  );
}

/**
 * Which formats a surface may offer for a given product.
 *
 * A format is offerable only when BOTH halves hold: the product has a case
 * cost for it, and its pool can actually take an allocation. The second half
 * is the one that was missing, and it is why the Jumbo tab rendered a board of
 * $0 on every product for seven months.
 *
 * The three pools fail differently, for structural reasons rather than
 * per-product data ones:
 *
 * - **hobby** gates on `player_products.hobby_sets`, a real column. Every
 *   eligible player on all 11 active products is in the pool (measured
 *   2026-12-05), because `hydrateVariantsFromCatalog` writes `hobby_sets: 1`.
 * - **bd** does not gate at all — `totalBdWeight` sums `evMid`, so BD
 *   allocates whenever any eligible player carries a value. That is a cruder
 *   basis than hobby's (it ignores `bd_only_sets`, which is 0 on all 122,538
 *   variant rows), but it conserves the money, so BD stays offered.
 * - **jumbo** gates on `p.jumbo_sets`, and **`player_products` has no
 *   `jumbo_sets` column** — `select jumbo_sets from player_products` is a
 *   42703, re-verified against prod 2026-12-05. So the gate is always false
 *   and `totalJumboWeight` is always 0. Live since the jumbo pool shipped with
 *   Break Analysis v2 (2026-04-29), which added
 *   `player_product_variants.jumbo_sets` — the VARIANT columns — while this
 *   gate was written against a `player_products` column nobody added.
 *   `PlayerWithPricing` declares `jumbo_sets?: number` optionally, and
 *   separately from `PlayerProduct` where the two real columns are required;
 *   that `?` is what let it compile.
 *
 * Deriving this from the roster rather than hard-coding a jumbo flag means it
 * self-heals: the day a jumbo set count is populated, the format reappears on
 * its own, with no constant for anyone to remember to flip.
 *
 * Deliberately NOT applied to My Breaks, which RECORDS a purchase rather than
 * pricing one — someone who really bought a jumbo break has to be able to log
 * it, and its CSV import parses a jumbo column.
 */
export interface FormatAvailability {
  /** Whether the product has any case cost for the format (AM or MSRP). */
  hasCaseCost: (fmt: BreakFormat) => boolean;
  /** Whether the format's pool has at least one member that can be weighted. */
  poolHasMembers: (fmt: BreakFormat) => boolean;
}

export const ALL_FORMATS: BreakFormat[] = ['hobby', 'jumbo', 'bd'];

export function priceableFormats(a: FormatAvailability): BreakFormat[] {
  return ALL_FORMATS.filter(f => a.hasCaseCost(f) && a.poolHasMembers(f));
}

/**
 * Pool membership counts straight off a roster, for callers that hold one.
 * Mirrors the gates in `computeSlotPricing` exactly — change one, change both.
 */
export function poolMembership(players: PlayerWithPricing[]): Record<BreakFormat, number> {
  const eligible = players.filter(p => !p.insert_only);
  return {
    hobby: eligible.filter(p => p.hobby_sets > 0).length,
    // Ungated in the engine: any eligible player with a value is in the pool.
    bd: eligible.filter(p => p.evMid > 0).length,
    jumbo: eligible.filter(p => (p.jumbo_sets ?? 0) > 0).length,
  };
}

/**
 * The dollars a configured break spends that NO slot absorbs.
 *
 * `computeSlotPricing` allocates each format's break cost across that format's
 * pool. When a pool has zero total weight it allocates nothing — and the money
 * does not go anywhere else, it simply stops existing. `fairValue` in
 * `runBreakAnalysis` is the sum of slot costs, so a bundle that includes an
 * unallocatable format gets a fair value that omits those cases entirely while
 * the ask still covers them. Measured on a synthetic roster: 1 hobby case at
 * $1,000 conserves exactly, and so does 1 hobby + 1 BD at $1,800; 1 hobby +
 * 2 jumbo spends $3,400 and returns a $1,000 fair value, losing $2,400.
 *
 * The direction matters and is the opposite of the intuition: this does not
 * inflate a verdict, it deflates one. A jumbo-only bundle gets `fairValue` 0,
 * `computeSignal(0, ask)` returns `valuePct: -100`, and the user is told PASS
 * as hard as the scale goes, however good the break is.
 *
 * Callers that produce a verdict should refuse rather than price around this.
 */
export function unallocatedBreakCost(
  players: PlayerWithPricing[],
  config: BreakConfig,
): { total: number; byFormat: Record<BreakFormat, number> } {
  const pool = poolMembership(players);
  const spend: Record<BreakFormat, number> = {
    hobby: config.hobbyCases * config.hobbyCaseCost,
    bd: config.bdCases * config.bdCaseCost,
    jumbo: config.jumboCases * config.jumboCaseCost,
  };
  const byFormat = { hobby: 0, bd: 0, jumbo: 0 } as Record<BreakFormat, number>;
  for (const f of ALL_FORMATS) if (pool[f] === 0) byFormat[f] = spend[f];
  return { total: ALL_FORMATS.reduce((s, f) => s + byFormat[f], 0), byFormat };
}

/**
 * The fair-buy ceiling: how far above our model value a slot is still worth
 * taking. 1.5x is a product judgement, not a derived number — it was a bare
 * literal at the two engine sites until this helper, which is why the two
 * tables could drift from it.
 */
export const MAX_PAY_MULTIPLIER = 1.5;

export function maxPayFor(modelSlotCost: number): number {
  return modelSlotCost * MAX_PAY_MULTIPLIER;
}

export function computeSlotPricing(
  players: PlayerWithPricing[],
  config: BreakConfig
): PlayerWithPricing[] {
  const eligible = players.filter(p => !p.insert_only);

  // Hobby + jumbo pools weight by hobbyEVPerBox × (1 + effectiveScore). Jumbo
  // products typically pull from a similar variant pool to hobby (refractors,
  // numbered parallels) so we reuse the same per-box-EV expectation. BD weights
  // by raw evMid since BD pulls a flatter, less variant-driven slate.
  // BD-only players (hobby_sets === 0) are excluded from the hobby pool;
  // jumbo-only is similarly excluded if jumbo_sets === 0.
  const effectiveScore = (p: PlayerWithPricing) =>
    p.player?.is_icon
      ? 0
      : Math.max(
          -0.9,
          Math.min(
            1.0,
            (p.buzz_score ?? 0) +
              (p.breakerz_score ?? 0) +
              (p.risk_score_adj ?? 0) +
              (p.hype_score_adj ?? 0) +
              (p.prospect_score_adj ?? 0) +
              (p.cascade_score_adj ?? 0),
          ),
        );
  const hobbyWeightFor = (p: PlayerWithPricing) =>
    p.hobby_sets > 0 ? p.hobbyEVPerBox * (1 + effectiveScore(p)) : 0;
  const jumboWeightFor = (p: PlayerWithPricing) =>
    (p.jumbo_sets ?? 0) > 0 ? p.hobbyEVPerBox * (1 + effectiveScore(p)) : 0;

  const totalHobbyWeight = eligible.reduce((sum, p) => sum + hobbyWeightFor(p), 0);
  const totalJumboWeight = eligible.reduce((sum, p) => sum + jumboWeightFor(p), 0);
  const totalBdWeight = eligible.reduce((sum, p) => sum + p.evMid, 0);

  const hobbyBreakCost = config.hobbyCases * config.hobbyCaseCost;
  const bdBreakCost = config.bdCases * config.bdCaseCost;
  const jumboBreakCost = config.jumboCases * config.jumboCaseCost;

  return eligible.map(player => {
    const hobbyWeight = hobbyWeightFor(player);
    const jumboWeight = jumboWeightFor(player);
    const bdWeight = player.evMid;

    const hobbySlotCost =
      totalHobbyWeight > 0 ? hobbyBreakCost * (hobbyWeight / totalHobbyWeight) : 0;
    const bdSlotCost =
      totalBdWeight > 0 ? bdBreakCost * (bdWeight / totalBdWeight) : 0;
    const jumboSlotCost =
      totalJumboWeight > 0 ? jumboBreakCost * (jumboWeight / totalJumboWeight) : 0;
    const totalCost = hobbySlotCost + bdSlotCost + jumboSlotCost;

    return {
      ...player,
      hobbyWeight,
      bdWeight,
      jumboWeight,
      hobbySlotCost,
      bdSlotCost,
      jumboSlotCost,
      totalCost,
      hobbyPerCase: config.hobbyCases > 0 ? hobbySlotCost / config.hobbyCases : 0,
      bdPerCase: config.bdCases > 0 ? bdSlotCost / config.bdCases : 0,
      jumboPerCase: config.jumboCases > 0 ? jumboSlotCost / config.jumboCases : 0,
      // Whole-mix ceiling, over every configured format. Correct for a
      // bundle ask (one price buys the whole mix); a single-format table must
      // scope it to the format on screen — see maxPayFor at the call site.
      maxPay: maxPayFor(totalCost),
    };
  }).sort((a, b) => (a.player?.name ?? '').localeCompare(b.player?.name ?? ''));
}

export function computeSignal(evMid: number, askPrice: number): { valuePct: number; signal: Signal } {
  const valuePct = evMid > 0 ? ((evMid - askPrice) / evMid) * 100 : -100;
  let signal: Signal;
  if (valuePct >= 30) signal = 'BUY';
  else if (valuePct >= 0) signal = 'WATCH';
  else signal = 'PASS';
  return { valuePct, signal };
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatPct(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`;
}

// CardHedger confidence (0..1) bucketed into named tiers. Pattern mirrors
// Card Ladder's age-based pricing-confidence rating. Reused across the
// player table + drawer so the same row reads consistently everywhere it
// renders. Returns null when there's no modeled confidence (fallback-priced
// rows write `null` into pricing_cache).
export type ConfidenceTier = 'strong' | 'solid' | 'stale' | 'cold';
export interface ConfidenceTierInfo {
  tier: ConfidenceTier;
  label: string;
  /**
   * Which palette tone the <Badge> renders in. This used to be three CSS
   * strings per tier (`bg`, `fg`, `border`) carrying raw Tailwind rgba
   * literals — green-500, slate-400, amber-500, red-500 — none of which
   * tracked either theme, two of which disagreed with the `fg` var sitting
   * beside them. Strong and Solid stay quiet so they fade into the row;
   * Stale and Cold are the ones worth noticing.
   */
  tone: 'buy' | 'neutral' | 'hold' | 'pass';
}

export function confidenceTier(confidence: number | null | undefined): ConfidenceTierInfo | null {
  if (confidence == null) return null;
  if (confidence >= 0.7) return { tier: 'strong', label: 'Strong', tone: 'buy' };
  if (confidence >= 0.5) return { tier: 'solid', label: 'Solid', tone: 'neutral' };
  if (confidence >= 0.2) return { tier: 'stale', label: 'Stale', tone: 'hold' };
  return { tier: 'cold', label: 'Cold', tone: 'pass' };
}

export function computeTeamSlotPricing(
  pricedPlayers: PlayerWithPricing[],
  config: BreakConfig
): TeamSlot[] {
  const teamMap = new Map<string, PlayerWithPricing[]>();
  for (const p of pricedPlayers) {
    const team = p.player?.team || 'Unknown';
    if (!teamMap.has(team)) teamMap.set(team, []);
    teamMap.get(team)!.push(p);
  }
  return Array.from(teamMap.entries()).map(([team, players]) => {
    const hobbySlotCost = players.reduce((s, p) => s + p.hobbySlotCost, 0);
    const bdSlotCost = players.reduce((s, p) => s + p.bdSlotCost, 0);
    const jumboSlotCost = players.reduce((s, p) => s + p.jumboSlotCost, 0);
    const totalCost = hobbySlotCost + bdSlotCost + jumboSlotCost;
    return {
      team,
      playerCount: players.length,
      rookieCount: players.filter(p => p.player?.is_rookie).length,
      hobbySlotCost,
      bdSlotCost,
      jumboSlotCost,
      totalCost,
      hobbyPerCase: config.hobbyCases > 0 ? hobbySlotCost / config.hobbyCases : 0,
      bdPerCase: config.bdCases > 0 ? bdSlotCost / config.bdCases : 0,
      jumboPerCase: config.jumboCases > 0 ? jumboSlotCost / config.jumboCases : 0,
      // Whole-mix ceiling, over every configured format. Correct for a
      // bundle ask (one price buys the whole mix); a single-format table must
      // scope it to the format on screen — see maxPayFor at the call site.
      maxPay: maxPayFor(totalCost),
      players: players.sort((a, b) => (a.player?.name ?? '').localeCompare(b.player?.name ?? '')),
    };
  }).sort((a, b) => a.team.localeCompare(b.team));
}


/**
 * Display label for a Signal.
 *
 * The 2026-09-15 UX rethink labels the middle verdict HOLD, but the engine's
 * Signal union is 'WATCH' and that exact string is PERSISTED in
 * user_breaks.snapshot_signal. Mapping at the display layer keeps stored rows
 * untouched — renaming them for a copy change is the kind of conflict the
 * UI-only scope explicitly avoids. Every surface that shows a verdict word
 * should call this rather than rendering the raw union member.
 */
export function signalLabel(signal: Signal): string {
  return signal === 'WATCH' ? 'HOLD' : signal;
}
