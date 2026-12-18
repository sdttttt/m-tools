import type { ValidComponent } from "@solidjs/web";
import { omit } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as ToggleButtonPrimitive from "@kobalte/core/toggle-button";

// Primer variants for toggle buttons; the pressed look is bridged from
// Kobalte's data-pressed attribute in index.css (Primer's selected
// surface).
const VARIANT_CLASSES: Record<string, string> = {
  default: "btn-invisible",
  outline: "",
};

const SIZE_CLASSES: Record<string, string> = {
  default: "",
  sm: "btn-sm",
  lg: "btn-large",
};

function toggleVariants(options?: {
  variant?: "default" | "outline";
  size?: "default" | "sm" | "lg";
}) {
  const variant = options?.variant ?? "default";
  const size = options?.size ?? "default";
  return ["btn", VARIANT_CLASSES[variant], SIZE_CLASSES[size]].filter(Boolean).join(" ");
}

type ToggleButtonRootProps<T extends ValidComponent = "button"> =
  ToggleButtonPrimitive.ToggleButtonRootProps<T> & {
    variant?: "default" | "outline";
    size?: "default" | "sm" | "lg";
    class?: string | undefined;
  };

const Toggle = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ToggleButtonRootProps<T>>,
) => {
  const others = omit(props as ToggleButtonRootProps, "class", "variant", "size");
  const p = props as ToggleButtonRootProps;
  return (
    <ToggleButtonPrimitive.Root
      class={[toggleVariants({ variant: p.variant, size: p.size }), p.class]
        .filter(Boolean)
        .join(" ")}
      {...others}
    />
  );
};

export type { ToggleButtonRootProps as ToggleProps };
export { toggleVariants, Toggle };
