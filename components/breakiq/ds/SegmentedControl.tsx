'use client';

import { ReactNode } from 'react';

import { ToggleChip, segmentedTrack } from '@/components/ui/toggle';
import { cn } from '@/lib/utils';

interface SegmentOption {
  value: string;
  label: ReactNode;
}

interface SegmentedControlProps {
  options: SegmentOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  /** Accessible name for the group, e.g. "Break format". */
  label?: string;
}

/**
 * Mutually exclusive options, 2–5 of them. One cell is selected.
 *
 * The group is a real `role="tablist"` and each cell carries `aria-selected`,
 * which is also what drives the selected styling — see the note in
 * `components/ui/toggle.tsx`. Previously this was a div of plain buttons whose
 * active cell was an inline `backgroundColor: 'var(--accent-blue)'` with a glow
 * shadow, announced to a screen reader as four unrelated buttons and reachable
 * by keyboard with no visible focus at all.
 */
export function SegmentedControl({
  options,
  value,
  onChange,
  className = '',
  label,
}: SegmentedControlProps) {
  return (
    <div role="tablist" aria-label={label} className={cn(segmentedTrack, 'w-full', className)}>
      {options.map(option => (
        <ToggleChip
          key={option.value}
          variant="segment"
          size="lg"
          state="selected"
          selected={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </ToggleChip>
      ))}
    </div>
  );
}
