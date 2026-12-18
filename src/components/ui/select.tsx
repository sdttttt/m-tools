import type { ChangeEvent } from "react";

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly string[];
  className?: string;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

/** Native select styled by Bootstrap's form-select; keyboard navigation,
 * focus and screen-reader behavior come for free from the platform. */
export function Select({
  value,
  onValueChange,
  options,
  className,
  disabled,
  id,
  ariaLabel,
}: SelectProps) {
  return (
    <select
      id={id}
      className={`form-select${className ? ` ${className}` : ""}`}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e: ChangeEvent<HTMLSelectElement>) => onValueChange(e.currentTarget.value)}
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}
