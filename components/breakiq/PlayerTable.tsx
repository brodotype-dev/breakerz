'use client';

import { formatCurrency, computeEffectiveScore, confidenceTier, maxPayFor } from '@/lib/engine';

/** Palette tone → text colour, for the confidence mark on each row. */
const TONE_TEXT = {
  buy: 'text-buy',
  neutral: 'text-ink3',
  hold: 'text-hold',
  pass: 'text-pass',
} as const;
import { IconPlayerBadge, BullishBadge, BearishBadge, HighVolatilityBadge, RiskFlagBadge } from '@/components/breakiq/SocialBadges';
import ChaseHeartButton, { ChaseSetProvider } from '@/components/breakiq/ChaseHeartButton';
import PricingFeedback from '@/components/breakiq/PricingFeedback';
import { InfoTip, ProspectRankChip, ProspectRankKey } from '@/components/breakiq/ds';
import { compressionMarkups } from '@/lib/market-markup';
import type { BreakFormat, PlayerWithPricing } from '@/lib/types';
import type { PlayerPypResult } from '@/lib/player-pyp-pricing';

type RiskFlagEntry = { flagType: string; note: string };

interface Props {
  players: PlayerWithPricing[];
  fetching?: boolean;
  viewFormat: BreakFormat;
  riskFlagMap?: Map<string, RiskFlagEntry[]>;
  onPlayerClick?: (playerProductId: string) => void;
  productId?: string | null;
  // Plan B: lifecycle-aware market markup applied to slot cost at display.
  // 1 = no markup (model EV shown as-is). Caller resolves via getMarketMarkup().
  marketMarkup?: number;
  // Compression exponent (flag-gated). When set, the flat markup is
  // reallocated across players (floor small, dampen big), conserving the total.
  // undefined = off. See docs/plans/2026-08-14-market-compression-markup.md.
  compressionGamma?: number;
  /**
   * Per-player PYP (Pick Your Player) slot-price predictions for the
   * current break configuration. When provided AND showPyp is true, the
   * table renders a "PYP slot" column with the market price + a small
   * P(zero hits) chip. See lib/player-pyp-pricing.ts for the math.
   */
  pypByPlayerProductId?: Map<string, PlayerPypResult>;
  /**
   * Whether to render the PYP column. Caller should set this only when the
   * product publishes per-variant odds densely enough that PYP predictions
   * are meaningful (oddsCoverageOk from computePlayerPyp).
   */
  showPyp?: boolean;
}

function pickSlot(row: PlayerWithPricing, fmt: BreakFormat): number {
  return fmt === 'hobby' ? row.hobbySlotCost
    : fmt === 'bd'       ? row.bdSlotCost
    :                      row.jumboSlotCost;
}

// Tailwind classes used to hide a column below a breakpoint. Kept consistent
// between <th> and <td> so the table stays well-formed when columns drop.
/**
 * One definition of the cell rhythm, instead of `${CELL}` repeated
 * across 20 cells. `py-row-dense` (10px) rather than the handoff's `py-row`
 * (15px): the handoff specifies 15px for its 5-row valuations summary, while
 * this table renders a full product roster — hundreds of rows — where 15px
 * costs about a third of the rows on screen. Named so the divergence is a
 * decision a reviewer can see and reverse, not a leftover magic number.
 */
const CELL = 'px-2 sm:px-4 py-row-dense';

const HIDE_BELOW_SM = 'hidden sm:table-cell';
const HIDE_BELOW_MD = 'hidden md:table-cell';

type ColumnDef = {
  key: string;
  label: string;
  align: 'left' | 'center' | 'right';
  hide?: string;
  tip?: string;
  /** Right-anchor the tip bubble so a right-hand column doesn't clip. */
  tipAlign?: 'left' | 'right';
};

// Explicit map, not `text-${col.align}`: Tailwind scans source for literal
// class names, so an interpolated one is never generated. The old form only
// rendered because text-left/-center/-right happen to appear elsewhere.
const ALIGN: Record<ColumnDef['align'], string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

