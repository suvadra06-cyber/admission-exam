-- Update 7 (version 6): AI practice papers for examinees.
-- Any signed-in person may ask the AI for a new practice paper, a few times a day.
-- Run once in the SQL editor. Safe to run again.

alter table public.ex_settings add column if not exists ai_practice_limit int not null default 10
  check (ai_practice_limit between 0 and 200);

create table if not exists public.ex_ai_practice_usage (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null default (now() at time zone 'Asia/Dhaka')::date,
  uses     int  not null default 0,
  primary key (user_id, day)
);
alter table public.ex_ai_practice_usage enable row level security;
revoke all on public.ex_ai_practice_usage from anon, authenticated;

create or replace function public.ex_ai_practice_use()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_set  public.ex_settings;
  v_day  date := (now() at time zone 'Asia/Dhaka')::date;
  v_mine int;
  v_all  int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into v_set from public.ex_settings where id = 1;
  select coalesce(sum(uses), 0) into v_all from public.ex_ai_usage where day = v_day;
  v_all := v_all + coalesce((select sum(uses) from public.ex_ai_practice_usage where day = v_day), 0);
  select uses into v_mine from public.ex_ai_practice_usage where day = v_day and user_id = auth.uid();
  v_mine := coalesce(v_mine, 0);
  if v_all >= v_set.ai_site_limit then raise exception 'The AI has reached today''s limit for the whole site. It resets at midnight.'; end if;
  if v_mine >= v_set.ai_practice_limit and not public.ex_is_owner() then
    raise exception 'You have made % AI papers today, which is the daily limit. It resets at midnight.', v_mine;
  end if;
  insert into public.ex_ai_practice_usage (user_id, day, uses) values (auth.uid(), v_day, 1)
  on conflict (user_id, day) do update set uses = public.ex_ai_practice_usage.uses + 1;
  return jsonb_build_object('used_today', v_mine + 1, 'limit', v_set.ai_practice_limit);
end $$;
revoke execute on function public.ex_ai_practice_use() from public, anon;
grant execute on function public.ex_ai_practice_use() to authenticated;
