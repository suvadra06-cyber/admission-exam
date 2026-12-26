-- Update 10 (v6.1): live exams, written answers with hand marking, communities, remarks,
-- saved practice (progress, mistakes, streaks, leaderboard), premium branding, bank only for signed-in people.
-- Run after update-9.sql. Safe to run more than once. Keeps all data.

-- ================================================================ exams: live, one per browser, written questions
alter table public.ex_exams add column if not exists live boolean not null default false;
alter table public.ex_exams add column if not exists starts_at timestamptz;
alter table public.ex_exams add column if not exists one_per_browser boolean not null default false;
alter table public.ex_attempts add column if not exists device text;
create index if not exists ex_attempts_device on public.ex_attempts (exam_id, device);
alter table public.ex_questions add column if not exists qtype text not null default 'mcq';
alter table public.ex_questions add column if not exists marks numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ex_questions_qtype_check') then
    alter table public.ex_questions add constraint ex_questions_qtype_check check (qtype in ('mcq','written') and (marks is null or marks > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ex_exams_live_check') then
    alter table public.ex_exams add constraint ex_exams_live_check check (not live or starts_at is not null);
  end if;
end $$;
-- a fifth option (ঙ / E), as CUET, BUET and others print
alter table public.ex_questions drop constraint if exists ex_questions_options_check;
alter table public.ex_questions add constraint ex_questions_options_check check (array_length(options, 1) between 4 and 5);
alter table public.ex_keys drop constraint if exists ex_keys_correct_check;
alter table public.ex_keys add constraint ex_keys_correct_check check (correct between 0 and 4);
alter table public.ex_answers drop constraint if exists ex_answers_choice_check;
alter table public.ex_answers add constraint ex_answers_choice_check check (choice between 0 and 4);

-- ================================================================ communities
create table if not exists public.ex_communities (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 60),
  about       text check (length(about) <= 300),
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  created_by  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create table if not exists public.ex_channels (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.ex_communities(id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 40),
  position     int not null default 0,
  created_at   timestamptz not null default now()
);
create table if not exists public.ex_members (
  community_id uuid not null references public.ex_communities(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  last_read    timestamptz not null default now(),
  primary key (community_id, user_id)
);
create table if not exists public.ex_posts (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.ex_communities(id) on delete cascade,
  channel_id   uuid references public.ex_channels(id) on delete cascade,     -- null: the whole community
  kind         text not null default 'notice' check (kind in ('notice','exam','live','result')),
  title        text not null check (length(btrim(title)) between 1 and 140),
  body         text check (length(body) <= 3000),
  exam_id      uuid references public.ex_exams(id) on delete cascade,
  created_by   uuid default auth.uid() references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists ex_posts_community on public.ex_posts (community_id, created_at desc);
create index if not exists ex_members_user on public.ex_members (user_id);
alter table public.ex_exams add column if not exists community_id uuid references public.ex_communities(id) on delete set null;
alter table public.ex_exams drop constraint if exists ex_exams_visibility_check;
alter table public.ex_exams add constraint ex_exams_visibility_check check (visibility in ('public','private','community'));

create or replace function public.ex_is_member(p_community uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from ex_members where community_id = p_community and user_id = auth.uid());
$$;
create or replace function public.ex_owns_community(p_community uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.ex_is_admin() or (public.ex_is_examiner() and exists (select 1 from ex_communities where id = p_community and created_by = auth.uid()));
$$;
revoke execute on function public.ex_is_member(uuid), public.ex_owns_community(uuid) from public, anon;
grant execute on function public.ex_is_member(uuid), public.ex_owns_community(uuid) to authenticated;

alter table public.ex_communities enable row level security;
alter table public.ex_channels enable row level security;
alter table public.ex_members enable row level security;
alter table public.ex_posts enable row level security;
drop policy if exists ex_comm_read on public.ex_communities;
create policy ex_comm_read on public.ex_communities for select to authenticated using (created_by = auth.uid() or public.ex_is_member(id) or public.ex_is_admin());
drop policy if exists ex_comm_insert on public.ex_communities;
create policy ex_comm_insert on public.ex_communities for insert to authenticated with check (public.ex_is_examiner() and created_by = auth.uid());
drop policy if exists ex_comm_update on public.ex_communities;
create policy ex_comm_update on public.ex_communities for update to authenticated using (public.ex_owns_community(id)) with check (public.ex_owns_community(id));
drop policy if exists ex_comm_delete on public.ex_communities;
create policy ex_comm_delete on public.ex_communities for delete to authenticated using (public.ex_owns_community(id));
drop policy if exists ex_chan_read on public.ex_channels;
create policy ex_chan_read on public.ex_channels for select to authenticated using (public.ex_is_member(community_id) or public.ex_owns_community(community_id));
drop policy if exists ex_chan_write on public.ex_channels;
create policy ex_chan_write on public.ex_channels for all to authenticated using (public.ex_owns_community(community_id)) with check (public.ex_owns_community(community_id));
drop policy if exists ex_mem_read on public.ex_members;
create policy ex_mem_read on public.ex_members for select to authenticated using (user_id = auth.uid() or public.ex_owns_community(community_id));
drop policy if exists ex_mem_leave on public.ex_members;
create policy ex_mem_leave on public.ex_members for delete to authenticated using (user_id = auth.uid() or public.ex_owns_community(community_id));
-- students only read; the examiner writes
drop policy if exists ex_post_read on public.ex_posts;
create policy ex_post_read on public.ex_posts for select to authenticated using (public.ex_is_member(community_id) or public.ex_owns_community(community_id));
drop policy if exists ex_post_write on public.ex_posts;
create policy ex_post_write on public.ex_posts for all to authenticated using (public.ex_owns_community(community_id)) with check (public.ex_owns_community(community_id));
revoke all on public.ex_communities, public.ex_channels, public.ex_members, public.ex_posts from anon;
grant select, insert, update, delete on public.ex_communities, public.ex_channels, public.ex_posts to authenticated;
revoke insert, update on public.ex_members from authenticated;
grant select, delete on public.ex_members to authenticated;

-- What an invite link shows, and joining by it.
create or replace function public.ex_community_info(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'about', c.about, 'host', p.full_name,
           'members', (select count(*) from ex_members m where m.community_id = c.id), 'joined', public.ex_is_member(c.id))
    from ex_communities c left join ex_profiles p on p.id = c.created_by where c.invite_code = lower(btrim(p_code));
$$;
revoke execute on function public.ex_community_info(text) from public;
grant execute on function public.ex_community_info(text) to anon, authenticated;
create or replace function public.ex_community_join(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if not public.ex_is_active() then raise exception 'This account is suspended'; end if;
  select id into v_id from ex_communities where invite_code = lower(btrim(p_code));
  if v_id is null then raise exception 'This invite link is not valid'; end if;
  insert into ex_members (community_id, user_id) values (v_id, auth.uid()) on conflict do nothing;
  return v_id;
end $$;
create or replace function public.ex_community_read(p_community uuid)
returns void language sql security definer set search_path = public as $$
  update ex_members set last_read = now() where community_id = p_community and user_id = auth.uid();
$$;
-- The members with their names, for the community's examiner only.
create or replace function public.ex_community_members(p_community uuid)
returns table (user_id uuid, name text, avatar text, joined_at timestamptz) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_owns_community(p_community) then raise exception 'Not your community'; end if;
  return query select m.user_id, p.full_name, p.avatar_url, m.joined_at from ex_members m left join ex_profiles p on p.id = m.user_id
    where m.community_id = p_community order by p.full_name;
end $$;

drop policy if exists ex_exams_read on public.ex_exams;
create policy ex_exams_read on public.ex_exams for select to authenticated
  using ((status in ('published','closed') and public.ex_is_active() and (visibility = 'public' or (visibility = 'community' and public.ex_is_member(community_id))))
         or public.ex_is_admin()
         or (created_by = auth.uid() and public.ex_is_examiner())
         or exists (select 1 from public.ex_attempts a where a.exam_id = ex_exams.id and a.user_id = auth.uid()));

-- ================================================================ remarks: examiner to student, one way
create table if not exists public.ex_remarks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  attempt_id  uuid references public.ex_attempts(id) on delete cascade,
  body        text not null check (length(btrim(body)) between 1 and 2000),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists ex_remarks_user on public.ex_remarks (user_id, created_at desc);
alter table public.ex_remarks enable row level security;
drop policy if exists ex_remarks_read on public.ex_remarks;
create policy ex_remarks_read on public.ex_remarks for select to authenticated using (user_id = auth.uid() or created_by = auth.uid());
drop policy if exists ex_remarks_delete on public.ex_remarks;
create policy ex_remarks_delete on public.ex_remarks for delete to authenticated using (created_by = auth.uid());
revoke all on public.ex_remarks from anon; revoke insert, update on public.ex_remarks from authenticated; grant select, delete on public.ex_remarks to authenticated;
-- An examiner may write only to someone who sat an exam of theirs.
create or replace function public.ex_remark_send(p_attempt uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare a public.ex_attempts;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not public.ex_can_edit_exam(a.exam_id) then raise exception 'Not your exam'; end if;
  if a.user_id is null then raise exception 'A guest has no account to receive remarks'; end if;
  insert into ex_remarks (user_id, attempt_id, body) values (a.user_id, a.id, btrim(p_body));
end $$;
create or replace function public.ex_my_remarks()
returns table (id uuid, body text, created_at timestamptz, read_at timestamptz, host text, exam text, attempt_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  return query select r.id, r.body, r.created_at, r.read_at, p.full_name, e.title, r.attempt_id from ex_remarks r
    left join ex_profiles p on p.id = r.created_by left join ex_attempts a on a.id = r.attempt_id left join ex_exams e on e.id = a.exam_id
    where r.user_id = auth.uid() order by r.created_at desc limit 200;
  update ex_remarks set read_at = now() where user_id = auth.uid() and ex_remarks.read_at is null;
end $$;

-- What the navigation needs: my communities with unread counts, and unread remarks.
create or replace function public.ex_my_nav()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'remarks', (select count(*) from ex_remarks where user_id = auth.uid() and read_at is null),
    'communities', coalesce((select jsonb_agg(x order by x->>'name') from (
       select jsonb_build_object('id', c.id, 'name', c.name, 'mine', c.created_by = auth.uid(),
                'unread', case when m.user_id is null then 0 else (select count(*) from ex_posts p where p.community_id = c.id and p.created_at > m.last_read and p.created_by is distinct from auth.uid()) end) x
         from ex_communities c left join ex_members m on m.community_id = c.id and m.user_id = auth.uid()
        where m.user_id is not null or c.created_by = auth.uid()) t), '[]'::jsonb));
$$;

-- ================================================================ written answers
create table if not exists public.ex_written (
  attempt_id  uuid not null references public.ex_attempts(id) on delete cascade,
  question_id uuid not null references public.ex_questions(id) on delete cascade,
  pages       text[] not null default '{}',     -- photos the student sent
  marked      text[] not null default '{}',     -- the same pages with the examiner's pen on them
  marks       numeric check (marks >= 0),
  comment     text check (length(comment) <= 1000),
  sent_at     timestamptz not null default now(),
  checked_at  timestamptz,
  primary key (attempt_id, question_id)
);
alter table public.ex_written enable row level security;
drop policy if exists ex_written_read on public.ex_written;
create policy ex_written_read on public.ex_written for select to authenticated
  using (exists (select 1 from public.ex_attempts a where a.id = attempt_id and (a.user_id = auth.uid() or public.ex_can_edit_exam(a.exam_id))));
revoke all on public.ex_written from anon; revoke insert, update, delete on public.ex_written from authenticated; grant select on public.ex_written to authenticated;

insert into storage.buckets (id, name, public) values ('answers', 'answers', false) on conflict (id) do nothing;
-- Photos are kept as <attempt>/<file>. Only the exam's examiner opens or adds files directly; students go through the "written" function.
create or replace function public.ex_can_mark_path(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  begin v := split_part(p_name, '/', 1)::uuid; exception when others then return false; end;
  return public.ex_can_edit_exam((select exam_id from ex_attempts where id = v));
end $$;
revoke execute on function public.ex_can_mark_path(text) from public, anon; grant execute on function public.ex_can_mark_path(text) to authenticated;
drop policy if exists ex_answers_files_read on storage.objects;
create policy ex_answers_files_read on storage.objects for select to authenticated using (bucket_id = 'answers' and public.ex_can_mark_path(name));
drop policy if exists ex_answers_files_add on storage.objects;
create policy ex_answers_files_add on storage.objects for insert to authenticated with check (bucket_id = 'answers' and public.ex_can_mark_path(name));

-- May this person still send a page for this question? (2 minutes of grace after the time ends)
create or replace function public.ex_written_can(p_attempt uuid, p_token uuid, p_question uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from ex_attempts a join ex_questions q on q.exam_id = a.exam_id
     where a.id = p_attempt and q.id = p_question and q.qtype = 'written' and q.section_key = any (a.sections)
       and public.ex_attempt_ok(a, p_token) and a.finished_at is null and now() <= a.deadline + interval '2 minutes'
       and coalesce((select array_length(w.pages, 1) from ex_written w where w.attempt_id = a.id and w.question_id = q.id), 0) < 6);
$$;
revoke execute on function public.ex_written_can(uuid, uuid, uuid) from public; grant execute on function public.ex_written_can(uuid, uuid, uuid) to anon, authenticated;
create or replace function public.ex_written_add(p_attempt uuid, p_question uuid, p_path text)
returns int language sql security definer set search_path = public as $$
  insert into ex_written (attempt_id, question_id, pages) values (p_attempt, p_question, array[p_path])
  on conflict (attempt_id, question_id) do update set pages = ex_written.pages || excluded.pages, sent_at = now()
  returning array_length(pages, 1);
$$;
revoke execute on function public.ex_written_add(uuid, uuid, text) from public, anon, authenticated; grant execute on function public.ex_written_add(uuid, uuid, text) to service_role;
-- Take back the pages of one question while the exam is still running.
create or replace function public.ex_written_clear(p_attempt uuid, p_token uuid, p_question uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.ex_attempts;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(a, p_token) then raise exception 'Attempt not found'; end if;
  if a.finished_at is not null or now() > a.deadline then raise exception 'Time is over'; end if;
  delete from ex_written where attempt_id = p_attempt and question_id = p_question;
end $$;
revoke execute on function public.ex_written_clear(uuid, uuid, uuid) from public; grant execute on function public.ex_written_clear(uuid, uuid, uuid) to anon, authenticated;
-- The pages this person may look at: their own, or their exam's.
create or replace function public.ex_written_paths(p_attempt uuid, p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a public.ex_attempts;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not (public.ex_attempt_ok(a, p_token) or public.ex_can_edit_exam(a.exam_id)) then raise exception 'Attempt not found'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('question', question_id, 'pages', to_jsonb(pages), 'marked', to_jsonb(marked))) from ex_written where attempt_id = p_attempt), '[]'::jsonb);
end $$;
revoke execute on function public.ex_written_paths(uuid, uuid) from public; grant execute on function public.ex_written_paths(uuid, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- scores: multiple choice plus checked written marks
create or replace function public.ex_score_attempt(p_attempt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_exam public.ex_exams; v_details jsonb; v_c int; v_w int; v_s int; v_wr numeric; v_wt int; v_wc int; v_wf numeric;
begin
  select * into v_attempt from ex_attempts where id = p_attempt;
  select * into v_exam from ex_exams where id = v_attempt.exam_id;
  with q as (
    select q.id, q.section_key, q.qtype, k.correct, a.choice, coalesce(w.marks, 0) as wm
      from ex_questions q left join ex_keys k on k.question_id = q.id
      left join ex_answers a on a.question_id = q.id and a.attempt_id = p_attempt
      left join ex_written w on w.question_id = q.id and w.attempt_id = p_attempt
     where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections)
  ), per as (
    select section_key,
           count(*) filter (where qtype = 'mcq' and choice is not null and correct is not null and choice = correct) as c,
           count(*) filter (where qtype = 'mcq' and choice is not null and correct is not null and choice <> correct) as w,
           count(*) filter (where qtype = 'mcq' and choice is null) as s, count(*) as total, sum(wm) as wm
      from q group by section_key)
  select coalesce(jsonb_agg(jsonb_build_object('section', section_key, 'correct', c, 'wrong', w, 'skipped', s, 'total', total,
            'marks', round(c * v_exam.marks_correct - w * v_exam.marks_wrong + wm, 2))), '[]'::jsonb), coalesce(sum(c),0), coalesce(sum(w),0), coalesce(sum(s),0), coalesce(sum(wm),0)
    into v_details, v_c, v_w, v_s, v_wr from per;
  select count(*), coalesce(sum(coalesce(q.marks, 1)), 0),
         count(*) filter (where w.checked_at is not null or w.attempt_id is null)
    into v_wt, v_wf, v_wc
    from ex_questions q left join ex_written w on w.question_id = q.id and w.attempt_id = p_attempt
   where q.exam_id = v_exam.id and q.qtype = 'written' and q.section_key = any (v_attempt.sections);
  update ex_attempts set correct = v_c, wrong = v_w, skipped = v_s,
         score = round(v_c * v_exam.marks_correct - v_w * v_exam.marks_wrong + v_wr, 2),
         details = jsonb_build_object('sections', v_details, 'marks_correct', v_exam.marks_correct, 'marks_wrong', v_exam.marks_wrong,
                     'written', case when v_wt > 0 then jsonb_build_object('marks', v_wr, 'full', v_wf, 'total', v_wt, 'checked', v_wc) end)
   where id = p_attempt;
end $$;
revoke execute on function public.ex_score_attempt(uuid) from public, anon, authenticated;

create or replace function public.ex_mark_written(p_attempt uuid, p_question uuid, p_marks numeric, p_comment text, p_marked text[])
returns numeric language plpgsql security definer set search_path = public as $$
declare a public.ex_attempts; v_max numeric; v_score numeric;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not public.ex_can_edit_exam(a.exam_id) then raise exception 'Not your exam'; end if;
  select coalesce(marks, 1) into v_max from ex_questions where id = p_question and exam_id = a.exam_id and qtype = 'written';
  if v_max is null then raise exception 'Question not in this exam'; end if;
  if p_marks is null or p_marks < 0 or p_marks > v_max then raise exception 'Marks must be from 0 to %', v_max; end if;
  if exists (select 1 from unnest(coalesce(p_marked, '{}')) x where split_part(x, '/', 1) <> p_attempt::text) then raise exception 'Wrong file'; end if;
  insert into ex_written (attempt_id, question_id, marks, comment, marked, checked_at)
  values (p_attempt, p_question, p_marks, nullif(btrim(p_comment), ''), coalesce(p_marked, '{}'), now())
  on conflict (attempt_id, question_id) do update set marks = excluded.marks, comment = excluded.comment, checked_at = now(),
    marked = case when array_length(excluded.marked, 1) > 0 then excluded.marked else ex_written.marked end;
  if a.finished_at is not null then perform public.ex_score_attempt(p_attempt); end if;
  select score into v_score from ex_attempts where id = p_attempt;
  return v_score;
end $$;

-- Every written answer of one exam, for the checking page.
create or replace function public.ex_written_list(p_exam uuid)
returns table (attempt_id uuid, name text, question_id uuid, number int, body text, image_url text, full_marks numeric, model text,
               pages text[], marked text[], marks numeric, comment text, checked_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_can_edit_exam(p_exam) then raise exception 'Not your exam'; end if;
  return query select a.id, coalesce(a.guest_name, p.full_name, 'Unnamed'), q.id, q.number, q.body, q.image_url, coalesce(q.marks, 1), k.explanation, w.pages, w.marked, w.marks, w.comment, w.checked_at
    from ex_written w join ex_attempts a on a.id = w.attempt_id join ex_questions q on q.id = w.question_id
    left join ex_keys k on k.question_id = q.id left join ex_profiles p on p.id = a.user_id
   where a.exam_id = p_exam and a.finished_at is not null order by q.number, a.finished_at;
end $$;
-- A written question's model answer is kept beside the key, so ex_keys may have no "correct".
alter table public.ex_keys alter column correct drop not null;

-- ================================================================ starting an exam
create or replace function public.ex_ends_at(e public.ex_exams)
returns timestamptz language sql immutable set search_path = public as $$
  select case when e.live then e.starts_at + make_interval(mins => e.duration_min) end;
$$;

create or replace function public.ex_join_info(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e public.ex_exams;
begin
  select * into e from ex_exams where share_code = p_code;
  if not found or e.status = 'draft' then raise exception 'This exam link is not open'; end if;
  return jsonb_build_object('id', e.id, 'title', e.title, 'instructions', e.instructions, 'duration_min', e.duration_min,
    'marks_correct', e.marks_correct, 'marks_wrong', e.marks_wrong, 'sections', e.sections, 'pick_groups', e.pick_groups, 'option_labels', e.option_labels,
    'status', e.status, 'allow_guests', e.allow_guests and e.visibility <> 'community', 'visibility', e.visibility,
    'live', e.live, 'starts_at', e.starts_at, 'ends_at', public.ex_ends_at(e), 'now', now(), 'one_per_browser', e.one_per_browser,
    'member', e.visibility <> 'community' or public.ex_is_member(e.community_id) or public.ex_can_edit_exam(e.id),
    'community', (select name from ex_communities where id = e.community_id),
    'host', (select full_name from ex_profiles where id = e.created_by),
    'questions', (select count(*) from ex_questions q where q.exam_id = e.id),
    'written', (select count(*) from ex_questions q where q.exam_id = e.id and q.qtype = 'written'));
end $$;
grant execute on function public.ex_join_info(text) to anon, authenticated;

drop function if exists public.ex_join_start(text, text, text[], uuid);
create or replace function public.ex_join_start(p_code text, p_name text, p_sections text[] default null, p_token uuid default null, p_device text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); e public.ex_exams; a public.ex_attempts;
  v_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
  v_dev text := left(nullif(p_device, ''), 64);
begin
  select * into e from ex_exams where share_code = p_code;
  if not found or e.status = 'draft' then raise exception 'This exam link is not open'; end if;

  if v_uid is not null then
    select * into a from ex_attempts where exam_id = e.id and user_id = v_uid;
  elsif p_token is not null then
    select * into a from ex_attempts where exam_id = e.id and guest_token = p_token;
  end if;
  if a.id is null and v_uid is null and v_dev is not null then
    perform pg_advisory_xact_lock(hashtextextended(e.id::text || v_dev, 0));
    -- a closed tab forgets its name, but an exam still running on this browser goes on where it was
    select * into a from ex_attempts where exam_id = e.id and device = v_dev and user_id is null and finished_at is null and now() < deadline order by started_at desc limit 1;
    if a.id is null and e.one_per_browser and exists (select 1 from ex_attempts where exam_id = e.id and device = v_dev) then
      raise exception 'This browser has already submitted this exam';
    end if;
  end if;
  if a.id is not null then
    return jsonb_build_object('attempt', a.id, 'token', a.guest_token, 'finished', a.finished_at is not null);
  end if;
  if v_name is null and p_sections is null and v_uid is null then return jsonb_build_object('attempt', null); end if;  -- only asking whether there is one to go on with

  if e.status <> 'published' then raise exception 'This exam is closed'; end if;
  if v_uid is null and (not e.allow_guests or e.visibility = 'community') then raise exception 'Please sign in to take this exam'; end if;
  if v_uid is not null and not public.ex_is_active() then raise exception 'This account is suspended'; end if;
  if e.visibility = 'community' and not (public.ex_is_member(e.community_id) or public.ex_can_edit_exam(e.id)) then raise exception 'Only members of the community can take this exam'; end if;
  if e.live and now() < e.starts_at then raise exception 'The exam has not started yet'; end if;
  if e.live and now() >= public.ex_ends_at(e) then raise exception 'The live exam is over'; end if;
  if v_uid is null and (v_name is null or length(v_name) > 60) then raise exception 'Please write your name'; end if;
  if v_uid is null and e.one_per_browser and v_dev is null then raise exception 'This browser could not be recognised'; end if;
  if (select count(*) from ex_attempts where exam_id = e.id) >= 3000 then raise exception 'This exam is full'; end if;
  if v_uid is not null then select full_name into v_name from ex_profiles where id = v_uid; end if;

  -- a live exam ends for everyone at the same moment
  insert into ex_attempts (exam_id, user_id, sections, deadline, guest_name, guest_token, device)
  values (e.id, v_uid, public.ex_pick_sections(e, p_sections), coalesce(public.ex_ends_at(e), now() + make_interval(mins => e.duration_min)),
          left(v_name, 60), gen_random_uuid(), v_dev) returning * into a;
  return jsonb_build_object('attempt', a.id, 'token', a.guest_token, 'finished', false);
end $$;
grant execute on function public.ex_join_start(text, text, text[], uuid, text) to anon, authenticated;

create or replace function public.ex_start_attempt(p_exam uuid, p_sections text[] default null)
returns public.ex_attempts language plpgsql security definer set search_path = public as $$
declare v_code text; r jsonb; a public.ex_attempts;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select share_code into v_code from ex_exams where id = p_exam;
  r := public.ex_join_start(coalesce(v_code, ''), null, p_sections, null, null);
  select * into a from ex_attempts where id = (r->>'attempt')::uuid;
  return a;
end $$;

create or replace function public.ex_join_answer(p_attempt uuid, p_token uuid, p_question uuid, p_choice int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_q public.ex_questions; v_choice smallint; v_new boolean := false;
begin
  select * into v_attempt from ex_attempts where id = p_attempt for update;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is not null then raise exception 'This exam is already submitted'; end if;
  if now() > v_attempt.deadline + interval '10 seconds' then raise exception 'Time is over'; end if;
  select * into v_q from ex_questions where id = p_question;
  if not found or v_q.qtype <> 'mcq' or v_q.exam_id <> v_attempt.exam_id or not (v_q.section_key = any (v_attempt.sections)) then raise exception 'Question not in this exam'; end if;
  if p_choice is null or p_choice < 0 or p_choice >= array_length(v_q.options, 1) then raise exception 'Invalid option'; end if;
  insert into ex_answers (attempt_id, question_id, choice) values (p_attempt, p_question, p_choice)
  on conflict (attempt_id, question_id) do nothing returning choice into v_choice;
  if v_choice is not null then v_new := true;
  else select choice into v_choice from ex_answers where attempt_id = p_attempt and question_id = p_question; end if;
  return jsonb_build_object('question_id', p_question, 'choice', v_choice, 'locked', true, 'new', v_new);
end $$;

create or replace function public.ex_join_paper(p_attempt uuid, p_token uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a public.ex_attempts; e public.ex_exams;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(a, p_token) then raise exception 'Attempt not found'; end if;
  select * into e from ex_exams where id = a.exam_id;
  return jsonb_build_object(
    'attempt', jsonb_build_object('id', a.id, 'sections', a.sections, 'deadline', a.deadline, 'finished_at', a.finished_at, 'name', a.guest_name, 'tab_switches', a.tab_switches),
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'sections', e.sections, 'option_labels', e.option_labels, 'marks_correct', e.marks_correct,
                               'marks_wrong', e.marks_wrong, 'duration_min', e.duration_min, 'live', e.live),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'section_key', q.section_key, 'qtype', q.qtype, 'marks', q.marks,
                    'body', q.body, 'options', q.options, 'image_url', q.image_url, 'body_as_image', q.body_as_image) order by q.number), '[]'::jsonb)
                    from ex_questions q where q.exam_id = e.id and q.section_key = any (a.sections)),
    'written', (select coalesce(jsonb_object_agg(w.question_id, coalesce(array_length(w.pages, 1), 0)), '{}'::jsonb) from ex_written w where w.attempt_id = p_attempt),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('question_id', x.question_id, 'choice', x.choice)), '[]'::jsonb) from ex_answers x where x.attempt_id = p_attempt));
end $$;
grant execute on function public.ex_join_paper(uuid, uuid) to anon, authenticated;

create or replace function public.ex_result_json(p_attempt uuid, p_editor boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a public.ex_attempts; e public.ex_exams; v_show boolean; v_items jsonb;
begin
  select * into a from ex_attempts where id = p_attempt;
  select * into e from ex_exams where id = a.exam_id;
  if e.live and now() < public.ex_ends_at(e) and not p_editor then raise exception 'The result opens when the live exam ends'; end if;
  v_show := e.show_answers_after or p_editor;
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'section', q.section_key, 'qtype', q.qtype, 'marks', q.marks,
           'body', q.body, 'options', q.options, 'image_url', q.image_url, 'body_as_image', q.body_as_image, 'origin', q.origin, 'source', q.source,
           'choice', x.choice, 'correct', case when v_show then k.correct end, 'explanation', case when v_show then k.explanation end,
           'written', case when w.attempt_id is not null then jsonb_build_object('pages', coalesce(array_length(w.pages, 1), 0), 'marks', w.marks, 'comment', w.comment, 'checked', w.checked_at is not null) end) order by q.number), '[]'::jsonb)
    into v_items from ex_questions q left join ex_keys k on k.question_id = q.id
    left join ex_answers x on x.question_id = q.id and x.attempt_id = p_attempt
    left join ex_written w on w.question_id = q.id and w.attempt_id = p_attempt
   where q.exam_id = e.id and q.section_key = any (a.sections);
  return jsonb_build_object(
    'attempt', to_jsonb(a) - 'guest_token' - 'events' - 'device',
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'sections', e.sections, 'marks_correct', e.marks_correct, 'marks_wrong', e.marks_wrong,
                               'option_labels', e.option_labels, 'duration_min', e.duration_min, 'live', e.live, 'code', e.share_code, 'again', a.user_id is null and not e.one_per_browser and not e.live and e.status = 'published'),
    'rank', (select count(*) + 1 from ex_attempts where exam_id = e.id and finished_at is not null and score > a.score),
    'total_finished', (select count(*) from ex_attempts where exam_id = e.id and finished_at is not null),
    'full_marks', (select coalesce(sum(case when q.qtype = 'written' then coalesce(q.marks, 1) else e.marks_correct end), 0) from ex_questions q where q.exam_id = e.id and q.section_key = any (a.sections)),
    'items', v_items);
end $$;
revoke execute on function public.ex_result_json(uuid, boolean) from public, anon, authenticated;

-- The rank list of a live exam, for everyone who sat it, once it is over. Sheets left open are handed in first.
create or replace function public.ex_live_ranks(p_attempt uuid, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.ex_attempts; e public.ex_exams; r record;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not (public.ex_attempt_ok(a, p_token) or public.ex_can_edit_exam(a.exam_id)) then raise exception 'Attempt not found'; end if;
  select * into e from ex_exams where id = a.exam_id;
  if not e.live then return null; end if;
  if now() < public.ex_ends_at(e) then
    return jsonb_build_object('ends_at', public.ex_ends_at(e), 'now', now(), 'sitting', (select count(*) from ex_attempts where exam_id = e.id));
  end if;
  for r in select id from ex_attempts where exam_id = e.id and finished_at is null and now() > deadline + interval '15 seconds' for update skip locked loop
    update ex_attempts set finished_at = deadline where id = r.id; perform public.ex_score_attempt(r.id);
  end loop;
  return jsonb_build_object('list', (select coalesce(jsonb_agg(jsonb_build_object('rank', t.rk, 'name', t.name, 'score', t.score, 'me', t.id = p_attempt) order by t.rk, t.finished_at), '[]'::jsonb)
    from (select x.id, x.score, x.finished_at, coalesce(x.guest_name, 'Unnamed') as name, rank() over (order by x.score desc) as rk
            from ex_attempts x where x.exam_id = e.id and x.finished_at is not null) t where t.rk <= 100 or t.id = p_attempt));
end $$;
revoke execute on function public.ex_live_ranks(uuid, uuid) from public; grant execute on function public.ex_live_ranks(uuid, uuid) to anon, authenticated;

-- ================================================================ question bank: more kinds of papers, signed-in people only
alter table public.ex_bank_sets add column if not exists pattern jsonb;       -- the paper's own rule: {"min":60,"mark":1,"neg":0.25}
alter table public.ex_bank_questions add column if not exists qtype text not null default 'mcq';
alter table public.ex_bank_questions add column if not exists marks numeric;
alter table public.ex_bank_questions drop constraint if exists ex_bank_questions_options_check;
alter table public.ex_bank_questions add constraint ex_bank_questions_options_check check (qtype = 'written' or array_length(options, 1) between 4 and 5);
alter table public.ex_bank_questions drop constraint if exists ex_bank_questions_answer_check;
alter table public.ex_bank_questions add constraint ex_bank_questions_answer_check check (answer is null or answer between 0 and 4);
drop policy if exists ex_bank_sets_read on public.ex_bank_sets;
create policy ex_bank_sets_read on public.ex_bank_sets for select to authenticated using (live and public.ex_is_active());
drop policy if exists ex_bank_questions_read on public.ex_bank_questions;
create policy ex_bank_questions_read on public.ex_bank_questions for select to authenticated
  using (exists (select 1 from public.ex_bank_sets s where s.id = set_id and s.live));
revoke all on public.ex_bank_sets, public.ex_bank_questions from anon;

create or replace function public.ex_bank_import(p jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare s jsonb := p->'set'; v_id text := lower(btrim(s->>'id')); v_start int := 0; v_n int;
begin
  if v_id is null or v_id = '' then raise exception 'The set needs an id'; end if;
  if jsonb_typeof(p->'questions') is distinct from 'array' then raise exception 'questions must be a list'; end if;
  insert into ex_bank_sets (id, uni, unit, year, label, source, origin, live, pattern)
  values (v_id, s->>'uni', nullif(s->>'unit',''), nullif(s->>'year','')::int, s->>'label', s->>'source', coalesce(nullif(s->>'origin',''), 'past'), coalesce((s->>'live')::boolean, true), s->'pattern')
  on conflict (id) do update set uni = excluded.uni, unit = excluded.unit, year = excluded.year, label = excluded.label, source = excluded.source, origin = excluded.origin, live = excluded.live,
    pattern = coalesce(excluded.pattern, ex_bank_sets.pattern);
  if coalesce((p->>'replace')::boolean, true) then
    -- questions that stay keep their id, so students' progress and mistake notebooks still point at them
    delete from ex_bank_questions where set_id = v_id and number > jsonb_array_length(p->'questions');
  else select coalesce(max(number), 0) into v_start from ex_bank_questions where set_id = v_id; end if;
  insert into ex_bank_questions as b (set_id, number, subject, chapter, level, qtype, marks, body, options, answer, explanation, figure_tikz, figure_svg, image_url, source)
  select v_id, v_start + t.ord::int, q->>'subject', nullif(q->>'chapter',''), nullif(q->>'level',''), coalesce(nullif(q->>'qtype',''), 'mcq'), nullif(q->>'marks','')::numeric, q->>'body',
         case when jsonb_typeof(q->'options') = 'array' then array(select jsonb_array_elements_text(q->'options')) else '{}' end, nullif(q->>'answer','')::smallint,
         nullif(q->>'explanation',''), nullif(q->>'figure_tikz',''), nullif(q->>'figure_svg',''), nullif(q->>'image_url',''), nullif(q->>'source','')
    from jsonb_array_elements(p->'questions') with ordinality as t(q, ord)
  on conflict (set_id, number) do update set subject = excluded.subject, chapter = excluded.chapter, level = excluded.level, qtype = excluded.qtype, marks = excluded.marks, body = excluded.body,
    options = excluded.options, answer = excluded.answer, explanation = excluded.explanation, figure_tikz = excluded.figure_tikz, figure_svg = excluded.figure_svg, image_url = excluded.image_url, source = excluded.source;
  get diagnostics v_n = row_count;
  return jsonb_build_object('set', v_id, 'questions', v_n);
end $$;
revoke execute on function public.ex_bank_import(jsonb) from public, anon; grant execute on function public.ex_bank_import(jsonb) to authenticated;

-- ================================================================ saved practice
create table if not exists public.ex_practice (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users(id) on delete cascade,
  title    text not null, uni text, kind text not null, set_id text,
  score    numeric not null, full_marks numeric not null, right_n int not null, wrong_n int not null, skip_n int not null,
  by_topic jsonb not null default '{}'::jsonb,       -- {"phy":[right,wrong,skipped], "p1-3":[…]}
  at       timestamptz not null default now()
);
create index if not exists ex_practice_user on public.ex_practice (user_id, at desc);
create table if not exists public.ex_seen (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.ex_bank_questions(id) on delete cascade,
  times int not null default 1, wrong boolean not null default false,   -- wrong: it is in the mistake notebook
  last_choice smallint, right_at timestamptz, last_at timestamptz not null default now(),
  primary key (user_id, question_id)
);
create index if not exists ex_seen_right on public.ex_seen (right_at);
alter table public.ex_practice enable row level security; alter table public.ex_seen enable row level security;
drop policy if exists ex_practice_read on public.ex_practice;
create policy ex_practice_read on public.ex_practice for select to authenticated using (user_id = auth.uid() or public.ex_is_admin());
drop policy if exists ex_seen_read on public.ex_seen;
create policy ex_seen_read on public.ex_seen for select to authenticated using (user_id = auth.uid());
revoke all on public.ex_practice, public.ex_seen from anon; revoke insert, update, delete on public.ex_practice, public.ex_seen from authenticated;
grant select on public.ex_practice, public.ex_seen to authenticated;

-- Hand in a practice test. Bank questions are marked here from the bank's own answers; only AI-made ones are taken as reported.
create or replace function public.ex_practice_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_mark numeric := greatest(0.01, least(20, coalesce((p->>'mark')::numeric, 1))); v_neg numeric := greatest(0, least(20, coalesce((p->>'neg')::numeric, 0)));
  r int; w int; k int; v_by jsonb;
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;
  if jsonb_array_length(coalesce(p->'answers', '[]')) + jsonb_array_length(coalesce(p->'ai', '[]')) not between 1 and 200 then raise exception 'Nothing to save'; end if;
  create temp table if not exists ex_tmp (qid uuid, s text, ch text, c int, ok boolean) on commit drop;
  truncate ex_tmp;
  insert into ex_tmp select distinct on (b.id) b.id, b.subject, b.chapter, (x->>'c')::int, case when x->>'c' is null then null else (x->>'c')::int = b.answer end
    from jsonb_array_elements(coalesce(p->'answers', '[]')) x join ex_bank_questions b on b.id = (x->>'id')::uuid and b.answer is not null;
  insert into ex_seen as z (user_id, question_id, wrong, last_choice, right_at)
    select v_uid, qid, coalesce(not ok, false), c, case when ok then now() end from ex_tmp
  on conflict (user_id, question_id) do update set times = z.times + 1, last_at = now(), last_choice = coalesce(excluded.last_choice, z.last_choice),
    wrong = case when excluded.last_choice is null then z.wrong else excluded.wrong end, right_at = coalesce(z.right_at, excluded.right_at);
  insert into ex_tmp select null, x->>'s', x->>'ch', null, (x->>'ok')::boolean from jsonb_array_elements(coalesce(p->'ai', '[]')) x;
  select count(*) filter (where ok), count(*) filter (where not ok), count(*) filter (where ok is null) into r, w, k from ex_tmp;
  select coalesce(jsonb_object_agg(t, a), '{}') into v_by from (
    select t, jsonb_build_array(count(*) filter (where ok), count(*) filter (where not ok), count(*) filter (where ok is null)) a
      from (select s t, ok from ex_tmp union all select ch, ok from ex_tmp) y where t is not null group by t) z;
  insert into ex_practice (user_id, title, uni, kind, set_id, score, full_marks, right_n, wrong_n, skip_n, by_topic)
  values (v_uid, left(coalesce(p->>'title', 'Practice'), 140), left(p->>'uni', 20), left(coalesce(p->>'kind', 'quick'), 20), left(p->>'set', 60),
          round(r * v_mark - w * v_neg, 2), round((r + w + k) * v_mark, 2), r, w, k, v_by) returning id into v_id;
  return jsonb_build_object('id', v_id, 'right', r, 'wrong', w, 'skipped', k);
end $$;

-- Days in a row with a practice or an exam, up to today or yesterday (Dhaka time).
create or replace function public.ex_streak(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  with d as (select distinct (at at time zone 'Asia/Dhaka')::date as day from ex_practice where user_id = p_user
             union select (finished_at at time zone 'Asia/Dhaka')::date from ex_attempts where user_id = p_user and finished_at is not null),
  g as (select day, day - (row_number() over (order by day))::int as grp from d)
  select coalesce((select count(*)::int from g where grp = (select grp from g where day >= (now() at time zone 'Asia/Dhaka')::date - 1 order by day desc limit 1)), 0);
$$;
revoke execute on function public.ex_streak(uuid) from public, anon, authenticated;

-- One point for each bank question answered right for the first time, so repeating a test adds nothing.
create or replace function public.ex_leaderboard(p_days int default 7)
returns table (rank int, name text, avatar text, points int, streak int, me boolean) language sql stable security definer set search_path = public as $$
  with t as (select user_id, count(*)::int pts from ex_seen where right_at is not null and (p_days is null or right_at > now() - make_interval(days => p_days)) group by user_id),
  r as (select t.*, rank() over (order by pts desc)::int rk from t join ex_profiles p on p.id = t.user_id where not p.suspended)
  select r.rk, coalesce(p.full_name, 'Unnamed'), p.avatar_url, r.pts, public.ex_streak(r.user_id), r.user_id = auth.uid()
    from r join ex_profiles p on p.id = r.user_id where auth.uid() is not null and (r.rk <= 50 or r.user_id = auth.uid()) order by r.rk, 2 limit 60;
$$;

create or replace function public.ex_my_progress()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('streak', public.ex_streak(auth.uid()),
    'points', (select count(*) from ex_seen where user_id = auth.uid() and right_at is not null),
    'mistakes', (select count(*) from ex_seen where user_id = auth.uid() and wrong),
    'practice', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.at) from (select * from ex_practice where user_id = auth.uid() order by at desc limit 200) x), '[]'),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', e.title, 'score', a.score, 'at', a.finished_at, 'by', a.details->'sections',
         'rank', case when e.live and now() < public.ex_ends_at(e) then null else (select count(*) + 1 from ex_attempts b where b.exam_id = a.exam_id and b.finished_at is not null and b.score > a.score) end) order by a.finished_at desc)
       from ex_attempts a join ex_exams e on e.id = a.exam_id where a.user_id = auth.uid() and a.finished_at is not null and not (e.live and now() < public.ex_ends_at(e))), '[]'));
