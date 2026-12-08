// Edge Function entry point for the Timbre AI proxy. All logic is in
// proxy.ts. Logs carry event names and numbers only, never content.

import { handle } from "./proxy.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing secret ${name}`);
  return value;
}

Deno.serve(async (request) => {
  let env;
  try {
    env = {
      supabaseUrl: required("SUPABASE_URL"),
      supabaseSecretKey:
        Deno.env.get("TIMBRE_SUPABASE_SECRET_KEY") ??
        required("SUPABASE_SERVICE_ROLE_KEY"),
      anthropicKey: required("ANTHROPIC_API_KEY"),
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "config_error",
        name: String(error).slice(0, 80),
      }),
    );
    return new Response(
      JSON.stringify({
        type: "error",
        error: {
          type: "proxy_unavailable",
          message: "Timbre AI is unavailable right now.",
        },
      }),
      { status: 503, headers: { "content-type": "application/json" } },
    );
  }
  return handle(request, env, {
    fetch,
    waitUntil: (promise) => EdgeRuntime.waitUntil(promise),
    log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
  });
});
