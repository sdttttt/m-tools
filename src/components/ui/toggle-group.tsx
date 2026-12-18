import type { JSX, ValidComponent } from "@solidjs/web";
import { createContext, omit, useContext } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as ToggleGroupPrimitive from "@kobalte/core/toggle-group";

import { toggleVariants } from "~/components/ui/toggle";

interface ToggleVariantState {
  size?: "default" | "sm" | "lg";
  variant?: "default" | "outline";
}

const ToggleGroupContext = createContext<ToggleVariantState>({
  size: "default",
  variant: "default",
});

type ToggleGroupRootProps<T extends ValidComponent = "div"> =
  ToggleGroupPrimitive.ToggleGroupRootProps<T> &
    ToggleVariantState & { class?: string | undefined; children?: JSX.Element };

// Primer BtnGroup joins the items into a segmented control (the pressed
// look per item is the data-pressed bridge in index.css).
const ToggleGroup = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ToggleGroupRootProps<T>>,
) => {
  const others = omit(props as ToggleGroupRootProps, "class", "children", "size", "variant");

  return (
    <ToggleGroupPrimitive.Root
      class={props.class ? `BtnGroup ${props.class}` : "BtnGroup"}
      {...others}
    >
      <ToggleGroupContext
        value={{
          get size() {
            return (props as ToggleGroupRootProps).size;
          },
          get variant() {
            return (props as ToggleGroupRootProps).variant;
          },
        }}
      >
        {(props as ToggleGroupRootProps).children}
      </ToggleGroupContext>
    </ToggleGroupPrimitive.Root>
  );
};

type ToggleGroupItemProps<T extends ValidComponent = "button"> =
  ToggleGroupPrimitive.ToggleGroupItemProps<T> &
    ToggleVariantState & { class?: string | undefined };

const ToggleGroupItem = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ToggleGroupItemProps<T>>,
) => {
  const others = omit(props as ToggleGroupItemProps, "class", "size", "variant");
  const context = useContext(ToggleGroupContext);
  const p = props as ToggleGroupItemProps;
  return (
    <ToggleGroupPrimitive.Item
      class={[
        toggleVariants({
          size: context.size || p.size,
          variant: context.variant || p.variant,
        }),
        "BtnGroup-item",
        p.class,
      ]
        .filter(Boolean)
        .join(" ")}
      {...others}
    />
  );
};

export { ToggleGroup, ToggleGroupItem };
