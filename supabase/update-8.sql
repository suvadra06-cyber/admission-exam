-- Ovikkha v6: private exams by link, guests who join with only a name,
-- tab-switch log, fuller examiner results, and the first-sign-in role choice.
-- Safe to run more than once. Keeps all data.

-- ---------------------------------------------------------------- columns
alter table public.ex_exams add column if not exists visibility text not null default 'public';
alter table public.ex_exams add column if not exists allow_guests boolean not null default true;
alter table public.ex_exams add column if not exists level text;
alter table public.ex_exams add column if not exists share_code text;
update public.ex_exams set share_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 8) where share_code is null;
alter table public.ex_exams alter column share_code set default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
alter table public.ex_exams alter column share_code set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ex_exams_visibility_check') then
    alter table public.ex_exams add constraint ex_exams_visibility_check check (visibility in ('public','private'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ex_exams_level_check') then
    alter table public.ex_exams add constraint ex_exams_level_check check (level is null or level in ('easy','moderate','difficult'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ex_exams_share_code_key') then
    alter table public.ex_exams add constraint ex_exams_share_code_key unique (share_code);
  end if;
end $$;

alter table public.ex_attempts alter column user_id drop not null;
alter table public.ex_attempts add column if not exists guest_name text;
alter table public.ex_attempts add column if not exists guest_token uuid;
alter table public.ex_attempts add column if not exists tab_switches int not null default 0;
alter table public.ex_attempts add column if not exists events jsonb not null default '[]'::jsonb;
create index if not exists ex_attempts_guest_token on public.ex_attempts (guest_token);

alter table public.ex_profiles add column if not exists onboarded boolean not null default false;
-- everyone who already used the site has chosen already
update public.ex_profiles set onboarded = true where onboarded = false and created_at < now();

-- private exams stay off the public list; their own examiner, admins and people who sat them still see them
drop policy if exists ex_exams_read on public.ex_exams;
create policy ex_exams_read on public.ex_exams for select to authenticated
  using ((status in ('published','closed') and public.ex_is_active() and visibility = 'public')
         or public.ex_is_admin()
         or (created_by = auth.uid() and public.ex_is_examiner())
         or exists (select 1 from public.ex_attempts a where a.exam_id = ex_exams.id and a.user_id = auth.uid()));

-- ---------------------------------------------------------------- helpers
-- Does this caller own this attempt? Signed in as its user, or holding the guest token.
create or replace function public.ex_attempt_ok(p_attempt public.ex_attempts, p_token uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (p_attempt.user_id is not null and p_attempt.user_id = auth.uid())
      or (p_token is not null and p_attempt.guest_token = p_token);
$$;
revoke execute on function public.ex_attempt_ok(public.ex_attempts, uuid) from public, anon, authenticated;

-- The subjects an examinee sits: every compulsory one plus their optional picks.
create or replace function public.ex_pick_sections(p_exam public.ex_exams, p_sections text[])
returns text[] language plpgsql stable security definer set search_path = public as $$
declare v_chosen text[]; v_group text; v_need int; v_have int;
begin
  select coalesce(array_agg(s->>'key') filter (where coalesce(s->>'group','') = ''), '{}')
    into v_chosen from jsonb_array_elements(p_exam.sections) s;
  for v_group, v_need in select key, value::int from jsonb_each_text(p_exam.pick_groups) loop
    select count(distinct c) into v_have from unnest(coalesce(p_sections, '{}')) c
      join jsonb_array_elements(p_exam.sections) s on s->>'key' = c where s->>'group' = v_group;
    if v_have <> v_need then raise exception 'Please choose % subject(s) from the optional group', v_need; end if;
    v_chosen := v_chosen || array(select distinct c from unnest(p_sections) c
      join jsonb_array_elements(p_exam.sections) s on s->>'key' = c where s->>'group' = v_group);
  end loop;
  return v_chosen;
end $$;
revoke execute on function public.ex_pick_sections(public.ex_exams, text[]) from public, anon, authenticated;

-- Result sheet of one attempt (shared by signed-in and guest results).
create or replace function public.ex_result_json(p_attempt uuid, p_editor boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_exam public.ex_exams; v_show boolean; v_items jsonb;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  select * into v_exam from public.ex_exams where id = v_attempt.exam_id;
  v_show := v_exam.show_answers_after or p_editor;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', q.id, 'number', q.number, 'section', q.section_key,
           'body', q.body, 'options', q.options, 'image_url', q.image_url, 'body_as_image', q.body_as_image,
           'choice', a.choice,
           'correct', case when v_show then k.correct end,
           'explanation', case when v_show then k.explanation end) order by q.number), '[]'::jsonb)
    into v_items
    from public.ex_questions q
    left join public.ex_keys k on k.question_id = q.id
    left join public.ex_answers a on a.question_id = q.id and a.attempt_id = p_attempt
   where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections);
  return jsonb_build_object(
    'attempt', to_jsonb(v_attempt) - 'guest_token' - 'events',
    'exam', jsonb_build_object('id', v_exam.id, 'title', v_exam.title, 'sections', v_exam.sections,
                               'marks_correct', v_exam.marks_correct, 'marks_wrong', v_exam.marks_wrong,
                               'option_labels', v_exam.option_labels, 'duration_min', v_exam.duration_min),
    'rank', (select count(*) + 1 from public.ex_attempts where exam_id = v_exam.id and finished_at is not null and score > v_attempt.score),
    'total_finished', (select count(*) from public.ex_attempts where exam_id = v_exam.id and finished_at is not null),
    'full_marks', (select count(*) from public.ex_questions q where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections)) * v_exam.marks_correct,
    'items', v_items);
end $$;
revoke execute on function public.ex_result_json(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- old functions, now safe with guest rows
create or replace function public.ex_submit_answer(p_attempt uuid, p_question uuid, p_choice int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return public.ex_join_answer(p_attempt, null, p_question, p_choice);
end $$;

create or replace function public.ex_finish_attempt(p_attempt uuid)
returns public.ex_attempts
language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or (v_attempt.user_id is distinct from auth.uid() and not public.ex_can_edit_exam(v_attempt.exam_id)) then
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
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_editor boolean;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  if not found then raise exception 'Attempt not found'; end if;
  v_editor := public.ex_can_edit_exam(v_attempt.exam_id);
  if v_attempt.user_id is distinct from auth.uid() and not v_editor then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is null then raise exception 'Exam not submitted yet'; end if;
  return public.ex_result_json(p_attempt, v_editor);
end $$;

-- ---------------------------------------------------------------- joining by link
-- What the join page shows before starting. Anyone with the code can see it.
create or replace function public.ex_join_info(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_exam public.ex_exams; v_host text;
begin
  select * into v_exam from public.ex_exams where share_code = p_code;
  if not found or v_exam.status = 'draft' then raise exception 'This exam link is not open'; end if;
  select full_name into v_host from public.ex_profiles where id = v_exam.created_by;
  return jsonb_build_object('id', v_exam.id, 'title', v_exam.title, 'instructions', v_exam.instructions,
    'duration_min', v_exam.duration_min, 'marks_correct', v_exam.marks_correct, 'marks_wrong', v_exam.marks_wrong,
    'sections', v_exam.sections, 'pick_groups', v_exam.pick_groups, 'option_labels', v_exam.option_labels,
    'status', v_exam.status, 'allow_guests', v_exam.allow_guests, 'visibility', v_exam.visibility,
    'host', v_host,
    'questions', (select count(*) from public.ex_questions q where q.exam_id = v_exam.id));
end $$;
grant execute on function public.ex_join_info(text) to anon, authenticated;

-- Start (or resume) by link. A signed-in person is matched by account; a guest by the token their phone keeps.
create or replace function public.ex_join_start(p_code text, p_name text, p_sections text[] default null, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.ex_exams;
  v_attempt public.ex_attempts;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  select * into v_exam from public.ex_exams where share_code = p_code;
  if not found or v_exam.status = 'draft' then raise exception 'This exam link is not open'; end if;

  if v_uid is not null then
    select * into v_attempt from public.ex_attempts where exam_id = v_exam.id and user_id = v_uid;
  elsif p_token is not null then
    select * into v_attempt from public.ex_attempts where exam_id = v_exam.id and guest_token = p_token;
  end if;
  if v_attempt.id is not null then
    return jsonb_build_object('attempt', v_attempt.id, 'token', v_attempt.guest_token, 'finished', v_attempt.finished_at is not null);
  end if;

  if v_exam.status <> 'published' then raise exception 'This exam is closed'; end if;
  if v_uid is null and not v_exam.allow_guests then raise exception 'Please sign in to take this exam'; end if;
  if v_uid is not null and not public.ex_is_active() then raise exception 'This account is suspended'; end if;
  if v_uid is null and (v_name is null or length(v_name) > 60) then raise exception 'Please write your name'; end if;
  if (select count(*) from public.ex_attempts where exam_id = v_exam.id) >= 3000 then
    raise exception 'This exam is full';
  end if;
  if v_uid is not null and v_name is null then
    select full_name into v_name from public.ex_profiles where id = v_uid;
  end if;

  insert into public.ex_attempts (exam_id, user_id, sections, deadline, guest_name, guest_token)
  values (v_exam.id, v_uid, public.ex_pick_sections(v_exam, p_sections),
          now() + make_interval(mins => v_exam.duration_min), left(v_name, 60), gen_random_uuid())
  returning * into v_attempt;
  return jsonb_build_object('attempt', v_attempt.id, 'token', v_attempt.guest_token, 'finished', false);
end $$;
grant execute on function public.ex_join_start(text, text, text[], uuid) to anon, authenticated;

-- The paper for one attempt: questions without keys, plus answers already given.
create or replace function public.ex_join_paper(p_attempt uuid, p_token uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_exam public.ex_exams;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  select * into v_exam from public.ex_exams where id = v_attempt.exam_id;
  return jsonb_build_object(
    'attempt', jsonb_build_object('id', v_attempt.id, 'sections', v_attempt.sections, 'deadline', v_attempt.deadline,
                                  'finished_at', v_attempt.finished_at, 'name', v_attempt.guest_name),
    'exam', jsonb_build_object('id', v_exam.id, 'title', v_exam.title, 'sections', v_exam.sections,
                               'option_labels', v_exam.option_labels, 'marks_correct', v_exam.marks_correct,
                               'marks_wrong', v_exam.marks_wrong, 'duration_min', v_exam.duration_min),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'section_key', q.section_key,
                    'body', q.body, 'options', q.options, 'image_url', q.image_url, 'body_as_image', q.body_as_image)
                    order by q.number), '[]'::jsonb)
                    from public.ex_questions q where q.exam_id = v_exam.id and q.section_key = any (v_attempt.sections)),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('question_id', a.question_id, 'choice', a.choice)), '[]'::jsonb)
                  from public.ex_answers a where a.attempt_id = p_attempt));
