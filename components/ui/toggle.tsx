'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/**
 * The selectable controls: chips, option cards and segmented groups.
 *
 * Companion to `components/ui/button.tsx`, which covers the things you *press*.
 * This file covers the things you *choose* — filter chips, sort toggles, team
 * pickers, tab strips, onboarding radio cards. Before this existed there were
 * 56 hand-rolled ones across the consumer tree, and the inventory read:
 *
 *   - 0 with a `focus-visible` ring (so none was reachable by keyboard in any
 *     visible sense — `focus:` on the inputs nearby fires on mouse click too,
 *     which is why this went unnoticed)
 *   - 1 with `aria-pressed` (ChaseHeartButton); no tab group had `role="tab"`
 *     or `aria-selected`, so a screen reader heard a row of unrelated buttons
 *   - selection expressed as `backgroundColor: 'var(--accent-key)'` with
 *     `color: 'white'`, or `'rgba(127,168,201,0.15)'` — the same blue the CTA
 *     pass took off the buttons, hard-coded inline where no `:hover` or
 *     `:focus-visible` can reach it
 *   - 3 distinct selection borders: 1px, 1.5px and 2px
 *
 * Two deliberate choices here:
 *
 * 1. **Selection is styled off the ARIA attribute, not a prop.** `aria-pressed:`
 *    and `aria-selected:` drive every selected style. There is no `selected`
 *    class to set on its own, so a control cannot look chosen without saying so
 *    — the attribute is load-bearing rather than decorative.
 *
 * 2. **Selection is `--sel`, not an accent.** The palette already had a token
 *    for exactly this (`--sel: #f0eeea`) and nothing was using it. Selection is
 *    not signal: the handoff reserves colour for identity (sport keys, plan
 *    tiers) and desaturated signal marks, and puts "rounded pill chips for
 *    status" and filled accent chips on its Avoid list. A chosen filter is a
 *    state of the control, so it reads as a quiet fill plus a stronger hairline.
 *
 * One radius for all of them (6px, `rounded-md`), which retires the last
 * `rounded-full` chips. One border width (1px), which retires the 1.5px and 2px
 * selection borders.
 */

const FOCUS_RING =
  'outline-none focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:z-10';

const toggleVariants = cva(
  cn(
    'relative shrink-0 cursor-pointer border font-semibold transition-colors select-none',
    'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-40',
    FOCUS_RING,
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  ),
  {
    variants: {
      variant: {
        /** Inline chip: filters, sorts, team pickers, outcome pickers. */
        chip: cn(
          'inline-flex items-center justify-center gap-1.5 rounded-md whitespace-nowrap',
          'border-rule bg-transparent text-ink2',
          'hover:bg-subtle hover:text-ink',
          'aria-pressed:border-rule-strong aria-pressed:bg-sel aria-pressed:text-ink',
          'aria-checked:border-rule-strong aria-checked:bg-sel aria-checked:text-ink',
        ),
        /**
         * Full-width stacked option card: onboarding questions, long choices.
         * Height and padding come from the compound variant below, not from
         * here — see the note there.
         */
        card: cn(
          'flex w-full flex-col items-start gap-1 rounded-lg text-left',
          'border-rule bg-transparent text-ink2',
          'hover:bg-subtle hover:text-ink',
          'aria-pressed:border-rule-strong aria-pressed:bg-sel aria-pressed:text-ink',
          'aria-checked:border-rule-strong aria-checked:bg-sel aria-checked:text-ink',
        ),
        /**
         * One cell of a segmented group. Lives inside `segmentedTrack`, so its
         * resting border is transparent and the selected cell lifts out of the
         * recessed track by picking up the panel background and a hairline.
         */
        segment: cn(
          'inline-flex flex-1 items-center justify-center gap-1.5 rounded-md whitespace-nowrap',
          'border-transparent bg-transparent text-ink2',
          'hover:text-ink',
          'aria-selected:border-rule aria-selected:bg-panel aria-selected:text-ink',
          'aria-pressed:border-rule aria-pressed:bg-panel aria-pressed:text-ink',
        ),
      },
      size: {
        xs: 'h-6 px-2 text-[11px]',
        sm: 'h-7 px-2.5 text-xs',
        default: 'h-8 px-3 text-[13px]',
        lg: 'h-9 px-3.5 text-[13px]',
      },
    },
    /**
     * `size` encodes pill geometry — a fixed `h-*` and a horizontal `px-*` — on
     * the assumption that a toggle is one line of text. A `card` is neither:
     * it stacks a title over a description and has to grow to fit them.
     *
     * Without this, `size` (which cva emits after `variant`, so it wins under
     * tailwind-merge) pinned every option card to `h-8` / 32px. Onboarding's
     * cards need 54-73px, so 23-42px of description overflowed the button and
     * landed on top of the card below it. Measured on /onboarding step 2 at
     * 375px: all six cards `clientHeight: 30` against `scrollHeight: 54-73`.
     *
     * A compound variant is the fix rather than a class on `card` itself,
     * because only a compound is emitted late enough to beat `size`.
     */
    compoundVariants: [
      { variant: 'card', class: 'h-auto px-4 py-3' },
    ],
    defaultVariants: { variant: 'chip', size: 'default' },
  },
);

/** The recessed rail a `variant="segment"` group sits in. */
export const segmentedTrack =
  'inline-flex items-center gap-0.5 rounded-lg border border-rule bg-subtle p-0.5';

export interface ToggleChipProps
  extends Omit<React.ComponentProps<'button'>, 'aria-pressed'>,
    VariantProps<typeof toggleVariants> {
  /** Drives both the announced state and every selected style. */
  selected: boolean;
  /**
   * Which attribute carries the state. `pressed` (default) for standalone and
   * multi-select chips; `selected` for a cell inside a `role="tablist"`;
   * `checked` for one option of a single-choice set (give the group a
   * `role="radiogroup"`).
   */
  state?: 'pressed' | 'selected' | 'checked';
}

export function ToggleChip({
  className,
  variant,
  size,
  selected,
  state = 'pressed',
  type = 'button',
  ...props
}: ToggleChipProps) {
  const aria =
    state === 'selected'
      ? { 'aria-selected': selected, role: 'tab' as const }
      : state === 'checked'
        ? { 'aria-checked': selected, role: 'radio' as const }
        : { 'aria-pressed': selected };

  return (
    <button
      type={type}
      {...aria}
      className={cn(toggleVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { toggleVariants };
