// Timbre AI proxy: request rules and response handling, with no runtime
// globals so the same file runs in the Edge Function (Deno) and in the
// Node tests. index.ts wires it to Deno.serve and the environment.
//
// Content rule: this file never logs, stores or inspects meeting content.
// From the response it reads only the token counts in the usage fields.

/** Must equal HAIKU_MODEL in crates/ai-engine/src/config.rs (test-enforced). */
export const HAIKU_MODEL = "claude-haiku-5-5";
/** Must equal ANTHROPIC_API_VERSION in crates/ai-engine/src/config.rs. */
export const ANTHROPIC_API_VERSION = "2026-10-21";
export const ANTHROPIC_ENDPOINT = "https://api.anthropic.com";

export const MESSAGES_PATH = "/v1/messages";
export const COUNT_TOKENS_PATH = "/v1/messages/count_tokens";
export const MAX_OUTPUT_TOKENS = 16_384;
export const MAX_BODY_BYTES = 24 * 1024 * 1024;
export const ALLOWED_BETAS = [
  "structured-outputs-2025-11-13",
  "pdfs-2024-09-25",
];
const STRIPPED_FIELDS = [
  "temperature",
  "top_p",
  "top_k",
  "mcp_servers",
  "container",
  "service_tier",
  "speed",
  "inference_geo",
];

export const FEATURES = [
  "enhance",
  "title",
  "chat_title",
  "ask",
  "classifier",
  "pre_meeting",
  "past_notes",
  "contact_summary",
  "template",
  "other",
] as const;

export type Env = {
  supabaseUrl: string;
  /** Server-side Supabase secret key. Never sent anywhere but Supabase. */
  supabaseSecretKey: string;
  anthropicKey: string;
};

export type Deps = {
  fetch: typeof fetch;
  /** Runs work after the response is returned (EdgeRuntime.waitUntil). */
  waitUntil: (promise: Promise<unknown>) => void;
  log: (
    event: string,
    fields?: Record<string, string | number | boolean>,
  ) => void;
};

export type Usage = { input: number; output: number };

export function errorResponse(status: number, type: string, message: string) {
  return new Response(
    JSON.stringify({ type: "error", error: { type, message } }),
    {
      status,
      headers: { "content-type": "application/json" },
    },
  );
}

/** "/ai-proxy/v1/messages" or "/functions/v1/ai-proxy/v1/messages" -> "/v1/messages". */
export function routePath(pathname: string): string | null {
  const index = pathname.indexOf("/ai-proxy");
  const rest =
    index === -1 ? pathname : pathname.slice(index + "/ai-proxy".length);
  return rest === MESSAGES_PATH || rest === COUNT_TOKENS_PATH ? rest : null;
}

export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  // A JWT has three dot-separated parts. API keys (sb_publishable_/sb_secret_)
  // are never accepted as a user's credential.
  return match[1].split(".").length === 3 ? match[1] : null;
}

export function featureOf(header: string | null): string {
  return (FEATURES as readonly string[]).includes(header ?? "")
    ? header!
    : "other";
}

export type Prepared = { body: string; betas: string[]; streaming: boolean };

/** Same rules as crates/ai-engine/src/request.rs, enforced again server-side. */
export function prepareBody(
  path: string,
  raw: string,
  betaHeader: string | null,
): Prepared | { error: string } {
  if (raw.length > MAX_BODY_BYTES)
    return { error: "The request is too large." };
  let object: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { error: "The request body must be a JSON object." };
    }
    object = parsed as Record<string, unknown>;
  } catch {
    return { error: "The request body must be a JSON object." };
  }
  object.model = HAIKU_MODEL;
  for (const field of STRIPPED_FIELDS) delete object[field];
  let streaming = false;
  if (path === MESSAGES_PATH) {
    const requested =
      typeof object.max_tokens === "number"
        ? object.max_tokens
        : MAX_OUTPUT_TOKENS;
    object.max_tokens = Math.min(
      Math.max(Math.floor(requested), 1),
      MAX_OUTPUT_TOKENS,
    );
    streaming = object.stream === true;
  } else {
    delete object.max_tokens;
    delete object.stream;
  }
  const betas = (betaHeader ?? "")
    .split(",")
    .map((beta) => beta.trim())
    .filter((beta) => ALLOWED_BETAS.includes(beta));
  return { body: JSON.stringify(object), betas, streaming };
}

