-- 9.2.0: students can delete notifications. One row per hidden item, and a "cleared" time for "delete all".
-- ex_inbox now gives each item an id (md5 of kind, link and time), so the app can hide that one item.
create table if not exists public.ex_inbox_hidden (
  user_id uuid not null references auth.users(id) on delete cascade,
  item text not null,
  at timestamptz not null default now(),
  primary key (user_id, item)
);
alter table public.ex_inbox_hidden enable row level security;
revoke all on public.ex_inbox_hidden from anon, authenticated;
alter table public.ex_inbox_seen add column if not exists cleared_at timestamptz;

create or replace function public.ex_inbox(p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); since timestamptz := now() - interval '30 days'; seen timestamptz; cleared timestamptz; items jsonb;
begin
  if me is null then return jsonb_build_object('unread', 0, 'items', jsonb_build_array()); end if;
  select s.seen_at, s.cleared_at into seen, cleared from ex_inbox_seen s where s.user_id = me;
  -- a new account starts from when it joined, so it does not open to a month of old news
  if seen is null then select coalesce(p.created_at, now() - interval '3 days') into seen from ex_profiles p where p.id = me; end if;
  seen := coalesce(seen, now() - interval '3 days');
  if cleared is not null and cleared > since then since := cleared; end if;
  with x as (
    select 'notice' k, a.title t, left(a.body, 160) b, 'index.html' u, a.created_at ts
      from ex_announcements a where a.active and a.created_at > since
    union all
    select case when e.live then 'live' else 'exam' end, e.title,
           case when e.live and e.starts_at is not null then 'শুরু ' || to_char(e.starts_at at time zone 'Asia/Dhaka', 'DD Mon, HH12:MI AM') else 'এখন দেওয়া যাবে' end,
           case when e.visibility = 'community' then format('join.html?c=%s', e.share_code) else format('exam.html?id=%s', e.id) end,
           coalesce(e.published_at, e.created_at)
      from ex_exams e
     where e.status = 'published' and coalesce(e.published_at, e.created_at) > since and e.created_by is distinct from me
       and (e.visibility = 'public' or (e.visibility = 'community' and exists (select 1 from ex_members m where m.community_id = e.community_id and m.user_id = me)))
    union all
    select 'mt', s.label, case s.uni when 'jnu' then 'JnU' when 'agri' then 'কৃষি গুচ্ছ' else upper(s.uni) end || case when s.origin = 'ai' then ' · Disha AI মডেল টেস্ট' else ' · মডেল টেস্ট' end, format('practice.html?set=%s', s.id), s.created_at
      from ex_bank_sets s where (s.origin = 'ai' or s.id ~ '(^|-)(final|model|mt)(-|$)') and s.live and s.id not like '%-en' and s.created_at > since
    union all
    select 'bank', case when count(*) = 1 then min(s.label) else count(*) || 'টি নতুন প্রশ্নপত্র' end,
           case when count(*) = 1 then 'নতুন প্রশ্নপত্র' else string_agg(s.label, ', ' order by s.label) end,
           case when count(*) = 1 then format('practice.html?set=%s', min(s.id)) else 'practice.html' end, max(s.created_at)
      from ex_bank_sets s where coalesce(s.origin, '') <> 'ai' and s.id !~ '(^|-)(final|model|mt)(-|$)' and s.live and s.id not like '%-en' and s.created_at > since
     group by (s.created_at at time zone 'Asia/Dhaka')::date
    union all
    select 'post', p.title, c.name, format('community.html?id=%s', p.community_id), p.created_at
      from ex_posts p join ex_members m on m.community_id = p.community_id and m.user_id = me join ex_communities c on c.id = p.community_id
     where p.created_at > since and p.created_by is distinct from me
    union all
    select 'remark', 'নতুন মন্তব্য', left(r.body, 160), 'me.html#remarks', r.created_at
      from ex_remarks r where r.user_id = me and r.created_at > since
  ), y as (
    select x.*, md5(x.k || '|' || x.u || '|' || x.ts::text) id from x
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'k', k, 't', t, 'b', left(b, 200), 'u', u, 'at', ts, 'new', ts > seen) order by ts desc), jsonb_build_array())
    into items from (select * from y where not exists (select 1 from ex_inbox_hidden hd where hd.user_id = me and hd.item = y.id)
                      order by ts desc limit greatest(1, least(coalesce(p_limit, 30), 60))) z;
  return jsonb_build_object('unread', (select count(*) from jsonb_array_elements(items) i where (i->>'new')::boolean), 'items', items);
end $$;

create or replace function public.ex_inbox_hide(p_id text) returns void language sql security definer set search_path = public as $$
  insert into ex_inbox_hidden (user_id, item) select auth.uid(), left(p_id, 64) where auth.uid() is not null and coalesce(p_id, '') <> ''
    on conflict do nothing;
$$;
create or replace function public.ex_inbox_clear() returns void language sql security definer set search_path = public as $$
  insert into ex_inbox_seen (user_id, seen_at, cleared_at) select auth.uid(), now(), now() where auth.uid() is not null
    on conflict (user_id) do update set seen_at = now(), cleared_at = now();
$$;
revoke execute on function public.ex_inbox(int), public.ex_inbox_hide(text), public.ex_inbox_clear() from public, anon;
grant execute on function public.ex_inbox(int), public.ex_inbox_hide(text), public.ex_inbox_clear() to authenticated;
-- old hidden rows go after 45 days (the list only reaches back 30)
delete from public.ex_inbox_hidden where at < now() - interval '45 days';
