'use client';

import { ReactNode } from 'react';

interface LargeCTAButtonProps {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'secondary' | 'success' | 'danger';
  type?: 'button' | 'submit';
  className?: string;
}

/**
 * Prominent CTA button for primary page actions: Analyze, Submit, Continue.
 *
 * De-boxing pass removed three things the handoff rejects outright:
 *   - the 20px coloured glows ("glow shadows: remove entirely"). The
 *     --glow-* tokens were already neutralised to `none`; `danger` still
 *     carried a hardcoded rgba literal that bypassed them.
 *   - hover:scale-[1.02] / active:scale-[0.98]. Growing on hover is not an
 *     affordance, it is motion standing in for one. A background shift and
 *     a focus ring say the same thing without moving the layout.
 *   - the 2px secondary border ("borders are always 1px").
 *
 * The fill colours are deliberately untouched here — recolouring primary to
 * the handoff's high-contrast neutral belongs with the button consolidation
 * pass, not with de-boxing, or the two changes become unreviewable together.
 */
export function LargeCTAButton({
  children,
  onClick,
  disabled = false,
  loading = false,
  variant = 'primary',
  type = 'button',
  className = '',
}: LargeCTAButtonProps) {
  const isDisabled = disabled || loading;

  const variantStyles = (): React.CSSProperties => {
    if (isDisabled) return { backgroundColor: 'var(--terminal-border)', color: 'var(--text-tertiary)' };
    switch (variant) {
      case 'primary':   return { backgroundColor: 'var(--accent-blue)', color: 'white' };
      case 'success':   return { backgroundColor: 'var(--signal-buy)',  color: 'white' };
      case 'danger':    return { backgroundColor: 'var(--signal-pass)', color: 'white' };
      case 'secondary': return { backgroundColor: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--rule-strong)' };
    }
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={isDisabled}
      className={`t-button-lg w-full h-12 rounded-md flex items-center justify-center gap-2.5 outline-none transition-[filter,background-color] hover:brightness-[1.06] active:brightness-[0.96] focus-visible:ring-3 focus-visible:ring-accent-key/40 disabled:brightness-100 disabled:cursor-not-allowed ${className}`}
      style={variantStyles()}
    >
      {loading ? (
        <>
          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          <span>Loading...</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
