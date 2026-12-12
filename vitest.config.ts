import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the pure frontend logic (subscription conversion, image
// encoders, byte-level optimization). Browser-only APIs (WebCodecs, canvas
// decoding) are exercised manually via `bun run dev`, not here.
export default defineConfig({
  resolve: {
    alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
