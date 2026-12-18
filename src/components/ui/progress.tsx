export interface ProgressProps {
  /** Current progress in the same unit as `max`. */
  value: number;
  max?: number;
  className?: string;
  ariaLabel?: string;
}

/** Bootstrap progress bar; the percentage is derived, no extra state. */
export function Progress({ value, max = 100, className, ariaLabel }: ProgressProps) {
  const ratio = max > 0 ? value / max : 0;
  const pct = Math.round(Math.min(100, Math.max(0, ratio)) * 1000) / 10;
  return (
    <div
      className={`progress${className ? ` ${className}` : ""}`}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-label={ariaLabel}
    >
      <div className="progress-bar" style={{ width: `${pct}%` }} />
    </div>
  );
}
