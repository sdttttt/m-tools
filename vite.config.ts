import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { fileURLToPath } from "node:url";
import path from "node:path";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
// Single source of truth for the version: the desktop shell (app.go) and
// the web footer (via the __APP_VERSION__ define below) both read it.
import mygoConfig from "./mygo.config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Relative asset URLs so the same dist works embedded in the desktop
  // shell and deployed under the GitHub Pages project subpath.
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(mygoConfig.version),
  },
  plugins: [solid()],
  resolve: {
    // solid-ui components import via the ~/ alias (see ui.config.json).
    alias: { "~": path.resolve(rootDir, "src") },
  },
  // PostCSS runs inline (Tailwind + autoprefixer) so no separate
  // postcss.config.* file is needed; Tailwind resolves tailwind.config.ts.
  css: {
    postcss: { plugins: [tailwindcss(), autoprefixer()] },
  },
  server: {
    // The app loads this address during `mygo dev` (devUrl in mygo.config.ts).
    port: 5173,
    strictPort: true,
    // The development app and the packaged builds are not the page's.
    watch: { ignored: ["**/.mygo/**", "**/build/**"] },
  },
});
