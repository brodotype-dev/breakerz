'use client';

import Link from 'next/link';
import { ChevronRight, Activity, Flame } from 'lucide-react';
import type { Product, Sport, BreakFormat } from '@/lib/types';
import { getSportStyle } from '@/lib/sport-style';

export interface ProductSignal {
  breakCount7d: number;
  hypeTag: { tag: string; observedAt: string } | null;
}


function isPreRelease(releaseDate: string | null): boolean {
  if (!releaseDate) return false;
  return new Date(releaseDate + 'T00:00:00') > new Date();
}

const HYPE_LABELS: Record<string, string> = {
  release_premium: 'Release Premium',
  underhyped: 'Underhyped',
};

/**
 * MIGRATED to the type roles + token utilities, then de-boxed.
 *
 * Typography pass: five font sizes in a 9-16px band collapsed onto four
 * roles, so the title outranks its metadata instead of sitting 4px above
 * it; two hand-tuned letterSpacing literals became one `.t-label`; ~15
 * inline style objects became token utilities, which is what makes the
 * hover and focus states expressible at all. hover:scale-[1.02] plus a
 * radial-gradient glow wash became a border and background shift, and the
 * focus-visible ring was added - a <Link> wrapping a <div> previously gave
 * keyboard users no indication of focus whatsoever.
 *
 * De-boxing pass removed the four things the handoff names directly:
 *   - the drop shadow ("no shadows anywhere in the system")
 *   - the full-width sport gradient bar ("gradient fills on thumbnails,
 *     logos, or cards"). Sport identity moves to a 7px dot beside the
 *     name, which is how the handoff spends colour: to identify, not to
 *     decorate.
 *   - the filled lifecycle pills and the pulsing LIVE dot ("rounded pill
 *     chips for status"). Status is now a lowercase mono text mark, the
 *     same `buy`/`hold` vocabulary the verdicts use.
 *   - the two bordered signal chips. They were card-on-card: a bordered,
 *     filled box inside a bordered card. Now one meta line under the
 *     footer rule, which is also where a scanning eye already is.
 *
 * Stray #eab308 (leftover Tailwind yellow-500) became var(--hold) in the
 * typography pass and stays gone.
 */
export default function ProductCard({
  product,
  signal,
  formats,
}: {
  product: Product & { sport: Sport };
  signal?: ProductSignal;
  /**
   * The formats this product can actually price. Omitted = show every format
   * with a case cost, the pre-2026-12-05 behaviour.
   */
  formats?: BreakFormat[];
}) {
  // Literal hex, not var(): the sport key is per-sport data, not a theme
  // token. `gradient` is deliberately unread - the bar it filled is gone.
  const { primary } = getSportStyle(product.sport?.name);
  const preRelease = isPreRelease(product.release_date);

  const breakCount = signal?.breakCount7d ?? 0;
  const hype = signal?.hypeTag ?? null;
  const hasSignals = breakCount > 0 || hype !== null;

  return (
    <Link
      href={`/break/${product.slug}`}
      className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-accent-key/40"
    >
      <div className="relative overflow-hidden rounded-lg border border-rule bg-panel transition-colors group-hover:border-rule-strong group-hover:bg-sel">
        <div className="relative p-4 flex flex-col gap-2.5">
          {/* Header row: sport + year + lifecycle mark */}
          <div className="flex items-center gap-2">
            <span
              className="h-[7px] w-[7px] shrink-0 rounded-full"
              style={{ backgroundColor: primary }}
              aria-hidden
            />
            <span className="t-label">{product.sport?.name}</span>
            <span className="t-meta">{product.year}</span>
            <div className="flex-1" />
            <span className={`t-mark ${preRelease ? 'text-hold' : 'text-buy'}`}>
              {preRelease ? 'pre-release' : 'live'}
            </span>
          </div>

          {/* Title + manufacturer */}
          <div>
            <h3 className="t-card-title truncate">{product.name}</h3>
            <div className="t-card-sub">{product.manufacturer}</div>
          </div>

          {/* Footer line: case costs + chevron.

              Scoped to the formats this product can actually price. The card
              was listing a case cost for any format the product charges for,
              which meant it advertised "Jumbo $4,820" on a product whose page
              will not value a jumbo slot and whose counters no longer offer
              one — a price for something we decline to price. `formats` comes
              from getPriceableFormatsByProduct, the same test the break page
              and /analysis use. Absent (an older cached payload), every
              format with a cost renders, which is the previous behaviour. */}
          <div className="flex items-center justify-between mt-1 pt-2.5 -mx-4 px-4 border-t border-rule">
            <div className="t-meta truncate">
              {([
                ['hobby', 'Hobby', product.hobby_case_cost],
                ['bd', 'BD', product.bd_case_cost],
                ['jumbo', 'Jumbo', product.jumbo_case_cost],
              ] as Array<[BreakFormat, string, number | null | undefined]>)
                .filter(([key, , cost]) =>
                  cost != null && (formats ? formats.includes(key) : true))
                .map(([key, label, cost], i) => (
                  <span key={key} className={i === 0 ? 'text-ink2' : undefined}>
                    {i > 0 ? ' · ' : ''}{label} ${cost!.toLocaleString()}
                  </span>
                ))}
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0 ml-2 transition-transform group-hover:translate-x-0.5"
              style={{ color: primary }}
            />
          </div>

          {/* Signals: text marks, not chips. Only rendered when present, so
              a quiet product stays a two-line card. */}
          {hasSignals && (
            <div className="-mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 pb-3">
              {breakCount > 0 && (
                <span
                  className="t-meta inline-flex items-center gap-1 text-buy"
                  title={`${breakCount} break${breakCount === 1 ? '' : 's'} logged in the last 7 days`}
                >
                  <Activity className="h-3 w-3" />
                  {breakCount} this week
                </span>
              )}
              {hype && (
                <span
                  className="t-meta inline-flex items-center gap-1 text-hold"
                  title={`Community signal: ${HYPE_LABELS[hype.tag] ?? hype.tag}`}
                >
                  <Flame className="h-3 w-3" />
                  {HYPE_LABELS[hype.tag] ?? hype.tag}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
