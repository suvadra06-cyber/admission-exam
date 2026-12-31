-- update-32: live invigilation for teachers too, tab switches in practice tests, an invigilator can stop a sitting;
-- leaderboard names open a student's public profile; Challenge a friend.

-- ================================================================ live: tab switches and stopping a sitting
alter table public.ex_live add column if not exists switches int not null default 0;
alter table public.ex_live add column if not exists stopped_at timestamptz;
alter table public.ex_live add column if not exists stopped_name text;
alter table public.ex_attempts add column if not exists stopped_at timestamptz;
alter table public.ex_attempts add column if not exists stopped_by uuid;

-- the reply tells a running practice test whether an invigilator stopped it
drop function if exists public.ex_live_put(jsonb);
create function public.ex_live_put(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if auth.uid() is null then return null; end if;
  if p ? 'qids' then
    -- a reload of the same sitting keeps its stop; a new test starts clean
    insert into ex_live as l (user_id, title, kind, set_id, qids, answers, deadline, started_at, updated_at, switches)
    values (auth.uid(), left(coalesce(p->>'title', ''), 140), left(p->>'kind', 20), left(p->>'set', 60),
            case when jsonb_array_length(coalesce(p->'qids', '[]')) <= 220 then p->'qids' else '[]' end,
            coalesce(p->'answers', '{}'), least((p->>'deadline')::timestamptz, now() + interval '4 hours'), now(), now(), greatest(coalesce((p->>'switches')::int, 0), 0))
    on conflict (user_id) do update set
      stopped_at = case when l.set_id is not distinct from excluded.set_id and l.deadline = excluded.deadline then l.stopped_at end,
      stopped_name = case when l.set_id is not distinct from excluded.set_id and l.deadline = excluded.deadline then l.stopped_name end,
      switches = case when l.set_id is not distinct from excluded.set_id and l.deadline = excluded.deadline then greatest(l.switches, excluded.switches) else excluded.switches end,
      started_at = case when l.set_id is not distinct from excluded.set_id and l.deadline = excluded.deadline then l.started_at else now() end,
      title = excluded.title, kind = excluded.kind, set_id = excluded.set_id, qids = excluded.qids,
      answers = excluded.answers, deadline = excluded.deadline, updated_at = now();
  else
    update ex_live set
      answers = case when p ? 'answers' and pg_column_size(p->'answers') < 8000 then p->'answers' else answers end,
      switches = greatest(switches, least(coalesce((p->>'switches')::int, 0), 999)),
      updated_at = case when p ? 'answers' then now() else updated_at end
     where user_id = auth.uid();
  end if;
  select stopped_at, stopped_name into r from ex_live where user_id = auth.uid();
  return jsonb_build_object('stopped', r.stopped_at is not null, 'by', r.stopped_name);
end $$;

-- owner and admins see every sitting; a teacher sees practice tests and the sittings of their own exams
create or replace function public.ex_live_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare out jsonb; adm boolean := public.ex_is_admin();
begin
  if not public.ex_is_examiner() then raise exception 'Teachers only'; end if;
  select coalesce(jsonb_agg(x order by x->>'started_at' desc), '[]') into out from (
    select jsonb_build_object('src', 'practice', 'user_id', l.user_id, 'name', coalesce(p.full_name, case when adm then p.email end, ''), 'avatar', p.avatar_url,
             'title', l.title, 'kind', l.kind, 'set', l.set_id, 'qids', l.qids, 'answers', l.answers, 'switches', l.switches,
             'stopped', l.stopped_at is not null, 'stopped_by', l.stopped_name,
             'deadline', l.deadline, 'started_at', l.started_at, 'updated_at', l.updated_at) x
      from ex_live l left join ex_profiles p on p.id = l.user_id
     where l.deadline > now() - interval '2 minutes'
    union all
    select jsonb_build_object('src', 'exam', 'user_id', a.user_id, 'attempt', a.id, 'name', coalesce(a.guest_name, p.full_name, case when adm then p.email end, ''), 'avatar', p.avatar_url,
             'title', e.title, 'kind', 'exam', 'exam_id', e.id, 'deadline', a.deadline, 'started_at', a.started_at, 'switches', a.tab_switches,
             'updated_at', coalesce((select max(z.answered_at) from ex_answers z where z.attempt_id = a.id), a.started_at),
             'total', (select count(*) from ex_questions q where q.exam_id = e.id and q.section_key = any(a.sections)),
             'ticks', (select coalesce(jsonb_agg(jsonb_build_object('n', q.number, 'c', an.choice, 'ok', an.choice = k.correct, 'at', an.answered_at) order by q.number), '[]')
                         from ex_answers an join ex_questions q on q.id = an.question_id left join ex_keys k on k.question_id = q.id where an.attempt_id = a.id)) x
      from ex_attempts a join ex_exams e on e.id = a.exam_id left join ex_profiles p on p.id = a.user_id
     where a.finished_at is null and a.deadline > now() - interval '2 minutes' and (adm or public.ex_can_edit_exam(e.id))
  ) t;
  return out;
end $$;

-- stop one student's sitting: a practice test submits what it has; an exam paper is submitted and scored now
create or replace function public.ex_live_stop(p_src text, p_user uuid, p_attempt uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare a public.ex_attempts; who text;
begin
  if not public.ex_is_examiner() then raise exception 'Teachers only'; end if;
  select coalesce(full_name, 'পরিদর্শক') into who from ex_profiles where id = auth.uid();
  if p_src = 'practice' then
    update ex_live set stopped_at = now(), stopped_name = who where user_id = p_user and stopped_at is null;
    perform public.ex_log('live_stop', p_user, jsonb_build_object('kind', 'practice'));
  else
    select * into a from ex_attempts where id = p_attempt for update;
    if not found or a.finished_at is not null then return; end if;
    if not (public.ex_is_admin() or public.ex_can_edit_exam(a.exam_id)) then raise exception 'Not your exam'; end if;
    update ex_attempts set finished_at = now(), stopped_at = now(), stopped_by = auth.uid() where id = a.id;
    perform public.ex_score_attempt(a.id);
    perform public.ex_log('live_stop', a.user_id, jsonb_build_object('kind', 'exam', 'exam', a.exam_id));
  end if;
end $$;

-- an exam paper asks now and then whether it was stopped
create or replace function public.ex_attempt_stopped(p_attempt uuid, p_token uuid default null) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare a public.ex_attempts;
begin
  select * into a from ex_attempts where id = p_attempt;
  if not found or not public.ex_attempt_ok(a, p_token) then return false; end if;
  return a.stopped_at is not null;
end $$;

revoke execute on function public.ex_live_put(jsonb), public.ex_live_list(), public.ex_live_stop(text, uuid, uuid) from public, anon;
grant execute on function public.ex_live_put(jsonb), public.ex_live_list(), public.ex_live_stop(text, uuid, uuid) to authenticated;
revoke execute on function public.ex_attempt_stopped(uuid, uuid) from public;
grant execute on function public.ex_attempt_stopped(uuid, uuid) to anon, authenticated;

-- ================================================================ leaderboard: each row carries the student's id
drop function if exists public.ex_leaderboard(int);
create function public.ex_leaderboard(p_days int default 7)
returns table (rank int, uid uuid, name text, avatar text, points int, streak int, me boolean) language sql stable security definer set search_path = public as $$
  with t as (select user_id, count(*)::int pts from ex_seen where right_at is not null and (p_days is null or right_at > now() - make_interval(days => p_days)) group by user_id),
  r as (select t.*, rank() over (order by pts desc)::int rk from t join ex_profiles p on p.id = t.user_id where not p.suspended)
  select r.rk, r.user_id, coalesce(p.full_name, 'Unnamed'), p.avatar_url, r.pts, public.ex_streak(r.user_id), r.user_id = auth.uid()
    from r join ex_profiles p on p.id = r.user_id where auth.uid() is not null and (r.rk <= 100 or r.user_id = auth.uid()) order by r.rk, 3 limit 110;
$$;
revoke execute on function public.ex_leaderboard(int) from public, anon;
grant execute on function public.ex_leaderboard(int) to authenticated;

-- an exam's merit list after it closes: the student's id too, so a name opens the profile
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
  return jsonb_build_object('list', (select coalesce(jsonb_agg(jsonb_build_object('rank', t.rk, 'name', t.name, 'score', t.score, 'me', t.id = p_attempt, 'uid', t.user_id) order by t.rk, t.finished_at), '[]'::jsonb)
    from (select x.id, x.user_id, x.score, x.finished_at, coalesce(x.guest_name, 'Unnamed') as name, rank() over (order by x.score desc) as rk
            from ex_attempts x where x.exam_id = e.id and x.finished_at is not null) t where t.rk <= 100 or t.id = p_attempt));
end $$;
revoke execute on function public.ex_live_ranks(uuid, uuid) from public; grant execute on function public.ex_live_ranks(uuid, uuid) to anon, authenticated;

-- ================================================================ a student's public profile (no email, no answers)
create or replace function public.ex_peer_profile(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.ex_profiles; out jsonb;
begin
  if auth.uid() is null or not public.ex_is_active() then raise exception 'Sign in first'; end if;
  select * into p from ex_profiles where id = p_user;
  if not found or coalesce(p.suspended, false) then return null; end if;
  select jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, 'Unnamed'), 'avatar', p.avatar_url, 'role', coalesce(p.role, 'examinee'),
    'institution', p.institution, 'hsc_year', p.hsc_year, 'target_uni', p.target_uni, 'district', p.district, 'bio', p.bio, 'premium', p.premium,
    'joined', p.created_at, 'me', p.id = auth.uid(), 'streak', public.ex_streak(p.id),
    'points', (select count(*) from ex_seen where user_id = p.id and right_at is not null),
    'week', (select count(*) from ex_seen where user_id = p.id and right_at > now() - interval '7 days'),
    'tests', (select count(*) from ex_practice where user_id = p.id) + (select count(*) from ex_attempts where user_id = p.id and finished_at is not null),
    'avg', (select round(avg(greatest(score, 0) * 100 / nullif(full_marks, 0))) from (select score, full_marks from ex_practice where user_id = p.id order by at desc limit 30) z)) into out;
  return out;
end $$;
revoke execute on function public.ex_peer_profile(uuid) from public, anon;
grant execute on function public.ex_peer_profile(uuid) to authenticated;

-- ================================================================ Challenge a friend
-- A student sends a link for one paper. Everyone who opens it joins. On the challenge page each person shows as
-- waiting, sitting (with the clock and how many they have answered) or done (with the score). Another person's
-- ticks show only to someone who has already finished that paper, and never to someone sitting it right now,
-- so nobody can copy.
create table if not exists public.ex_challenges (
  id         uuid primary key default gen_random_uuid(),
  from_user  uuid not null references auth.users(id) on delete cascade,
  set_id     text not null,
  title      text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.ex_challenge_people (
  challenge_id uuid not null references public.ex_challenges(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create index if not exists ex_challenge_people_user on public.ex_challenge_people (user_id, joined_at desc);
alter table public.ex_challenges enable row level security;
alter table public.ex_challenge_people enable row level security;
revoke all on public.ex_challenges, public.ex_challenge_people from anon, authenticated;

create or replace function public.ex_challenge_make(p_set text, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null or not public.ex_is_active() then raise exception 'Sign in first'; end if;
  if coalesce(btrim(p_set), '') = '' then raise exception 'No paper'; end if;
  if (select count(*) from ex_challenges where from_user = auth.uid() and created_at > now() - interval '1 day') >= 30 then raise exception 'Too many challenges today'; end if;
  -- the same paper again within a day reuses the open challenge
  select id into v from ex_challenges where from_user = auth.uid() and set_id = p_set and created_at > now() - interval '1 day' order by created_at desc limit 1;
  if v is null then
    insert into ex_challenges (from_user, set_id, title) values (auth.uid(), left(p_set, 60), left(coalesce(p_title, ''), 140)) returning id into v;
  end if;
  insert into ex_challenge_people (challenge_id, user_id) values (v, auth.uid()) on conflict do nothing;
  return v;
end $$;

create or replace function public.ex_challenge_join(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.ex_is_active() then raise exception 'Sign in first'; end if;
  if not exists (select 1 from ex_challenges where id = p_id) then raise exception 'Challenge not found'; end if;
  if (select count(*) from ex_challenge_people where challenge_id = p_id) >= 50 then raise exception 'This challenge is full'; end if;
  insert into ex_challenge_people (challenge_id, user_id) values (p_id, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.ex_challenge_view(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.ex_challenges; sitting boolean; finished boolean; out jsonb;
begin
  select * into c from ex_challenges where id = p_id;
  if not found then raise exception 'Challenge not found'; end if;
  if not exists (select 1 from ex_challenge_people where challenge_id = p_id and user_id = auth.uid()) then raise exception 'Join the challenge first'; end if;
  -- the viewer's own state decides what they may see of others
  sitting := exists (select 1 from ex_live where user_id = auth.uid() and set_id in (c.set_id, c.set_id || '-en', regexp_replace(c.set_id, '-en$', '')) and deadline > now() and stopped_at is null);
  finished := exists (select 1 from ex_practice where user_id = auth.uid() and set_id in (c.set_id, c.set_id || '-en', regexp_replace(c.set_id, '-en$', '')) and at > c.created_at - interval '7 days');
  select jsonb_build_object('id', c.id, 'set', c.set_id, 'title', c.title, 'created_at', c.created_at, 'from', c.from_user, 'sitting', sitting, 'finished', finished,
    'people', coalesce(jsonb_agg(jsonb_build_object(
      'uid', pp.user_id, 'name', coalesce(p.full_name, 'Unnamed'), 'avatar', p.avatar_url, 'me', pp.user_id = auth.uid(), 'host', pp.user_id = c.from_user,
      'done', (select jsonb_build_object('score', x.score, 'full', x.full_marks, 'right', x.right_n, 'wrong', x.wrong_n, 'skip', x.skip_n, 'at', x.at)
                 from ex_practice x where x.user_id = pp.user_id and x.set_id in (c.set_id, c.set_id || '-en', regexp_replace(c.set_id, '-en$', '')) and x.at > c.created_at - interval '7 days' order by x.at desc limit 1),
      'live', (select jsonb_build_object('deadline', l.deadline, 'updated_at', l.updated_at, 'answered', (select count(*) from jsonb_object_keys(l.answers)),
                 'total', jsonb_array_length(l.qids), 'qids', case when finished and not sitting and pp.user_id <> auth.uid() then l.qids end,
                 'answers', case when finished and not sitting and pp.user_id <> auth.uid() then l.answers end)
                 from ex_live l where l.user_id = pp.user_id and l.set_id in (c.set_id, c.set_id || '-en', regexp_replace(c.set_id, '-en$', '')) and l.deadline > now() and l.stopped_at is null)
    ) order by pp.joined_at), '[]'::jsonb)) into out
    from ex_challenge_people pp left join ex_profiles p on p.id = pp.user_id where pp.challenge_id = p_id;
  return out;
end $$;

-- the challenges a student is in, newest first, for the home page
create or replace function public.ex_my_challenges() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'set', c.set_id, 'title', c.title, 'created_at', c.created_at,
    'people', (select count(*) from ex_challenge_people z where z.challenge_id = c.id),
    'host', (select coalesce(full_name, 'Unnamed') from ex_profiles where id = c.from_user), 'mine', c.from_user = auth.uid()) order by c.created_at desc), '[]'::jsonb)
  from (select c.* from ex_challenges c join ex_challenge_people pp on pp.challenge_id = c.id and pp.user_id = auth.uid()
         where c.created_at > now() - interval '14 days' order by c.created_at desc limit 10) c;
$$;

revoke execute on function public.ex_challenge_make(text, text), public.ex_challenge_join(uuid), public.ex_challenge_view(uuid), public.ex_my_challenges() from public, anon;
grant execute on function public.ex_challenge_make(text, text), public.ex_challenge_join(uuid), public.ex_challenge_view(uuid), public.ex_my_challenges() to authenticated;
