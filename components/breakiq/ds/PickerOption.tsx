'use client';

import { Plus } from 'lucide-react';
import { ReactNode } from 'react';

/**
 * One row of a search-result list you pick from. Same three surfaces as
 * RemovableToken, same three copies of the markup.
 *
 * The rows used to signal hover with `hover:opacity-80` — fading the whole row,
 * text included, which reads as the row going *away* rather than becoming
 * active. They now shade the background and keep the text at full contrast,
 * and they have a focus ring, so the list is navigable by keyboard.
 */
export function PickerOption({
  name,
  meta,
  badge,
  onSelect,
}: {
  name: ReactNode;
  meta?: ReactNode;
  badge?: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full cursor-pointer items-center justify-between border-b border-rule bg-panel px-3 py-2 text-sm text-ink transition-colors outline-none last:border-b-0 hover:bg-subtle focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:ring-inset"
    >
      <span className="flex items-center gap-2">
        <Plus className="size-3 text-ink3" />
        <span>{name}</span>
        {badge}
      </span>
      {meta != null && <span className="t-label-dim">{meta}</span>}
    </button>
  );
}
