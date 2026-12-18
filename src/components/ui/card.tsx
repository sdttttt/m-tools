import type { HTMLAttributes, ReactNode } from "react";

interface DivProps extends HTMLAttributes<HTMLDivElement> {}

/** Thin wrappers around Bootstrap's card classes, keeping the old
 * Card/CardHeader/... API so page layouts port mechanically. */
export function Card({ className, ...rest }: DivProps) {
  return <div className={`card${className ? ` ${className}` : ""}`} {...rest} />;
}

export function CardHeader({ className, ...rest }: DivProps) {
  return <div className={`card-header${className ? ` ${className}` : ""}`} {...rest} />;
}

export function CardTitle({ className, children }: { className?: string; children: ReactNode }) {
  return <h6 className={`card-title mb-0${className ? ` ${className}` : ""}`}>{children}</h6>;
}

export function CardDescription({ className, ...rest }: DivProps) {
  return (
    <div
      className={`card-text text-body-secondary small${className ? ` ${className}` : ""}`}
      {...rest}
    />
  );
}

export function CardContent({ className, ...rest }: DivProps) {
  return <div className={`card-body${className ? ` ${className}` : ""}`} {...rest} />;
}

export function CardFooter({ className, ...rest }: DivProps) {
  return <div className={`card-footer${className ? ` ${className}` : ""}`} {...rest} />;
}
