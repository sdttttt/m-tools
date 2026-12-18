import type { JSX, ValidComponent } from "@solidjs/web";
import { omit } from "solid-js";

import type { PolymorphicProps } from "@kobalte/core/polymorphic";
import * as SelectPrimitive from "@kobalte/core/select";

const Select = SelectPrimitive.Root;
const SelectValue = SelectPrimitive.Value;
const SelectHiddenSelect = SelectPrimitive.HiddenSelect;

type SelectTriggerProps<T extends ValidComponent = "button"> =
  SelectPrimitive.SelectTriggerProps<T> & {
    class?: string | undefined;
    children?: JSX.Element;
  };

// The trigger is a Kobalte button dressed as a Primer form control
// (text-left: buttons center their label, inputs don't).
const SelectTrigger = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, SelectTriggerProps<T>>,
) => {
  const others = omit(props as SelectTriggerProps, "class", "children");
  return (
    <SelectPrimitive.Trigger
      class={
        props.class
          ? `form-control text-left d-flex flex-items-center flex-justify-between ${props.class}`
          : "form-control text-left d-flex flex-items-center flex-justify-between"
      }
      {...others}
    >
      {(props as SelectTriggerProps).children}
      <SelectPrimitive.Icon
        as="svg"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        width="16"
        height="16"
        class="opacity-50 flex-shrink-0"
      >
        <path d="M8 9l4 -4l4 4" />
        <path d="M16 15l-4 4l-4 -4" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
};

type SelectContentProps<T extends ValidComponent = "div"> =
  SelectPrimitive.SelectContentProps<T> & { class?: string | undefined };

// The portal content floats via Kobalte and carries the .menu surface
// from index.css (overlay tokens — visible edges in dark mode too).
// Items are Primer SelectMenu rows; selected/highlighted states come
// from Kobalte data attributes, bridged in index.css.
const SelectContent = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, SelectContentProps<T>>,
) => {
  const others = omit(props as SelectContentProps, "class");
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        class={props.class ? `menu anim-scale-in ${props.class}` : "menu anim-scale-in"}
        {...others}
      >
        <SelectPrimitive.Listbox />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
};

type SelectItemProps<T extends ValidComponent = "li"> = SelectPrimitive.SelectItemProps<T> & {
  class?: string | undefined;
  children?: JSX.Element;
};

const SelectItem = <T extends ValidComponent = "li">(
  props: PolymorphicProps<T, SelectItemProps<T>>,
) => {
  const others = omit(props as SelectItemProps, "class", "children");
  return (
    <SelectPrimitive.Item
      class={props.class ? `SelectMenu-item ${props.class}` : "SelectMenu-item"}
      {...others}
    >
      <SelectPrimitive.ItemIndicator>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          width="14"
          height="14"
          class="SelectMenu-icon SelectMenu-icon--check"
        >
          <path stroke="none" d="M0 0h24v24H0z" fill="none" />
          <path d="M5 12l5 5l10 -10" />
        </svg>
      </SelectPrimitive.ItemIndicator>
      <SelectPrimitive.ItemLabel>{(props as SelectItemProps).children}</SelectPrimitive.ItemLabel>
    </SelectPrimitive.Item>
  );
};

type SelectLabelProps<T extends ValidComponent = "label"> = SelectPrimitive.SelectLabelProps<T> & {
  class?: string | undefined;
};

const SelectLabel = <T extends ValidComponent = "label">(
  props: PolymorphicProps<T, SelectLabelProps<T>>,
) => {
  const others = omit(props as SelectLabelProps, "class");
  return (
    <SelectPrimitive.Label
      class={props.class ? `text-semibold ${props.class}` : "text-semibold"}
      {...others}
    />
  );
};

type SelectDescriptionProps = SelectPrimitive.SelectDescriptionProps & {
  class?: string | undefined;
};

const SelectDescription = (props: PolymorphicProps<"div", SelectDescriptionProps>) => {
  const others = omit(props as SelectDescriptionProps, "class");
  return (
    <SelectPrimitive.Description
      class={props.class ? `text-small color-fg-muted ${props.class}` : "text-small color-fg-muted"}
      {...others}
    />
  );
};

type SelectErrorMessageProps<T extends ValidComponent = "div"> =
  SelectPrimitive.SelectErrorMessageProps<T> & {
    class?: string | undefined;
  };

const SelectErrorMessage = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, SelectErrorMessageProps<T>>,
) => {
  const others = omit(props as SelectErrorMessageProps, "class");
  return (
    <SelectPrimitive.ErrorMessage
      class={
        props.class ? `text-small color-fg-danger ${props.class}` : "text-small color-fg-danger"
      }
      {...others}
    />
  );
};

export {
  Select,
  SelectValue,
  SelectHiddenSelect,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectDescription,
  SelectErrorMessage,
};