const BASE_COLUMNS: ColumnDef[] = [
  { key: 'rank',     label: '#',         align: 'left',  hide: HIDE_BELOW_SM },
  { key: 'player',   label: 'Player',    align: 'left'  },
  { key: 'team',     label: 'Team',      align: 'left',  hide: HIDE_BELOW_MD },
  { key: 'sets',     label: 'Sets',      align: 'center',hide: HIDE_BELOW_MD, tip: 'Different cards this player appears on.' },
  { key: 'evLow',    label: 'EV Low',    align: 'right', hide: HIDE_BELOW_MD, tip: 'Estimated value raw / ungraded.' },
  { key: 'evMid',    label: 'EV Mid',    align: 'right', hide: HIDE_BELOW_SM, tip: 'Estimated value at PSA 9, the most-traded grade.' },
  { key: 'evHigh',   label: 'EV High',   align: 'right', hide: HIDE_BELOW_MD, tip: 'Estimated value at PSA 10, the clean-grade upside.' },
  { key: 'slotCost', label: 'Slot Cost', align: 'right', tip: "This player's share of the break cost." },
  { key: 'maxPay',   label: 'Max Pay',   align: 'right', hide: HIDE_BELOW_SM, tip: "Our fair-buy ceiling: 1.5× model slot cost.", tipAlign: 'right' },
  { key: 'feedback', label: '',          align: 'right' },
];

const PYP_COLUMN: ColumnDef = {
  key: 'pyp',
  label: 'PYP',
  align: 'right',
  tip: 'Pick-Your-Player slot price. The chip is the chance of zero hits.',
};

/** Insert the PYP column right after Slot Cost when active. */
function buildColumns(showPyp: boolean): ColumnDef[] {
  if (!showPyp) return BASE_COLUMNS;
  const idx = BASE_COLUMNS.findIndex(c => c.key === 'slotCost');
  return [
    ...BASE_COLUMNS.slice(0, idx + 1),
    PYP_COLUMN,
    ...BASE_COLUMNS.slice(idx + 1),
  ];
}

