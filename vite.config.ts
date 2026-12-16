import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import { fileURLToPath } from "node:url";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Relative asset URLs so the same dist works embedded in the desktop
  // shell and deployed under the GitHub Pages project subpath.
  base: "./",
  define: {
    // Build date (UTC) shown in the page footer; stamped at build time.
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  plugins: [solid()],
  resolve: {
    // solid-ui components import via the ~/ alias (see ui.config.json).
    alias: { "~": path.resolve(rootDir, "src") },
  },
  // Tailwind v4 runs through its own PostCSS plugin; prefixing is built
  // in (lightningcss), so there is no separate autoprefixer step.
  css: {
    postcss: { plugins: [tailwindcss()] },
  },
  server: {
    // The app loads this address during `mygo dev` (devUrl in mygo.config.ts).
    port: 5173,
    strictPort: true,
    // The development app and the packaged builds are not the page's.
    watch: { ignored: ["**/.mygo/**", "**/build/**"] },
  },
});
