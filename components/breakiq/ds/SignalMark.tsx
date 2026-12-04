import { Badge } from '@/components/ui/badge';
import { signalLabel } from '@/lib/engine';
import type { Signal } from '@/lib/types';

/** BUY → buy, WATCH → hold, PASS → pass. */
export const SIGNAL_TONE: Record<Signal, 'buy' | 'hold' | 'pass'> = {
  BUY: 'buy',
  WATCH: 'hold',
  PASS: 'pass',
};

/**
 * A verdict reported inline — in a row, beside a figure, on a logged break.
 *
 * The handoff gives this its own type role ("verdict inline mark · Roboto Mono
 * 500 12px, lowercase") precisely so it does not compete with the verdict
 * *word* on an analysis result, which stays 25px/700. Rendering it as a filled
 * green or red pill, as every call site did, gave a passing mention the weight
 * of the headline and spent the strongest colour in the palette on it.
 *
 * `signalLabel` keeps WATCH → "hold" display-only; the engine's enum is
 * untouched.
 */
export function SignalMark({ signal, className }: { signal: Signal; className?: string }) {
  return (
    <Badge variant="mark" tone={SIGNAL_TONE[signal]} size="default" className={className}>
      {signalLabel(signal).toLowerCase()}
    </Badge>
  );
}
