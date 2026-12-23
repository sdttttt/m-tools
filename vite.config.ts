import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/** Primer's dist carries six unused @custom-media draft definitions
 * (Media Queries Level 5): each viewportRange name appears exactly once
 * — in its definition — so no @media rule ever consumes them, and
 * browsers would drop the unknown at-rule anyway. Strip them at the
 * source: lightningcss otherwise warns "Unknown at rule" on every
 * build, and the dead bytes would ship in the bundle. */
const stripPrimerCustomMedia = {
  name: "strip-primer-custom-media",
  transform(code: string, id: string) {
    if (!id.includes("@primer/css/dist/primer.css")) return null;
    const stripped = code.replace(/@custom-media\s+[^;]+;/g, "");
    return stripped === code ? null : { code: stripped, map: null };
  },
};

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
  plugins: [solid(), stripPrimerCustomMedia],
  resolve: {
    // solid-ui components import via the ~/ alias (see ui.config.json).
    alias: { "~": path.resolve(rootDir, "src") },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
