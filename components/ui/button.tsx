"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * The one button.
 *
 * This file existed before the UI remediation and was imported ZERO times —
 * all 81 consumer buttons were hand-rolled, and a count of the tree found
 * `focus-visible:` on none of them. 44 carried `transition-all`, 37
 * `hover:opacity-*` and 6 `hover:scale-*`: a fade or a grow standing in for
 * a state the markup could not express. Keyboard users got nothing at all.
 *
 * Changes from the stock shadcn version it shipped as:
 *   - rounded-lg -> rounded-md. --radius is 0.5rem since the de-boxing pass,
 *     so `md` is the handoff's "6px buttons and nav items"; `lg` is now the
 *     8px callout step.
 *   - text-sm font-medium -> 13px/600, the spec's "Primary button 600 13px".
 *     13px is deliberate, not a one-off: it is the `.t-button` role in
 *     globals.css, written out here so cva's size variants can override it
 *     without a specificity fight against a global class.
 *   - `default` picks up the neutral primary for free: --primary now points
 *     at --btn-bg rather than #3b82f6.
 *   - `destructive` likewise resolves to the palette's --pass.
 *   - `[a]:hover:bg-primary/80` -> `hover:bg-primary/90`. The old selector
 *     only matched anchors, so an actual <button variant="default"> had no
 *     hover state whatsoever.
 *
 * active:translate-y-px stays. A 1px press is a press; hover:scale is not.
 */
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-[13px] font-semibold whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/40 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline:
          "border-rule-strong bg-panel text-ink hover:bg-subtle aria-expanded:bg-subtle",
        secondary:
          "bg-subtle text-ink hover:bg-sel aria-expanded:bg-sel",
        ghost:
          "text-ink2 hover:bg-subtle hover:text-ink aria-expanded:bg-subtle aria-expanded:text-ink",
        destructive:
          "bg-destructive text-[color:var(--btn-fg)] hover:bg-destructive/90 focus-visible:ring-destructive/30",
        /** Quiet destructive, for a delete that sits inside a row. */
        "destructive-ghost":
          "text-pass hover:bg-[color-mix(in_srgb,var(--pass)_10%,transparent)] focus-visible:ring-destructive/30",
        link: "text-accent-key underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 gap-1.5 px-3",
        xs: "h-6 gap-1 rounded-md px-2 text-[11px] [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-md px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4 text-sm",
        /** Full-width mobile CTA — the spec's "600 14-16px" tier. */
        cta: "h-12 w-full gap-2.5 px-4 text-[15px]",
        icon: "size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-md [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
