-- update-23 (v8.7.0): question reports, percentile on results, chapter counts of the question bank.
-- Run once in the Supabase SQL editor, after update-22.sql. Safe to run again. Keeps all data.

-- ================================================================ 1. reports on a single question
-- A student taps "report" under a question (a bank question in practice, or an exam question in the exam review).
-- Exactly one of bank_question_id / exam_question_id is set. One open report per student per question:
-- reporting again while it is open changes the reason and note of that report.
create table if not exists public.ex_question_reports (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bank_question_id  uuid references public.ex_bank_questions(id) on delete cascade,
  exam_question_id  uuid references public.ex_questions(id) on delete cascade,
  reason            text not null check (reason in ('key', 'typo', 'figure', 'other')),   -- wrong answer key, wrong question or typo, figure missing, other
  note              text check (note is null or length(note) <= 300),
  status            text not null default 'open' check (status in ('open', 'done')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  done_at           timestamptz,
  done_by           uuid references auth.users(id) on delete set null,
  constraint ex_question_reports_one_question check (num_nonnulls(bank_question_id, exam_question_id) = 1)
);
create unique index if not exists ex_qreports_open_bank on public.ex_question_reports (user_id, bank_question_id) where status = 'open' and bank_question_id is not null;
create unique index if not exists ex_qreports_open_exam on public.ex_question_reports (user_id, exam_question_id) where status = 'open' and exam_question_id is not null;
create index if not exists ex_qreports_status on public.ex_question_reports (status, created_at desc);
create index if not exists ex_qreports_bank on public.ex_question_reports (bank_question_id) where bank_question_id is not null;
create index if not exists ex_qreports_exam on public.ex_question_reports (exam_question_id) where exam_question_id is not null;

alter table public.ex_question_reports enable row level security;
-- students: add their own and read their own; owner and admins: read and update all
drop policy if exists ex_qreports_read on public.ex_question_reports;
create policy ex_qreports_read on public.ex_question_reports for select to authenticated
  using (user_id = auth.uid() or public.ex_is_admin());
drop policy if exists ex_qreports_insert on public.ex_question_reports;
create policy ex_qreports_insert on public.ex_question_reports for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and done_at is null and done_by is null);
drop policy if exists ex_qreports_admin on public.ex_question_reports;
create policy ex_qreports_admin on public.ex_question_reports for update to authenticated
  using (public.ex_is_admin()) with check (public.ex_is_admin());
revoke all on public.ex_question_reports from anon;
revoke insert, update, delete on public.ex_question_reports from authenticated;
grant select, insert, update on public.ex_question_reports to authenticated;

-- Every insert (through the function below or straight into the table): only questions the person can see,
-- and at most 40 reports a day.
create or replace function public.ex_qreport_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if new.bank_question_id is not null and not exists (
       select 1 from ex_bank_questions b join ex_bank_sets s on s.id = b.set_id where b.id = new.bank_question_id and (s.live or public.ex_is_admin())) then
    raise exception 'Question not found';
  end if;
  if new.exam_question_id is not null and not exists (
       select 1 from ex_questions q join ex_attempts a on a.exam_id = q.exam_id
        where q.id = new.exam_question_id and a.user_id = auth.uid() and a.finished_at is not null) then
    raise exception 'Question not found';
  end if;
  if not public.ex_is_admin() and (select count(*) from ex_question_reports where user_id = auth.uid() and created_at > now() - interval '1 day') >= 40 then
    raise exception 'You have sent 40 reports today, which is the daily limit';
  end if;
  return new;
end $$;
revoke execute on function public.ex_qreport_guard() from public, anon, authenticated;
drop trigger if exists ex_qreport_guard on public.ex_question_reports;
create trigger ex_qreport_guard before insert on public.ex_question_reports for each row execute function public.ex_qreport_guard();

