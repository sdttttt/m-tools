import { createContext, useContext, type ReactNode } from "react";

interface GroupContext {
  value: string;
  onValueChange: (v: string) => void;
}

const GroupContext = createContext<GroupContext | null>(null);

export interface ToggleGroupProps {
  /** The selected item's value (single selection). */
  value: string;
  onValueChange: (v: string) => void;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}

/** Single-select segmented control on Bootstrap's btn-group: the selected
 * item gets .active (filled) while the rest stay outline buttons. */
export function ToggleGroup({
  value,
  onValueChange,
  className,
  ariaLabel,
  children,
}: ToggleGroupProps) {
  return (
    <div
      className={`btn-group${className ? ` ${className}` : ""}`}
      role="group"
      aria-label={ariaLabel}
    >
      <GroupContext.Provider value={{ value, onValueChange }}>{children}</GroupContext.Provider>
    </div>
  );
}

export interface ToggleGroupItemProps {
  value: string;
  className?: string;
  children: ReactNode;
}

export function ToggleGroupItem({ value, className, children }: ToggleGroupItemProps) {
  const ctx = useContext(GroupContext);
  if (!ctx) throw new Error("ToggleGroupItem must be rendered inside ToggleGroup");
  const active = ctx.value === value;
  return (
    <button
      type="button"
      className={`btn btn-outline-secondary${active ? " active" : ""}${
        className ? ` ${className}` : ""
      }`}
      aria-pressed={active}
      onClick={() => ctx.onValueChange(value)}
    >
      {children}
    </button>
  );
}
