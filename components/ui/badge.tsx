import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * The one badge.
 *
 * Third of the three primitives: `button.tsx` is what you press, `toggle.tsx`
 * is what you choose, this is what the page tells you. Before it there were 42
 * hand-rolled filled badges across the consumer tree and this file was the
 * stock shadcn one, imported exactly once (by an admin table).
 *
 * **Tone colours the text and the hairline, never a fill.** The handoff is
 * explicit — "signal color is *desaturated* and used as small text marks —
 * never as filled chips or badges", and it puts saturated verdict colour and
 * rounded status pills on its Avoid list. The old badges did the opposite: a
 * 12–20%-alpha wash of the signal hue behind text of the same hue, which at
 * 9–10px is a smear of colour you read as decoration rather than as a fact.
 *
 * The two shapes that survive:
 *
 * - `variant="outline"` (default) — a labelled fact with a hairline box: `RC`,
 *   `★ Icon`, `P-7`, a risk flag, a hype tag. Neutral unless the thing it
 *   labels genuinely has an identity colour.
 * - `variant="mark"` — no box at all, just the tinted mono text. This is the
 *   handoff's "verdict inline mark" (`buy` / `hold` / `pass` / `est`), and it
 *   is the right shape for anything reporting a signal rather than naming a
 *   category.
 *
 * `variant="solid"` exists for the one case a fill is correct: a label sitting
 * on a photo or a coloured hero, where a hairline would disappear.
 *
 * The alpha washes also had a bug worth recording. `--signal-buy-bg` and
 * friends were single rgba literals that never switched per theme — and they
 * disagreed about which theme they came from, `buy` holding the light-mode
 * green and `pass` the dark-mode red. Tone classes use `color-mix` off the
 * live token, so both themes stay correct by construction.
 */
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-2.5",
  {
    variants: {
      tone: {
        neutral: "",
        buy: "",
        hold: "",
        pass: "",
        key: "",
        crown: "",
        purple: "",
      },
      variant: {
        outline: "rounded-md border px-1.5 py-0.5 font-semibold uppercase tracking-wide",
        mark: "font-mono lowercase",
        solid: "rounded-md border border-transparent px-1.5 py-0.5 font-semibold uppercase tracking-wide",
      },
      size: {
        xs: "text-[9px]",
        sm: "text-[10px]",
        default: "text-[11px]",
      },
    },
    compoundVariants: [
      // outline — hairline in the tone, text in the tone, no fill
      { variant: "outline", tone: "neutral", className: "border-rule bg-subtle text-ink2" },
      { variant: "outline", tone: "buy", className: "border-buy/35 text-buy" },
      { variant: "outline", tone: "hold", className: "border-hold/35 text-hold" },
      { variant: "outline", tone: "pass", className: "border-pass/35 text-pass" },
      { variant: "outline", tone: "key", className: "border-accent-key/35 text-accent-key" },
      { variant: "outline", tone: "crown", className: "border-crown/35 text-crown" },
      { variant: "outline", tone: "purple", className: "border-purple/35 text-purple" },
      // mark — text only
      { variant: "mark", tone: "neutral", className: "text-ink3" },
      { variant: "mark", tone: "buy", className: "text-buy" },
      { variant: "mark", tone: "hold", className: "text-hold" },
      { variant: "mark", tone: "pass", className: "text-pass" },
      { variant: "mark", tone: "key", className: "text-accent-key" },
      { variant: "mark", tone: "crown", className: "text-crown" },
      { variant: "mark", tone: "purple", className: "text-purple" },
      // solid — only for a label on a photo or coloured hero
      { variant: "solid", tone: "neutral", className: "bg-ink text-canvas" },
      { variant: "solid", tone: "buy", className: "bg-buy text-canvas" },
      { variant: "solid", tone: "hold", className: "bg-hold text-canvas" },
      { variant: "solid", tone: "pass", className: "bg-pass text-canvas" },
      { variant: "solid", tone: "key", className: "bg-accent-key text-canvas" },
      { variant: "solid", tone: "crown", className: "bg-crown text-canvas" },
      { variant: "solid", tone: "purple", className: "bg-purple text-canvas" },
    ],
    defaultVariants: { tone: "neutral", variant: "outline", size: "sm" },
  }
)

function Badge({
  className,
  tone,
  variant,
  size,
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      { className: cn(badgeVariants({ tone, variant, size }), className) },
      props
    ),
    render,
    state: { slot: "badge", tone, variant },
  })
}

export { Badge, badgeVariants }
