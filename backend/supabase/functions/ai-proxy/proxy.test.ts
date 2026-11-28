// Run: node --test --experimental-strip-types backend/supabase/functions/ai-proxy/proxy.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ANTHROPIC_API_VERSION,
  bearerToken,
  featureOf,
  handle,
  HAIKU_MODEL,
  MAX_OUTPUT_TOKENS,
  prepareBody,
  routePath,
  SseUsageTap,
  type Deps,
  type Env,
} from "./proxy.ts";

const ENV: Env = {
  supabaseUrl: "https://example.supabase.co",
  supabaseSecretKey: "test-secret",
  anthropicKey: "test-anthropic",
};
const JWT = "aaa.bbb.ccc";
const USER = "00000000-0000-0000-0000-000000000001";

type Call = { url: string; init?: RequestInit };

function harness(opts: {
  user?: Record<string, unknown> | null;
  admission?: Record<string, unknown>;
  upstream?: () => Response;
}) {
  const calls: Call[] = [];
  const pending: Promise<unknown>[] = [];
  const logs: string[] = [];
  const deps: Deps = {
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/auth/v1/user")) {
        return opts.user === null
          ? new Response("{}", { status: 401 })
          : Response.json(opts.user ?? { id: USER });
      }
      if (url.endsWith("/rpc/ai_proxy_admit")) {
        return Response.json(
          opts.admission ?? { ok: true, used: 0, limit: 250000 },
        );
      }
      if (url.endsWith("/rest/v1/ai_usage_ledger"))
        return new Response(null, { status: 201 });
      if (url.startsWith("https://api.anthropic.com/")) {
        return (
          opts.upstream?.() ??
          Response.json({
            content: [{ type: "text", text: "SECRET MEETING TEXT" }],
            usage: { input_tokens: 12, output_tokens: 34 },
          })
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch,
    waitUntil: (p) => pending.push(p),
    log: (event, fields) => logs.push(JSON.stringify({ event, ...fields })),
  };
  return { calls, pending, logs, deps };
}

function req(
  body: unknown,
  headers: Record<string, string> = { authorization: `Bearer ${JWT}` },
) {
  return new Request(
    "https://example.supabase.co/functions/v1/ai-proxy/v1/messages",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
}

const ledgerRows = (calls: Call[]) =>
  calls
    .filter((c) => c.url.endsWith("/ai_usage_ledger"))
    .map((c) => JSON.parse(String(c.init?.body)));

test("pinned model and API version match the desktop AI gateway config", () => {
  const config = readFileSync(
    new URL("../../../../crates/ai-engine/src/config.rs", import.meta.url),
    "utf8",
  );
  assert.match(config, new RegExp(`HAIKU_MODEL: &str = "${HAIKU_MODEL}"`));
  assert.match(
    config,
    new RegExp(`ANTHROPIC_API_VERSION: &str = "${ANTHROPIC_API_VERSION}"`),
  );
});

test("unauthenticated requests get 401 and never reach Anthropic", async () => {
  for (const headers of [
    {},
    { authorization: "Bearer sb_publishable_abc" },
    { authorization: "Basic x" },
  ]) {
    const h = harness({});
    const res = await handle(req({ messages: [] }, headers), ENV, h.deps);
    assert.equal(res.status, 401);
    assert.equal(h.calls.length, 0);
  }
  const h = harness({ user: null });
  const res = await handle(req({ messages: [] }), ENV, h.deps);
  assert.equal(res.status, 401);
  assert.ok(!h.calls.some((c) => c.url.includes("anthropic")));
});

test("anonymous Supabase users are refused", async () => {
  const h = harness({ user: { id: USER, is_anonymous: true } });
  const res = await handle(req({ messages: [] }), ENV, h.deps);
  assert.equal(res.status, 401);
});

test("authenticated request is forwarded with the pinned model and the server key", async () => {
  const h = harness({});
  const res = await handle(
    req(
      {
        model: "claude-opus-5-5",
        max_tokens: 999999,
        temperature: 1,
        messages: [{ role: "user", content: "hi" }],
      },
      {
        authorization: `Bearer ${JWT}`,
        "x-timbre-feature": "enhance",
        "anthropic-beta": "computer-use-2025-01-24,pdfs-2024-09-25",
      },
    ),
    ENV,
    h.deps,
  );
  assert.equal(res.status, 200);
  const call = h.calls.find(
    (c) => c.url === "https://api.anthropic.com/v1/messages",
  )!;
  const sent = JSON.parse(String(call.init!.body));
  assert.equal(sent.model, HAIKU_MODEL);
  assert.equal(sent.max_tokens, MAX_OUTPUT_TOKENS);
  assert.equal(sent.temperature, undefined);
  const headers = call.init!.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], "test-anthropic");
  assert.equal(headers["anthropic-beta"], "pdfs-2024-09-25");
  await Promise.all(h.pending);
  assert.deepEqual(ledgerRows(h.calls), [
    {
      user_id: USER,
      model: HAIKU_MODEL,
      feature: "enhance",
      input_tokens: 12,
      output_tokens: 34,
      status: 200,
    },
  ]);
});

