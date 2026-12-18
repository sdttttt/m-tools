import type { Component } from "solid-js";
import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

// Bootstrap card classes; v6 has no card-title/card-text classes, so the
// title/description are plain elements with type utilities.
const Card: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return <div class={props.class ? `card ${props.class}` : "card"} {...others} />;
};

const CardHeader: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return <div class={props.class ? `card-header ${props.class}` : "card-header"} {...others} />;
};

const CardTitle: Component<ComponentProps<"h3">> = (props) => {
  const others = omit(props, "class");
  return (
    <h3
      class={props.class ? `fs-lg fw-semibold ${props.class}` : "fs-lg fw-semibold"}
      {...others}
    />
  );
};

const CardDescription: Component<ComponentProps<"p">> = (props) => {
  const others = omit(props, "class");
  return <p class={props.class ? `small fg-2 ${props.class}` : "small fg-2"} {...others} />;
};

const CardContent: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return <div class={props.class ? `card-body ${props.class}` : "card-body"} {...others} />;
};

const CardFooter: Component<ComponentProps<"div">> = (props) => {
  const others = omit(props, "class");
  return <div class={props.class ? `card-footer ${props.class}` : "card-footer"} {...others} />;
};

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
