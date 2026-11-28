-- Timbre AI proxy: kill switch and limits, per-user quota overrides, usage
-- ledger, and per-minute / per-hour rate windows.
--
-- The ledger holds metadata and token counts ONLY. No prompt, transcript or
-- AI output is stored anywhere on the server (the proxy is a pass-through).
--
-- Only the ai-proxy Edge Function (server-side, secret key) writes these
-- tables. Signed-in users can read their own ledger rows and nothing else.

-- One-row settings table. `enabled` is the kill switch for everyone.
create table public.ai_proxy_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  default_monthly_token_limit integer not null default 250000
    check (default_monthly_token_limit >= 0),
  -- A runaway client hits these long before it can use a month's budget.
  requests_per_minute integer not null default 10
    check (requests_per_minute between 1 and 600),
  hourly_token_limit integer not null default 60000
    check (hourly_token_limit >= 0),
  updated_at timestamptz not null default now()
);

insert into public.ai_proxy_settings (id) values (true);

-- Per-user override of the monthly limit. No row = the default above.
create table public.ai_user_quotas (
  user_id uuid primary key references auth.users (id) on delete cascade,
  monthly_token_limit integer not null check (monthly_token_limit >= 0),
  updated_at timestamptz not null default now()
);

create table public.ai_usage_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  model text not null check (char_length(model) <= 64),
  feature text not null check (feature ~ '^[a-z_]{1,32}$'),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  -- HTTP status the proxy returned to the app.
  status smallint not null
);

create index ai_usage_ledger_user_time on public.ai_usage_ledger (user_id, created_at);

create table public.ai_rate_windows (
  user_id uuid not null references auth.users (id) on delete cascade,
  window_start timestamptz not null,
  requests integer not null default 0,
  primary key (user_id, window_start)
);

alter table public.ai_proxy_settings enable row level security;
alter table public.ai_user_quotas enable row level security;
alter table public.ai_usage_ledger enable row level security;
alter table public.ai_rate_windows enable row level security;

-- The only client-facing policy: read your own usage rows.
create policy "Users read their own AI usage"
  on public.ai_usage_ledger
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Defence in depth on top of RLS: clients get no write access at all.
revoke all on public.ai_proxy_settings from anon, authenticated;
revoke all on public.ai_user_quotas from anon, authenticated;
revoke all on public.ai_rate_windows from anon, authenticated;
revoke all on public.ai_usage_ledger from anon;
revoke insert, update, delete, truncate on public.ai_usage_ledger from authenticated;

-- Admission check run by the proxy BEFORE every Anthropic call:
-- kill switch, monthly quota, hourly token cap, per-minute request cap.
create function public.ai_proxy_admit(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ai_proxy_settings%rowtype;
  v_limit integer;
  v_month_used bigint;
  v_hour_used bigint;
  v_window timestamptz := date_trunc('minute', now());
  v_requests integer;
begin
  select * into s from public.ai_proxy_settings where id;
  if not found or not s.enabled then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;

  select monthly_token_limit into v_limit
    from public.ai_user_quotas where user_id = p_user_id;
  v_limit := coalesce(v_limit, s.default_monthly_token_limit);

  select coalesce(sum(input_tokens + output_tokens), 0) into v_month_used
    from public.ai_usage_ledger
    where user_id = p_user_id
      and created_at >= date_trunc('month', now(), 'UTC');
  if v_month_used >= v_limit then
    return jsonb_build_object(
      'ok', false, 'reason', 'quota', 'used', v_month_used, 'limit', v_limit);
  end if;

  select coalesce(sum(input_tokens + output_tokens), 0) into v_hour_used
    from public.ai_usage_ledger
    where user_id = p_user_id
      and created_at >= now() - interval '1 hour';
  if v_hour_used >= s.hourly_token_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate');
  end if;

  insert into public.ai_rate_windows as w (user_id, window_start, requests)
    values (p_user_id, v_window, 1)
    on conflict (user_id, window_start)
      do update set requests = w.requests + 1
    returning requests into v_requests;

  delete from public.ai_rate_windows
    where user_id = p_user_id and window_start < now() - interval '10 minutes';

  if v_requests > s.requests_per_minute then
    return jsonb_build_object('ok', false, 'reason', 'rate');
  end if;

  return jsonb_build_object('ok', true, 'used', v_month_used, 'limit', v_limit);
end;
$$;

revoke execute on function public.ai_proxy_admit(uuid) from public, anon, authenticated;
grant execute on function public.ai_proxy_admit(uuid) to service_role;
