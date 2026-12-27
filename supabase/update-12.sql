-- Othoi 7.9.1: owner controls. A page for each student, resetting an attempt, exporting all marks,
-- one remark to every student, premium for anyone, "came to the site" in the activity feed,
-- and reports or question requests from students to the admin panel.
-- Safe to run more than once.

-- ================================================================ activity: two new kinds
alter table public.ex_activity drop constraint if exists ex_activity_kind_check;
alter table public.ex_activity add constraint ex_activity_kind_check check (kind in ('signup', 'login', 'visit', 'exam', 'practice', 'report'));
alter table public.ex_activity add column if not exists ref uuid;   -- a report's id, so the feed can open it
create index if not exists ex_activity_user on public.ex_activity (user_id, at desc);

-- Once per tab, a signed-in person's page calls this; at most one "came to the site" line per 30 minutes per person.
create or replace function public.ex_ping()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if exists (select 1 from ex_activity where user_id = auth.uid() and kind in ('visit', 'login', 'signup') and at > now() - interval '30 minutes') then return; end if;
  perform public.ex_log_activity('visit', auth.uid());
end $$;

-- The bell counts everything the owner hasn't opened yet.
create or replace function public.ex_owner_unseen()
returns int language sql stable security definer set search_path = public as $$
  select case when public.ex_is_owner() then (select count(*)::int from ex_activity where not seen) else 0 end;
$$;

drop function if exists public.ex_owner_activity(int, text);
create or replace function public.ex_owner_activity(p_limit int default 100, p_kind text default null)
returns table (id bigint, kind text, user_id uuid, name text, email text, avatar text, title text, score numeric, full_marks numeric, at timestamptz, seen boolean, ref uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  return query select a.id, a.kind, a.user_id, coalesce(p.full_name, a.guest), p.email, p.avatar_url, a.title, a.score, a.full_marks, a.at, a.seen, a.ref
    from ex_activity a left join ex_profiles p on p.id = a.user_id
   where p_kind is null or a.kind = p_kind order by a.at desc limit least(greatest(p_limit, 1), 500);
end $$;

-- What happened before the feed existed (sign-ups, exams, practice), already marked as seen.
insert into public.ex_activity (kind, user_id, at, seen)
select 'signup', p.id, p.created_at, true from public.ex_profiles p
 where coalesce(p.role, '') <> 'owner'
   and not exists (select 1 from public.ex_activity x where x.kind = 'signup' and x.user_id = p.id);
insert into public.ex_activity (kind, user_id, guest, title, score, at, seen)
select 'exam', a.user_id, left(a.guest_name, 80), left(e.title, 200), a.score, a.finished_at, true
  from public.ex_attempts a join public.ex_exams e on e.id = a.exam_id left join public.ex_profiles p on p.id = a.user_id
 where a.finished_at is not null and coalesce(p.role, '') <> 'owner'
   and not exists (select 1 from public.ex_activity x where x.kind = 'exam' and x.user_id is not distinct from a.user_id and x.at = a.finished_at);
insert into public.ex_activity (kind, user_id, title, score, full_marks, at, seen)
select 'practice', x.user_id, left(x.title, 200), x.score, x.full_marks, x.at, true
  from public.ex_practice x left join public.ex_profiles p on p.id = x.user_id
 where coalesce(p.role, '') <> 'owner'
   and not exists (select 1 from public.ex_activity y where y.kind = 'practice' and y.user_id = x.user_id and y.at = x.at);

-- ================================================================ one student's page (owner and admins)
create or replace function public.ex_owner_student(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from ex_profiles where id = p_user) then raise exception 'No such student'; end if;
  select jsonb_build_object(
    'profile', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'email', p.email, 'avatar_url', p.avatar_url, 'role', p.role,
        'premium', p.premium, 'suspended', p.suspended, 'suspended_reason', p.suspended_reason, 'created_at', p.created_at,
        'last_sign_in_at', (select u.last_sign_in_at from auth.users u where u.id = p.id),
        'last_seen', (select max(at) from ex_activity where user_id = p.id))
       from ex_profiles p where p.id = p_user),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'exam_id', a.exam_id, 'title', e.title, 'score', a.score,
        'full_marks', (select count(*) from ex_questions q where q.exam_id = e.id and q.section_key = any (a.sections)) * e.marks_correct,
        'correct', a.correct, 'wrong', a.wrong, 'skipped', a.skipped, 'started_at', a.started_at, 'finished_at', a.finished_at,
        'tab_switches', a.tab_switches) order by a.started_at desc)
       from ex_attempts a join ex_exams e on e.id = a.exam_id where a.user_id = p_user), '[]'),
    'practice', coalesce((select jsonb_agg(jsonb_build_object('title', x.title, 'kind', x.kind, 'score', x.score, 'full_marks', x.full_marks,
        'right', x.right_n, 'wrong', x.wrong_n, 'skip', x.skip_n, 'at', x.at) order by x.at desc)
       from (select * from ex_practice where user_id = p_user order by at desc limit 300) x), '[]'),
    'remarks', coalesce((select jsonb_agg(jsonb_build_object('body', r.body, 'at', r.created_at, 'read_at', r.read_at, 'by', b.full_name) order by r.created_at desc)
       from (select * from ex_remarks where user_id = p_user order by created_at desc limit 100) r left join ex_profiles b on b.id = r.created_by), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'body', r.body, 'status', r.status, 'at', r.created_at) order by r.created_at desc)
       from ex_reports r where r.user_id = p_user), '[]'),
    'activity', case when public.ex_is_owner() then coalesce((select jsonb_agg(jsonb_build_object('kind', a.kind, 'title', a.title, 'at', a.at) order by a.at desc)
       from (select * from ex_activity where user_id = p_user order by at desc limit 40) a), '[]') else '[]'::jsonb end)
  into v;
  return v;