function addUsage(
  total: Usage,
  usage: Record<string, unknown> | undefined,
  kind: "start" | "delta",
) {
  if (!usage) return;
  const n = (key: string) =>
    typeof usage[key] === "number" ? (usage[key] as number) : 0;
  const input =
    n("input_tokens") +
    n("cache_creation_input_tokens") +
    n("cache_read_input_tokens");
  if (kind === "start") {
    total.input = input;
    total.output = n("output_tokens");
  } else {
    // message_delta usage is cumulative.
    if (input > 0) total.input = input;
    if (typeof usage.output_tokens === "number")
      total.output = usage.output_tokens as number;
  }
}

/** Reads token counts out of an SSE stream without keeping any text. */
export class SseUsageTap {
  usage: Usage = { input: 0, output: 0 };
  #buffer = "";
  #decoder = new TextDecoder();

  push(chunk: Uint8Array) {
    this.#buffer += this.#decoder.decode(chunk, { stream: true });
    let newline: number;
    while ((newline = this.#buffer.indexOf("\n")) !== -1) {
      const line = this.#buffer.slice(0, newline).trim();
      this.#buffer = this.#buffer.slice(newline + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      // Only usage-bearing events are parsed; content deltas are skipped
      // unread.
      if (data.includes('"message_start"')) {
        try {
          addUsage(this.usage, JSON.parse(data)?.message?.usage, "start");
        } catch {
          /* ignore malformed event */
        }
      } else if (data.includes('"message_delta"')) {
        try {
          addUsage(this.usage, JSON.parse(data)?.usage, "delta");
        } catch {
          /* ignore malformed event */
        }
      }
    }
  }
}

export function usageFromJson(text: string): Usage {
  const total: Usage = { input: 0, output: 0 };
  try {
    addUsage(total, JSON.parse(text)?.usage, "start");
  } catch {
    /* no usage */
  }
  return total;
}

async function verifyUser(
  env: Env,
  deps: Deps,
  token: string,
): Promise<string | null> {
  const response = await deps.fetch(`${env.supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: env.supabaseSecretKey,
      authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  if (!user || typeof user.id !== "string" || user.is_anonymous === true)
    return null;
  return user.id;
}

type Admission =
  | { ok: true; used: number; limit: number }
  | {
      ok: false;
      reason: "disabled" | "quota" | "rate";
      used?: number;
      limit?: number;
    };

async function admit(
  env: Env,
  deps: Deps,
  userId: string,
): Promise<Admission | null> {
  const response = await deps.fetch(
    `${env.supabaseUrl}/rest/v1/rpc/ai_proxy_admit`,
    {
      method: "POST",
      headers: {
        apikey: env.supabaseSecretKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ p_user_id: userId }),
    },
  );
  if (!response.ok) return null;
  return (await response.json().catch(() => null)) as Admission | null;
}

async function writeLedger(
  env: Env,
  deps: Deps,
  row: { user_id: string; feature: string; status: number; usage: Usage },
) {
  const response = await deps.fetch(
    `${env.supabaseUrl}/rest/v1/ai_usage_ledger`,
    {
      method: "POST",
      headers: {
        apikey: env.supabaseSecretKey,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({
        user_id: row.user_id,
        model: HAIKU_MODEL,
        feature: row.feature,
        input_tokens: row.usage.input,
        output_tokens: row.usage.output,
        status: row.status,
      }),
    },
  );
  if (!response.ok)
    deps.log("ledger_write_failed", { status: response.status });
}

export async function handle(
  request: Request,
  env: Env,
  deps: Deps,
): Promise<Response> {
  if (request.method !== "POST") {
    return errorResponse(405, "method_not_allowed", "Use POST.");
  }
  const path = routePath(new URL(request.url).pathname);
  if (!path)
    return errorResponse(
      404,
      "not_found",
      "Only the Messages API is available.",
    );

  const token = bearerToken(request.headers.get("authorization"));
  if (!token)
    return errorResponse(401, "unauthenticated", "Sign in to use Timbre AI.");
  const userId = await verifyUser(env, deps, token);
  if (!userId)
    return errorResponse(
      401,
      "unauthenticated",
      "Your session has expired. Sign in again.",
    );

  const admission = await admit(env, deps, userId);
  if (!admission) {
    deps.log("admit_failed");
    return errorResponse(
      503,
      "proxy_unavailable",
      "Timbre AI is unavailable right now.",
    );
  }
  if (!admission.ok) {
    deps.log("admit_refused", { reason: admission.reason });
    if (admission.reason === "disabled") {
      return errorResponse(
        503,
        "proxy_disabled",
        "Timbre AI is turned off right now.",
      );
    }
    if (admission.reason === "quota") {
      return errorResponse(
        429,
        "quota_exceeded",
        `You've used this month's Timbre AI allowance (${admission.used} of ${admission.limit} tokens). Add your own Anthropic key in Settings, or wait until next month.`,
      );
    }
    return errorResponse(
      429,
      "rate_limited",
      "Too many AI requests in a short time. Try again in a minute.",
    );
  }

  const raw = await request.text();
  const prepared = prepareBody(
    path,
    raw,
    request.headers.get("anthropic-beta"),
  );
  if ("error" in prepared)
    return errorResponse(400, "invalid_request_error", prepared.error);
  const feature = featureOf(request.headers.get("x-timbre-feature"));

  const headers: Record<string, string> = {
    "x-api-key": env.anthropicKey,
    "anthropic-version": ANTHROPIC_API_VERSION,
    "content-type": "application/json",
  };
  if (prepared.betas.length)
    headers["anthropic-beta"] = prepared.betas.join(",");

  let upstream: Response;
  try {
    upstream = await deps.fetch(`${ANTHROPIC_ENDPOINT}${path}`, {
      method: "POST",
      headers,
      body: prepared.body,
      redirect: "manual",
    });
  } catch {
    deps.log("upstream_network_error");
    return errorResponse(502, "api_error", "The AI service can't be reached.");
  }
  deps.log("upstream_response", {
    status: upstream.status,
    streaming: prepared.streaming,
  });

  const contentType =
    upstream.headers.get("content-type") ?? "application/json";
  const record = (usage: Usage) =>
    path === MESSAGES_PATH
      ? writeLedger(env, deps, {
          user_id: userId,
          feature,
          status: upstream.status,
          usage,
        })
      : Promise.resolve();

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text();
    deps.waitUntil(record({ input: 0, output: 0 }));
    return new Response(text, {
      status: upstream.status,
      headers: { "content-type": contentType },
    });
  }

  if (prepared.streaming && contentType.includes("text/event-stream")) {
    // tee: the meter branch reads the whole upstream stream even if the app
    // disconnects early, so cancelling can't be used to skip the ledger.
    const [toClient, toMeter] = upstream.body.tee();
    const tap = new SseUsageTap();
    deps.waitUntil(
      (async () => {
        const reader = toMeter.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            tap.push(value);
          }
        } catch {
          deps.log("meter_stream_error");
        }
        await record(tap.usage);
      })(),
    );
    return new Response(toClient, {
      status: upstream.status,
      headers: { "content-type": contentType, "cache-control": "no-store" },
    });
  }

  const text = await upstream.text();
  deps.waitUntil(record(usageFromJson(text)));
  return new Response(text, {
    status: upstream.status,
    headers: { "content-type": contentType },
  });
}
