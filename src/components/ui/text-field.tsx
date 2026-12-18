import type { ValidComponent } from "@solidjs/web";
import { merge, omit } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as TextFieldPrimitive from "@kobalte/core/text-field";

type TextFieldRootProps<T extends ValidComponent = "div"> =
  TextFieldPrimitive.TextFieldRootProps<T> & {
    class?: string | undefined;
  };

const TextField = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, TextFieldRootProps<T>>,
) => {
  const others = omit(props as TextFieldRootProps, "class");
  return (
    <TextFieldPrimitive.Root
      class={props.class ? `d-flex flex-column gap-1 ${props.class}` : "d-flex flex-column gap-1"}
      {...others}
    />
  );
};

type TextFieldInputProps<T extends ValidComponent = "input"> =
  TextFieldPrimitive.TextFieldInputProps<T> & {
    class?: string | undefined;
    type?:
      | "button"
      | "checkbox"
      | "color"
      | "date"
      | "datetime-local"
      | "email"
      | "file"
      | "hidden"
      | "image"
      | "month"
      | "number"
      | "password"
      | "radio"
      | "range"
      | "reset"
      | "search"
      | "submit"
      | "tel"
      | "text"
      | "time"
      | "url"
      | "week";
  };

const TextFieldInput = <T extends ValidComponent = "input">(
  rawProps: PolymorphicProps<T, TextFieldInputProps<T>>,
) => {
  const props = merge<TextFieldInputProps<T>[]>({ type: "text" }, rawProps);
  const others = omit(props as TextFieldInputProps, "type", "class");
  // data-invalid comes from Kobalte's validationState; the red border is
  // bridged to Primer danger tokens in index.css.
  return (
    <TextFieldPrimitive.Input
      type={(props as TextFieldInputProps).type}
      class={props.class ? `form-control width-full ${props.class}` : "form-control width-full"}
      {...others}
    />
  );
};

type TextFieldTextAreaProps<T extends ValidComponent = "textarea"> =
  TextFieldPrimitive.TextFieldTextAreaProps<T> & { class?: string | undefined };

const TextFieldTextArea = <T extends ValidComponent = "textarea">(
  props: PolymorphicProps<T, TextFieldTextAreaProps<T>>,
) => {
  const others = omit(props as TextFieldTextAreaProps, "class");
  return (
    <TextFieldPrimitive.TextArea
      class={props.class ? `form-control width-full ${props.class}` : "form-control width-full"}
      {...others}
    />
  );
};

type TextFieldLabelProps<T extends ValidComponent = "label"> =
  TextFieldPrimitive.TextFieldLabelProps<T> & { class?: string | undefined };

const TextFieldLabel = <T extends ValidComponent = "label">(
  props: PolymorphicProps<T, TextFieldLabelProps<T>>,
) => {
  const others = omit(props as TextFieldLabelProps, "class");
  return (
    <TextFieldPrimitive.Label
      class={props.class ? `text-semibold ${props.class}` : "text-semibold"}
      {...others}
    />
  );
};

type TextFieldDescriptionProps = TextFieldPrimitive.TextFieldDescriptionProps & {
  class?: string | undefined;
};

const TextFieldDescription = (props: PolymorphicProps<"div", TextFieldDescriptionProps>) => {
  const others = omit(props as TextFieldDescriptionProps, "class");
  return (
    <TextFieldPrimitive.Description
      class={props.class ? `text-small color-fg-muted ${props.class}` : "text-small color-fg-muted"}
      {...others}
    />
  );
};

type TextFieldErrorMessageProps<T extends ValidComponent = "div"> =
  TextFieldPrimitive.TextFieldErrorMessageProps<T> & {
    class?: string | undefined;
  };

const TextFieldErrorMessage = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, TextFieldErrorMessageProps<T>>,
) => {
  const others = omit(props as TextFieldErrorMessageProps, "class");
  return (
    <TextFieldPrimitive.ErrorMessage
      class={
        props.class ? `text-small color-fg-danger ${props.class}` : "text-small color-fg-danger"
      }
      {...others}
    />
  );
};

export {
  TextField,
  TextFieldInput,
  TextFieldTextArea,
  TextFieldLabel,
  TextFieldDescription,
  TextFieldErrorMessage,
};
