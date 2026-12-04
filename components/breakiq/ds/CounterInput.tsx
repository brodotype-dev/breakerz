'use client';

import { Minus, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';

interface CounterInputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  className?: string;
  /** Accessible name for the stepper, e.g. "Hobby cases". */
  label?: string;
}

/**
 * Numeric stepper for bounded counts (cases, quantities).
 *
 * The two steppers used to be bare glyphs — a literal `−` and `+` in accent
 * blue with `hover:scale-125`, the last `hover:scale` in the tree. Scaling text
 * on hover was standing in for an affordance the controls didn't otherwise
 * have: no border, no hit area beyond the glyph, no focus ring, and no
 * accessible name. They are now real icon buttons with a 28px target.
 */
export function CounterInput({
  value,
  onChange,
  min = 1,
  max,
  className = '',
  label,
}: CounterInputProps) {
  const atMin = min !== undefined && value <= min;
  const atMax = max !== undefined && value >= max;

  return (
    <div
      className={`flex items-center justify-center gap-3 rounded-lg border border-rule bg-subtle px-3 py-2 ${className}`}
    >
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={label ? `Decrease ${label}` : 'Decrease'}
        disabled={atMin}
        onClick={() => { if (!atMin) onChange(value - 1); }}
      >
        <Minus />
      </Button>
      <output
        aria-label={label}
        className="t-figure min-w-[3ch] text-center text-ink"
      >
        {value}
      </output>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={label ? `Increase ${label}` : 'Increase'}
        disabled={atMax}
        onClick={() => { if (!atMax) onChange(value + 1); }}
      >
        <Plus />
      </Button>
    </div>
  );
}
