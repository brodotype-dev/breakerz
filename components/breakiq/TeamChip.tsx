'use client';

import { useState } from 'react';

import { ToggleChip } from '@/components/ui/toggle';
import { getTeamLogos } from '@/lib/team-logos';

interface Props {
  team: string;
  sport: string | undefined;
  selected: boolean;
  onClick: () => void;
}

/**
 * Team picker chip. Shows team logo(s) when we can resolve them; falls back
 * to the raw text label otherwise. Combined slots ("Pirates/White Sox") render
 * both logos side-by-side. The full label is always available via the title
 * attribute for hover/screen-reader access.
 *
 * Logos load via plain <img> from ESPN's CDN. We hide the <img> on error so
 * a missing logo silently falls back to text mode without leaving a broken
 * icon in the chip.
 *
 * Selection runs through ToggleChip, so `aria-pressed` both announces the state
 * and draws it. It used to be an inline `backgroundColor: 'var(--accent-blue)'`
 * with white text, which said nothing to a screen reader and left the chip with
 * no focus ring. The shape moved from a pill to the 6px radius every other
 * control uses.
 */
export default function TeamChip({ team, sport, selected, onClick }: Props) {
  const logos = getTeamLogos(team, sport);
  const [failed, setFailed] = useState<Set<number>>(new Set());
  const visibleLogos = logos.filter((_, i) => !failed.has(i));
  const showLogos = visibleLogos.length > 0;

  return (
    <ToggleChip
      selected={selected}
      onClick={onClick}
      title={team}
      aria-label={team}
      className="px-2.5"
    >
      {showLogos ? (
        <span className="inline-flex items-center gap-1">
          {visibleLogos.map((logo, i) => (
            // White disc behind each logo so dark-on-dark logos pop on dark theme.
            // Without it, Pirates, Tigers, Reds, White Sox script, Padres all wash out.
            // The disc looks intentional (a "chip within a chip") and works in
            // both the selected and unselected states.
            <span
              key={`${logo.src}-${i}`}
              className="inline-flex items-center justify-center rounded-full"
              style={{
                width: 20,
                height: 20,
                backgroundColor: 'rgba(255, 255, 255, 0.95)',
              }}
            >
              <img
                src={logo.src}
                alt={logo.alt}
                width={16}
                height={16}
                className="inline-block"
                onError={() => setFailed(prev => new Set(prev).add(i))}
              />
            </span>
          ))}
        </span>
      ) : (
        <span className="px-0.5">{team}</span>
      )}
    </ToggleChip>
  );
}
