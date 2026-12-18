import { createSignal } from "solid-js";

export type ThemeMode = "light" | "dark" | "system";

const STORAGE_KEY = "mtools-theme";

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function loadMode(): ThemeMode {
  const v = localStorage.getItem(STORAGE_KEY);
  return v === "light" || v === "dark" || v === "system" ? v : "system";
}

function resolveDark(m: ThemeMode): boolean {
  return m === "system" ? systemDark.matches : m === "dark";
}

function applyTheme(m: ThemeMode) {
  // Take the mode as a parameter, not from the signal: Solid 2 stages
  // writes and commits on the next microtask, so reading mode() right
  // after setMode() would still return the previous value.
  const dark = resolveDark(m);
  setIsDark(dark);
  // Primer CSS keys its palettes off these attributes on <html>
  // ([data-color-mode=dark][data-dark-theme=dark] and the light pair).
  // "system" resolves to an explicit mode here, so the CSS "auto"
  // fallback path is never used.
  document.documentElement.dataset.colorMode = dark ? "dark" : "light";
  document.documentElement.dataset.lightTheme = "light";
  document.documentElement.dataset.darkTheme = "dark";
}

const [mode, setMode] = createSignal<ThemeMode>(loadMode());
const [isDark, setIsDark] = createSignal(resolveDark(mode()));

systemDark.addEventListener("change", () => applyTheme(mode()));
applyTheme(loadMode());

/** Current theme mode as stored ("system" follows the OS scheme). */
export const themeMode = mode;

/** Whether the resolved (applied) theme is dark. */
export const themeIsDark = isDark;

/** Set the theme mode; persists across launches. */
export function setThemeMode(m: ThemeMode) {
  setMode(m);
  localStorage.setItem(STORAGE_KEY, m);
  applyTheme(m);
}
