-- update-27: exam tracks. A test can give some subjects more marks than others (RUET and KUET: 6 marks for Math,
-- Physics and Chemistry, 2 for English). p.wt holds each such subject's marks as a multiple of p.mark; a subject not
-- named counts 1. Everything else is as before (update-10).
create or replace function public.ex_practice_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_mark numeric := greatest(0.01, least(20, coalesce((p->>'mark')::numeric, 1))); v_neg numeric := greatest(0, least(20, coalesce((p->>'neg')::numeric, 0)));
  v_wt jsonb := case when jsonb_typeof(p->'wt') = 'object' then p->'wt' else '{}' end;
  r int; w int; k int; v_by jsonb; v_score numeric; v_full numeric;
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
  select round(coalesce(sum(case when ok then v_mark * f when not ok then -v_neg * f else 0 end), 0), 2), round(coalesce(sum(v_mark * f), 0), 2) into v_score, v_full
    from (select ok, greatest(0.05, least(5, coalesce((v_wt->>s)::numeric, 1))) f from ex_tmp) t;
  select coalesce(jsonb_object_agg(t, a), '{}') into v_by from (
    select t, jsonb_build_array(count(*) filter (where ok), count(*) filter (where not ok), count(*) filter (where ok is null)) a
      from (select s t, ok from ex_tmp union all select ch, ok from ex_tmp) y where t is not null group by t) z;
  insert into ex_practice (user_id, title, uni, kind, set_id, score, full_marks, right_n, wrong_n, skip_n, by_topic)
  values (v_uid, left(coalesce(p->>'title', 'Practice'), 140), left(p->>'uni', 20), left(coalesce(p->>'kind', 'quick'), 20), left(p->>'set', 60),
          v_score, v_full, r, w, k, v_by) returning id into v_id;
  return jsonb_build_object('id', v_id, 'right', r, 'wrong', w, 'skipped', k);
end $$;
