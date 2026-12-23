import { createSignal } from "solid-js";

export type LayoutMode = "grid" | "sidebar";

const STORAGE_KEY = "mtools-layout";

/** Coerce a stored string into a LayoutMode (unknown values → grid). */
export function normalizeLayoutMode(v: string | null): LayoutMode {
  return v === "sidebar" ? "sidebar" : "grid";
}

/** localStorage is absent under the node vitest environment; the guard
 * also covers the SSR-ish edge where storage access throws. Declared
 * before loadMode()'s first call below. */
const store: Pick<Storage, "getItem" | "setItem"> | null =
  typeof localStorage === "undefined" ? null : localStorage;

function loadMode(): LayoutMode {
  return normalizeLayoutMode(store?.getItem(STORAGE_KEY) ?? null);
}

const [mode, setMode] = createSignal<LayoutMode>(loadMode());

/** Current shell layout as stored. */
export const layoutMode = mode;

/** Set the shell layout; persists across launches. */
export function setLayoutMode(m: LayoutMode) {
  // Take the mode as a parameter, not from the signal: Solid 2 stages
  // writes and commits on the next microtask, so reading mode() right
  // after setMode() would still return the previous value.
  setMode(m);
  store?.setItem(STORAGE_KEY, m);
}
