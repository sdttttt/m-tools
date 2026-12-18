import type { InputHTMLAttributes, LabelHTMLAttributes, TextareaHTMLAttributes } from "react";

function suffix(className: string | undefined) {
  return className ? ` ${className}` : "";
}

/** Controlled text input on Bootstrap's form-control styling. Pages keep
 * the value in their own state and pass onChange directly. */
export function TextFieldInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`form-control${suffix(className)}`} {...rest} />;
}

/** Multiline counterpart; defaults to 4 rows. */
export function TextFieldTextArea({
  className,
  rows = 4,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`form-control${suffix(className)}`} rows={rows} {...rest} />;
}

export function TextFieldLabel({ className, ...rest }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={`form-label${suffix(className)}`} {...rest} />;
}
