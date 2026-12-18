import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface TooltipProps {
  /** Tooltip body (text or small JSX). */
  content: ReactNode;
  placement?: "top" | "bottom";
  /** Extra class for the inline wrapper around the trigger. */
  className?: string;
  children: ReactNode;
}

interface Anchor {
  /** Trigger rect center X in viewport coords. */
  centerX: number;
  /** Y to place the tip against: rect top for "top", rect bottom for "bottom". */
  edgeY: number;
}

// The tip is centered on the trigger; corner-anchored controls (the theme
// toggle) would push half of it past the viewport edge, so clamp the
// center to keep the whole box (max-width 14rem) visible.
const TIP_HALF_WIDTH = 112;
const VIEWPORT_MARGIN = 8;

function clampCenterX(x: number): number {
  const lo = VIEWPORT_MARGIN + TIP_HALF_WIDTH;
  const hi = window.innerWidth - VIEWPORT_MARGIN - TIP_HALF_WIDTH;
  return Math.min(Math.max(x, lo), Math.max(lo, hi));
}

/** Minimal hover/focus tooltip. Bootstrap's tooltip styling hooks are CSS-
 * only (its JS is imperative and conflicts with React), so this renders a
 * fixed-position `.tip` box through a portal and closes on scroll/resize/
 * Escape. Tools only annotate stationary controls, so tracking is not
 * needed. */
export function Tooltip({ content, placement = "top", className, children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const triggerRef = useRef<HTMLSpanElement | null>(null);

  const show = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setAnchor({
      centerX: clampCenterX(rect.left + rect.width / 2),
      edgeY: placement === "top" ? rect.top : rect.bottom,
    });
    setOpen(true);
  };
  const hide = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    // capture: scrolled ancestors count too
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <span
        ref={triggerRef}
        className={`d-inline-flex${className ? ` ${className}` : ""}`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
      {open &&
        anchor &&
        createPortal(
          <div
            className="tip"
            role="tooltip"
            style={{
              top: placement === "top" ? undefined : anchor.edgeY + 6,
              bottom: placement === "top" ? window.innerHeight - anchor.edgeY + 6 : undefined,
              left: anchor.centerX,
              transform: "translateX(-50%)",
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
