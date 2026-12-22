'use client';

import Link from 'next/link';
import { signalLabel, formatCurrency } from '@/lib/engine';
import PricingFeedback from '@/components/breakiq/PricingFeedback';
import type { AnalysisResult } from '@/lib/analysis';
import type { Signal } from '@/lib/types';
import { Flag, Zap } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';

// The handoff labels the middle verdict HOLD; the engine's Signal union is
// 'WATCH' and that value is PERSISTED in user_breaks.snapshot_signal. This is a
// DISPLAY-LAYER mapping only — renaming stored rows for a copy change is the
// kind of conflict the UI-only scope says to avoid.
const VERDICT_CLASS: Record<Signal, string> = {
  BUY: 'text-buy',
  WATCH: 'text-hold',
  PASS: 'text-pass',
};

const FLAG_LABELS: Record<string, string> = {
  injury: 'Injury', suspension: 'Suspension', legal: 'Legal',
  trade: 'Trade', retirement: 'Retirement', off_field: 'Off-field',
};

interface Props {
  result: AnalysisResult;
  productId: string;
  // Slug for the "View full break analysis" link. When omitted (e.g. we're
  // already rendering ON the break page), the link is hidden.
  productSlug?: string | null;
}

/**
 * Renders the result of `runBreakAnalysis` — signal verdict, market ask
 * range vs total cost, Claude narrative, bundle composition, top players,
 * HV advisory, risk flags. Shared between the standalone /analysis page
 * and the inline break-page analysis block.
 */
