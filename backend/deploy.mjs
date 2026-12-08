#!/usr/bin/env node
// Deploys the Timbre beta backend to the Supabase project in
// backend/supabase/.env.local, through the Supabase Management API:
//   1. applies backend/supabase/migrations/*.sql not yet applied
//   2. stores the secret key as the function secret TIMBRE_SUPABASE_SECRET_KEY
//   3. deploys the ai-proxy Edge Function (verify_jwt = false; it checks the
//      user's token itself)
//
// Only files under backend/supabase are sent. The repo's top-level
// supabase/ folder is upstream's and is never touched.
//
// Secrets are read from the env file and sent only to api.supabase.com.
// They are never printed: output shows names, lengths and HTTP statuses.
//
// Usage: node backend/deploy.mjs [--sql "select ..."]   (--sql runs one
// admin query and prints the result rows, for checks like the kill switch)

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "supabase");

export function loadEnv(path = join(root, ".env.local")) {
  const env = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

const env = loadEnv();
const missing = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_ACCESS_TOKEN",
].filter((k) => !env[k]);
if (missing.length) {
  console.error(
    `Fill in ${missing.join(", ")} in backend/supabase/.env.local first.`,
  );
  process.exit(1);
}
const ref = new URL(env.SUPABASE_URL).hostname.split(".")[0];
const api = `https://api.supabase.com/v1/projects/${ref}`;
const auth = { authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` };

async function call(path, init = {}) {
  const res = await fetch(`${api}${path}`, {
    ...init,
    headers: { ...auth, ...init.headers },
  });
  const text = await res.text();
  if (!res.ok) {
    // Error bodies from the Management API don't contain our secrets, but
    // cap them anyway.
    throw new Error(
      `${init.method ?? "GET"} ${path} -> ${res.status}: ${text.slice(0, 300)}`,
    );
  }
  return text ? JSON.parse(text) : null;
}

const sql = (query) =>
  call("/database/query", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query }),
  });

const sqlFlag = process.argv.indexOf("--sql");
if (sqlFlag !== -1) {
  console.log(JSON.stringify(await sql(process.argv[sqlFlag + 1]), null, 2));
  process.exit(0);
}

// 1. Migrations, tracked in a small table of our own.
await sql(
  "create table if not exists public.timbre_migrations (name text primary key, applied_at timestamptz not null default now()); alter table public.timbre_migrations enable row level security; revoke all on public.timbre_migrations from anon, authenticated;",
);
const applied = new Set(
  (await sql("select name from public.timbre_migrations")).map((r) => r.name),
);
for (const file of readdirSync(join(root, "migrations"))
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  if (applied.has(file)) {
    console.log(`migration ${file}: already applied`);
    continue;
  }
  const body = readFileSync(join(root, "migrations", file), "utf8");
  await sql(
    `begin;\n${body}\ninsert into public.timbre_migrations (name) values ('${file.replace(/'/g, "''")}');\ncommit;`,
  );
  console.log(`migration ${file}: applied`);
}

// 2. Function secret (value never printed).
await call("/secrets", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify([
    { name: "TIMBRE_SUPABASE_SECRET_KEY", value: env.SUPABASE_SECRET_KEY },
  ]),
});
console.log(
  `secret TIMBRE_SUPABASE_SECRET_KEY: set (length ${env.SUPABASE_SECRET_KEY.length})`,
);
const names = (await call("/secrets")).map((s) => s.name);
console.log(
  `ANTHROPIC_API_KEY secret present: ${names.includes("ANTHROPIC_API_KEY")}`,
);

// 3. Edge Function.
const dir = join(root, "functions", "ai-proxy");
const form = new FormData();
form.append(
  "metadata",
  JSON.stringify({
    entrypoint_path: "index.ts",
    name: "ai-proxy",
    verify_jwt: false,
  }),
);
for (const name of ["index.ts", "proxy.ts"]) {
  form.append(
    "file",
    new Blob([readFileSync(join(dir, name))], {
      type: "application/typescript",
    }),
    name,
  );
}
const deployed = await call("/functions/deploy?slug=ai-proxy", {
  method: "POST",
  body: form,
});
console.log(
  `function ai-proxy: deployed, version ${deployed?.version ?? "?"}, status ${deployed?.status ?? "?"}`,
);
