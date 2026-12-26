-- Admission Mock Exam app: database schema for Supabase
-- Every table starts with ex_ so it can share a Supabase project without clashing.
-- Run this whole file once in the Supabase SQL editor (or as a migration).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- Profiles (one row per signed-in Google user)
-- ---------------------------------------------------------------
create table if not exists public.ex_profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  avatar_url  text,
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

create or replace function public.ex_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.ex_profiles where id = auth.uid()), false);
$$;

create or replace function public.ex_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.ex_profiles (id, full_name, avatar_url)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
          new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists ex_on_auth_user_created on auth.users;
create trigger ex_on_auth_user_created
  after insert on auth.users
  for each row execute function public.ex_handle_new_user();

-- ---------------------------------------------------------------
-- Exam formats (templates: JnU A unit, Agri guccho, ...)
-- sections: [{key, name, name_bn, count, group}]  group = null means compulsory
-- pick_groups: {"opt": 1} means pick 1 section out of the sections whose group is "opt"
-- ---------------------------------------------------------------
create table if not exists public.ex_formats (
  id             text primary key,
  name           text not null,
  name_bn        text,
  info           text,
  duration_min   int not null,
  marks_correct  numeric not null,
  marks_wrong    numeric not null default 0,
  sections       jsonb not null,
  pick_groups    jsonb not null default '{}'::jsonb,
  option_labels  text not null default 'bn',
  source         text,
  sort_order     int not null default 0
);

-- ---------------------------------------------------------------
-- Exams (one uploaded question paper = one exam)
-- ---------------------------------------------------------------
create table if not exists public.ex_exams (
  id                 uuid primary key default gen_random_uuid(),
  format_id          text references public.ex_formats(id),
  title              text not null,
  instructions       text,
  duration_min       int not null check (duration_min between 1 and 600),
  marks_correct      numeric not null check (marks_correct > 0),
  marks_wrong        numeric not null default 0 check (marks_wrong >= 0),
  sections           jsonb not null,
  pick_groups        jsonb not null default '{}'::jsonb,
  option_labels      text not null default 'bn' check (option_labels in ('bn','en')),
  status             text not null default 'draft' check (status in ('draft','published','closed')),
  show_answers_after boolean not null default true,
  created_by         uuid default auth.uid() references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  published_at       timestamptz
);

create table if not exists public.ex_questions (
  id            uuid primary key default gen_random_uuid(),
  exam_id       uuid not null references public.ex_exams(id) on delete cascade,
  number        int not null,
  section_key   text not null,
  body          text not null default '',
  options       text[] not null default array['','','',''],
  image_url     text,
  body_as_image boolean not null default false,
  constraint ex_questions_exam_number_key unique (exam_id, number) deferrable initially deferred,
  check (array_length(options, 1) = 4)
);
create index if not exists ex_questions_exam_idx on public.ex_questions(exam_id);

-- Correct answers live in their own table so test-takers can never read them.
create table if not exists public.ex_keys (
  question_id  uuid primary key references public.ex_questions(id) on delete cascade,
  correct      smallint not null check (correct between 0 and 3),
  explanation  text
);