$$;

create or replace function public.ex_admin_marks(p_search text default null)
returns table (name text, email text, avatar text, kind text, title text, score numeric, full_marks numeric, at timestamptz) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query select * from (
    select p.full_name, p.email, p.avatar_url, 'exam'::text, e.title, a.score, null::numeric, a.finished_at from ex_attempts a join ex_exams e on e.id = a.exam_id join ex_profiles p on p.id = a.user_id where a.finished_at is not null
    union all select p.full_name, p.email, p.avatar_url, 'practice', x.title, x.score, x.full_marks, x.at from ex_practice x join ex_profiles p on p.id = x.user_id) t
   where p_search is null or t.full_name ilike '%' || p_search || '%' or t.email ilike '%' || p_search || '%' order by 8 desc limit 300;
end $$;

-- ================================================================ premium: an examiner's own name or logo on papers
alter table public.ex_profiles add column if not exists premium boolean not null default false;
alter table public.ex_profiles add column if not exists brand_name text;
alter table public.ex_profiles add column if not exists brand_logo text;
create or replace function public.ex_admin_set_premium(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  update ex_profiles set premium = p_on where id = p_user;
  perform public.ex_log(case when p_on then 'premium_on' else 'premium_off' end, p_user, null);
end $$;
create or replace function public.ex_set_brand(p_name text, p_logo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from ex_profiles where id = auth.uid() and (premium or role = 'owner')) then raise exception 'Premium only'; end if;
  if p_logo is not null and (p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' or length(p_logo) > 300000) then raise exception 'The logo is too big'; end if;
  update ex_profiles set brand_name = left(nullif(btrim(p_name), ''), 80), brand_logo = p_logo where id = auth.uid();
end $$;
create or replace function public.ex_exam_brand(p_exam uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', p.brand_name, 'logo', p.brand_logo) from ex_exams e join ex_profiles p on p.id = e.created_by
   where e.id = p_exam and (p.premium or p.role = 'owner') and (p.brand_name is not null or p.brand_logo is not null) and public.ex_can_edit_exam(e.id);
$$;

revoke execute on function public.ex_community_join(text), public.ex_community_read(uuid), public.ex_community_members(uuid), public.ex_remark_send(uuid, text), public.ex_my_remarks(), public.ex_my_nav(),
  public.ex_mark_written(uuid, uuid, numeric, text, text[]), public.ex_written_list(uuid), public.ex_practice_save(jsonb), public.ex_leaderboard(int), public.ex_my_progress(), public.ex_admin_marks(text),
  public.ex_admin_set_premium(uuid, boolean), public.ex_set_brand(text, text), public.ex_exam_brand(uuid), public.ex_start_attempt(uuid, text[]) from public, anon;
grant execute on function public.ex_community_join(text), public.ex_community_read(uuid), public.ex_community_members(uuid), public.ex_remark_send(uuid, text), public.ex_my_remarks(), public.ex_my_nav(),
  public.ex_mark_written(uuid, uuid, numeric, text, text[]), public.ex_written_list(uuid), public.ex_practice_save(jsonb), public.ex_leaderboard(int), public.ex_my_progress(), public.ex_admin_marks(text),
  public.ex_admin_set_premium(uuid, boolean), public.ex_set_brand(text, text), public.ex_exam_brand(uuid), public.ex_start_attempt(uuid, text[]) to authenticated;

-- Sessions are grouped by their first year (2024-25 -> 2024). Three sets that came with v6.0 had the second year.
update public.ex_bank_sets set year = 2024 where id in ('jnu-a-2425-s1','jnu-a-2425-s2','jnu-a-2425-s3','med-2425') and year = 2025;
update public.ex_bank_sets set year = 2025 where id = 'med-2526' and year = 2026;
