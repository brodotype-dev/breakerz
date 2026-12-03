interface StepHeaderProps {
  stepNumber: number;
  title: string;
  subtitle?: string;
  className?: string;
}

/**
 * Numbered step indicator. The gradient fill and 20px glow were removed in
 * the de-boxing pass — "glow shadows: remove entirely", "gradient fills on
 * thumbnails, logos, or cards". Now the inset-tile pattern Home already uses.
 */
export function StepHeader({ stepNumber, title, subtitle, className = '' }: StepHeaderProps) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div
        className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
        style={{ backgroundColor: 'var(--sel)', border: '1px solid var(--rule-strong)' }}
      >
        <span className="t-figure-row" style={{ color: 'var(--ink)' }}>{stepNumber}</span>
      </div>
      <div>
        <h2 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
