import type { ReactNode } from "react";

import { Button, type ButtonProps } from "~/components/ui/button";

/** Shared enter-animation class strings; the keyframes live in index.css
 * and the global prefers-reduced-motion override neutralizes them. */
/** Enter animation for grid cards (stagger delay via --stagger-index). */
export const ENTER = "card-enter";

/** Enter animation for full view swaps: fade plus a slight upward rise. */
export const ENTER_VIEW = "view-enter";

/**
 * MotionButton is Button with press feedback: it scales down slightly
 * while pressed and eases back on release (see .btn-press in index.css).
 */
export function MotionButton({ className, ...rest }: ButtonProps) {
  return <Button className={`btn-press${className ? ` ${className}` : ""}`} {...rest} />;
}

/**
 * FadeSwap replays an enter animation whenever `when` flips: the keyed
 * div remounts, so the CSS keyframe starts on insertion. Use for one-shot
 * view replacements (tool grid vs an open tool page).
 */
export function FadeSwap(props: { when: unknown; className?: string; children: ReactNode }) {
  if (!props.when) return null;
  return (
    <div
      key={String(props.when)}
      className={`view-enter${props.className ? ` ${props.className}` : ""}`}
    >
      {props.children}
    </div>
  );
}
