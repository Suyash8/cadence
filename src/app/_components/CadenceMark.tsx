/**
 * Rounded green C emblem for Cadence. The stroke is the on-action colour, so
 * the mark reads the same way the primary button label does in either theme.
 */
export function CadenceMark({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="6" fill="var(--brand-fill)" />
      <path
        d="M21.5 11.2a7 7 0 1 0 0 9.6"
        fill="none"
        stroke="var(--on-action)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