end $$;
grant execute on function public.ex_join_paper(uuid, uuid) to anon, authenticated;

-- Mark one answer. The first mark is final.
create or replace function public.ex_join_answer(p_attempt uuid, p_token uuid, p_question uuid, p_choice int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_q public.ex_questions; v_choice smallint; v_new boolean := false;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is not null then raise exception 'This exam is already submitted'; end if;
  if now() > v_attempt.deadline + interval '10 seconds' then raise exception 'Time is over'; end if;
  if p_choice is null or p_choice < 0 or p_choice > 3 then raise exception 'Invalid option'; end if;
  select * into v_q from public.ex_questions where id = p_question;
  if not found or v_q.exam_id <> v_attempt.exam_id or not (v_q.section_key = any (v_attempt.sections)) then
    raise exception 'Question not in this exam';
  end if;
  insert into public.ex_answers (attempt_id, question_id, choice) values (p_attempt, p_question, p_choice)
  on conflict (attempt_id, question_id) do nothing returning choice into v_choice;
  if v_choice is not null then v_new := true;
  else select choice into v_choice from public.ex_answers where attempt_id = p_attempt and question_id = p_question;
  end if;
  return jsonb_build_object('question_id', p_question, 'choice', v_choice, 'locked', true, 'new', v_new);
end $$;
grant execute on function public.ex_join_answer(uuid, uuid, uuid, int) to anon, authenticated;

create or replace function public.ex_join_finish(p_attempt uuid, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is null then
    update public.ex_attempts set finished_at = least(now(), deadline) where id = p_attempt;
    perform public.ex_score_attempt(p_attempt);
  end if;
  return jsonb_build_object('attempt', p_attempt);
end $$;
grant execute on function public.ex_join_finish(uuid, uuid) to anon, authenticated;

create or replace function public.ex_join_result(p_attempt uuid, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is null then raise exception 'Exam not submitted yet'; end if;
  return public.ex_result_json(p_attempt, false);
end $$;
grant execute on function public.ex_join_result(uuid, uuid) to anon, authenticated;

-- Log leaving the exam screen (switching tab or app, or the window losing focus).
create or replace function public.ex_attempt_event(p_attempt uuid, p_token uuid, p_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_n int;
begin
  if p_kind not in ('hidden', 'blur', 'copy', 'print', 'shot') then raise exception 'Unknown event'; end if;
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is not null then return v_attempt.tab_switches; end if;
  update public.ex_attempts
     set tab_switches = tab_switches + case when p_kind = 'hidden' then 1 else 0 end,
         events = case when jsonb_array_length(events) >= 300 then events
                       else events || jsonb_build_array(jsonb_build_object('k', p_kind, 't', now())) end
   where id = p_attempt
  returning tab_switches into v_n;
  return v_n;
end $$;
grant execute on function public.ex_attempt_event(uuid, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------- examiner results
drop function if exists public.ex_exam_results(uuid);
create or replace function public.ex_exam_results(p_exam uuid)
returns table (attempt_id uuid, user_id uuid, name text, email text, guest boolean, score numeric,
               correct int, wrong int, skipped int, started_at timestamptz, finished_at timestamptz,
               rank int, tab_switches int, events jsonb, sections text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_can_edit_exam(p_exam) then raise exception 'Not your exam'; end if;
  return query
  select a.id, a.user_id, coalesce(a.guest_name, p.full_name, 'Unnamed'), p.email, a.user_id is null,
         a.score, a.correct, a.wrong, a.skipped, a.started_at, a.finished_at,
         case when a.finished_at is null then null
              else (rank() over (partition by (a.finished_at is not null) order by a.score desc nulls last))::int end,
         a.tab_switches, a.events, a.sections
    from public.ex_attempts a left join public.ex_profiles p on p.id = a.user_id
   where a.exam_id = p_exam
   order by a.finished_at is null, a.score desc nulls last, a.finished_at;
end $$;
grant execute on function public.ex_exam_results(uuid) to authenticated;

-- ---------------------------------------------------------------- first sign-in: pick a role
create or replace function public.ex_choose_role(p_role text)
returns text language plpgsql security definer set search_path = public as $$
declare v_res text := 'examinee';
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_role = 'examiner' then v_res := public.ex_request_examiner(); end if;
  update public.ex_profiles set onboarded = true where id = auth.uid();
  return v_res;
end $$;
grant execute on function public.ex_choose_role(text) to authenticated;
