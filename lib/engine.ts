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
 * Whether the jumbo pool can produce a price at all. It cannot, today.
 *
 * `jumboWeightFor` below gates on `p.jumbo_sets`, and **`player_products` has
 * no `jumbo_sets` column** — `select jumbo_sets from player_products` is a
 * 42703. So `p.jumbo_sets` is always `undefined`, `?? 0` makes it 0, the gate
 * is always false, every jumbo weight is 0, `totalJumboWeight` is 0, and every
 * jumbo slot prices at $0 on every product. It has done since the jumbo pool
 * shipped with Break Analysis v2 (2026-04-29): that change added
 * `player_product_variants.jumbo_sets` / `jumbo_odds`, the VARIANT columns,
 * while this gate was written against a player_products column nobody added.
 * `PlayerWithPricing` declares `jumbo_sets?: number` optionally and separately
 * from `PlayerProduct` (where `hobby_sets` and `bd_only_sets`, both real
 * columns, live) — that `?` is what let it compile.
 *
 * Hobby gates on `player_products.hobby_sets`, a real column defaulting to 1.
 * BD does not gate at all; `totalBdWeight` sums `evMid`. Jumbo is the only
 * pool whose gate points at nothing.
 *
 * Adding the column is NOT sufficient, which is why this is a flag and not a
 * fix: nothing populates a jumbo set count anywhere. All 122,538 variant rows
 * across all 11 active products have `jumbo_sets = 0` and `jumbo_odds = null`
 * (measured 2026-12-03); `hydrateVariantsFromCatalog` hardcodes
 * `hobby_sets: 1, bd_only_sets: 0` and never writes jumbo; no checklist parser
 * emits a jumbo count. Aggregating the variant column upward would just move
 * the zero.
 *
 * So the consumer PRICING surfaces drop jumbo rather than show a $0 board that
 * looks like an answer. Deliberately not applied to My Breaks: that surface
 * RECORDS a purchase rather than pricing one, and someone who really bought a
 * jumbo break has to be able to log it (its CSV import parses a jumbo column).
 *
 * Flip this to `true` once jumbo set counts actually land. Keeping jumbo wired
 * everywhere behind one constant is why this is a constant and not a deletion.
 */
export const JUMBO_PRICING_AVAILABLE = false;

/** Whether a format can be offered on a surface that prices slots. */
export function isFormatPriceable(fmt: BreakFormat): boolean {
  return fmt !== 'jumbo' || JUMBO_PRICING_AVAILABLE;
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
