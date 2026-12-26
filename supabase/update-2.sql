-- Update 2: roles (owner, admin, examiner, examinee), admin panel, notices,
-- activity log, examiner requests, Hybrid template, JnU A unit 2026-27.
-- Run after schema.sql and storage.sql. Running it again is safe.

-- ---------------------------------------------------------------
-- Settings (one row). The owner's email is fixed here.
-- ---------------------------------------------------------------
create table if not exists public.ex_settings (
  id                      int primary key default 1 check (id = 1),
  owner_email             text not null,
  examiner_needs_approval boolean not null default true,
  updated_at              timestamptz not null default now()
);
insert into public.ex_settings (id, owner_email) values (1, 'suvadra06@gmail.com')
on conflict (id) do update set owner_email = excluded.owner_email;

-- ---------------------------------------------------------------
-- Profiles: role, request, suspension, email (admins only can read others)
-- ---------------------------------------------------------------
alter table public.ex_profiles add column if not exists email text;
alter table public.ex_profiles add column if not exists role text not null default 'examinee';
alter table public.ex_profiles add column if not exists requested_role text;
alter table public.ex_profiles add column if not exists requested_at timestamptz;
alter table public.ex_profiles add column if not exists suspended boolean not null default false;
alter table public.ex_profiles add column if not exists suspended_reason text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ex_profiles_role_check') then
    alter table public.ex_profiles add constraint ex_profiles_role_check
      check (role in ('owner','admin','examiner','examinee'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ex_profiles_requested_role_check') then
    alter table public.ex_profiles add constraint ex_profiles_requested_role_check
      check (requested_role is null or requested_role = 'examiner');
  end if;
end $$;

-- People made admin before roles existed keep admin (runs before the mirror below).
update public.ex_profiles set role = 'admin' where is_admin and role = 'examinee';

-- is_admin stays as a mirror of the role, for older pages.
create or replace function public.ex_profiles_sync()
returns trigger language plpgsql set search_path = public as $$
begin
  new.is_admin := new.role in ('owner','admin');
  return new;
end $$;
drop trigger if exists ex_profiles_sync on public.ex_profiles;
create trigger ex_profiles_sync before insert or update on public.ex_profiles
  for each row execute function public.ex_profiles_sync();

-- Fill email and roles for people who already signed in.
update public.ex_profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;
update public.ex_profiles p set role = 'owner', suspended = false, requested_role = null
  from public.ex_settings s
 where lower(p.email) = lower(s.owner_email) and p.role <> 'owner';
-- only one owner
update public.ex_profiles p set role = 'admin'
  from public.ex_settings s
 where p.role = 'owner' and lower(coalesce(p.email,'')) <> lower(s.owner_email);

create or replace function public.ex_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner text;
begin
  select owner_email into v_owner from public.ex_settings where id = 1;
  insert into public.ex_profiles (id, full_name, avatar_url, email, role)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
          new.raw_user_meta_data->>'avatar_url',
          new.email,
          case when v_owner is not null and lower(new.email) = lower(v_owner) then 'owner' else 'examinee' end)
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;
revoke execute on function public.ex_handle_new_user() from public, anon, authenticated;

-- Keep the email current if it changes in Google.
create or replace function public.ex_handle_user_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.ex_profiles set email = new.email where id = new.id and email is distinct from new.email;
  return new;
end $$;
revoke execute on function public.ex_handle_user_update() from public, anon, authenticated;
drop trigger if exists ex_on_auth_user_updated on auth.users;
create trigger ex_on_auth_user_updated after update of email on auth.users
  for each row execute function public.ex_handle_user_update();

-- ---------------------------------------------------------------
-- Role checks used by the rules below
-- ---------------------------------------------------------------
create or replace function public.ex_my_role()
returns text language sql stable security definer set search_path = public as $$
  select case when p.suspended then 'suspended' else p.role end
    from public.ex_profiles p where p.id = auth.uid();
$$;

create or replace function public.ex_is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.ex_my_role() = 'owner', false);
$$;

create or replace function public.ex_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.ex_my_role() in ('owner','admin'), false);
$$;

create or replace function public.ex_is_examiner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.ex_my_role() in ('owner','admin','examiner'), false);
$$;

create or replace function public.ex_is_active()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.ex_my_role() <> 'suspended', true);
$$;

