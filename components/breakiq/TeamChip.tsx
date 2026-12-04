'use client';

import { ToggleChip } from '@/components/ui/toggle';
import { TeamLogoStack } from '@/components/breakiq/ds';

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
 * Logos, their white discs and the hide-on-error fallback all live in
 * TeamLogoStack, shared with the team-slots row.
 *
 * Selection runs through ToggleChip, so `aria-pressed` both announces the state
 * and draws it. It used to be an inline `backgroundColor: 'var(--accent-key)'`
 * with white text, which said nothing to a screen reader and left the chip with
 * no focus ring. The shape moved from a pill to the 6px radius every other
 * control uses.
 */
export default function TeamChip({ team, sport, selected, onClick }: Props) {
  return (
    <ToggleChip
      selected={selected}
      onClick={onClick}
      title={team}
      aria-label={team}
      className="px-2.5"
    >
      <TeamLogoStack
        team={team}
        sport={sport}
        fallback={<span className="px-0.5">{team}</span>}
      />
    </ToggleChip>
  );
}
