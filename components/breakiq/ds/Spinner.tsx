/**
 * The busy indicator. One ring, drawn in `currentColor`, so it inherits
 * whatever it sits inside — a dark primary button, a ghost button, a page.
 *
 * It replaces five hand-rolled copies, three of which hard-coded
 * `border-white` and so turned invisible the moment a button was not blue.
 */
export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={`inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}
