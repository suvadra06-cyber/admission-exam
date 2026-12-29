-- update-22: scores ignore multiple-choice questions that have no answer key yet (full marks and 'not answered' counts).
-- Run once in the Supabase SQL editor. Safe to run again.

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
           count(*) filter (where qtype = 'mcq' and choice is null and correct is not null) as s, count(*) as total, sum(wm) as wm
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
    'full_marks', (select coalesce(sum(case when q.qtype = 'written' then coalesce(q.marks, 1) else e.marks_correct end), 0) from ex_questions q left join ex_keys k on k.question_id = q.id where q.exam_id = e.id and q.section_key = any (a.sections) and (q.qtype = 'written' or k.correct is not null)),
    'items', v_items);
end $$;
revoke execute on function public.ex_result_json(uuid, boolean) from public, anon, authenticated;

-- re-score finished attempts so stored counts follow the new rule
do $$ declare r record; begin for r in select a.id from public.ex_attempts a where a.finished_at is not null and exists (select 1 from public.ex_questions q left join public.ex_keys k on k.question_id = q.id where q.exam_id = a.exam_id and q.qtype = 'mcq' and k.correct is null) loop perform public.ex_score_attempt(r.id); end loop; end $$;
