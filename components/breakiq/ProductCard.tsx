'use client';

import Link from 'next/link';
import { ChevronRight, Activity, Flame } from 'lucide-react';
import type { Product, Sport } from '@/lib/types';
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
 * MIGRATED to the type roles + token utilities (see app/globals.css).
 *
 * What changed, and why it was the problem:
 *   - Five font sizes in a 9–16px band (text-[9px] / [10px] / [11px] / xs /
 *     base) collapsed onto four roles. The title now outranks its metadata
 *     instead of sitting 4px above it.
 *   - Two hand-tuned letterSpacing literals (0.05em, 0.06em) on three
 *     near-identical chips → one `.t-label` geometry.
 *   - ~15 inline style objects → token utilities, which is what makes the
 *     hover and focus states below expressible at all.
 *   - hover:scale-[1.02] + a radial-gradient glow wash → a border and
 *     background shift. Scale-on-hover was the only affordance available
 *     while every colour lived in an inline style.
 *   - Added the focus-visible ring. A <Link> wrapping a <div> gave keyboard
 *     users no indication of focus at all.
 *   - Stray #eab308 (leftover Tailwind yellow-500) → var(--hold).
 *
 * STILL PENDING the de-boxing pass, deliberately: the drop shadow, the sport
 * gradient bar, the filled status pills and the pulsing LIVE dot. The handoff
 * rejects all four ("no shadows anywhere", "gradient fills on cards",
 * "rounded pill chips for status"), but they are structural, not typographic.
 */
export default function ProductCard({
  product,
  signal,
}: {
  product: Product & { sport: Sport };
  signal?: ProductSignal;
}) {
  // Literal hex, not var(): the chip + bar below append alpha suffixes
  // (`${primary}20`), which a var() reference can't take.
  const { primary, gradient } = getSportStyle(product.sport?.name);
  const preRelease = isPreRelease(product.release_date);

  const breakCount = signal?.breakCount7d ?? 0;
  const hype = signal?.hypeTag ?? null;
  const hasSignals = breakCount > 0 || hype !== null;

  return (
    <Link
      href={`/break/${product.slug}`}
      className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-accent-key/40"
    >
      <div
        className="relative overflow-hidden rounded-lg border border-rule bg-panel transition-colors group-hover:border-rule-strong group-hover:bg-sel"
        style={{ boxShadow: 'var(--shadow-md)' }}
      >
        <div className="absolute top-0 left-0 right-0 h-1" style={{ background: gradient }} />

        <div className="relative p-4 pt-5 flex flex-col gap-2.5">
          {/* Header row: sport chip + year + lifecycle pill */}
          <div className="flex items-center gap-2">
            <span
              className="t-label rounded px-1.5 py-1"
              style={{ backgroundColor: `${primary}20`, color: primary }}
            >
              {product.sport?.name}
            </span>
            <span className="t-meta">{product.year}</span>
            <div className="flex-1" />
            {preRelease ? (
              <span
                className="t-label rounded px-1.5 py-1"
                style={{
                  backgroundColor: 'var(--signal-watch-bg)',
                  color: 'var(--signal-watch)',
                }}
              >
                Pre-release
              </span>
            ) : (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-signal-buy-bg">
                <div className="w-1.5 h-1.5 rounded-full animate-pulse bg-signal-buy" />
                <span className="t-label text-signal-buy">Live</span>
              </div>
            )}
          </div>

          {/* Title + manufacturer */}
          <div>
            <h3 className="t-card-title truncate">{product.name}</h3>
            <div className="t-card-sub">{product.manufacturer}</div>
          </div>

          {/* Signal chips: activity + hype */}
          {hasSignals && (
            <div className="flex flex-wrap items-center gap-1.5">
              {breakCount > 0 && (
                <span
                  className="t-card-sub inline-flex items-center gap-1 rounded border px-1.5 py-1 text-buy"
                  style={{
                    backgroundColor: 'var(--signal-buy-bg)',
                    borderColor: 'var(--signal-buy-border)',
                  }}
                  title={`${breakCount} break${breakCount === 1 ? '' : 's'} logged in the last 7 days`}
                >
                  <Activity className="w-3 h-3" />
                  {breakCount} this week
                </span>
              )}
              {hype && (
                <span
                  className="t-card-sub inline-flex items-center gap-1 rounded border px-1.5 py-1 text-hold"
                  style={{
                    backgroundColor: 'var(--signal-watch-bg)',
                    borderColor: 'var(--signal-watch-border)',
                  }}
                  title={`Community signal: ${HYPE_LABELS[hype.tag] ?? hype.tag}`}
                >
                  <Flame className="w-3 h-3" />
                  {HYPE_LABELS[hype.tag] ?? hype.tag}
                </span>
              )}
            </div>
          )}

          {/* Footer line: case costs + chevron */}
          <div className="flex items-center justify-between mt-1 pt-2.5 -mx-4 px-4 -mb-4 pb-3 border-t border-rule">
            <div className="t-meta truncate">
              {product.hobby_case_cost != null && (
                <span className="text-ink2">
                  Hobby ${product.hobby_case_cost.toLocaleString()}
                </span>
              )}
              {product.bd_case_cost != null && (
                <span> · BD ${product.bd_case_cost.toLocaleString()}</span>
              )}
              {product.jumbo_case_cost != null && (
                <span> · Jumbo ${product.jumbo_case_cost.toLocaleString()}</span>
              )}
            </div>
            <ChevronRight
              className="w-4 h-4 shrink-0 ml-2 transition-transform group-hover:translate-x-0.5"
              style={{ color: primary }}
            />
          </div>
        </div>
      </div>
    </Link>
  );
}
