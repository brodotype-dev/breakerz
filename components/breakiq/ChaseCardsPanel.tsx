'use client';

import type { ChaseCard } from '@/lib/types';
import { Badge } from '@/components/ui/badge';

interface Props {
  chaseCards: ChaseCard[];
}

function ChaseCardTile({ card }: { card: ChaseCard }) {
  const playerName = card.player_product?.player?.name ?? '—';
  const team = card.player_product?.player?.team ?? '';
  const isRookie = card.player_product?.player?.is_rookie ?? false;
  const isChaseCard = card.type === 'chase_card';

  return (
    <div
      className={`relative flex flex-col gap-1.5 rounded-lg border bg-panel p-3 ${
        card.is_hit ? 'border-pass/50' : 'border-rule'
      }`}
    >
      {/* Was a solid 85%-alpha red bar across the top of the card with white
          text. The hit is one fact about one card, not the loudest thing on
          the board. */}
      {card.is_hit && (
        <div className="flex items-center justify-center border-b border-rule pb-1.5">
          <Badge variant="mark" tone="pass" size="xs">hit — self-reported</Badge>
        </div>
      )}

      <div>
        {/* Type badge */}
        <div className="flex items-center justify-between gap-1 mb-1">
          <Badge tone={isChaseCard ? 'purple' : 'key'} size="xs">
            {isChaseCard ? 'Chase Card' : 'Chase Player'}
          </Badge>
          {isRookie && (
            <Badge tone="key" size="xs">RC</Badge>
          )}
        </div>

        {/* Player name */}
        <p
          className="text-sm font-bold leading-tight"
          style={{ color: card.is_hit ? 'var(--pass)' : 'var(--text-primary)' }}
        >
          {playerName}
        </p>

        {/* Team */}
        {team && (
          <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {team}
          </p>
        )}

        {/* Variant / odds */}
        {(card.display_name || card.odds_display) && (
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            {card.display_name && (
              <span className="text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                {card.display_name}
              </span>
            )}
            {card.odds_display && (
              <Badge size="xs" className="font-mono normal-case">{card.odds_display}</Badge>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ChaseCardsPanel({ chaseCards }: Props) {
  if (chaseCards.length === 0) {
    return (
      <div
        className="rounded-xl px-4 py-3 flex items-center gap-3"
        style={{
          border: '1px solid var(--terminal-border)',
          backgroundColor: 'var(--terminal-surface)',
          borderLeft: '3px solid rgba(141,134,184,0.5)',
        }}
      >
        <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--purple)' }}>
          Chase Board
        </span>
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          No chase cards set for this product yet. Admins can add them from the product dashboard.
        </span>
      </div>
    );
  }

  const hitCount = chaseCards.filter(c => c.is_hit).length;

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}
    >
      {/* Header */}
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <span
              className="text-xs font-bold uppercase tracking-widest"
              style={{ color: 'var(--text-tertiary)' }}
            >
              Chase Board
            </span>
            <Badge size="xs" className="font-mono">{chaseCards.length}</Badge>
          </div>
          {hitCount > 0 && (
            <Badge tone="pass" size="xs">{hitCount} HIT</Badge>
          )}
        </div>
        <p className="text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
          Rare cards &amp; hot players to watch in this product
        </p>
      </div>

      {/* Tile grid */}
      <div className="px-4 pb-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
        {chaseCards.map(card => (
          <ChaseCardTile key={card.id} card={card} />
        ))}
      </div>
    </div>
  );
}
