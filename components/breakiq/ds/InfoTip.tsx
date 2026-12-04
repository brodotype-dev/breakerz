'use client';

// Small inline "?" icon with a hover/focus tooltip. Designed for first-mention
// glossing of trader vocabulary ("Format mix", "EV Mid", etc.) on consumer
// surfaces. CSS-only hover via `group` — no JS state needed.
//
// Usage:
//   <FormLabel>Format mix <InfoTip text="How many cases of each break type." /></FormLabel>

export interface InfoTipProps {
  text: string;
  /** Optional position override. Default 'bottom'. */
  placement?: 'top' | 'bottom';
  /**
   * Which edge the bubble hangs from. Default 'left' (bubble runs rightward).
   * Use 'right' on the last column of a table: the bubble is a fixed 14rem
   * wide, so a left-anchored tip on a right-hand column runs off the viewport
   * and silently clips. Measured on the team slots table at 1440px, where the
   * Max Pay tip ended 75px past the right edge.
   */
  align?: 'left' | 'right';
}

export function InfoTip({ text, placement = 'bottom', align = 'left' }: InfoTipProps) {
  const edgeClass = align === 'right' ? 'right-0' : 'left-0';
  const positionClass =
    placement === 'top'
      ? `bottom-full ${edgeClass} mb-1`
      : `top-full ${edgeClass} mt-1`;

  return (
    <span className="relative group inline-flex items-center align-middle ml-1">
      <button
        type="button"
        aria-label={text}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-rule bg-transparent text-[9px] leading-none font-bold text-ink3 transition-colors outline-none hover:border-rule-strong hover:text-ink2 focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        ?
      </button>
      <span
        role="tooltip"
        className={`absolute ${positionClass} z-30 w-56 rounded-md px-2.5 py-1.5 text-[11px] leading-snug font-normal normal-case tracking-normal shadow-lg pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity`}
        style={{
          backgroundColor: 'var(--bg)',
          color: 'var(--text-secondary)',
          border: '1px solid var(--rule-strong)',
          boxShadow: 'var(--shadow-pop)',
        }}
      >
        {text}
      </span>
    </span>
  );
}
