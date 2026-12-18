import type { Component } from "solid-js";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

/** Form label, GitHub-style: default body size, semibold. */
const Label: Component<ComponentProps<"label">> = (props) => {
  const others = omit(props, "class");
  return (
    <label class={props.class ? `text-semibold ${props.class}` : "text-semibold"} {...others} />
  );
};

export { Label };
