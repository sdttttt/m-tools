import { defineConfig } from "mygo-cli";

export default defineConfig({
  name: "m-tools",
  identifier: "com.sdttttt.mtools",
  version: "2026.11.05",
  // Frontend entrypoint: desktop/ (app window assembly, no business logic).
  // The ./ prefix is required — a bare path collides with the std
  // library's cmd/ tree conventions.
  main: "./desktop",
  // `mygo dev` runs devCommand and loads devUrl; `mygo build` runs
  // buildCommand and embeds frontendDist into the app.
  devUrl: "http://localhost:5173",
  devCommand: "bun run dev:web",
  buildCommand: "bun run build:web",
  frontendDist: "dist",
  // Ship the third-party license notices next to the executable
  // (Contents/Resources on macOS): MIT/Apache-2.0 require the notice to
  // accompany distributed copies.
  resources: ["THIRD-PARTY-NOTICES.md"],
  out: "build",
});
