-- update-30: the owner and admins can open any student's practice answer sheet.
-- New practice tests keep each answer (bank question id and the choice, plus the text of Disha AI questions).
-- Older ones are rebuilt from ex_seen: the questions whose last answer was saved in that same test.
alter table public.ex_practice add column if not exists sheet jsonb;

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
  insert into ex_practice (user_id, title, uni, kind, set_id, score, full_marks, right_n, wrong_n, skip_n, by_topic, sheet)
  values (v_uid, left(coalesce(p->>'title', 'Practice'), 140), left(p->>'uni', 20), left(coalesce(p->>'kind', 'quick'), 20), left(p->>'set', 60),
          v_score, v_full, r, w, k, v_by,
          jsonb_build_object('answers', coalesce(p->'answers', '[]'), 'aiq', case when jsonb_typeof(p->'aiq') = 'array' and length((p->'aiq')::text) < 200000 then p->'aiq' else '[]' end))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'right', r, 'wrong', w, 'skipped', k);
end $$;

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
    'practice', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'sheet', x.sheet is not null, 'title', x.title, 'kind', x.kind, 'score', x.score, 'full_marks', x.full_marks,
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

create or replace function public.ex_owner_practice_sheet(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare x public.ex_practice; v jsonb; rebuilt boolean := false;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select * into x from ex_practice where id = p_id;
  if not found then raise exception 'This practice test is gone'; end if;
  if x.sheet is not null then
    select coalesce(jsonb_agg(jsonb_build_object('s', b.subject, 'ch', b.chapter, 'body', b.body, 'options', to_jsonb(b.options), 'a', b.answer,
             'c', (e.v->>'c')::int, 'ex', b.explanation, 'svg', b.figure_svg, 'img', b.image_url) order by e.i), '[]')
      into v from jsonb_array_elements(x.sheet->'answers') with ordinality e(v, i) join ex_bank_questions b on b.id = (e.v->>'id')::uuid;
    v := v || coalesce((select jsonb_agg(jsonb_build_object('s', q->>'s', 'ch', q->>'ch', 'body', q->>'q', 'options', q->'o', 'a', (q->>'a')::int,
             'c', (q->>'c')::int, 'ex', q->>'e', 'ai', true)) from jsonb_array_elements(x.sheet->'aiq') q), '[]');
  else
    rebuilt := true;
    select coalesce(jsonb_agg(jsonb_build_object('s', b.subject, 'ch', b.chapter, 'body', b.body, 'options', to_jsonb(b.options), 'a', b.answer,
             'c', z.last_choice, 'ex', b.explanation, 'svg', b.figure_svg, 'img', b.image_url) order by b.set_id, b.number), '[]')
      into v from ex_seen z join ex_bank_questions b on b.id = z.question_id where z.user_id = x.user_id and z.last_at = x.at;
  end if;
  return jsonb_build_object('title', x.title, 'at', x.at, 'score', x.score, 'full_marks', x.full_marks, 'right', x.right_n, 'wrong', x.wrong_n,
    'skip', x.skip_n, 'rebuilt', rebuilt, 'name', (select full_name from ex_profiles where id = x.user_id), 'user_id', x.user_id, 'qs', v);
end $$;
revoke execute on function public.ex_owner_practice_sheet(uuid) from public, anon;
grant execute on function public.ex_owner_practice_sheet(uuid) to authenticated;
