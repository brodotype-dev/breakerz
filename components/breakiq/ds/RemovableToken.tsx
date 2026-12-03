'use client';

import { X } from 'lucide-react';
import { ReactNode } from 'react';

/**
 * A chosen thing with a way to un-choose it. Used for the selected player
 * slots on /analysis, /break/[slug] and /my-breaks, which each had their own
 * copy of this markup.
 *
 * Two fixes came out of sharing it. The remove button's fill was
 * `rgba(255,255,255,0.08)` — a dark-theme assumption that rendered as nothing
 * at all on the light theme, so the × sat on bare chip background with no hit
 * area; it is now a token-backed disc. And one of the three copies had no
 * `aria-label`, so that one announced only "button".
 */
export function RemovableToken({
  label,
  meta,
  onRemove,
  removeLabel,
}: {
  label: ReactNode;
  meta?: ReactNode;
  onRemove: () => void;
  /** Spoken name for the remove control, e.g. "Remove Bobby Witt Jr.". */
  removeLabel: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-rule-strong bg-sel py-1 pr-1 pl-2.5 text-xs font-semibold text-ink">
      {label}
      {meta != null && <span className="t-meta text-ink3">{meta}</span>}
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm bg-rule text-ink2 transition-colors outline-none hover:bg-rule-strong hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
