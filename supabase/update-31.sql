-- update-31: the student page shows what the student filled in on their own profile
-- (institution, HSC year, target university, district, the line about themselves).
-- Same function as update-30 with five more fields in 'profile'. Safe to run again.
create or replace function public.ex_owner_student(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from ex_profiles where id = p_user) then raise exception 'No such student'; end if;
  select jsonb_build_object(
    'profile', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'email', p.email, 'avatar_url', p.avatar_url, 'role', p.role,
        'premium', p.premium, 'suspended', p.suspended, 'suspended_reason', p.suspended_reason, 'created_at', p.created_at,
        'institution', p.institution, 'hsc_year', p.hsc_year, 'target_uni', p.target_uni, 'district', p.district, 'bio', p.bio,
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

