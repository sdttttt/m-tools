import type { JSX, ValidComponent } from "@solidjs/web";
import { Show, omit } from "solid-js";
import type { PolymorphicProps } from "@kobalte/core/polymorphic";

import { Button, type ButtonProps } from "~/components/ui/button";

/** Shared enter-animation class strings; the enter-in keyframes live in
 * index.css and the global prefers-reduced-motion override neutralizes
 * them. "both" fill keeps an element at the keyframe's from-state during
 * its animation-delay — without it a staggered card sits fully visible,
 * snaps to opacity 0 when the animation starts, then fades in (a flash). */
export const ENTER = "enter-card";

/** Enter animation for full view swaps (same keyframe, quicker). */
export const ENTER_VIEW = "enter-view";

/**
 * MotionButton is Button with press feedback: it scales down slightly
 * while pressed and eases back on release (.btn-press in index.css).
 * All Button props pass through.
 */
export function MotionButton<T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ButtonProps<T>>,
) {
  const others = omit(props as ButtonProps, "class");
  return (
    <Button
      class={props.class ? `btn-press ${(props as ButtonProps).class}` : "btn-press"}
      {...others}
    />
  );
}

/**
 * FadeSwap replays an enter animation whenever `when` flips: Solid's keyed
 * <Show> remounts the subtree, so the CSS keyframe starts on insertion.
 * Use for one-shot view replacements (tool grid vs an open tool page).
 * `class` fully replaces the default enter animation — pass a directional
 * swap class (lib/motion.ts) to slide instead of rising.
 */
export function FadeSwap(props: { when: unknown; class?: string; children: JSX.Element }) {
  return (
    <Show when={props.when} keyed>
      <div class={props.class ?? "enter-view"}>{props.children}</div>
    </Show>
  );
}
