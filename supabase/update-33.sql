-- 9.1.0: feature usage tracker, who is online now, the feedback card, and more university templates for new exams.
-- Written without square or curly brackets so it can be typed into the SQL editor as one line.

-- ---------------------------------------------------------------- feature usage
-- One row per day, feature and person, with how many times they used it that day. Kept for 180 days.
create table if not exists public.ex_usage (
  day     date not null default current_date,
  feature text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  n       int  not null default 1,
  primary key (day, feature, user_id)
);
alter table public.ex_usage enable row level security;
revoke all on public.ex_usage from anon, authenticated;

create or replace function public.ex_track(p_feature text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_feature is null or length(p_feature) > 40 or length(p_feature) = 0 then return; end if;
  if translate(p_feature, 'abcdefghijklmnopqrstuvwxyz0123456789_:.-', '') <> '' then return; end if;
  insert into ex_usage (day, feature, user_id) values (current_date, p_feature, auth.uid())
    on conflict (day, feature, user_id) do update set n = ex_usage.n + 1;
  if random() < 0.01 then delete from ex_usage where day < current_date - 180; end if;
end $$;

-- For admins: each feature's uses and the number of people who used it in the last p_days days,
-- and, per day, how many people opened the app at all.
create or replace function public.ex_usage_report(p_days int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := greatest(1, least(coalesce(p_days, 7), 180)); out jsonb;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select jsonb_build_object(
    'features', coalesce((select jsonb_agg(x order by x.uses desc) from (
        select feature, sum(n)::int as uses, count(distinct user_id)::int as people
        from ex_usage where day > current_date - d group by feature) x), jsonb_build_array()),
    'days', coalesce((select jsonb_agg(y order by y.day) from (
        select day, count(distinct user_id)::int as people, sum(n)::int as uses
        from ex_usage where day > current_date - d group by day) y), jsonb_build_array()),
    'people', (select count(distinct user_id)::int from ex_usage where day > current_date - d)) into out;
  return out;
end $$;

-- ---------------------------------------------------------------- online now
-- Each open page says "here" about once a minute while it is in view.
create table if not exists public.ex_online (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  page    text not null default ''
);
alter table public.ex_online enable row level security;
revoke all on public.ex_online from anon, authenticated;

create or replace function public.ex_here(p_page text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into ex_online (user_id, seen_at, page) values (auth.uid(), now(), left(coalesce(p_page, ''), 40))
    on conflict (user_id) do update set seen_at = now(), page = excluded.page;
end $$;

-- For admins: everyone seen in the last 3 minutes (online now), and how many were seen today.
create or replace function public.ex_online_now() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select jsonb_build_object(
    'now', coalesce((select jsonb_agg(jsonb_build_object('uid', o.user_id, 'name', coalesce(p.full_name, 'Unnamed'), 'avatar', p.avatar_url,
        'role', p.role, 'page', o.page, 'seen_at', o.seen_at,
        'sitting', exists (select 1 from ex_live l where l.user_id = o.user_id and l.deadline > now() and l.stopped_at is null)) order by o.seen_at desc)
      from ex_online o left join ex_profiles p on p.id = o.user_id where o.seen_at > now() - interval '3 minutes'), jsonb_build_array()),
    'today', (select count(*)::int from ex_online where seen_at > date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'),
    'week', (select count(*)::int from ex_online where seen_at > now() - interval '7 days')) into out;
  return out;
end $$;

-- ---------------------------------------------------------------- feedback
create table if not exists public.ex_feedback (
  id      bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  at      timestamptz not null default now(),
  topics  text not null default '',
  body    text not null default '',
  page    text not null default '',
  version text not null default ''
);
alter table public.ex_feedback enable row level security;
revoke all on public.ex_feedback from anon, authenticated;

create or replace function public.ex_feedback_send(p_topics text, p_body text, p_page text, p_version text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(btrim(p_topics), '') = '' and coalesce(btrim(p_body), '') = '' then raise exception 'Nothing to send'; end if;
  if (select count(*) from ex_feedback where user_id = auth.uid() and at > now() - interval '1 day') >= 5 then raise exception 'Too many today'; end if;
  insert into ex_feedback (user_id, topics, body, page, version)
    values (auth.uid(), left(coalesce(p_topics, ''), 300), left(coalesce(p_body, ''), 2000), left(coalesce(p_page, ''), 40), left(coalesce(p_version, ''), 20));
end $$;

create or replace function public.ex_feedback_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'at', f.at, 'topics', f.topics, 'body', f.body, 'page', f.page, 'version', f.version,
      'uid', f.user_id, 'name', coalesce(p.full_name, 'Unnamed'), 'avatar', p.avatar_url) order by f.at desc), jsonb_build_array()) into out
  from (select * from ex_feedback order by at desc limit 200) f left join ex_profiles p on p.id = f.user_id;
  return out;
end $$;

revoke execute on function public.ex_track(text), public.ex_usage_report(int), public.ex_here(text), public.ex_online_now(),
  public.ex_feedback_send(text, text, text, text), public.ex_feedback_list() from public, anon;
grant execute on function public.ex_track(text), public.ex_usage_report(int), public.ex_here(text), public.ex_online_now(),
  public.ex_feedback_send(text, text, text, text), public.ex_feedback_list() to authenticated;
