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

// Plain module state with a tiny pub-sub: React reads it through
// useSyncExternalStore (ThemeToggle, header badges), so components
// re-render on changes without owning the state themselves.
let mode: ThemeMode = loadMode();
let isDark = resolveDark(mode);
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function applyTheme() {
  isDark = resolveDark(mode);
  // Bootstrap 6 drives its dark palette off this attribute on <html>
  // (replaces the old .dark class toggle).
  document.documentElement.dataset.bsTheme = isDark ? "dark" : "light";
  emit();
}

systemDark.addEventListener("change", () => {
  // Only matters while following the OS scheme; a no-op otherwise.
  if (mode === "system") applyTheme();
});
applyTheme();

/** Subscribe to theme changes; returns the unsubscribe function. */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Current theme mode as stored ("system" follows the OS scheme). */
export function getThemeMode(): ThemeMode {
  return mode;
}

/** Whether the resolved (applied) theme is dark. */
export function getThemeIsDark(): boolean {
  return isDark;
}

/** Set the theme mode; persists across launches. */
export function setThemeMode(m: ThemeMode) {
  mode = m;
  localStorage.setItem(STORAGE_KEY, m);
  applyTheme();
}
