/** Direction-aware swap animations shared by the tool grid and tool
 * pages. Pure logic on purpose: which class a view mounts with is
 * derived from the reading order of the routes, so node tests can pin
 * the semantics without a DOM. */

/** Reading order of the shell's top-level views: the grid sorts first,
 * tools follow in registration order, meta pages (deps) and anything
 * unknown sort last. */
export function routeOrder(pathname: string, toolIds: readonly string[]): number {
  if (pathname === "/") return 0;
  const tool = toolIds.indexOf(pathname.replace(/^\//, ""));
  return tool >= 0 ? tool + 1 : toolIds.length + 1;
}

export type SwapClass = "enter-view" | "swap-fwd" | "swap-back";

/** Enter class for a view swap: navigating to a later entry slides the
 * view in from the right, an earlier one from the left. First paint
 * (no previous order) and self-transitions keep the plain rise. */
export function slideEnterClass(prev: number | null, next: number): SwapClass {
  if (prev === null || prev === next) return "enter-view";
  return next > prev ? "swap-fwd" : "swap-back";
}
