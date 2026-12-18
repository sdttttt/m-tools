interface InfoTipProps {
  class?: string | undefined;
  /** Tip text: shown on hover/focus and read out as the accessible name. */
  text: string;
}

/** Circle-help icon that reveals `text` in a Primer tooltip on hover and
 * focus. CSS-only (.tooltipped): the bubble is the trigger's ::after, so
 * there is no floating element to position — it cannot drift. Opens south
 * (help icons sit near card tops; a multiline north bubble would clip
 * above the viewport) and multiline lets long explanations wrap. */
export function InfoTip(props: InfoTipProps) {
  return (
    <span
      class={
        props.class
          ? `tooltipped tooltipped-s tooltipped-multiline cursor-help color-fg-muted ${props.class}`
          : "tooltipped tooltipped-s tooltipped-multiline cursor-help color-fg-muted"
      }
      aria-label={props.text}
      tabindex="0"
    >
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
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
        <path d="M12 17h.01" />
      </svg>
    </span>
  );
}