export default function PlayerTable({
  players,
  fetching = false,
  viewFormat,
  riskFlagMap = new Map(),
  onPlayerClick,
  productId = null,
  marketMarkup = 1,
  compressionGamma,
  pypByPlayerProductId,
  showPyp = false,
}: Props) {
  const showMarketMarkup = marketMarkup !== 1;
  // Per-player compression markup (flag-gated), keyed by player_product id.
  // null = off → every row uses the flat marketMarkup. Total conserved.
  const playerMarkups: Map<string, number> | null = compressionGamma != null
    ? (() => {
        const m = compressionMarkups(players.map(p => pickSlot(p, viewFormat)), marketMarkup, compressionGamma);
        return new Map(players.map((p, i) => [p.id, m[i]]));
      })()
    : null;
  const columns = buildColumns(showPyp);
  if (players.length === 0) {
    return (
      <div className="t-body rounded-lg border border-rule bg-panel p-12 text-center text-ink2">
        No players found for this product.
      </div>
    );
  }

  return (
    <ChaseSetProvider playerIds={players.map(p => p.player.id).filter(Boolean) as string[]}>
    <div className="rounded-lg overflow-hidden border border-rule bg-panel">
      {players.some(p => p.player?.prospect_rank != null && p.player.prospect_rank <= 100) && (
        <div className="px-3 py-1.5 border-b border-rule">
          <ProspectRankKey />
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-rule bg-panel">
              {columns.map(col => (
                <th
                  key={col.key}
                  className={`${CELL} t-label whitespace-nowrap ${ALIGN[col.align]} ${col.hide ?? ''}`}
                >
                  {col.label}
                  {col.tip && <InfoTip text={col.tip} placement="bottom" align={col.tipAlign} />}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {players.map((row, i) => {
              const unpriced = row.pricingSource === 'none';
              const score = computeEffectiveScore(row.buzz_score, row.breakerz_score, row.player?.is_icon ?? false);
              const playerFlags = riskFlagMap.get(row.id) ?? [];
              const isEstimated = row.pricingSource === 'search-fallback' || row.pricingSource === 'cross-product' || row.pricingSource === 'default' || row.pricingSource === 'pre_release_baseline';
              // Bucket CH confidence into named tiers (Strong/Solid/Stale/Cold).
              // Skipped on fallback-priced rows since they don't have a modeled
              // confidence — the `est` chip already signals that case.
              const confInfo = !isEstimated ? confidenceTier(row.confidence) : null;

              return (
                <tr
                  key={row.id}
                  className={`border-b border-rule last:border-0 transition-colors odd:bg-panel even:bg-canvas hover:bg-subtle ${fetching ? 'opacity-40' : ''}`}
                >
                  {/* Rank */}
                  <td className={`${CELL} t-figure-sub text-ink3 ${HIDE_BELOW_SM}`}>{i + 1}</td>

                  {/* Player — always visible. Includes the team name on mobile
                      since the dedicated Team column is hidden below md. */}
                  <td className={`${CELL}`}>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {row.player?.id && <ChaseHeartButton playerId={row.player.id} />}
                      {onPlayerClick ? (
                        <button
                          onClick={() => onPlayerClick(row.id)}
                          className="t-row-title whitespace-nowrap text-left text-accent-key rounded-sm outline-none transition-colors hover:underline focus-visible:ring-3 focus-visible:ring-accent-key/40"
                        >
                          {row.player.name}
                        </button>
                      ) : (
                        <span className="t-row-title whitespace-nowrap">{row.player.name}</span>
                      )}
                      {row.player.is_rookie && (
                        <span
                          className="t-label shrink-0 rounded px-1.5 py-1 text-accent-key"
                          style={{ backgroundColor: 'rgba(127,168,201,0.15)' }}
                        >
                          RC
                        </span>
                      )}
                      <ProspectRankChip
                        rank={row.player.prospect_rank}
                        source={row.player.prospect_rank_source}
                        updatedAt={row.player.prospect_rank_updated_at}
                      />
                      {row.player.is_icon    && <IconPlayerBadge />}
                      {score > 0.1           && <BullishBadge />}
                      {score < -0.1          && <BearishBadge />}
                      {row.is_high_volatility && <HighVolatilityBadge />}
                      {playerFlags.map((f, fi) => (
                        <RiskFlagBadge key={fi} type={f.flagType} note={f.note} />
                      ))}
                    </div>
                    {/* Team line shown only on mobile (where the team column is hidden) */}
                    <div className="md:hidden mt-0.5 t-card-sub truncate">
                      {row.player.team}
                    </div>
                  </td>

                  {/* Team */}
                  <td className={`${CELL} t-card-sub whitespace-nowrap ${HIDE_BELOW_MD}`}>{row.player.team}</td>

                  {/* Sets */}
                  <td className={`${CELL} text-center t-figure-sub text-ink2 ${HIDE_BELOW_MD}`}>{row.total_sets}</td>

                  {unpriced ? (
                    <>
                      <td className={`${CELL} text-right ${HIDE_BELOW_MD}`}>
                        <span className="t-figure-sub text-[var(--ink3)]">—</span>
                      </td>
                      <td className={`${CELL} text-right ${HIDE_BELOW_SM}`}>
                        <span className="t-figure-sub text-[var(--ink3)]">—</span>
                      </td>
                      <td className={`${CELL} text-right ${HIDE_BELOW_MD}`}>
                        <span className="t-figure-sub text-[var(--ink3)]">—</span>
                      </td>
                      <td className={`${CELL} text-right`}>
                        <span className="t-figure-sub text-[var(--ink3)]">—</span>
                      </td>
                      {showPyp && (
                        <td className={`${CELL} text-right`}>
                          <span className="t-figure-sub text-[var(--ink3)]">—</span>
                        </td>
                      )}
                      <td className={`${CELL} text-right ${HIDE_BELOW_SM}`}>
                        <span className="t-figure-sub text-[var(--ink3)]">—</span>
                      </td>
                      <td className={`${CELL} text-right`}>
                        <PricingFeedback
                          surface="player_row"
                          entityType="player_product"
                          entityId={row.id}
                          productId={productId}
                        />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className={`${CELL} text-right t-figure-sub text-ink3 ${HIDE_BELOW_MD}`}>{formatCurrency(row.evLow)}</td>
                      <td className={`${CELL} text-right ${HIDE_BELOW_SM}`}>
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="t-figure-row text-ink">{formatCurrency(row.evMid)}</span>
                          {isEstimated && (
                            <span
                              className="t-meta whitespace-nowrap text-hold"
                              title={`Estimated via ${row.pricingSource}`}
                            >
                              est
                            </span>
                          )}
                          {confInfo && (
                            <span
                              className={`t-meta whitespace-nowrap ${TONE_TEXT[confInfo.tone]}`}
                              title={`CardHedger confidence: ${(row.confidence! * 100).toFixed(0)}%`}
                            >
                              {confInfo.label.toLowerCase()}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={`${CELL} text-right t-figure-sub text-ink3 ${HIDE_BELOW_MD}`}>{formatCurrency(row.evHigh)}</td>
                      <td className={`${CELL} text-right`}>
                        {(() => {
                          const modelSlot = pickSlot(row, viewFormat);
                          const rowMarkup = playerMarkups?.get(row.id) ?? marketMarkup;
                          const marketSlot = modelSlot * rowMarkup;
                          return (
                            <div className="flex flex-col items-end leading-tight">
                              <span className="t-figure-row text-ink">
                                {formatCurrency(marketSlot)}
                              </span>
                              {showMarketMarkup && modelSlot > 0 && (
                                <span className="t-meta whitespace-nowrap">
                                  model {formatCurrency(modelSlot)}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      {showPyp && (() => {
                        const pyp = pypByPlayerProductId?.get(row.id);
                        if (!pyp) {
                          return (
                            <td className={`${CELL} text-right`}>
                              <span className="t-figure-sub text-[var(--ink3)]">—</span>
                            </td>
                          );
                        }
                        // P(zero hits) bucketed for color/messaging. Mirrors the
                        // confidence-tier spectrum used elsewhere in the row.
                        const p0pct = pyp.pZeroHits * 100;
                        const isLottery = p0pct >= 25;
                        const chipColor = p0pct >= 50
                          ? { bg: 'rgba(194,112,95,0.12)', fg: 'var(--signal-pass)',  border: 'rgba(194,112,95,0.35)' }
                          : p0pct >= 25
                          ? { bg: 'rgba(168,144,96,0.12)', fg: 'var(--hold)', border: 'rgba(168,144,96,0.35)' }
                          : { bg: 'rgba(26, 128, 67, 0.10)',  fg: 'var(--signal-buy)',   border: 'rgba(26, 128, 67, 0.30)' };
                        return (
                          <td className={`${CELL} text-right`}>
                            <div className="flex flex-col items-end leading-tight gap-0.5">
                              <span className="t-figure-row text-ink">
                                {formatCurrency(pyp.pypMarket)}
                              </span>
                              <span
                                className="t-meta whitespace-nowrap"
                                title={`Expected hits across the configured break: ${pyp.expectedHits.toFixed(2)}. Poisson P(zero) = ${p0pct.toFixed(1)}%. ${isLottery ? 'Lottery-shaped slot — buyers often pay above fair value for the upside.' : 'Near-certainty hit.'}`}
                                style={{ color: chipColor.fg }}
                              >
                                P(0) {p0pct.toFixed(0)}%
                              </span>
                            </div>
                          </td>
                        );
                      })()}
                      {/* Over the format on screen, NOT row.maxPay: that is
                          1.5x the whole configured mix, so it reads higher
                          than the Slot Cost beside it once a break mixes
                          formats. */}
                      <td className={`${CELL} text-right t-figure-sub text-buy ${HIDE_BELOW_SM}`}>{formatCurrency(maxPayFor(pickSlot(row, viewFormat)))}</td>
                      <td className={`${CELL} text-right`}>
                        <PricingFeedback
                          surface="player_row"
                          entityType="player_product"
                          entityId={row.id}
                          productId={productId}
                        />
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
    </ChaseSetProvider>
  );
}
