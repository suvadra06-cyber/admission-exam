-- update-28: owner/admin live view. A practice test sends its ticks here while it runs (the row goes when it ends);
-- teacher exams already store each answer. ex_live_list gives admins both, with each student's name and clock.
create table if not exists public.ex_live (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  title      text not null default '',
  kind       text,
  set_id     text,
  qids       jsonb not null default '[]',   -- question ids in paper order (number n = index + 1)
  answers    jsonb not null default '{}',   -- {"n": choice}
  deadline   timestamptz,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ex_live enable row level security;
revoke all on public.ex_live from anon, authenticated;

create or replace function public.ex_live_put(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p ? 'qids' then
    insert into ex_live as l (user_id, title, kind, set_id, qids, answers, deadline, started_at, updated_at)
    values (auth.uid(), left(coalesce(p->>'title', ''), 140), left(p->>'kind', 20), left(p->>'set', 60),
            case when jsonb_array_length(coalesce(p->'qids', '[]')) <= 220 then p->'qids' else '[]' end,
            coalesce(p->'answers', '{}'), least((p->>'deadline')::timestamptz, now() + interval '4 hours'), now(), now())
    on conflict (user_id) do update set title = excluded.title, kind = excluded.kind, set_id = excluded.set_id, qids = excluded.qids,
      answers = excluded.answers, deadline = excluded.deadline, started_at = excluded.started_at, updated_at = now();
  else
    update ex_live set answers = case when pg_column_size(p->'answers') < 8000 then coalesce(p->'answers', '{}') else answers end, updated_at = now()
     where user_id = auth.uid();
  end if;
end $$;

create or replace function public.ex_live_done() returns void language sql security definer set search_path = public as $$
  delete from ex_live where user_id = auth.uid();
$$;

-- what is running now: practice tests (kind practice) and teacher exams (kind exam), newest first
create or replace function public.ex_live_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.ex_is_admin() then raise exception 'Admins only'; end if;
  select coalesce(jsonb_agg(x order by x->>'started_at' desc), '[]') into out from (
    select jsonb_build_object('src', 'practice', 'user_id', l.user_id, 'name', coalesce(p.full_name, p.email, ''), 'avatar', p.avatar_url,
             'title', l.title, 'kind', l.kind, 'set', l.set_id, 'qids', l.qids, 'answers', l.answers,
             'deadline', l.deadline, 'started_at', l.started_at, 'updated_at', l.updated_at) x
      from ex_live l left join ex_profiles p on p.id = l.user_id
     where l.deadline > now() - interval '2 minutes'
    union all
    select jsonb_build_object('src', 'exam', 'user_id', a.user_id, 'name', coalesce(a.guest_name, p.full_name, p.email, ''), 'avatar', p.avatar_url,
             'title', e.title, 'kind', 'exam', 'exam_id', e.id, 'deadline', a.deadline, 'started_at', a.started_at, 'updated_at', coalesce((select max(z.answered_at) from ex_answers z where z.attempt_id = a.id), a.started_at),
             'total', (select count(*) from ex_questions q where q.exam_id = e.id and q.section_key = any(a.sections)),
             'ticks', (select coalesce(jsonb_agg(jsonb_build_object('n', q.number, 'c', an.choice, 'ok', an.choice = k.correct, 'at', an.answered_at) order by q.number), '[]')
                         from ex_answers an join ex_questions q on q.id = an.question_id left join ex_keys k on k.question_id = q.id where an.attempt_id = a.id)) x
      from ex_attempts a join ex_exams e on e.id = a.exam_id left join ex_profiles p on p.id = a.user_id
     where a.finished_at is null and a.deadline > now() - interval '2 minutes'
  ) t;
  return out;
end $$;

revoke execute on function public.ex_live_put(jsonb), public.ex_live_done(), public.ex_live_list() from public, anon;
grant execute on function public.ex_live_put(jsonb), public.ex_live_done(), public.ex_live_list() to authenticated;
-- an old row (closed tab, never finished) goes after a day
delete from public.ex_live where updated_at < now() - interval '1 day';
