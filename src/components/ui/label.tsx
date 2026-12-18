import type { LabelHTMLAttributes } from "react";

/** Form label on Bootstrap's form-label spacing. */
export function Label({ className, ...rest }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={`form-label${className ? ` ${className}` : ""}`} {...rest} />;
}