-- Send (or change) a report. p_source: 'bank' (practice) or 'exam' (an exam's own question).
create or replace function public.ex_qreport_send(p_source text, p_question uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if p_source not in ('bank', 'exam') or p_question is null then raise exception 'Question not found'; end if;
  if p_reason not in ('key', 'typo', 'figure', 'other') then raise exception 'Unknown reason'; end if;
  update ex_question_reports set reason = p_reason, note = v_note, updated_at = now()
   where user_id = auth.uid() and status = 'open'
     and ((p_source = 'bank' and bank_question_id = p_question) or (p_source = 'exam' and exam_question_id = p_question));
  if found then return; end if;
  insert into ex_question_reports (user_id, bank_question_id, exam_question_id, reason, note)
  values (auth.uid(), case when p_source = 'bank' then p_question end, case when p_source = 'exam' then p_question end, p_reason, v_note);
end $$;

-- For the owner and admins: reports grouped by question, newest first.
-- p_status: 'open', 'done', or null for all.
create or replace function public.ex_qreports_list(p_status text default 'open')
returns table (source text, question_id uuid, set_label text, number int, subject text, chapter text, body text, options text[], answer smallint,
               image boolean, reasons jsonb, notes jsonb, n int, last_at timestamptz, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  return query
  with r as (
    select coalesce(x.bank_question_id, x.exam_question_id) as qid, case when x.bank_question_id is not null then 'bank' else 'exam' end as src, x.*
      from ex_question_reports x where p_status is null or x.status = p_status
  ), g as (
    select r.src, r.qid, count(*)::int as cnt, max(r.updated_at) as last_t,
           case when bool_or(r.status = 'open') then 'open' else 'done' end as st,
           (select jsonb_object_agg(y.reason, y.c) from (select r2.reason, count(*) c from r r2 where r2.qid = r.qid group by r2.reason) y) as rs,
           coalesce((select jsonb_agg(z.note order by z.updated_at desc) from (select r3.note, r3.updated_at from r r3 where r3.qid = r.qid and r3.note is not null order by r3.updated_at desc limit 8) z), '[]'::jsonb) as ns
      from r group by r.src, r.qid
  )
  select g.src, g.qid,
         coalesce(bs.label, e.title), coalesce(b.number, q.number), coalesce(b.subject, q.section_key), b.chapter,
         coalesce(b.body, q.body), coalesce(b.options, q.options), coalesce(b.answer, k.correct),
         coalesce(b.image_url, q.image_url, b.figure_svg) is not null,
         g.rs, g.ns, g.cnt, g.last_t, g.st
    from g
    left join ex_bank_questions b on g.src = 'bank' and b.id = g.qid
    left join ex_bank_sets bs on bs.id = b.set_id
    left join ex_questions q on g.src = 'exam' and q.id = g.qid
    left join ex_exams e on e.id = q.exam_id
    left join ex_keys k on k.question_id = q.id
   order by g.st = 'open' desc, g.cnt desc, g.last_t desc
   limit 300;
end $$;

-- Mark every report on one question resolved (or open again).
create or replace function public.ex_qreport_done(p_source text, p_question uuid, p_done boolean default true)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  update ex_question_reports set status = case when p_done then 'done' else 'open' end,
         done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end
   where status = case when p_done then 'open' else 'done' end
     and ((p_source = 'bank' and bank_question_id = p_question) or (p_source = 'exam' and exam_question_id = p_question))
     -- reopening: skip a student who has since sent a new open report on the same question
     and (p_done or not exists (select 1 from ex_question_reports o where o.status = 'open' and o.user_id = ex_question_reports.user_id
                                 and o.bank_question_id is not distinct from ex_question_reports.bank_question_id
                                 and o.exam_question_id is not distinct from ex_question_reports.exam_question_id));
  get diagnostics v_n = row_count;
  perform public.ex_log(case when p_done then 'qreport_done' else 'qreport_open' end, null, jsonb_build_object('source', p_source, 'question', p_question, 'reports', v_n));
  return v_n;
end $$;

create or replace function public.ex_qreports_open()
returns int language sql stable security definer set search_path = public as $$
  select case when public.ex_is_admin() then (select count(distinct coalesce(bank_question_id, exam_question_id))::int from ex_question_reports where status = 'open') else 0 end;
$$;

-- ================================================================ 2. percentile on a result
-- Only a number for the caller's own attempt: the share (0-100) of the other finished attempts of the same exam
-- that scored lower. Null when nobody else has finished, or while a live exam is still running.
create or replace function public.ex_attempt_percentile(p_attempt uuid, p_token uuid default null)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare a public.ex_attempts; e public.ex_exams; v_others int; v_below int;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(a, p_token) or a.finished_at is null or a.score is null then return null; end if;
  select * into e from ex_exams where id = a.exam_id;
  if e.live and now() < public.ex_ends_at(e) then return null; end if;
  select count(*), count(*) filter (where x.score < a.score) into v_others, v_below
    from ex_attempts x where x.exam_id = a.exam_id and x.id <> a.id and x.finished_at is not null and x.score is not null;
  if v_others = 0 then return null; end if;
  return round(100.0 * v_below / v_others);
end $$;

-- The same for a practice past paper (ex_practice, kind 'set'): against every other student's best score on that paper
-- with the same full marks (the same subjects' worth of questions). Only for the caller's own row.
create or replace function public.ex_practice_percentile(p_id uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare p public.ex_practice; v_others int; v_below int;
begin
  if auth.uid() is null then return null; end if;
  select * into p from ex_practice where id = p_id and user_id = auth.uid();
  if not found or p.set_id is null then return null; end if;
  select count(*), count(*) filter (where best < p.score) into v_others, v_below
    from (select x.user_id, max(x.score) as best from ex_practice x
           where x.set_id = p.set_id and x.full_marks = p.full_marks and x.kind = p.kind and x.user_id <> p.user_id group by x.user_id) o;
  if v_others = 0 then return null; end if;
  return round(100.0 * v_below / v_others);
end $$;
create index if not exists ex_practice_set on public.ex_practice (set_id, full_marks) where set_id is not null;

-- ================================================================ 3. chapter counts of the question bank
-- How many questions of each chapter the bank has, per subject (live papers only, English twins left out).
-- p_past_only: real past papers only (not Disha AI sets). p_uni: one university's papers, or null for all.
create or replace function public.ex_bank_chapter_counts(p_past_only boolean default true, p_uni text default null)
returns table (subject text, chapter text, n int)
language sql stable security definer set search_path = public as $$
  select b.subject, b.chapter, count(*)::int
    from ex_bank_questions b join ex_bank_sets s on s.id = b.set_id
   where s.live and b.chapter is not null
     and coalesce(s.pattern->>'lang', '') <> 'en'
     and (not coalesce(p_past_only, true) or s.origin = 'past')
     and (p_uni is null or s.uni = p_uni or coalesce(s.pattern->'also', '[]'::jsonb) ? p_uni)
   group by b.subject, b.chapter
   order by b.subject, b.chapter;
$$;

-- ================================================================ grants
revoke execute on function public.ex_qreport_send(text, uuid, text, text), public.ex_qreports_list(text), public.ex_qreport_done(text, uuid, boolean),
  public.ex_qreports_open(), public.ex_practice_percentile(uuid) from public, anon;
grant execute on function public.ex_qreport_send(text, uuid, text, text), public.ex_qreports_list(text), public.ex_qreport_done(text, uuid, boolean),
  public.ex_qreports_open(), public.ex_practice_percentile(uuid) to authenticated;
-- guests who joined by link see their result with a token, so they may ask for their own percentile too
revoke execute on function public.ex_attempt_percentile(uuid, uuid) from public;
grant execute on function public.ex_attempt_percentile(uuid, uuid) to anon, authenticated;
revoke execute on function public.ex_bank_chapter_counts(boolean, text) from public;
grant execute on function public.ex_bank_chapter_counts(boolean, text) to anon, authenticated;

notify pgrst, 'reload schema';
select 'update-23 done';
