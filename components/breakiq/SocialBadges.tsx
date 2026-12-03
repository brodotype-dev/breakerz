import { Star, TrendingUp, TrendingDown, Zap, Flag } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * The social-currency marks: icon player, bullish, bearish, high volatility,
 * risk flag.
 *
 * The four icon marks are the handoff working as intended already — colour
 * identifying a thing, at icon scale, with no box around it. They moved from
 * inline `style={{ color: 'var(--badge-x)' }}` to token classes so they can
 * take variants, and the `--badge-*` indirection is gone: it pointed one-to-one
 * at the palette and only made the real colour harder to find.
 *
 * RiskFlagBadge was the odd one out — a filled 15%-alpha wash of its own hue
 * behind text of that hue, at 10px. It is a Badge now: hairline and text in the
 * tone, no fill.
 */

interface IconBadgeProps {
  className?: string;
}

export function IconPlayerBadge({ className }: IconBadgeProps) {
  return <Star className={cn("size-3.5 fill-current text-crown", className)} />;
}

export function BullishBadge({ className }: IconBadgeProps) {
  return <TrendingUp className={cn("size-3.5 text-buy", className)} />;
}

export function BearishBadge({ className }: IconBadgeProps) {
  return <TrendingDown className={cn("size-3.5 text-pass", className)} />;
}

export function HighVolatilityBadge({ className }: IconBadgeProps) {
  return <Zap className={cn("size-3.5 fill-current text-hold", className)} />;
}

type RiskFlagType = "injury" | "trade" | "legal" | "suspension" | string;

/** Which palette tone each flag reads in. Retirement is a fact, not a warning. */
const FLAG_TONE: Record<string, "hold" | "pass" | "key" | "neutral"> = {
  injury: "hold",
  trade: "key",
  legal: "pass",
  suspension: "pass",
  off_field: "pass",
  retirement: "neutral",
};

interface RiskFlagBadgeProps {
  type: RiskFlagType;
  note?: string;
  label?: string;
  className?: string;
}

export function RiskFlagBadge({ type, note, label, className }: RiskFlagBadgeProps) {
  return (
    <Badge tone={FLAG_TONE[type] ?? "neutral"} size="sm" title={note} className={className}>
      <Flag />
      {label ?? type.toUpperCase()}
    </Badge>
  );
}