export default function AnalysisResultPanel({ result, productId, productSlug }: Props) {
  const aboveBelow = result.valuePct >= 0 ? 'below fair value' : 'above fair value';

  /**
   * `valuePct` is VALUE minus ask, over value (computeSignal in lib/engine.ts),
   * so it goes NEGATIVE exactly when you are overpaying. That sign is correct
   * for the engine, for `aboveBelow` above, and for the admin table's honest
   * "Value %" header — but it inverts under this panel's "Ask vs value" label,
   * where +13% has to mean "the ask is 13% over the value".
   *
   * It read as its own opposite in production: the figure said -13% while the
   * narrative directly beneath it said "you're paying about 13% over". Negate
   * for display so the label, the figure and the prose agree. Rounding happens
   * before the sign is chosen, so a -0.4% delta renders "0%", never "+0%".
   */
  const askVsValuePct = Math.round(-result.valuePct);
  const formatLine = (['hobby', 'jumbo', 'bd'] as const)
    .filter(k => result.formats[k] > 0)
    .map(k => `${result.formats[k]} ${k === 'hobby' ? 'Hobby' : k === 'bd' ? 'BD' : 'Jumbo'}`)
    .join(' + ');

  const compositionLabel = [
    result.teams.length ? `${result.teams.length} team${result.teams.length === 1 ? '' : 's'}` : null,
    result.extraPlayerNames.length ? `${result.extraPlayerNames.length} player slot${result.extraPlayerNames.length === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' + ');

  // "Bought in? Log this break" — carry the analyzed config into the My Breaks
  // new-break form so the user doesn't re-enter what they just configured.
  const logBreakHref = (() => {
    const params = new URLSearchParams({ view: 'new', productId, ask: String(Math.round(result.askPrice)) });
    if (result.teams.length) params.set('teams', result.teams.join(','));
    if (result.extraPlayerProductIds.length) params.set('players', result.extraPlayerProductIds.join(','));
    (['hobby', 'bd', 'jumbo'] as const).forEach(k => {
      if (result.formats[k] > 0) params.set(k, String(result.formats[k]));
    });
    return `/my-breaks?${params.toString()}`;
  })();

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between mb-3">
          <p className="t-label">
            Our take
          </p>
          <PricingFeedback
            surface="break_analysis"
            entityType="analysis"
            entityId={productId}
            productId={productId}
            size="md"
          />
        </div>

        {/* Verdict band — three fields between rules, split by vertical hairlines. */}
        <div
          className="flex flex-col sm:flex-row"
          style={{ borderTop: '1px solid var(--rule)', borderBottom: '1px solid var(--rule)' }}
        >
          <div className="py-band sm:pr-field">
            <p className="t-label mb-1.5">
              Verdict
            </p>
            <p className={`t-verdict ${VERDICT_CLASS[result.signal]}`}>
              {signalLabel(result.signal)}
            </p>
          </div>

          <div
            className="py-band sm:px-field sm:border-l"
            style={{ borderColor: 'var(--rule)' }}
          >
            <p className="t-label mb-1.5">
              Fair value
            </p>
            <p className="t-figure-hero text-ink">
              {formatCurrency(result.marketFairValue)}
            </p>
            <p className="t-figure-sub text-ink3 mt-1">
              {formatCurrency(result.marketFairLow)}–{formatCurrency(result.marketFairHigh)}
            </p>
          </div>

          <div
            className="py-band sm:px-field sm:border-l"
            style={{ borderColor: 'var(--rule)' }}
          >
            <p className="t-label mb-1.5">
              Ask vs value
            </p>
            <p className={`t-figure-hero ${VERDICT_CLASS[result.signal]}`}>
              {askVsValuePct > 0 ? '+' : askVsValuePct < 0 ? '−' : ''}{Math.abs(askVsValuePct)}%
            </p>
            <p className="t-figure-sub text-ink3 mt-1">
              {formatCurrency(result.askPrice)} ask
            </p>
          </div>
        </div>

        <p className="mt-3" style={{ fontSize: 12, color: 'var(--ink3)' }}>
          {compositionLabel} · {formatLine || '0 cases'} · {aboveBelow} our value
        </p>

        <p className="mt-3" style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--ink2)' }}>
          {result.analysis}
        </p>

        <p className="mt-2" style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--ink3)' }}>
          CardHedger comps + our lifecycle-aware model. Flag it if it&rsquo;s off — we tune from every report.
        </p>
      </div>

      {(result.teams.length > 0 || result.extraPlayerNames.length > 0) && (
        <div className="rounded-lg p-4 border" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--rule)' }}>
          <p className="t-label mb-2">Bundle composition</p>
          <div className="flex flex-wrap gap-1.5">
            {/* Teams and player slots are both just what is in the bundle —
                there is nothing to signal, so neither takes a colour. */}
            {result.teams.map(t => (
              <Badge key={t} size="sm">{t}</Badge>
            ))}
            {result.extraPlayerNames.map(n => (
              <Badge key={n} size="sm" className="normal-case">{n}</Badge>
            ))}
          </div>
        </div>
      )}

      {result.topPlayers.length > 0 && (
        <div className="rounded-lg p-5 border" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--rule)' }}>
          <p className="t-label mb-3">Top players in bundle</p>
          <div className="space-y-3">
            {result.topPlayers.map(p => (
              <div key={`${p.team}-${p.name}`} className="flex items-center justify-between py-2 border-b last:border-b-0" style={{ borderColor: 'var(--rule)' }}>
                <div className="flex items-center gap-2">
                  <span className="text-sm" style={{ color: 'var(--text-primary)' }}>{p.name}</span>
                  <span className="text-[10px] uppercase" style={{ color: 'var(--text-tertiary)' }}>{p.team}</span>
                  {p.isRookie && <Badge tone="key" size="sm">RC</Badge>}
                  {p.isIcon && <Badge tone="crown" size="sm">★ Icon</Badge>}
                </div>
                <div className="flex items-center gap-4 font-mono text-xs">
                  <div><span className="t-label mr-1">EV</span><span style={{ color: 'var(--text-primary)' }}>{formatCurrency(p.evMid)}</span></div>
                  <div><span className="t-label mr-1">↑</span><span className="text-buy">{formatCurrency(p.evHigh)}</span></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {result.hvPlayers?.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-rule bg-panel p-4">
          <Zap className="mt-0.5 size-4 shrink-0 fill-current text-hold" />
          <div>
            <p className="mb-1 text-sm font-semibold text-ink">High Volatility Advisory</p>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {result.hvPlayers.join(', ')} — market pricing is unusually uncertain. EVs may shift significantly.
            </p>
          </div>
        </div>
      )}

      {result.riskFlags?.length > 0 && (
        <div className="space-y-2">
          {result.riskFlags.map((flag, i) => (
            <div key={i} className="flex items-start gap-3 rounded-lg border border-rule bg-panel p-4">
              <Flag className="mt-0.5 size-4 shrink-0 text-pass" />
              <div className="min-w-0 flex-1">
                <div className="mb-0.5 flex items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{flag.playerName}</span>
                  <Badge tone="pass" size="xs">
                    {FLAG_LABELS[flag.flagType] ?? flag.flagType}
                  </Badge>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{flag.note}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {productId && (
        <Link href={logBreakHref} className={buttonVariants({ size: 'cta' })}>
          Bought in? Log this break →
        </Link>
      )}

      {productSlug && (
        <div className="pt-2 border-t" style={{ borderColor: 'var(--rule)' }}>
          <Link href={`/break/${productSlug}`} className="text-xs font-medium hover:underline" style={{ color: 'var(--accent-key)' }}>
            View full break analysis →
          </Link>
        </div>
      )}
    </div>
  );
}
