/**
 * Ascending 3-bar rhythm mark representing Cadence mastery progression.
 */
export function CadenceMark({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="10" width="3.5" height="8" rx="1.5" />
      <rect x="8.25" y="6" width="3.5" height="12" rx="1.5" />
      <rect x="14.5" y="2" width="3.5" height="16" rx="1.5" />
    </svg>
  );
}
