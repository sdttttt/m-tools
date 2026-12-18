import type { Component } from "solid-js";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

/** Bootstrap form label (weight 500, inherit size in v6). */
const Label: Component<ComponentProps<"label">> = (props) => {
  const others = omit(props, "class");
  return <label class={props.class ? `form-label ${props.class}` : "form-label"} {...others} />;
};

export { Label };
