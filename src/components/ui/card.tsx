import type { Component } from "solid-js";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

// Primer v22 trimmed the Box component down to its overlay helpers, so
// cards assemble from core utilities: bordered rounded surface, body
// padding, semibold title, small muted description.
const Card: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return (
    <div
      class={
        props.class
          ? `border rounded-2 color-bg-default ${props.class}`
          : "border rounded-2 color-bg-default"
      }
      {...others}
    />
  );
};

const CardHeader: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return (
    <div
      class={props.class ? `p-3 border-bottom ${props.class}` : "p-3 border-bottom"}
      {...others}
    />
  );
};

const CardTitle: Component<ComponentProps<"h3">> = (props) => {
  const others = omit(props, "class");
  return (
    <h3 class={props.class ? `f4 text-semibold ${props.class}` : "f4 text-semibold"} {...others} />
  );
};

const CardDescription: Component<ComponentProps<"p">> = (props) => {
  const others = omit(props, "class");
  return (
    <p
      class={props.class ? `text-small color-fg-muted ${props.class}` : "text-small color-fg-muted"}
      {...others}
    />
  );
};

const CardContent: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return <div class={props.class ? `p-3 ${props.class}` : "p-3"} {...others} />;
};

const CardFooter: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return (
    <div class={props.class ? `p-3 border-top ${props.class}` : "p-3 border-top"} {...others} />
  );
};

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
