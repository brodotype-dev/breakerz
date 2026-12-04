import { ReactNode } from 'react';

interface ElevatedCardProps {
  children: ReactNode;
  className?: string;
}

/**
 * Card for forms, configuration panels, and important content sections.
 * border-2 -> border and rounded-xl -> rounded-lg in the de-boxing pass:
 * "borders are always 1px, border: 2px appears nowhere", and the radius
 * scale tops out at 12px for stroked blocks. --shadow-elevated is now
 * `none`, so the style entry is kept only to document that.
 */
export function ElevatedCard({ children, className = '' }: ElevatedCardProps) {
  return (
    <div
      className={`rounded-lg border p-6 ${className}`}
      style={{
        backgroundColor: 'var(--panel)',
        borderColor: 'var(--rule)',
      }}
    >
      {children}
    </div>
  );
}
