import type { ValidComponent } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";

import * as ButtonPrimitive from "@kobalte/core/button";
import type { PolymorphicProps } from "@kobalte/core/polymorphic";

// Primer buttons are one base class plus a variant (the bare .btn is
// Primer's neutral bordered button); sizes map onto btn-sm/btn-large and
// a small custom .btn-icon (index.css). The old semantic variant names
// map onto that scheme — outline/secondary collapse into the default.
const VARIANT_CLASSES: Record<string, string> = {
  default: "btn-primary",
  destructive: "btn-danger",
  outline: "",
  secondary: "",
  ghost: "btn-invisible",
  link: "btn-link",
};

const SIZE_CLASSES: Record<string, string> = {
  default: "",
  sm: "btn-sm",
  lg: "btn-large",
  icon: "btn-icon",
};

type ButtonProps<T extends ValidComponent = "button"> = ButtonPrimitive.ButtonRootProps<T> & {
  variant?: keyof typeof VARIANT_CLASSES;
  size?: keyof typeof SIZE_CLASSES;
  class?: string | undefined;
  children?: JSX.Element;
};

const Button = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ButtonProps<T>>,
) => {
  const others = omit(props as ButtonProps, "variant", "size", "class");
  const p = props as ButtonProps;
  return (
    <ButtonPrimitive.Root
      class={[
        "btn",
        VARIANT_CLASSES[p.variant ?? "default"],
        SIZE_CLASSES[p.size ?? "default"],
        p.class,
      ]
        .filter(Boolean)
        .join(" ")}
      {...others}
    />
  );
};

export { Button };
export type { ButtonProps };
