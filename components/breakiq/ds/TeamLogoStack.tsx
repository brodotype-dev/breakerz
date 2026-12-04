'use client';

import { useState, type ReactNode } from 'react';

import { getTeamLogos } from '@/lib/team-logos';

interface Props {
  team: string;
  sport: string | undefined;
  /** Disc diameter in px. The logo is drawn at 80% of it. */
  size?: number;
  /**
   * Rendered instead when nothing resolves. The picker chip passes the text
   * label (it has nowhere else to show it); the team-slots table passes
   * nothing, because it renders the label next to the logo either way.
   */
  fallback?: ReactNode;
}

/**
 * The logo (or logos) for a team label, each on a white disc.
 *
 * The disc is not decoration: Pirates, Tigers, Reds, the White Sox script and
 * Padres are all dark-on-transparent and wash out against the dark theme
 * without it. It reads as a deliberate "chip within a chip" in both the
 * selected and unselected states.
 *
 * Owning the <img> error state here is the point of the component: a logo URL
 * that 404s has to fall back to text, and that can only be known after the
 * request fails, so the decision cannot live in the caller's render. Shared by
 * the picker chip and the team-slots row so the disc size, the 80% inset and
 * the degradation rule are stated once.
 */
export function TeamLogoStack({ team, sport, size = 20, fallback = null }: Props) {
  const logos = getTeamLogos(team, sport);
  const [failed, setFailed] = useState<Set<number>>(new Set());
  const visible = logos.filter((_, i) => !failed.has(i));
  if (visible.length === 0) return <>{fallback}</>;

  const inner = Math.round(size * 0.8);

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {visible.map((logo, i) => (
        <span
          key={`${logo.src}-${i}`}
          className="inline-flex items-center justify-center rounded-full"
          style={{
            width: size,
            height: size,
            backgroundColor: 'rgba(255, 255, 255, 0.95)',
          }}
        >
          <img
            src={logo.src}
            alt={logo.alt}
            width={inner}
            height={inner}
            className="inline-block"
            onError={() => setFailed(prev => new Set(prev).add(i))}
          />
        </span>
      ))}
    </span>
  );
}