-- ---------------------------------------------------------------
-- Attempts and answers
-- ---------------------------------------------------------------
create table if not exists public.ex_attempts (
  id           uuid primary key default gen_random_uuid(),
  exam_id      uuid not null references public.ex_exams(id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sections     text[] not null,
  started_at   timestamptz not null default now(),
  deadline     timestamptz not null,
  finished_at  timestamptz,
  score        numeric,
  correct      int,
  wrong        int,
  skipped      int,
  details      jsonb,
  unique (exam_id, user_id)
);

create table if not exists public.ex_answers (
  attempt_id   uuid not null references public.ex_attempts(id) on delete cascade,
  question_id  uuid not null references public.ex_questions(id) on delete cascade,
  choice       smallint not null check (choice between 0 and 3),
  answered_at  timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

-- An answer, once stored, can never be changed (not even by an admin).
create or replace function public.ex_block_answer_update()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'An answer cannot be changed once it is marked';
end $$;

drop trigger if exists ex_answers_no_update on public.ex_answers;
create trigger ex_answers_no_update
  before update on public.ex_answers
  for each row execute function public.ex_block_answer_update();

-- ---------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------
alter table public.ex_profiles  enable row level security;
alter table public.ex_formats   enable row level security;
alter table public.ex_exams     enable row level security;
alter table public.ex_questions enable row level security;
alter table public.ex_keys      enable row level security;
alter table public.ex_attempts  enable row level security;
alter table public.ex_answers   enable row level security;

-- profiles
drop policy if exists ex_profiles_read on public.ex_profiles;
create policy ex_profiles_read on public.ex_profiles for select to authenticated
  using (id = auth.uid() or public.ex_is_admin());
drop policy if exists ex_profiles_update_own on public.ex_profiles;
create policy ex_profiles_update_own on public.ex_profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.ex_profiles from anon, authenticated;
grant update (full_name) on public.ex_profiles to authenticated;

-- formats
drop policy if exists ex_formats_read on public.ex_formats;
create policy ex_formats_read on public.ex_formats for select to anon, authenticated using (true);
drop policy if exists ex_formats_admin on public.ex_formats;
create policy ex_formats_admin on public.ex_formats for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

-- exams
drop policy if exists ex_exams_read on public.ex_exams;
create policy ex_exams_read on public.ex_exams for select to authenticated
  using (status in ('published','closed') or public.ex_is_admin());
drop policy if exists ex_exams_admin on public.ex_exams;
create policy ex_exams_admin on public.ex_exams for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

-- questions: an examinee sees a question only after starting that exam,
-- and only for the subjects they chose.
drop policy if exists ex_questions_read on public.ex_questions;
create policy ex_questions_read on public.ex_questions for select to authenticated
  using (
    public.ex_is_admin()
    or exists (
      select 1 from public.ex_attempts a
      where a.exam_id = ex_questions.exam_id
        and a.user_id = auth.uid()
        and ex_questions.section_key = any (a.sections)
    )
  );
drop policy if exists ex_questions_admin on public.ex_questions;
create policy ex_questions_admin on public.ex_questions for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

-- keys: admin only
drop policy if exists ex_keys_admin on public.ex_keys;
create policy ex_keys_admin on public.ex_keys for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

-- attempts: read own; admin may read and delete (to let someone retake)
drop policy if exists ex_attempts_read on public.ex_attempts;
create policy ex_attempts_read on public.ex_attempts for select to authenticated
  using (user_id = auth.uid() or public.ex_is_admin());
drop policy if exists ex_attempts_admin_delete on public.ex_attempts;
create policy ex_attempts_admin_delete on public.ex_attempts for delete to authenticated
  using (public.ex_is_admin());

-- answers: read own; nobody writes directly (only through ex_submit_answer)
drop policy if exists ex_answers_read on public.ex_answers;
create policy ex_answers_read on public.ex_answers for select to authenticated
  using (
    public.ex_is_admin()
    or exists (select 1 from public.ex_attempts a where a.id = ex_answers.attempt_id and a.user_id = auth.uid())
  );

-- ---------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------

-- Start (or resume) an attempt. p_sections = the subjects the examinee chose.
create or replace function public.ex_start_attempt(p_exam uuid, p_sections text[] default null)
returns public.ex_attempts
language plpgsql security definer set search_path = public as $$
declare
  v_uid      uuid := auth.uid();
  v_exam     public.ex_exams;
  v_attempt  public.ex_attempts;
  v_required text[];
  v_all      text[];
  v_chosen   text[];
  v_group    text;
  v_need     int;
  v_have     int;
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;

  select * into v_exam from public.ex_exams where id = p_exam;
  if not found then raise exception 'Exam not found'; end if;

  select * into v_attempt from public.ex_attempts where exam_id = p_exam and user_id = v_uid;
  if found then return v_attempt; end if;

  if v_exam.status <> 'published' then raise exception 'This exam is not open'; end if;

  select array_agg(s->>'key') filter (where coalesce(s->>'group','') = ''),
         array_agg(s->>'key')
    into v_required, v_all
    from jsonb_array_elements(v_exam.sections) s;

  v_chosen := coalesce(v_required, '{}');

  for v_group, v_need in
    select key, value::int from jsonb_each_text(v_exam.pick_groups)
  loop
    select count(*) into v_have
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

-- Mark one answer. The first mark is final: a second call never changes it.
create or replace function public.ex_submit_answer(p_attempt uuid, p_question uuid, p_choice int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_attempt public.ex_attempts;
  v_q       public.ex_questions;
  v_choice  smallint;
  v_new     boolean := false;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or v_attempt.user_id <> auth.uid() then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is not null then raise exception 'This exam is already submitted'; end if;
  if now() > v_attempt.deadline + interval '10 seconds' then raise exception 'Time is over'; end if;
  if p_choice is null or p_choice < 0 or p_choice > 3 then raise exception 'Invalid option'; end if;

  select * into v_q from public.ex_questions where id = p_question;
  if not found or v_q.exam_id <> v_attempt.exam_id or not (v_q.section_key = any (v_attempt.sections)) then
    raise exception 'Question not in this exam';
  end if;

  insert into public.ex_answers (attempt_id, question_id, choice)
  values (p_attempt, p_question, p_choice)
  on conflict (attempt_id, question_id) do nothing
  returning choice into v_choice;

  if v_choice is not null then
    v_new := true;
  else
    select choice into v_choice from public.ex_answers
     where attempt_id = p_attempt and question_id = p_question;
  end if;

  return jsonb_build_object('question_id', p_question, 'choice', v_choice, 'locked', true, 'new', v_new);
end $$;

-- Work out the score of one attempt with the exam's own marking rules.
create or replace function public.ex_score_attempt(p_attempt uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_attempt public.ex_attempts;
  v_exam    public.ex_exams;
  v_details jsonb;
  v_c int; v_w int; v_s int;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  select * into v_exam from public.ex_exams where id = v_attempt.exam_id;

  with q as (
    select q.id, q.section_key, k.correct, a.choice
      from public.ex_questions q
      left join public.ex_keys k on k.question_id = q.id
      left join public.ex_answers a on a.question_id = q.id and a.attempt_id = p_attempt
     where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections)
  ), per as (
    select section_key,
           count(*) filter (where choice is not null and correct is not null and choice = correct) as c,
           count(*) filter (where choice is not null and correct is not null and choice <> correct) as w,
           count(*) filter (where choice is null) as s,
           count(*) as total
      from q group by section_key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
            'section', section_key, 'correct', c, 'wrong', w, 'skipped', s, 'total', total,
            'marks', round(c * v_exam.marks_correct - w * v_exam.marks_wrong, 2))), '[]'::jsonb),
         coalesce(sum(c),0), coalesce(sum(w),0), coalesce(sum(s),0)
    into v_details, v_c, v_w, v_s
    from per;

  update public.ex_attempts
     set correct = v_c, wrong = v_w, skipped = v_s,
         score = round(v_c * v_exam.marks_correct - v_w * v_exam.marks_wrong, 2),
         details = jsonb_build_object('sections', v_details,
                                      'marks_correct', v_exam.marks_correct,
                                      'marks_wrong', v_exam.marks_wrong)
   where id = p_attempt;
end $$;
revoke execute on function public.ex_score_attempt(uuid) from public, anon, authenticated;

-- Submit the exam (also used after time runs out).
create or replace function public.ex_finish_attempt(p_attempt uuid)
returns public.ex_attempts
language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or (v_attempt.user_id <> auth.uid() and not public.ex_is_admin()) then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.finished_at is null then
    update public.ex_attempts set finished_at = least(now(), deadline) where id = p_attempt;
    perform public.ex_score_attempt(p_attempt);
  end if;
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  return v_attempt;
end $$;

-- Full result with the answer sheet, only after the exam is submitted.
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
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  if not found or (v_attempt.user_id <> auth.uid() and not public.ex_is_admin()) then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.finished_at is null then raise exception 'Exam not submitted yet'; end if;
  select * into v_exam from public.ex_exams where id = v_attempt.exam_id;
  v_show := v_exam.show_answers_after or public.ex_is_admin();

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

-- Admin: score again after fixing an answer key.
create or replace function public.ex_rescore_exam(p_exam uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  for r in select id from public.ex_attempts where exam_id = p_exam and finished_at is not null loop
    perform public.ex_score_attempt(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Admin: numbers for the exam list.
create or replace function public.ex_exam_stats()
returns table (exam_id uuid, questions int, keyed int, attempts int, finished int)
language sql stable security definer set search_path = public as $$
  select e.id,
         (select count(*) from public.ex_questions q where q.exam_id = e.id)::int,
         (select count(*) from public.ex_questions q join public.ex_keys k on k.question_id = q.id where q.exam_id = e.id)::int,
         (select count(*) from public.ex_attempts a where a.exam_id = e.id)::int,
         (select count(*) from public.ex_attempts a where a.exam_id = e.id and a.finished_at is not null)::int
    from public.ex_exams e
   where public.ex_is_admin();
$$;

-- Server clock, so the countdown is right even if the phone's clock is wrong.
create or replace function public.ex_server_time()
returns timestamptz language sql stable set search_path = public as $$ select now(); $$;
grant execute on function public.ex_server_time() to anon, authenticated;

grant execute on function public.ex_start_attempt(uuid, text[]) to authenticated;
grant execute on function public.ex_submit_answer(uuid, uuid, int) to authenticated;
grant execute on function public.ex_finish_attempt(uuid) to authenticated;
grant execute on function public.ex_get_result(uuid) to authenticated;
grant execute on function public.ex_rescore_exam(uuid) to authenticated;
grant execute on function public.ex_exam_stats() to authenticated;
revoke execute on function public.ex_is_admin() from public, anon;
revoke execute on function public.ex_handle_new_user() from public, anon, authenticated;
revoke execute on function public.ex_start_attempt(uuid, text[]) from public, anon;
revoke execute on function public.ex_submit_answer(uuid, uuid, int) from public, anon;
revoke execute on function public.ex_finish_attempt(uuid) from public, anon;
revoke execute on function public.ex_get_result(uuid) from public, anon;
revoke execute on function public.ex_rescore_exam(uuid) from public, anon;
revoke execute on function public.ex_exam_stats() from public, anon;
grant execute on function public.ex_is_admin() to authenticated;

-- ---------------------------------------------------------------
-- Exam formats (sources in README.md)
-- ---------------------------------------------------------------
insert into public.ex_formats (id, name, name_bn, info, duration_min, marks_correct, marks_wrong, sections, pick_groups, option_labels, source, sort_order)
values
('jnu_a', 'Jagannath University A unit (Science)', 'জগন্নাথ বিশ্ববিদ্যালয় ‘এ’ ইউনিট (বিজ্ঞান)',
 '96 MCQ, 0.75 marks each (72 marks), 1 hour. Physics and Chemistry are compulsory, then Mathematics or Biology. 0.25 is cut for each wrong answer.',
 60, 0.75, 0.25,
 '[{"key":"physics","name":"Physics","name_bn":"পদার্থবিজ্ঞান","count":32,"group":null},
   {"key":"chemistry","name":"Chemistry","name_bn":"রসায়ন","count":32,"group":null},
   {"key":"math","name":"Mathematics","name_bn":"গণিত","count":32,"group":"opt"},
   {"key":"biology","name":"Biology","name_bn":"জীববিজ্ঞান","count":32,"group":"opt"}]'::jsonb,
 '{"opt":1}'::jsonb, 'bn',
 'Prothom Alo, 22 Nov 2025 and 4 Dec 2025; Khobor Sangjog, 13-14 Nov 2025 (2025-26 session)', 1),
('agri_guccho', 'Agricultural universities cluster (Krishi guccho)', 'কৃষি গুচ্ছ ভর্তি পরীক্ষা',
 '100 MCQ, 1 mark each, 1 hour. English 10, Zoology 15, Botany 15, Physics 20, Chemistry 20, Mathematics 20. 0.25 is cut for each wrong answer.',
 60, 1, 0.25,
 '[{"key":"english","name":"English","name_bn":"ইংরেজি","count":10,"group":null},
   {"key":"zoology","name":"Zoology","name_bn":"প্রাণিবিজ্ঞান","count":15,"group":null},
   {"key":"botany","name":"Botany","name_bn":"উদ্ভিদবিজ্ঞান","count":15,"group":null},
   {"key":"physics","name":"Physics","name_bn":"পদার্থবিজ্ঞান","count":20,"group":null},
   {"key":"chemistry","name":"Chemistry","name_bn":"রসায়ন","count":20,"group":null},
   {"key":"math","name":"Mathematics","name_bn":"গণিত","count":20,"group":null}]'::jsonb,
 '{}'::jsonb, 'bn',
 'bdnews24, 24 Nov 2025; Prothom Alo (2025-26 session)', 2)
on conflict (id) do update set
  name = excluded.name, name_bn = excluded.name_bn, info = excluded.info,
  duration_min = excluded.duration_min, marks_correct = excluded.marks_correct,
  marks_wrong = excluded.marks_wrong, sections = excluded.sections,
  pick_groups = excluded.pick_groups, option_labels = excluded.option_labels,
  source = excluded.source, sort_order = excluded.sort_order;