-- Admins can edit every exam; an examiner only the exams they made.
create or replace function public.ex_can_edit_exam(p_exam uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.ex_is_admin()
      or (public.ex_is_examiner() and exists (
            select 1 from public.ex_exams e where e.id = p_exam and e.created_by = auth.uid()));
$$;

create or replace function public.ex_can_edit_question(p_question uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.ex_can_edit_exam((select q.exam_id from public.ex_questions q where q.id = p_question));
$$;

-- For picture paths like "<exam id>/<file>.png"
create or replace function public.ex_can_edit_path(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  begin
    v_id := split_part(p_name, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return public.ex_can_edit_exam(v_id);
end $$;

revoke execute on function public.ex_my_role(), public.ex_is_owner(), public.ex_is_admin(), public.ex_is_examiner(),
  public.ex_is_active(), public.ex_can_edit_exam(uuid), public.ex_can_edit_question(uuid), public.ex_can_edit_path(text)
  from public, anon;
grant execute on function public.ex_my_role(), public.ex_is_owner(), public.ex_is_admin(), public.ex_is_examiner(),
  public.ex_is_active(), public.ex_can_edit_exam(uuid), public.ex_can_edit_question(uuid), public.ex_can_edit_path(text)
  to authenticated;

-- ---------------------------------------------------------------
-- Rules (row level security)
-- ---------------------------------------------------------------
alter table public.ex_settings enable row level security;
drop policy if exists ex_settings_read on public.ex_settings;
create policy ex_settings_read on public.ex_settings for select to authenticated using (public.ex_is_admin());
revoke insert, update, delete on public.ex_settings from anon, authenticated;

-- profiles: own row, or admins see everyone. Only the name can be changed directly;
-- roles and suspension change only through the functions below.
drop policy if exists ex_profiles_read on public.ex_profiles;
create policy ex_profiles_read on public.ex_profiles for select to authenticated
  using (id = auth.uid() or public.ex_is_admin());
revoke update on public.ex_profiles from anon, authenticated;
grant update (full_name) on public.ex_profiles to authenticated;

-- exams
drop policy if exists ex_exams_read on public.ex_exams;
create policy ex_exams_read on public.ex_exams for select to authenticated
  using ((status in ('published','closed') and public.ex_is_active())
         or public.ex_is_admin()
         or (created_by = auth.uid() and public.ex_is_examiner()));
drop policy if exists ex_exams_admin on public.ex_exams;
drop policy if exists ex_exams_insert on public.ex_exams;
create policy ex_exams_insert on public.ex_exams for insert to authenticated
  with check (public.ex_is_examiner() and created_by = auth.uid());
drop policy if exists ex_exams_update on public.ex_exams;
create policy ex_exams_update on public.ex_exams for update to authenticated
  using (public.ex_is_admin() or (created_by = auth.uid() and public.ex_is_examiner()))
  with check (public.ex_is_admin() or (created_by = auth.uid() and public.ex_is_examiner()));
drop policy if exists ex_exams_delete on public.ex_exams;
create policy ex_exams_delete on public.ex_exams for delete to authenticated
  using (public.ex_is_admin() or (created_by = auth.uid() and public.ex_is_examiner()));

-- questions
drop policy if exists ex_questions_read on public.ex_questions;
create policy ex_questions_read on public.ex_questions for select to authenticated
  using (
    public.ex_can_edit_exam(exam_id)
    or exists (
      select 1 from public.ex_attempts a
      where a.exam_id = ex_questions.exam_id
        and a.user_id = auth.uid()
        and ex_questions.section_key = any (a.sections)
    )
  );
drop policy if exists ex_questions_admin on public.ex_questions;
create policy ex_questions_admin on public.ex_questions for all to authenticated
  using (public.ex_can_edit_exam(exam_id)) with check (public.ex_can_edit_exam(exam_id));

-- keys: only the people who can edit the exam
drop policy if exists ex_keys_admin on public.ex_keys;
create policy ex_keys_admin on public.ex_keys for all to authenticated
  using (public.ex_can_edit_question(question_id)) with check (public.ex_can_edit_question(question_id));

-- attempts: own; the exam's examiner and admins can read and delete (to allow a retake)
drop policy if exists ex_attempts_read on public.ex_attempts;
create policy ex_attempts_read on public.ex_attempts for select to authenticated
  using (user_id = auth.uid() or public.ex_can_edit_exam(exam_id));
drop policy if exists ex_attempts_admin_delete on public.ex_attempts;
create policy ex_attempts_admin_delete on public.ex_attempts for delete to authenticated
  using (public.ex_can_edit_exam(exam_id));

drop policy if exists ex_answers_read on public.ex_answers;
create policy ex_answers_read on public.ex_answers for select to authenticated
  using (exists (select 1 from public.ex_attempts a where a.id = ex_answers.attempt_id
                  and (a.user_id = auth.uid() or public.ex_can_edit_exam(a.exam_id))));

-- pictures: examiners upload for their own exams
drop policy if exists ex_images_admin_insert on storage.objects;
create policy ex_images_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'exam-images' and public.ex_can_edit_path(name));
drop policy if exists ex_images_admin_update on storage.objects;
create policy ex_images_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'exam-images' and public.ex_can_edit_path(name));
drop policy if exists ex_images_admin_delete on storage.objects;
create policy ex_images_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exam-images' and public.ex_can_edit_path(name));

-- ---------------------------------------------------------------
-- Notices shown on the home page, and the admin activity log
-- ---------------------------------------------------------------
create table if not exists public.ex_announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  body        text,
  active      boolean not null default true,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.ex_announcements enable row level security;
drop policy if exists ex_ann_read on public.ex_announcements;
create policy ex_ann_read on public.ex_announcements for select to anon, authenticated
  using (active or public.ex_is_admin());
drop policy if exists ex_ann_admin on public.ex_announcements;
create policy ex_ann_admin on public.ex_announcements for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

create table if not exists public.ex_admin_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid references auth.users(id) on delete set null,
  action     text not null,
  target     uuid,
  detail     jsonb
);
alter table public.ex_admin_log enable row level security;
drop policy if exists ex_log_read on public.ex_admin_log;
create policy ex_log_read on public.ex_admin_log for select to authenticated using (public.ex_is_admin());
revoke insert, update, delete on public.ex_admin_log from anon, authenticated;

create or replace function public.ex_log(p_action text, p_target uuid, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.ex_admin_log (actor, action, target, detail) values (auth.uid(), p_action, p_target, p_detail);
$$;
revoke execute on function public.ex_log(text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------
-- Functions for signing up as an examiner
-- ---------------------------------------------------------------
create or replace function public.ex_request_examiner()
returns text language plpgsql security definer set search_path = public as $$
declare v_p public.ex_profiles; v_need boolean;
begin
  select * into v_p from public.ex_profiles where id = auth.uid() for update;
  if not found then raise exception 'Please sign in first'; end if;
  if v_p.suspended then raise exception 'This account is suspended'; end if;
  if v_p.role <> 'examinee' then return v_p.role; end if;
  select examiner_needs_approval into v_need from public.ex_settings where id = 1;
  if coalesce(v_need, true) then
    update public.ex_profiles set requested_role = 'examiner', requested_at = coalesce(requested_at, now()) where id = v_p.id;
    return 'pending';
  end if;
  update public.ex_profiles set role = 'examiner', requested_role = null, requested_at = null where id = v_p.id;
  return 'examiner';
end $$;

create or replace function public.ex_cancel_request()
returns void language sql security definer set search_path = public as $$
  update public.ex_profiles set requested_role = null, requested_at = null where id = auth.uid();
$$;

-- ---------------------------------------------------------------
-- Admin panel functions
-- ---------------------------------------------------------------
create or replace function public.ex_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'users',      (select count(*) from public.ex_profiles),
    'examinees',  (select count(*) from public.ex_profiles where role = 'examinee'),
    'examiners',  (select count(*) from public.ex_profiles where role = 'examiner'),
    'admins',     (select count(*) from public.ex_profiles where role in ('owner','admin')),
    'suspended',  (select count(*) from public.ex_profiles where suspended),
    'requests',   (select count(*) from public.ex_profiles where requested_role is not null),
    'exams',      (select count(*) from public.ex_exams),
    'published',  (select count(*) from public.ex_exams where status = 'published'),
    'attempts',   (select count(*) from public.ex_attempts),
    'finished',   (select count(*) from public.ex_attempts where finished_at is not null),
    'today',      (select count(*) from public.ex_attempts where started_at > now() - interval '1 day'),
    'needs_approval', (select examiner_needs_approval from public.ex_settings where id = 1));
end $$;

create or replace function public.ex_admin_users(p_search text default null)
returns table (id uuid, full_name text, email text, avatar_url text, role text, requested_role text,
               requested_at timestamptz, suspended boolean, suspended_reason text, created_at timestamptz,
               exams_made int, attempts int, last_attempt timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query
  select p.id, p.full_name, p.email, p.avatar_url, p.role, p.requested_role, p.requested_at,
         p.suspended, p.suspended_reason, p.created_at,
         (select count(*) from public.ex_exams e where e.created_by = p.id)::int,
         (select count(*) from public.ex_attempts a where a.user_id = p.id)::int,
         (select max(a.started_at) from public.ex_attempts a where a.user_id = p.id)
    from public.ex_profiles p
   where p_search is null or p_search = ''
      or p.full_name ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%'
   order by (p.requested_role is not null) desc,
            case p.role when 'owner' then 0 when 'admin' then 1 when 'examiner' then 2 else 3 end,
            p.created_at desc
   limit 500;
end $$;

-- Rules: nobody can change the owner. Only the owner adds or removes admins.
-- Admins manage examiners and examinees. Nobody changes their own role.
create or replace function public.ex_admin_set_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_t public.ex_profiles;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  if p_role not in ('admin','examiner','examinee') then raise exception 'Unknown role'; end if;
  select * into v_t from public.ex_profiles where id = p_user for update;
  if not found then raise exception 'User not found'; end if;
  if v_t.id = auth.uid() then raise exception 'You cannot change your own role'; end if;
  if v_t.role = 'owner' then raise exception 'The owner cannot be changed'; end if;
  if (v_t.role = 'admin' or p_role = 'admin') and not public.ex_is_owner() then
    raise exception 'Only the owner can add or remove admins';
  end if;
  update public.ex_profiles set role = p_role, requested_role = null, requested_at = null where id = p_user;
  perform public.ex_log('set_role', p_user, jsonb_build_object('from', v_t.role, 'to', p_role));
end $$;

create or replace function public.ex_admin_decide_request(p_user uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_t public.ex_profiles;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select * into v_t from public.ex_profiles where id = p_user for update;
  if not found or v_t.requested_role is null then raise exception 'No request from this user'; end if;
  if p_approve and v_t.role = 'examinee' then
    update public.ex_profiles set role = 'examiner', requested_role = null, requested_at = null where id = p_user;
  else
    update public.ex_profiles set requested_role = null, requested_at = null where id = p_user;
  end if;
  perform public.ex_log(case when p_approve then 'approve_examiner' else 'reject_examiner' end, p_user, null);
end $$;

create or replace function public.ex_admin_set_suspended(p_user uuid, p_on boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_t public.ex_profiles;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select * into v_t from public.ex_profiles where id = p_user for update;
  if not found then raise exception 'User not found'; end if;
  if v_t.id = auth.uid() then raise exception 'You cannot suspend yourself'; end if;
  if v_t.role = 'owner' then raise exception 'The owner cannot be suspended'; end if;
  if v_t.role = 'admin' and not public.ex_is_owner() then raise exception 'Only the owner can suspend an admin'; end if;
  update public.ex_profiles set suspended = p_on, suspended_reason = case when p_on then nullif(trim(p_reason), '') end
   where id = p_user;
  perform public.ex_log(case when p_on then 'suspend' else 'unsuspend' end, p_user,
                        case when p_on and nullif(trim(p_reason), '') is not null then jsonb_build_object('reason', p_reason) end);
end $$;

create or replace function public.ex_owner_settings(p_examiner_needs_approval boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Only the owner can change this'; end if;
  update public.ex_settings set examiner_needs_approval = p_examiner_needs_approval, updated_at = now() where id = 1;
  perform public.ex_log('settings', null, jsonb_build_object('examiner_needs_approval', p_examiner_needs_approval));
end $$;

-- Admin log entries with names, newest first.
create or replace function public.ex_admin_log_list(p_limit int default 100)
returns table (at timestamptz, actor_name text, action text, target_name text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query
  select l.at, coalesce(a.full_name, a.email), l.action, coalesce(t.full_name, t.email), l.detail
    from public.ex_admin_log l
    left join public.ex_profiles a on a.id = l.actor
    left join public.ex_profiles t on t.id = l.target
   order by l.at desc limit least(greatest(p_limit, 1), 500);
end $$;

-- Exams with who made them (admin panel).
create or replace function public.ex_admin_exams()
returns table (id uuid, title text, status text, format_id text, created_at timestamptz, creator text,
               questions int, attempts int, finished int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query
  select e.id, e.title, e.status, e.format_id, e.created_at, coalesce(p.full_name, p.email),
         (select count(*) from public.ex_questions q where q.exam_id = e.id)::int,
         (select count(*) from public.ex_attempts a where a.exam_id = e.id)::int,
         (select count(*) from public.ex_attempts a where a.exam_id = e.id and a.finished_at is not null)::int
    from public.ex_exams e left join public.ex_profiles p on p.id = e.created_by
   order by e.created_at desc;
end $$;

-- Results of one exam for its examiner (names and marks, best first).
create or replace function public.ex_exam_results(p_exam uuid)
returns table (attempt_id uuid, user_id uuid, name text, score numeric, correct int, wrong int, skipped int,
               started_at timestamptz, finished_at timestamptz, rank int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_can_edit_exam(p_exam) then raise exception 'Not your exam'; end if;
  return query
  select a.id, a.user_id, coalesce(p.full_name, 'Unnamed'), a.score, a.correct, a.wrong, a.skipped,
         a.started_at, a.finished_at,
         case when a.finished_at is null then null
              else (rank() over (partition by (a.finished_at is not null) order by a.score desc nulls last))::int end
    from public.ex_attempts a left join public.ex_profiles p on p.id = a.user_id
   where a.exam_id = p_exam
   order by a.finished_at is null, a.score desc nulls last, a.finished_at;
end $$;

-- ---------------------------------------------------------------
-- Existing functions, now aware of examiners and suspension
-- ---------------------------------------------------------------
create or replace function public.ex_start_attempt(p_exam uuid, p_sections text[] default null)
returns public.ex_attempts
language plpgsql security definer set search_path = public as $$
declare
  v_uid      uuid := auth.uid();
  v_exam     public.ex_exams;
  v_attempt  public.ex_attempts;
  v_required text[];
  v_chosen   text[];
  v_group    text;
  v_need     int;
  v_have     int;
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;
  if not public.ex_is_active() then raise exception 'This account is suspended'; end if;

  select * into v_exam from public.ex_exams where id = p_exam;
  if not found then raise exception 'Exam not found'; end if;

  select * into v_attempt from public.ex_attempts where exam_id = p_exam and user_id = v_uid;
  if found then return v_attempt; end if;

  if v_exam.status <> 'published' then raise exception 'This exam is not open'; end if;

  select array_agg(s->>'key') filter (where coalesce(s->>'group','') = '')
    into v_required
    from jsonb_array_elements(v_exam.sections) s;

  v_chosen := coalesce(v_required, '{}');

  for v_group, v_need in
    select key, value::int from jsonb_each_text(v_exam.pick_groups)
  loop
    select count(distinct c) into v_have
      from unnest(coalesce(p_sections, '{}')) c
      join jsonb_array_elements(v_exam.sections) s on s->>'key' = c
     where s->>'group' = v_group;
    if v_have <> v_need then
      raise exception 'Please choose % subject(s) from the optional group', v_need;
    end if;
    v_chosen := v_chosen || array(
      select distinct c from unnest(p_sections) c
      join jsonb_array_elements(v_exam.sections) s on s->>'key' = c
      where s->>'group' = v_group);
  end loop;

  insert into public.ex_attempts (exam_id, user_id, sections, deadline)
  values (p_exam, v_uid, v_chosen, now() + make_interval(mins => v_exam.duration_min))
  returning * into v_attempt;
  return v_attempt;
end $$;

create or replace function public.ex_finish_attempt(p_attempt uuid)
returns public.ex_attempts
language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or (v_attempt.user_id <> auth.uid() and not public.ex_can_edit_exam(v_attempt.exam_id)) then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.finished_at is null then
    update public.ex_attempts set finished_at = least(now(), deadline) where id = p_attempt;
    perform public.ex_score_attempt(p_attempt);
  end if;
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  return v_attempt;
end $$;

create or replace function public.ex_get_result(p_attempt uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_attempt public.ex_attempts;
  v_exam    public.ex_exams;
  v_rank    int;
  v_total   int;
  v_items   jsonb;
  v_show    boolean;
  v_editor  boolean;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  if not found then raise exception 'Attempt not found'; end if;
  v_editor := public.ex_can_edit_exam(v_attempt.exam_id);
  if v_attempt.user_id <> auth.uid() and not v_editor then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is null then raise exception 'Exam not submitted yet'; end if;
  select * into v_exam from public.ex_exams where id = v_attempt.exam_id;
  v_show := v_exam.show_answers_after or v_editor;

  select count(*) + 1 into v_rank from public.ex_attempts
   where exam_id = v_exam.id and finished_at is not null and score > v_attempt.score;
  select count(*) into v_total from public.ex_attempts
   where exam_id = v_exam.id and finished_at is not null;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', q.id, 'number', q.number, 'section', q.section_key,
           'body', q.body, 'options', q.options, 'image_url', q.image_url,
           'body_as_image', q.body_as_image,
           'choice', a.choice,
           'correct', case when v_show then k.correct end,
           'explanation', case when v_show then k.explanation end)
           order by q.number), '[]'::jsonb)
    into v_items
    from public.ex_questions q
    left join public.ex_keys k on k.question_id = q.id
    left join public.ex_answers a on a.question_id = q.id and a.attempt_id = p_attempt
   where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections);

  return jsonb_build_object(
    'attempt', to_jsonb(v_attempt),
    'exam', jsonb_build_object('id', v_exam.id, 'title', v_exam.title, 'sections', v_exam.sections,
                               'marks_correct', v_exam.marks_correct, 'marks_wrong', v_exam.marks_wrong,
                               'option_labels', v_exam.option_labels, 'duration_min', v_exam.duration_min),
    'rank', v_rank, 'total_finished', v_total,
    'full_marks', (select count(*) from public.ex_questions q
                    where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections)) * v_exam.marks_correct,
    'items', v_items);
end $$;

create or replace function public.ex_rescore_exam(p_exam uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.ex_can_edit_exam(p_exam) then raise exception 'Not your exam'; end if;
  for r in select id from public.ex_attempts where exam_id = p_exam and finished_at is not null loop
    perform public.ex_score_attempt(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.ex_exam_stats()
returns table (exam_id uuid, questions int, keyed int, attempts int, finished int)
language sql stable security definer set search_path = public as $$
  select e.id,
         (select count(*) from public.ex_questions q where q.exam_id = e.id)::int,
         (select count(*) from public.ex_questions q join public.ex_keys k on k.question_id = q.id where q.exam_id = e.id)::int,
         (select count(*) from public.ex_attempts a where a.exam_id = e.id)::int,
         (select count(*) from public.ex_attempts a where a.exam_id = e.id and a.finished_at is not null)::int
    from public.ex_exams e
   where public.ex_can_edit_exam(e.id);
$$;

-- Grants for the functions the pages call
revoke execute on function public.ex_request_examiner(), public.ex_cancel_request(), public.ex_admin_overview(),
  public.ex_admin_users(text), public.ex_admin_set_role(uuid, text), public.ex_admin_decide_request(uuid, boolean),
  public.ex_admin_set_suspended(uuid, boolean, text), public.ex_owner_settings(boolean), public.ex_admin_log_list(int),
  public.ex_admin_exams(), public.ex_exam_results(uuid), public.ex_start_attempt(uuid, text[]),
  public.ex_finish_attempt(uuid), public.ex_get_result(uuid), public.ex_rescore_exam(uuid), public.ex_exam_stats()
  from public, anon;
grant execute on function public.ex_request_examiner(), public.ex_cancel_request(), public.ex_admin_overview(),
  public.ex_admin_users(text), public.ex_admin_set_role(uuid, text), public.ex_admin_decide_request(uuid, boolean),
  public.ex_admin_set_suspended(uuid, boolean, text), public.ex_owner_settings(boolean), public.ex_admin_log_list(int),
  public.ex_admin_exams(), public.ex_exam_results(uuid), public.ex_start_attempt(uuid, text[]),
  public.ex_finish_attempt(uuid), public.ex_get_result(uuid), public.ex_rescore_exam(uuid), public.ex_exam_stats()
  to authenticated;
revoke execute on function public.ex_profiles_sync() from public, anon, authenticated;

-- ---------------------------------------------------------------
-- Templates
-- ---------------------------------------------------------------
-- JnU A unit, 2026-27 session: 72 MCQ, 1 mark each, three subjects of 24,
-- 0.25 cut for each wrong answer, 1 hour (bdnews24, 12 Dec 2026).
-- Subjects follow the 2025-26 rule: Physics and Chemistry, then Mathematics or Biology.
insert into public.ex_formats (id, name, name_bn, info, duration_min, marks_correct, marks_wrong, sections, pick_groups, option_labels, source, sort_order)
values
('jnu_a', 'Jagannath University A unit (Science), 2026-27', 'জগন্নাথ বিশ্ববিদ্যালয় ‘এ’ ইউনিট (বিজ্ঞান) ২০২৬-২৭',
 '72 MCQ, 1 mark each, 1 hour. Physics 24 and Chemistry 24, then Mathematics 24 or Biology 24. 0.25 is cut for each wrong answer.',
 60, 1, 0.25,
 '[{"key":"physics","name":"Physics","name_bn":"পদার্থবিজ্ঞান","count":24,"group":null},
   {"key":"chemistry","name":"Chemistry","name_bn":"রসায়ন","count":24,"group":null},
   {"key":"math","name":"Mathematics","name_bn":"গণিত","count":24,"group":"opt"},
   {"key":"biology","name":"Biology","name_bn":"জীববিজ্ঞান","count":24,"group":"opt"}]'::jsonb,
 '{"opt":1}'::jsonb, 'bn',
 'bdnews24, 12 Dec 2026 (2026-27 session: 72 marks MCQ, 3 subjects x 24, 0.25 cut, 1 hour)', 1),
('jnu_a_2025', 'Jagannath University A unit (Science), 2025-26', 'জগন্নাথ বিশ্ববিদ্যালয় ‘এ’ ইউনিট ২০২৫-২৬',
 '96 MCQ, 0.75 marks each (72 marks), 1 hour. Physics 32 and Chemistry 32, then Mathematics 32 or Biology 32. 0.25 is cut for each wrong answer.',
 60, 0.75, 0.25,
 '[{"key":"physics","name":"Physics","name_bn":"পদার্থবিজ্ঞান","count":32,"group":null},
   {"key":"chemistry","name":"Chemistry","name_bn":"রসায়ন","count":32,"group":null},
   {"key":"math","name":"Mathematics","name_bn":"গণিত","count":32,"group":"opt"},
   {"key":"biology","name":"Biology","name_bn":"জীববিজ্ঞান","count":32,"group":"opt"}]'::jsonb,
 '{"opt":1}'::jsonb, 'bn',
 'Prothom Alo, 22 Nov 2025 and 4 Dec 2025 (2025-26 session)', 4),
('hybrid', 'Hybrid (mixed practice)', 'হাইব্রিড মডেল টেস্ট (মিশ্র)',
 'A mix of the JnU and Agri subjects in one test: Physics 25, Chemistry 25, Mathematics 20, Biology 20, English 10. 100 MCQ, 1 mark each, 0.25 cut, 1 hour. Add, remove or change subjects freely.',
 60, 1, 0.25,
 '[{"key":"physics","name":"Physics","name_bn":"পদার্থবিজ্ঞান","count":25,"group":null},
   {"key":"chemistry","name":"Chemistry","name_bn":"রসায়ন","count":25,"group":null},
   {"key":"math","name":"Mathematics","name_bn":"গণিত","count":20,"group":null},
   {"key":"biology","name":"Biology","name_bn":"জীববিজ্ঞান","count":20,"group":null},
   {"key":"english","name":"English","name_bn":"ইংরেজি","count":10,"group":null}]'::jsonb,
 '{}'::jsonb, 'bn',
 'Built for this site: a mixed template, not an official university pattern', 3)
on conflict (id) do update set
  name = excluded.name, name_bn = excluded.name_bn, info = excluded.info,
  duration_min = excluded.duration_min, marks_correct = excluded.marks_correct,
  marks_wrong = excluded.marks_wrong, sections = excluded.sections,
  pick_groups = excluded.pick_groups, option_labels = excluded.option_labels,
  source = excluded.source, sort_order = excluded.sort_order;

update public.ex_formats set sort_order = 2 where id = 'agri_guccho';
