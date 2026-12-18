import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline-secondary"
  | "outline-danger"
  | "danger"
  | "ghost"
  | "link";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
}

/** Bootstrap button: variant/size map onto btn-* classes (btn-ghost is a
 * project-defined class, see index.css). */
export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...rest
}: ButtonProps) {
  const sizeClass = size === "md" ? "" : ` btn-${size}`;
  return (
    <button
      type={type}
      className={`btn btn-${variant}${sizeClass}${className ? ` ${className}` : ""}`}
      {...rest}
    />
  );
}
