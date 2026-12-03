'use client';

import { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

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
 * Full-width CTA for primary page actions: Analyze, Submit, Continue.
 *
 * This is now a thin shim over `components/ui/button.tsx` rather than a
 * second button implementation. It kept its own fills, sizes, focus
 * behaviour and press animation, which is how the app ended up with two
 * answers to "what does a button look like" and neither of them the
 * handoff's. The props stay as they were so the two call sites
 * (/analysis and /break/[slug]) do not change.
 *
 * `primary` maps to the default variant, which is the high-contrast
 * neutral — not the blue this used to paint. `success` maps there too:
 * a filled green CTA was signal colour used as decoration, and the
 * handoff reserves buy/hold/pass for verdicts.
 */
const VARIANT_MAP = {
  primary: 'default',
  secondary: 'outline',
  success: 'default',
  danger: 'destructive',
} as const;

export function LargeCTAButton({
  children,
  onClick,
  disabled = false,
  loading = false,
  variant = 'primary',
  type = 'button',
  className = '',
}: LargeCTAButtonProps) {
  return (
    <Button
      type={type}
      size="cta"
      variant={VARIANT_MAP[variant]}
      onClick={onClick}
      disabled={disabled || loading}
      className={className}
    >
      {loading ? (
        <>
          <div className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          <span>Loading…</span>
        </>
      ) : (
        children
      )}
    </Button>
  );
}
