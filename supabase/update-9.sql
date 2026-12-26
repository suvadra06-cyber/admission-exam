-- Update 9 (v6): the question bank in the database, where each exam question came from,
-- guest names used once per exam, and the tab-switch count.
-- Run after update-8.sql. Safe to run more than once. Keeps all data.

-- ---------------------------------------------------------------- question bank
-- One row per past paper (or per batch of AI-made questions).
create table if not exists public.ex_bank_sets (
  id          text primary key check (id ~ '^[a-z0-9][a-z0-9_-]{1,59}$'),
  uni         text not null check (uni ~ '^[a-z0-9_]{2,20}$'),   -- jnu, agri, gst, ju, med
  unit        text,
  year        int check (year is null or year between 1980 and 2100),
  label       text not null,
  source      text not null check (btrim(source) <> ''),          -- where the paper came from: a link, or book and page
  origin      text not null default 'past' check (origin in ('past','ai')),
  live        boolean not null default true,                      -- false: still being checked, students can't see it
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.ex_bank_questions (
  id           uuid primary key default gen_random_uuid(),
  set_id       text not null references public.ex_bank_sets(id) on delete cascade on update cascade,
  number       int not null check (number > 0),
  subject      text not null check (subject in ('phy','chem','math','bio','eng','ban','ict','gk')),
  chapter      text check (chapter is null or chapter ~ '^[a-z][12]-[0-9]{1,2}$'),   -- codes in js/syllabus.js
  level        text check (level is null or level in ('easy','moderate','difficult')),
  body         text not null,
  options      text[] not null check (array_length(options, 1) = 4),
  answer       smallint check (answer is null or answer between 0 and 3),            -- 0 = ক … 3 = ঘ
  explanation  text,
  figure_tikz  text,      -- TikZ source of the figure, when there is one
  figure_svg   text,      -- the figure as drawn
  image_url    text,      -- or a picture
  source       text,      -- only when it differs from the set's source
  created_at   timestamptz not null default now(),
  unique (set_id, number)
);
create index if not exists ex_bank_questions_subject on public.ex_bank_questions (subject, chapter);

alter table public.ex_bank_sets enable row level security;
alter table public.ex_bank_questions enable row level security;

-- Everyone may practise from live sets (no sign-in needed); only the owner and admins change the bank.
drop policy if exists ex_bank_sets_read on public.ex_bank_sets;
create policy ex_bank_sets_read on public.ex_bank_sets for select to anon, authenticated using (live);
drop policy if exists ex_bank_sets_admin on public.ex_bank_sets;
create policy ex_bank_sets_admin on public.ex_bank_sets for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

drop policy if exists ex_bank_questions_read on public.ex_bank_questions;
create policy ex_bank_questions_read on public.ex_bank_questions for select to anon, authenticated
  using (exists (select 1 from public.ex_bank_sets s where s.id = set_id and s.live));
drop policy if exists ex_bank_questions_admin on public.ex_bank_questions;
create policy ex_bank_questions_admin on public.ex_bank_questions for all to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());

grant select on public.ex_bank_sets, public.ex_bank_questions to anon, authenticated;
grant insert, update, delete on public.ex_bank_sets, public.ex_bank_questions to authenticated;

