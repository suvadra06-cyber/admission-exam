-- Update 3: the AI helper (Gemini) for examiners.
-- Run after update-2.sql. Safe to run again.
--
-- The helper itself is the Edge Function in supabase/functions/ai-helper.
-- It calls ex_ai_use() with the examiner's own sign-in, so only people who
-- may edit the exam can use it, and a daily limit protects the free Gemini quota.

alter table public.ex_settings add column if not exists ai_rules        text;
alter table public.ex_settings add column if not exists ai_daily_limit  int not null default 60 check (ai_daily_limit between 0 and 1000);
alter table public.ex_settings add column if not exists ai_site_limit   int not null default 400 check (ai_site_limit between 0 and 5000);

create table if not exists public.ex_ai_usage (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null default (now() at time zone 'Asia/Dhaka')::date,
  uses     int  not null default 0,
  primary key (user_id, day)
);
alter table public.ex_ai_usage enable row level security;
revoke all on public.ex_ai_usage from anon, authenticated;

-- Notes and good examples the helper reads (the "library"). Admins manage them.
create table if not exists public.ex_ai_notes (
  id          uuid primary key default gen_random_uuid(),
  subject     text,                      -- e.g. physics, chemistry; null = every subject
  title       text not null,
  body        text not null,
  active      boolean not null default true,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.ex_ai_notes enable row level security;
drop policy if exists ex_ai_notes_admin on public.ex_ai_notes;
create policy ex_ai_notes_admin on public.ex_ai_notes for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());
grant select, insert, update, delete on public.ex_ai_notes to authenticated;

-- Called by the Edge Function before each Gemini request.
-- Checks the caller may edit the exam, counts the use, and returns the house rules and notes.
create or replace function public.ex_ai_use(p_exam uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_set  public.ex_settings;
  v_day  date := (now() at time zone 'Asia/Dhaka')::date;
  v_mine int;
  v_all  int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.ex_can_edit_exam(p_exam) then raise exception 'Not your exam'; end if;
  select * into v_set from public.ex_settings where id = 1;
  select coalesce(sum(uses), 0) into v_all from public.ex_ai_usage where day = v_day;
  select coalesce(uses, 0) into v_mine from public.ex_ai_usage where day = v_day and user_id = auth.uid();
  v_mine := coalesce(v_mine, 0);
  if v_all >= v_set.ai_site_limit then raise exception 'The AI helper has reached today''s limit for the whole site. It resets at midnight.'; end if;
  if v_mine >= v_set.ai_daily_limit and not public.ex_is_owner() then
    raise exception 'You have used the AI helper % times today, which is the daily limit. It resets at midnight.', v_mine;
  end if;
  insert into public.ex_ai_usage (user_id, day, uses) values (auth.uid(), v_day, 1)
  on conflict (user_id, day) do update set uses = public.ex_ai_usage.uses + 1;
  return jsonb_build_object(
    'rules', v_set.ai_rules,
    'notes', coalesce((select jsonb_agg(jsonb_build_object('subject', n.subject, 'title', n.title, 'body', left(n.body, 4000)) order by n.created_at)
                         from (select * from public.ex_ai_notes where active order by created_at desc limit 12) n), '[]'::jsonb),
    'used_today', v_mine + 1,
    'limit', v_set.ai_daily_limit);
end $$;
revoke execute on function public.ex_ai_use(uuid) from public, anon;
grant execute on function public.ex_ai_use(uuid) to authenticated;

-- Admin panel: read and change the helper's settings.
create or replace function public.ex_ai_settings_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return (select jsonb_build_object('rules', ai_rules, 'daily_limit', ai_daily_limit, 'site_limit', ai_site_limit,
            'used_today', (select coalesce(sum(uses), 0) from public.ex_ai_usage where day = (now() at time zone 'Asia/Dhaka')::date))
          from public.ex_settings where id = 1);
end $$;
revoke execute on function public.ex_ai_settings_get() from public, anon;
grant execute on function public.ex_ai_settings_get() to authenticated;

create or replace function public.ex_ai_settings_set(p_rules text, p_daily int, p_site int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  if (p_daily is not null or p_site is not null) and not public.ex_is_owner() then
    raise exception 'Only the owner can change the AI limits';
  end if;
  update public.ex_settings set
    ai_rules = left(nullif(trim(p_rules), ''), 6000),
    ai_daily_limit = coalesce(p_daily, ai_daily_limit),
    ai_site_limit = coalesce(p_site, ai_site_limit),
    updated_at = now()
  where id = 1;
  perform public.ex_log('ai_settings', null, null);
end $$;
revoke execute on function public.ex_ai_settings_set(text, int, int) from public, anon;
grant execute on function public.ex_ai_settings_set(text, int, int) to authenticated;
