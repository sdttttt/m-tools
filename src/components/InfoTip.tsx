import type { ReactNode } from "react";

import { Tooltip } from "~/components/ui/tooltip";

interface InfoTipProps {
  className?: string;
  label: string;
  children: ReactNode;
}

/** Circle-help icon that reveals `children` in a tooltip on hover/focus. */
export function InfoTip({ className, label, children }: InfoTipProps) {
  return (
    <Tooltip
      className={className ?? "cursor-help select-none text-body-secondary"}
      content={
        <span className="d-block" style={{ maxWidth: "14rem" }}>
          {children}
        </span>
      }
    >
      <span tabIndex={0} aria-label={label} role="button">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          width="14"
          height="14"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <path d="M12 17h.01" />
        </svg>
      </span>
    </Tooltip>
  );
}
