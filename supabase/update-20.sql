-- Nirnayok 8.3.0: push notifications that reach a phone even when the app is closed.
-- ex_push_subs: one row per phone or browser that said yes. ex_push_queue: what is waiting to be sent.
-- The edge function "push" sends the queue; this file decides what gets queued:
--   a new community post -> that community's members (not the writer)
--   a remark from a teacher -> that student
--   an owner announcement -> everyone who turned notifications on
--   a new Disha AI model test going live -> everyone (the English twin does not send a second one)
--   ex_push_test() -> only the person who taps "test"

create table if not exists public.ex_push_keys (
  id          int primary key check (id = 1),
  public_key  text not null,
  private_jwk jsonb not null,
  created_at  timestamptz not null default now()
);
alter table public.ex_push_keys enable row level security;   -- no policies: only the service role reads it
revoke all on public.ex_push_keys from anon, authenticated;

create table if not exists public.ex_push_subs (
  endpoint   text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  user_id    uuid not null references auth.users(id) on delete cascade,
  p256dh     text not null check (length(p256dh) between 60 and 120),
  auth       text not null check (length(auth) between 16 and 40),
  created_at timestamptz not null default now()
);
create index if not exists ex_push_subs_user on public.ex_push_subs (user_id);
alter table public.ex_push_subs enable row level security;
revoke all on public.ex_push_subs from anon, authenticated;

create table if not exists public.ex_push_queue (
  id         bigserial primary key,
  user_id    uuid references auth.users(id) on delete cascade,   -- null: everyone
  title      text not null,
  body       text,
  url        text,
  tag        text,
  created_at timestamptz not null default now(),
  taken_at   timestamptz
);
create index if not exists ex_push_queue_open on public.ex_push_queue (id) where taken_at is null;
alter table public.ex_push_queue enable row level security;
revoke all on public.ex_push_queue from anon, authenticated;

-- The browser saves its subscription (a phone moving to another account moves with it).
create or replace function public.ex_push_save(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into ex_push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;

create or replace function public.ex_push_drop(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from ex_push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- How many of my phones and browsers get notifications.
create or replace function public.ex_push_mine()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from ex_push_subs where user_id = auth.uid();
$$;

-- A test notification to myself only, at most one a minute.
create or replace function public.ex_push_test()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if exists (select 1 from ex_push_queue where user_id = auth.uid() and tag = 'test' and created_at > now() - interval '1 minute') then
    raise exception 'এক মিনিট পরে আবার চেষ্টা করুন';
  end if;
  insert into ex_push_queue (user_id, title, body, url, tag)
    values (auth.uid(), 'নির্ণায়ক', 'নোটিফিকেশন চালু আছে। নতুন পরীক্ষা ও বার্তা এখানে আসবে।', 'index.html', 'test');
end $$;

-- The edge function takes up to 50 waiting messages at a time; skip locked so two runs never take the same one.
create or replace function public.ex_push_claim()
returns setof public.ex_push_queue language sql security definer set search_path = public as $$
  update ex_push_queue q set taken_at = now()
    where q.id in (select id from ex_push_queue where taken_at is null and created_at > now() - interval '1 day' order by id limit 50 for update skip locked)
    returning q.*;
$$;

revoke all on function public.ex_push_save(text, text, text), public.ex_push_drop(text), public.ex_push_mine(), public.ex_push_test(), public.ex_push_claim() from public, anon;
grant execute on function public.ex_push_save(text, text, text), public.ex_push_drop(text), public.ex_push_mine(), public.ex_push_test() to authenticated;
grant execute on function public.ex_push_claim() to service_role;

-- Whenever something is queued, wake the edge function once for the whole statement.
create or replace function public.ex_push_kick()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(url := 'https://momqgnhkbgkcgirhltmj.supabase.co/functions/v1/push',
    headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 20000);
  return null;
end $$;
drop trigger if exists ex_push_kick on public.ex_push_queue;
create trigger ex_push_kick after insert on public.ex_push_queue for each statement execute function public.ex_push_kick();

-- A new post in a community.
create or replace function public.ex_push_on_post()
returns trigger language plpgsql security definer set search_path = public as $$
declare cname text;
begin
  select name into cname from ex_communities where id = new.community_id;
  insert into ex_push_queue (user_id, title, body, url, tag)
    select m.user_id, coalesce(cname, 'কমিউনিটি'), left(new.title, 140), format('community.html?id=%s', new.community_id), 'post-' || new.community_id
    from ex_members m join ex_push_subs s on s.user_id = m.user_id
    where m.community_id = new.community_id and m.user_id is distinct from new.created_by
    group by m.user_id;
  return null;
end $$;
drop trigger if exists ex_push_on_post on public.ex_posts;
create trigger ex_push_on_post after insert on public.ex_posts for each row execute function public.ex_push_on_post();

-- A remark to a student.
create or replace function public.ex_push_on_remark()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ex_push_subs where user_id = new.user_id) then
    insert into ex_push_queue (user_id, title, body, url, tag)
      values (new.user_id, 'নতুন মন্তব্য', left(new.body, 140), 'me.html#remarks', 'remark');
  end if;
  return null;
end $$;
drop trigger if exists ex_push_on_remark on public.ex_remarks;
create trigger ex_push_on_remark after insert on public.ex_remarks for each row execute function public.ex_push_on_remark();

-- An announcement from the owner.
create or replace function public.ex_push_on_announce()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.active then
    insert into ex_push_queue (user_id, title, body, url, tag) values (null, left(new.title, 140), left(new.body, 140), 'index.html', 'announce');
  end if;
  return null;
end $$;
drop trigger if exists ex_push_on_announce on public.ex_announcements;
create trigger ex_push_on_announce after insert on public.ex_announcements for each row execute function public.ex_push_on_announce();

-- A Disha AI model test goes live (the Bangla one; its English twin ends in -en).
create or replace function public.ex_push_on_mt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.origin = 'ai' and new.live and new.id not like '%-en'
     and (tg_op = 'INSERT' or not coalesce(old.live, false)) then
    insert into ex_push_queue (user_id, title, body, url, tag)
      values (null, 'নতুন Disha AI মডেল টেস্ট', new.label || ' এখন দেওয়া যাবে', format('practice.html?set=%s', new.id), 'mt');
  end if;
  return null;
end $$;
drop trigger if exists ex_push_on_mt on public.ex_bank_sets;
create trigger ex_push_on_mt after insert or update of live on public.ex_bank_sets for each row execute function public.ex_push_on_mt();

-- Old queue rows are cleared once a day.
select cron.unschedule('nirnayok-push-clean') where exists (select 1 from cron.job where jobname = 'nirnayok-push-clean');
select cron.schedule('nirnayok-push-clean', '17 3 * * *', $cron$ delete from public.ex_push_queue where created_at < now() - interval '7 days'; $cron$);

select 'push ready' as status, (select count(*) from ex_push_subs) as subscribers;