-- Save one whole paper in one go: all of it is saved or none of it.
-- { "set": {id, uni, unit, year, label, source, origin, live},
--   "replace": true,            -- true (default): the questions given replace the set's old ones; false: they are added
--   "questions": [{number, subject, chapter, level, body, options[4], answer 0-3, explanation, figure_tikz, figure_svg, image_url, source}] }
-- Runs with the caller's own rights, so the rules above decide who may use it. It also works in the SQL editor.
create or replace function public.ex_bank_import(p jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  s jsonb := p->'set';
  v_id text := lower(btrim(s->>'id'));
  v_start int := 0;
  v_n int;
begin
  if v_id is null or v_id = '' then raise exception 'The set needs an id'; end if;
  if jsonb_typeof(p->'questions') is distinct from 'array' then raise exception 'questions must be a list'; end if;
  insert into ex_bank_sets (id, uni, unit, year, label, source, origin, live)
  values (v_id, s->>'uni', nullif(s->>'unit',''), nullif(s->>'year','')::int, s->>'label', s->>'source',
          coalesce(nullif(s->>'origin',''), 'past'), coalesce((s->>'live')::boolean, true))
  on conflict (id) do update set uni = excluded.uni, unit = excluded.unit, year = excluded.year, label = excluded.label,
    source = excluded.source, origin = excluded.origin, live = excluded.live;

  if coalesce((p->>'replace')::boolean, true) then
    delete from ex_bank_questions where set_id = v_id;
  else
    select coalesce(max(number), 0) into v_start from ex_bank_questions where set_id = v_id;
  end if;

  insert into ex_bank_questions (set_id, number, subject, chapter, level, body, options, answer, explanation, figure_tikz, figure_svg, image_url, source)
  select v_id, v_start + t.ord::int, q->>'subject', nullif(q->>'chapter',''), nullif(q->>'level',''), q->>'body',
         array(select jsonb_array_elements_text(q->'options')), nullif(q->>'answer','')::smallint,
         nullif(q->>'explanation',''), nullif(q->>'figure_tikz',''), nullif(q->>'figure_svg',''), nullif(q->>'image_url',''), nullif(q->>'source','')
    from jsonb_array_elements(p->'questions') with ordinality as t(q, ord);
  get diagnostics v_n = row_count;
  return jsonb_build_object('set', v_id, 'questions', v_n);
end $$;
revoke execute on function public.ex_bank_import(jsonb) from public, anon;
grant execute on function public.ex_bank_import(jsonb) to authenticated;

-- Pictures of bank questions are kept under bank/ in the same bucket as exam pictures.
create or replace function public.ex_can_edit_path(p_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  if split_part(p_name, '/', 1) = 'bank' then return public.ex_is_admin(); end if;
  begin
    v_id := split_part(p_name, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return public.ex_can_edit_exam(v_id);
end $$;

-- The AI reads papers for the bank too: admins only, counted against the same daily limit.
create or replace function public.ex_ai_use_bank()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_set  public.ex_settings;
  v_day  date := (now() at time zone 'Asia/Dhaka')::date;
  v_mine int;
  v_all  int;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select * into v_set from public.ex_settings where id = 1;
  select coalesce(sum(uses), 0) into v_all from public.ex_ai_usage where day = v_day;
  select uses into v_mine from public.ex_ai_usage where day = v_day and user_id = auth.uid();
  v_mine := coalesce(v_mine, 0);
  if v_all >= v_set.ai_site_limit and not public.ex_is_owner() then raise exception 'The AI helper has reached today''s limit for the whole site. It resets at midnight.'; end if;
  if v_mine >= v_set.ai_daily_limit and not public.ex_is_owner() then
    raise exception 'You have used the AI helper % times today, which is the daily limit. It resets at midnight.', v_mine;
  end if;
  insert into public.ex_ai_usage (user_id, day, uses) values (auth.uid(), v_day, 1)
  on conflict (user_id, day) do update set uses = public.ex_ai_usage.uses + 1;
  return jsonb_build_object(
    'rules', v_set.ai_rules,
    'notes', coalesce((select jsonb_agg(jsonb_build_object('subject', n.subject, 'title', n.title, 'body', left(n.body, 4000)) order by n.created_at)
                         from (select * from public.ex_ai_notes where active order by created_at desc limit 12) n), '[]'::jsonb),
    'used_today', v_mine + 1,
    'limit', v_set.ai_daily_limit);
end $$;
revoke execute on function public.ex_ai_use_bank() from public, anon;
grant execute on function public.ex_ai_use_bank() to authenticated;

-- ---------------------------------------------------------------- where an exam question came from
alter table public.ex_questions add column if not exists origin text not null default 'own';   -- own, paper, bank, ai
alter table public.ex_questions add column if not exists source text;                          -- e.g. the past paper's name
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ex_questions_origin_check') then
    alter table public.ex_questions add constraint ex_questions_origin_check check (origin in ('own','paper','bank','ai'));
  end if;
end $$;

-- ---------------------------------------------------------------- result sheet: also says where a question came from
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
           'origin', q.origin, 'source', q.source,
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

-- ---------------------------------------------------------------- guests: one name, one sitting
create or replace function public.ex_join_start(p_code text, p_name text, p_sections text[] default null, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.ex_exams;
  v_attempt public.ex_attempts;
  v_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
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
  if v_uid is null then
    if v_name is null or length(v_name) > 60 then raise exception 'Please write your name'; end if;
    -- two phones pressing Start with the same name at the same moment wait for each other here
    perform pg_advisory_xact_lock(hashtextextended(v_exam.id::text || lower(v_name), 0));
    if exists (select 1 from public.ex_attempts a where a.exam_id = v_exam.id and a.user_id is null and lower(a.guest_name) = lower(v_name)) then
      raise exception 'This name has already been used in this exam';
    end if;
  end if;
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

-- ---------------------------------------------------------------- tab and app switches
-- The page sends its own running count, so a call repeated after a bad connection never counts twice.
create or replace function public.ex_tab_switch(p_attempt uuid, p_token uuid, p_count int)
returns int language plpgsql security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_n int;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt for update;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  if v_attempt.finished_at is not null or p_count is null or p_count <= v_attempt.tab_switches then return v_attempt.tab_switches; end if;
  update public.ex_attempts
     set tab_switches = least(p_count, 9999),
         events = case when jsonb_array_length(events) >= 300 then events
                       else events || jsonb_build_array(jsonb_build_object('k', 'hidden', 't', now())) end
   where id = p_attempt returning tab_switches into v_n;
  return v_n;
end $$;
revoke execute on function public.ex_tab_switch(uuid, uuid, int) from public;
grant execute on function public.ex_tab_switch(uuid, uuid, int) to anon, authenticated;

-- The paper also tells the page the count so far, so a reload goes on from it.
create or replace function public.ex_join_paper(p_attempt uuid, p_token uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_attempt public.ex_attempts; v_exam public.ex_exams;
begin
  select * into v_attempt from public.ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(v_attempt, p_token) then raise exception 'Attempt not found'; end if;
  select * into v_exam from public.ex_exams where id = v_attempt.exam_id;
  return jsonb_build_object(
    'attempt', jsonb_build_object('id', v_attempt.id, 'sections', v_attempt.sections, 'deadline', v_attempt.deadline,
                                  'finished_at', v_attempt.finished_at, 'name', v_attempt.guest_name, 'tab_switches', v_attempt.tab_switches),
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
