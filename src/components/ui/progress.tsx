import type { Component } from "solid-js";
import type { JSX, ValidComponent } from "@solidjs/web";
import { omit } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as ProgressPrimitive from "@kobalte/core/progress";

import { Label } from "~/components/ui/label";

type ProgressRootProps<T extends ValidComponent = "div"> = Omit<
  ProgressPrimitive.ProgressRootProps<T>,
  "value"
> & {
  children?: JSX.Element;
  /** null means the total is unknown (proxy responses strip
   * content-length): the bar renders an indeterminate sweep instead of
   * a percentage that would sit frozen. */
  value?: number | null;
};

const Progress = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ProgressRootProps<T>>,
) => {
  const others = omit(props as ProgressRootProps, "children", "value");
  const p = props as ProgressRootProps;
  const indeterminate = () => p.value == null;
  return (
    <ProgressPrimitive.Root
      {...others}
      value={p.value == null ? undefined : p.value}
      indeterminate={indeterminate()}
    >
      {p.children}
      <ProgressPrimitive.Track
        class="color-bg-subtle rounded-2 overflow-hidden"
        style={{ height: "8px" }}
      >
        {/* Kobalte tracks the fill through --kb-progress-fill-width; the
            bar just consumes it. Primer v22 dropped its .Progress
            component, so this is composed from color utilities. The
            width transition lives on .progress-fill only, so it never
            fights the sweep animation. */}
        <ProgressPrimitive.Fill
          class={
            indeterminate()
              ? "color-bg-accent-emphasis height-full progress-indeterminate"
              : "color-bg-accent-emphasis height-full progress-fill"
          }
          style={indeterminate() ? undefined : { width: "var(--kb-progress-fill-width)" }}
        />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  );
};

const ProgressLabel: Component<ProgressPrimitive.ProgressLabelProps> = (props) => {
  return <ProgressPrimitive.Label as={Label} {...props} />;
};

const ProgressValueLabel: Component<ProgressPrimitive.ProgressValueLabelProps> = (props) => {
  return <ProgressPrimitive.ValueLabel as={Label} {...props} />;
};

export { Progress, ProgressLabel, ProgressValueLabel };
