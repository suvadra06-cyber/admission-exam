-- Othoi 7.9: the owner's activity feed (sign-ups, sign-ins, exams and practice tests) and owner remarks to any student.
-- Safe to run more than once.

-- ================================================================ activity feed, owner only
create table if not exists public.ex_activity (
  id         bigserial primary key,
  kind       text not null check (kind in ('signup', 'login', 'exam', 'practice')),
  user_id    uuid references auth.users(id) on delete cascade,
  guest      text,
  title      text,
  score      numeric,
  full_marks numeric,
  at         timestamptz not null default now(),
  seen       boolean not null default false
);
create index if not exists ex_activity_at on public.ex_activity (at desc);
alter table public.ex_activity enable row level security;
revoke all on public.ex_activity from anon, authenticated;   -- read only through the functions below

-- Never lets a sign-in or a hand-in fail: any error here is swallowed. The owner's own activity is not logged.
create or replace function public.ex_log_activity(p_kind text, p_user uuid, p_title text default null, p_score numeric default null, p_full numeric default null, p_guest text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is not null and exists (select 1 from ex_profiles where id = p_user and role = 'owner') then return; end if;
  insert into ex_activity (kind, user_id, title, score, full_marks, guest) values (p_kind, p_user, left(p_title, 200), p_score, p_full, left(p_guest, 80));
  delete from ex_activity where at < now() - interval '120 days';
exception when others then null;
end $$;
revoke execute on function public.ex_log_activity(text, uuid, text, numeric, numeric, text) from public, anon, authenticated;

create or replace function public.ex_act_signup() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.ex_log_activity('signup', new.id); return new; end $$;
drop trigger if exists ex_activity_signup on public.ex_profiles;
create trigger ex_activity_signup after insert on public.ex_profiles for each row execute function public.ex_act_signup();

create or replace function public.ex_act_login() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.last_sign_in_at is distinct from old.last_sign_in_at and new.last_sign_in_at is not null then perform public.ex_log_activity('login', new.id); end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists ex_activity_login on auth.users;
create trigger ex_activity_login after update of last_sign_in_at on auth.users for each row execute function public.ex_act_login();

create or replace function public.ex_act_exam() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.finished_at is null and new.finished_at is not null then
    perform public.ex_log_activity('exam', new.user_id, (select title from ex_exams where id = new.exam_id), new.score,
      (select count(*) from ex_questions q, ex_exams e where e.id = new.exam_id and q.exam_id = e.id and q.section_key = any (new.sections)) * (select marks_correct from ex_exams where id = new.exam_id),
      new.guest_name);
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists ex_activity_exam on public.ex_attempts;
create trigger ex_activity_exam after update of finished_at on public.ex_attempts for each row execute function public.ex_act_exam();

create or replace function public.ex_act_practice() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.ex_log_activity('practice', new.user_id, new.title, new.score, new.full_marks); return new; end $$;
drop trigger if exists ex_activity_practice on public.ex_practice;
create trigger ex_activity_practice after insert on public.ex_practice for each row execute function public.ex_act_practice();

-- The feed, newest first. p_kind narrows it to one kind.
create or replace function public.ex_owner_activity(p_limit int default 100, p_kind text default null)
returns table (id bigint, kind text, user_id uuid, name text, email text, avatar text, title text, score numeric, full_marks numeric, at timestamptz, seen boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  return query select a.id, a.kind, a.user_id, coalesce(p.full_name, a.guest), p.email, p.avatar_url, a.title, a.score, a.full_marks, a.at, a.seen
    from ex_activity a left join ex_profiles p on p.id = a.user_id
   where p_kind is null or a.kind = p_kind order by a.at desc limit least(greatest(p_limit, 1), 500);
end $$;
create or replace function public.ex_owner_unseen()
returns int language sql stable security definer set search_path = public as $$
  select case when public.ex_is_owner() then (select count(*)::int from ex_activity where not seen and kind <> 'login') else 0 end;
$$;
create or replace function public.ex_owner_seen()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  update ex_activity set seen = true where not seen;
end $$;

-- ================================================================ owner: a remark to any student, without an exam
create or replace function public.ex_owner_remark(p_user uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  if length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'Write a remark first'; end if;
  if not exists (select 1 from ex_profiles where id = p_user) then raise exception 'No such student'; end if;
  insert into ex_remarks (user_id, attempt_id, body) values (p_user, null, btrim(p_body));
end $$;

revoke execute on function public.ex_owner_activity(int, text), public.ex_owner_unseen(), public.ex_owner_seen(), public.ex_owner_remark(uuid, text) from public, anon;
grant execute on function public.ex_owner_activity(int, text), public.ex_owner_unseen(), public.ex_owner_seen(), public.ex_owner_remark(uuid, text) to authenticated;
