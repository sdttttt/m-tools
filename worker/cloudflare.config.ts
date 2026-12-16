import { bindings, defineConfig, triggers } from "cf/config";

// Generated from wrangler.jsonc by `cf migrate` (2026-12); wrangler no
// longer reads this project once this file exists. wrangler.jsonc stays
// only until the first successful `cf deploy`, then it can be deleted.

export default defineConfig({
  worker: {
    name: "m-tools-subscription-proxy",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["global_fetch_strictly_public"],
    entrypoint: "worker.js",
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
    },
    triggers: [
      triggers.fetch({
        pattern: "api-fetch.sdttttt.online/api/fetch*",
        zone: "sdttttt.online",
      }),
    ],
    env: {
      FETCH_RATE_LIMITER: bindings.rateLimit({
        namespace: "7311",
        simple: {
          limit: 600,
          period: 60,
        },
      }),
    },
  },
});
