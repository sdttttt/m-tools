import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  // Relative asset URLs so the site deploys under the GitHub Pages
  // project subpath.
  base: "./",
  build: {
    // Machine-readable license report for exactly what ships (bundler
    // module graph); scripts/check-notices.ts audits the notices file
    // against it as the last build:web step.
    license: { fileName: ".vite/license.json" },
  },
  define: {
    // Build date (UTC) shown in the page footer; stamped at build time.
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 19).replace("T", " ")),
  },
  plugins: [solid()],
  resolve: {
    // solid-ui components import via the ~/ alias (see ui.config.json).
    alias: { "~": path.resolve(rootDir, "src") },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
