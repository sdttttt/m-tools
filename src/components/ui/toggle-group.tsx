import type { JSX, ValidComponent } from "@solidjs/web";
import { createContext, omit, useContext } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as ToggleGroupPrimitive from "@kobalte/core/toggle-group";
import type { VariantProps } from "class-variance-authority";

import { cn } from "~/lib/utils";
import { toggleVariants } from "~/components/ui/toggle";

const ToggleGroupContext = createContext<VariantProps<typeof toggleVariants>>({
  size: "default",
  variant: "default",
});

type ToggleGroupRootProps<T extends ValidComponent = "div"> =
  ToggleGroupPrimitive.ToggleGroupRootProps<T> &
    VariantProps<typeof toggleVariants> & { class?: string | undefined; children?: JSX.Element };

const ToggleGroup = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ToggleGroupRootProps<T>>,
) => {
  const others = omit(props as ToggleGroupRootProps, "class", "children", "size", "variant");

  return (
    <ToggleGroupPrimitive.Root
      class={cn("flex items-center justify-center gap-1", (props as ToggleGroupRootProps).class)}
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
    VariantProps<typeof toggleVariants> & { class?: string | undefined };

const ToggleGroupItem = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ToggleGroupItemProps<T>>,
) => {
  const others = omit(props as ToggleGroupItemProps, "class", "size", "variant");
  const context = useContext(ToggleGroupContext);
  return (
    <ToggleGroupPrimitive.Item
      class={cn(
        toggleVariants({
          size: context.size || (props as ToggleGroupItemProps).size,
          variant: context.variant || (props as ToggleGroupItemProps).variant,
        }),
        "hover:bg-muted hover:text-muted-foreground data-[pressed]:bg-accent data-[pressed]:text-accent-foreground",
        (props as ToggleGroupItemProps).class,
      )}
      {...others}
    />
  );
};

export { ToggleGroup, ToggleGroupItem };
