import type { JSX, ValidComponent } from "@solidjs/web";
import type { Component } from "solid-js";
import { omit } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as TooltipPrimitive from "@kobalte/core/tooltip";

const TooltipTrigger = TooltipPrimitive.Trigger;

const Tooltip: Component<TooltipPrimitive.TooltipRootProps> = (props) => {
  return <TooltipPrimitive.Root gutter={4} {...props} />;
};

type TooltipContentProps<T extends ValidComponent = "div"> =
  TooltipPrimitive.TooltipContentProps<T> & {
    class?: string | undefined;
    children?: JSX.Element;
    /** Arrow/placement side; Bootstrap's tooltip CSS keys the arrow off
     * the data-bs-placement attribute (see .bs-tooltip-* rules). */
    placement?: "top" | "bottom";
  };

// Kobalte owns the positioning; Bootstrap owns the look (.tooltip +
// .tooltip-inner, enter transition via its @starting-style rule).
const TooltipContent = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, TooltipContentProps<T>>,
) => {
  const others = omit(props as TooltipContentProps, "class", "placement");
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        class="tooltip show bs-tooltip-auto"
        data-bs-placement={(props as TooltipContentProps).placement ?? "top"}
        {...others}
      >
        <div class="tooltip-arrow" />
        <div class="tooltip-inner">{(props as TooltipContentProps).children}</div>
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
};

export { Tooltip, TooltipTrigger, TooltipContent };