end $$;

-- ================================================================ reset an attempt, so the student can sit the exam again
-- Deletes the attempt and its answers for good. Owner, admins, or the examiner who made the exam.
create or replace function public.ex_reset_attempt(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.ex_attempts; t text;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found then raise exception 'This attempt is already gone'; end if;
  if not public.ex_can_edit_exam(a.exam_id) then raise exception 'Not your exam'; end if;
  select title into t from ex_exams where id = a.exam_id;
  delete from ex_attempts where id = p_attempt;
  perform public.ex_log('reset_attempt', a.user_id, jsonb_build_object('exam', t, 'score', a.score));
end $$;

-- ================================================================ every mark on the site, for a spreadsheet
create or replace function public.ex_admin_marks_export()
returns table (name text, email text, role text, kind text, title text, score numeric, full_marks numeric, correct int, wrong int, skipped int, at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query select * from (
    select coalesce(p.full_name, a.guest_name), p.email, coalesce(p.role, 'guest'), 'exam'::text, e.title, a.score,
           (select count(*) from ex_questions q where q.exam_id = e.id and q.section_key = any (a.sections)) * e.marks_correct,
           a.correct, a.wrong, a.skipped, a.finished_at
      from ex_attempts a join ex_exams e on e.id = a.exam_id left join ex_profiles p on p.id = a.user_id where a.finished_at is not null
    union all
    select p.full_name, p.email, p.role, 'practice', x.title, x.score, x.full_marks, x.right_n, x.wrong_n, x.skip_n, x.at
      from ex_practice x join ex_profiles p on p.id = x.user_id) t
   order by 11 desc limit 20000;
end $$;

-- ================================================================ one remark to every student
create or replace function public.ex_owner_broadcast(p_body text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  if length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'Write a remark first'; end if;
  insert into ex_remarks (user_id, attempt_id, body)
  select p.id, null, btrim(p_body) from ex_profiles p where coalesce(p.role, 'examinee') = 'examinee' and not coalesce(p.suspended, false);
  get diagnostics n = row_count;
  perform public.ex_log('broadcast', null, jsonb_build_object('students', n));
  return n;
end $$;
create or replace function public.ex_owner_student_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.ex_is_owner() then (select count(*)::int from ex_profiles where coalesce(role, 'examinee') = 'examinee' and not coalesce(suspended, false)) else 0 end;
$$;

-- ================================================================ reports and question requests
create table if not exists public.ex_reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('problem', 'request')),
  body        text not null check (length(btrim(body)) between 3 and 2000),
  page        text,
  status      text not null default 'open' check (status in ('open', 'done')),
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_by     uuid references auth.users(id) on delete set null
);
create index if not exists ex_reports_open on public.ex_reports (status, created_at desc);
alter table public.ex_reports enable row level security;
drop policy if exists ex_reports_read on public.ex_reports;
create policy ex_reports_read on public.ex_reports for select to authenticated using (user_id = auth.uid() or public.ex_is_admin());
revoke all on public.ex_reports from anon; revoke insert, update, delete on public.ex_reports from authenticated;
grant select on public.ex_reports to authenticated;

-- A signed-in person sends a report or a request; at most 10 a day.
create or replace function public.ex_report_send(p_kind text, p_body text, p_page text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_kind not in ('problem', 'request') then raise exception 'Unknown kind'; end if;
  if length(btrim(coalesce(p_body, ''))) not between 3 and 2000 then raise exception 'Write a few words first'; end if;
  if (select count(*) from ex_reports where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have sent 10 reports today, which is the daily limit'; end if;
  insert into ex_reports (kind, body, page) values (p_kind, btrim(p_body), left(p_page, 300)) returning id into v_id;
  begin
    insert into ex_activity (kind, user_id, title, ref) values ('report', auth.uid(), left(btrim(p_body), 200), v_id);
  exception when others then null;
  end;
end $$;

create or replace function public.ex_reports_list(p_status text default 'open')
returns table (id uuid, user_id uuid, name text, email text, kind text, body text, page text, status text, created_at timestamptz, done_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query select r.id, r.user_id, p.full_name, p.email, r.kind, r.body, r.page, r.status, r.created_at, r.done_at
    from ex_reports r left join ex_profiles p on p.id = r.user_id
   where p_status is null or r.status = p_status order by r.created_at desc limit 300;
end $$;

-- Mark a report done (or open again). A reply, if given, goes to the student's Remarks.
create or replace function public.ex_report_done(p_report uuid, p_done boolean default true, p_reply text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.ex_reports;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select * into r from ex_reports where id = p_report;
  if not found then raise exception 'No such report'; end if;
  update ex_reports set status = case when p_done then 'done' else 'open' end, done_at = case when p_done then now() end,
         done_by = case when p_done then auth.uid() end where id = p_report;
  if length(btrim(coalesce(p_reply, ''))) between 1 and 2000 then
    insert into ex_remarks (user_id, attempt_id, body) values (r.user_id, null, btrim(p_reply));
  end if;
  perform public.ex_log(case when p_done then 'report_done' else 'report_open' end, r.user_id, null);
end $$;
create or replace function public.ex_reports_open()
returns int language sql stable security definer set search_path = public as $$
  select case when public.ex_is_admin() then (select count(*)::int from ex_reports where status = 'open') else 0 end;
$$;

revoke execute on function public.ex_ping(), public.ex_owner_unseen(), public.ex_owner_activity(int, text), public.ex_owner_student(uuid), public.ex_reset_attempt(uuid),
  public.ex_admin_marks_export(), public.ex_owner_broadcast(text), public.ex_owner_student_count(), public.ex_report_send(text, text, text),
  public.ex_reports_list(text), public.ex_report_done(uuid, boolean, text), public.ex_reports_open() from public, anon;
grant execute on function public.ex_ping(), public.ex_owner_unseen(), public.ex_owner_activity(int, text), public.ex_owner_student(uuid), public.ex_reset_attempt(uuid),
  public.ex_admin_marks_export(), public.ex_owner_broadcast(text), public.ex_owner_student_count(), public.ex_report_send(text, text, text),
  public.ex_reports_list(text), public.ex_report_done(uuid, boolean, text), public.ex_reports_open() to authenticated;

notify pgrst, 'reload schema';
