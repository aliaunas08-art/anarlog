import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    VITE_APP_URL: z.string().min(1).default("http://localhost:3000"),
    VITE_API_URL: z.string().min(1).default("http://localhost:3001"),
    // Optional CDN for provider icons. Unset: the bundled copies are used.
    VITE_STATIC_ASSETS_URL: z.string().url().optional(),
    // Upstream-style cloud sync is not part of this build. Only "on" enables it.
    VITE_CLOUD_SYNC: z.enum(["on", "off"]).default("off"),
    // Optional source of suggested templates (GET {url}/templates). Unset:
    // no request is made and only your own templates are listed.
    VITE_TEMPLATES_API_URL: z.string().url().optional(),
    VITE_AI_API_URL: z.string().url().optional(),
    VITE_ENTERPRISE_API_URL: z.string().url().optional(),
    VITE_SUPABASE_URL: z.string().min(1).optional(),
    VITE_SUPABASE_ANON_KEY: z.string().min(1).optional(),
    VITE_PRO_PRODUCT_ID: z.string().min(1).optional(),
    VITE_SENTRY_DSN: z.string().min(1).optional(),
    VITE_POSTHOG_API_KEY: z.string().min(1).optional(),
    VITE_POSTHOG_HOST: z.string().min(1).default("https://us.i.posthog.com"),
    VITE_APP_VERSION: z.string().min(1).optional(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});
