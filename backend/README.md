# Timbre beta backend

Our own Supabase project ("Notes", Canada Central). It provides only:

1. **Accounts** (Supabase Auth, email and password), used for Timbre AI.
2. **The AI proxy** (`supabase/functions/ai-proxy`): the only server-side AI
   entry point. It holds our Anthropic key as a function secret, accepts only
   signed-in users, pins the model to the desktop gateway's Haiku id, and
   enforces the kill switch, the monthly quota and rate limits before every
   call. It is a pass-through: no prompt, transcript or AI output is stored or
   logged. The usage ledger keeps time, feature, model and token counts only.

Note sync is out of scope. The repo's top-level `supabase/` folder is
upstream's and is never deployed to this project.

## Files

- `supabase/.env.local` (gitignored): project URL, publishable key, secret
  key, access token. Never commit it or paste its values anywhere.
- `supabase/migrations/`: our schema only (`ai_proxy_settings`,
  `ai_user_quotas`, `ai_usage_ledger`, `ai_rate_windows`, `ai_proxy_admit`).
- `supabase/functions/ai-proxy/`: `proxy.ts` (logic, tested with Node) and
  `index.ts` (Deno entry).

## Commands

```bash
node --test --experimental-strip-types backend/supabase/functions/ai-proxy/proxy.test.ts
node backend/deploy.mjs                     # migrations + secret + function
node backend/deploy.mjs --sql "select enabled from public.ai_proxy_settings"
backend/with-env.sh <build command>         # desktop build with sign-in + proxy
```

## Operating it

- **Kill switch:** `update public.ai_proxy_settings set enabled = false;`
  (true to turn back on). Takes effect on the next request.
- **One user's monthly limit:** `insert into public.ai_user_quotas (user_id,
  monthly_token_limit) values ('<uuid>', 500000) on conflict (user_id) do
  update set monthly_token_limit = excluded.monthly_token_limit;`
- **Defaults:** 250,000 tokens per user per month, 10 requests per minute,
  60,000 tokens per hour (`ai_proxy_settings`).
- **Anthropic key:** set by you in the dashboard (Edge Functions > Secrets,
  name `ANTHROPIC_API_KEY`). The deploy script only reports whether it exists.
