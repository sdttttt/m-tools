import { createEffect, createSignal, For, onCleanup, type Component } from "solid-js";
import { useNavigate } from "@solidjs/router";

export type SidebarEntry = { id: string; name: string };

/** Sidebar-mode nav column (lib/layout.ts): flat GitHub-style list over
 * the tools, with the deps meta page as a second group. The muted
 * highlight behind the active entry is one absolutely-positioned block
 * that slides between rows (transform/height transitions); the
 * aria-current styling carries the text emphasis. */
export const AppSidebar: Component<{ active: string | null; tools: SidebarEntry[] }> = (props) => {
  const navigate = useNavigate();
  const go = (path: string) => (e: MouseEvent) => {
    e.preventDefault();
    navigate(path);
  };
  const [indicator, setIndicator] = createSignal<{ top: number; height: number } | null>(null);
  const rows = new Map<string, HTMLElement>();
  const measure = (active: string | null) => {
    const el = active ? rows.get(active) : undefined;
    // offsetParent is the nav (position: sticky), so offsetTop is
    // already relative to the indicator's containing block.
    setIndicator(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  };
  // Compute/effect split (Solid 2): the compute tracks the active entry,
  // the effect re-measures on mount and every switch.
  createEffect(
    () => props.active,
    (active) => measure(active),
  );
  // Sticky column reflows with the viewport; keep the block aligned.
  const onResize = () => measure(props.active);
  window.addEventListener("resize", onResize, { passive: true });
  onCleanup(() => window.removeEventListener("resize", onResize));
  const item = (id: string, label: string) => (
    <a
      class="app-sidebar-item"
      href={`#/${id}`}
      aria-current={props.active === id ? "page" : undefined}
      ref={(el) => rows.set(id, el)}
      onClick={go(`/${id}`)}
    >
      {label}
    </a>
  );
  return (
    <aside class="app-sidebar">
      <nav aria-label="工具导航">
        <span
          class="app-sidebar-indicator"
          aria-hidden="true"
          style={{
            transform: `translateY(${indicator()?.top ?? 0}px)`,
            height: `${indicator()?.height ?? 0}px`,
            opacity: indicator() ? "1" : "0",
          }}
        />
        <div class="app-sidebar-heading">工具</div>
        <For each={props.tools}>{(t) => item(t.id, t.name)}</For>
        <div class="app-sidebar-heading">其他</div>
        {item("deps", "第三方依赖")}
      </nav>
    </aside>
  );
};
