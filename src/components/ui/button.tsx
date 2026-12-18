import type { ValidComponent } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";

import * as ButtonPrimitive from "@kobalte/core/button";
import type { PolymorphicProps } from "@kobalte/core/polymorphic";

// Bootstrap 6 buttons are variant + theme compositions (btn-solid
// theme-primary); sizes map onto btn-sm/btn-lg/btn-icon. The old
// semantic variant names map onto that scheme — no CSS of our own.
const VARIANT_CLASSES: Record<string, string> = {
  default: "btn-solid theme-primary",
  destructive: "btn-solid theme-danger",
  outline: "btn-outline theme-secondary",
  secondary: "btn-subtle theme-secondary",
  ghost: "btn-text theme-secondary",
  link: "btn-link theme-primary",
};

const SIZE_CLASSES: Record<string, string> = {
  default: "",
  sm: "btn-sm",
  lg: "btn-lg",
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
