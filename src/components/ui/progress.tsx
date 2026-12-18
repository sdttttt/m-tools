import type { Component } from "solid-js";
import type { JSX, ValidComponent } from "@solidjs/web";
import { omit } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as ProgressPrimitive from "@kobalte/core/progress";

import { Label } from "~/components/ui/label";

type ProgressRootProps<T extends ValidComponent = "div"> =
  ProgressPrimitive.ProgressRootProps<T> & { children?: JSX.Element };

const Progress = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ProgressRootProps<T>>,
) => {
  const others = omit(props as ProgressRootProps, "children");
  return (
    <ProgressPrimitive.Root {...others}>
      {(props as ProgressRootProps).children}
      <ProgressPrimitive.Track
        class="color-bg-subtle rounded-2 overflow-hidden"
        style={{ height: "8px" }}
      >
        {/* Kobalte tracks the fill through --kb-progress-fill-width; the
            bar just consumes it. Primer v22 dropped its .Progress
            component, so this is composed from color utilities. */}
        <ProgressPrimitive.Fill
          class="color-bg-accent-emphasis height-full"
          style={{ width: "var(--kb-progress-fill-width)" }}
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