test("ledger rows and logs never contain prompt or output text", async () => {
  const h = harness({});
  await handle(
    req({ messages: [{ role: "user", content: "PRIVATE PROMPT" }] }),
    ENV,
    h.deps,
  );
  await Promise.all(h.pending);
  const stored = JSON.stringify(ledgerRows(h.calls)) + h.logs.join("\n");
  assert.ok(!stored.includes("PRIVATE PROMPT"));
  assert.ok(!stored.includes("SECRET MEETING TEXT"));
});

test("quota, rate limit and kill switch refuse before calling Anthropic", async () => {
  const cases: [Record<string, unknown>, number, string][] = [
    [
      { ok: false, reason: "quota", used: 250010, limit: 250000 },
      429,
      "quota_exceeded",
    ],
    [{ ok: false, reason: "rate" }, 429, "rate_limited"],
    [{ ok: false, reason: "disabled" }, 503, "proxy_disabled"],
  ];
  for (const [admission, status, type] of cases) {
    const h = harness({ admission });
    const res = await handle(req({ messages: [] }), ENV, h.deps);
    assert.equal(res.status, status);
    assert.equal((await res.json()).error.type, type);
    assert.ok(!h.calls.some((c) => c.url.includes("anthropic")));
  }
});

test("streamed responses are passed through and metered from usage events only", async () => {
  const events = [
    'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":100,"cache_read_input_tokens":5,"output_tokens":1}}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"STREAMED SECRET"}}\n\n',
    'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":42}}\n\n',
  ];
  const h = harness({
    upstream: () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const e of events) c.enqueue(new TextEncoder().encode(e));
            c.close();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  });
  const res = await handle(
    req(
      { stream: true, messages: [] },
      { authorization: `Bearer ${JWT}`, "x-timbre-feature": "ask" },
    ),
    ENV,
    h.deps,
  );
  assert.equal(await res.text(), events.join(""));
  await Promise.all(h.pending);
  const [row] = ledgerRows(h.calls);
  assert.equal(row.input_tokens, 105);
  assert.equal(row.output_tokens, 42);
  assert.equal(row.feature, "ask");
});

test("cancelling the client stream still records usage", async () => {
  const h = harness({
    upstream: () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(
              new TextEncoder().encode(
                'data: {"type":"message_start","message":{"usage":{"input_tokens":7,"output_tokens":0}}}\n',
              ),
            );
            c.enqueue(
              new TextEncoder().encode(
                'data: {"type":"message_delta","usage":{"output_tokens":9}}\n',
              ),
            );
            c.close();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  });
  const res = await handle(req({ stream: true, messages: [] }), ENV, h.deps);
  await res.body!.cancel();
  await Promise.all(h.pending);
  const [row] = ledgerRows(h.calls);
  assert.equal(row.input_tokens + row.output_tokens, 16);
});

test("helpers", () => {
  assert.equal(routePath("/ai-proxy/v1/messages"), "/v1/messages");
  assert.equal(
    routePath("/functions/v1/ai-proxy/v1/messages/count_tokens"),
    "/v1/messages/count_tokens",
  );
  assert.equal(routePath("/ai-proxy/v1/complete"), null);
  assert.equal(bearerToken(`Bearer ${JWT}`), JWT);
  assert.equal(bearerToken("Bearer sb_secret_x"), null);
  assert.equal(featureOf("enhance"), "enhance");
  assert.equal(featureOf("DROP TABLE"), "other");
  assert.deepEqual(prepareBody("/v1/messages", "[]", null), {
    error: "The request body must be a JSON object.",
  });
  const tap = new SseUsageTap();
  tap.push(
    new TextEncoder().encode(
      'data: {"type":"message_start","message":{"usage":{"input_tokens":3,"output_tokens":0}}}\n',
    ),
  );
  assert.deepEqual(tap.usage, { input: 3, output: 0 });
});
