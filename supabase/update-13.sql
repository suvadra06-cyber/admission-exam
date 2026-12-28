-- Othoi update 13: Othoi AI model tests (MT-1, MT-2, ...), made by the AI on a schedule.
-- The Edge Function othoi-mt asks ex_mt_claim() for the next piece of work (a few questions of one subject),
-- writes them with the AI and gives them back to ex_mt_save(). A test stays hidden until every subject is
-- written, then goes live in the question bank as "Othoi AI MT-n" with the university's own rule.
-- Only the service role (the Edge Function) may call these two; the owner sees and sets the schedule.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.ex_mt_plan (
  uni         text primary key check (uni ~ '^[a-z0-9_]{2,20}$'),
  name        text not null,                 -- short name in the set's label, e.g. JnU
  subj        jsonb not null,                -- questions per subject: {"phy":24,"chem":24}
  rule        jsonb not null,                -- the set's pattern: mark, negative, minutes, optional subjects
  every_hours int check (every_hours is null or every_hours between 6 and 720),   -- null: no new test by itself
  next_at     timestamptz,                   -- when the next test starts; null: none planned
  made        int not null default 0
);

create table if not exists public.ex_mt_jobs (
  id         bigserial primary key,
  uni        text not null references public.ex_mt_plan(uni) on delete cascade,
  num        int not null,
  set_id     text not null,
  chunks     jsonb not null,                 -- [{"s":"phy","n":12,"done":false}, ...]
  status     text not null default 'making' check (status in ('making', 'done', 'failed')),
  tries      int not null default 0,
  last_try   timestamptz,
  note       text,
  created_at timestamptz not null default now(),
  unique (uni, num)
);

alter table public.ex_mt_plan enable row level security;
alter table public.ex_mt_jobs enable row level security;
revoke all on public.ex_mt_plan, public.ex_mt_jobs from anon, authenticated;

alter table public.ex_activity drop constraint if exists ex_activity_kind_check;
alter table public.ex_activity add constraint ex_activity_kind_check check (kind in ('signup', 'login', 'visit', 'exam', 'practice', 'report', 'mt'));

-- JnU A unit and Agri guccho, in the real pattern. MT-1 of each starts now; after that nothing new
-- goes up by itself until the owner chooses how often.
insert into public.ex_mt_plan (uni, name, subj, rule, every_hours, next_at) values
  ('jnu', 'JnU', '{"phy":24,"chem":24,"math":24,"bio":24}',
   '{"must":["phy","chem"],"from":["math","bio"],"choose":1,"mark":1,"neg":0.25,"min":60,"of":72}', null, now()),
  ('agri', 'কৃষি', '{"eng":10,"bio":30,"phy":20,"chem":20,"math":20}',
   '{"mark":1,"neg":0.25,"min":60,"of":100}', null, now())
on conflict (uni) do nothing;

-- The next piece of work, or null when there is nothing to do or the last piece started under 75 seconds ago.
create or replace function public.ex_mt_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p ex_mt_plan; j ex_mt_jobs; c jsonb; k text; n int; parts int; i int; start int := 1; idx int := -1; sid text;
  subj text; cnt int; ex jsonb; ch jsonb; av jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed'; end if;

  -- start the next test that is due (one at a time)
  if not exists (select 1 from ex_mt_jobs where status = 'making') then
    select * into p from ex_mt_plan where next_at is not null and next_at <= now() order by next_at limit 1 for update skip locked;
    if found then
      c := '[]'::jsonb;
      for k in select x from unnest(array['phy','chem','math','bio','eng','ban','ict','gk']) x where p.subj ? x loop
        n := (p.subj ->> k)::int; parts := ceil(n / 12.0);
        for i in 1..parts loop
          c := c || jsonb_build_array(jsonb_build_object('s', k, 'n', (n * i) / parts - (n * (i - 1)) / parts, 'done', false));
        end loop;
      end loop;
      sid := format('othoi-mt-%s-%s', p.uni, p.made + 1);
      insert into ex_bank_sets (id, uni, unit, year, label, source, origin, live, pattern, created_by)
        values (sid, p.uni, null, null, format('Othoi AI MT-%s', p.made + 1), 'Othoi AI', 'ai', false, p.rule, null)
        on conflict (id) do nothing;
      insert into ex_mt_jobs (uni, num, set_id, chunks) values (p.uni, p.made + 1, sid, c);
      update ex_mt_plan set made = made + 1,
        next_at = case when every_hours is null then null else greatest(now(), next_at) + make_interval(hours => every_hours) end
       where uni = p.uni;
    end if;
  end if;

  select * into j from ex_mt_jobs where status = 'making' order by id limit 1 for update skip locked;
  if not found then return null; end if;
  if j.last_try is not null and j.last_try > now() - interval '75 seconds' then return null; end if;
  if j.tries >= 40 then
    update ex_mt_jobs set status = 'failed', note = 'Too many tries' where id = j.id;
    return null;
  end if;
  for i in 0 .. jsonb_array_length(j.chunks) - 1 loop
    if not (j.chunks -> i ->> 'done')::boolean then idx := i; exit; end if;
    start := start + (j.chunks -> i ->> 'n')::int;
  end loop;
  if idx < 0 then return null; end if;
  update ex_mt_jobs set last_try = now(), tries = tries + 1 where id = j.id;
  subj := j.chunks -> idx ->> 's'; cnt := (j.chunks -> idx ->> 'n')::int;

  -- the chapters this university's past papers ask, with how often (non-AI sets only)
  select coalesce(jsonb_object_agg(chapter, k2), '{}') into ch from (
    select q.chapter, count(*) k2 from ex_bank_questions q join ex_bank_sets s on s.id = q.set_id
     where s.origin = 'past' and (s.uni = j.uni or s.pattern -> 'also' ? j.uni) and coalesce(s.pattern ->> 'lang', '') <> 'en'
       and q.subject = subj and q.chapter is not null group by q.chapter) t;
  -- a few real questions of this subject, for the style and level
  select coalesce(jsonb_agg(jsonb_build_object('q', left(body, 220), 'o', options)), '[]') into ex from (
    select q.body, q.options from ex_bank_questions q join ex_bank_sets s on s.id = q.set_id
     where s.origin = 'past' and (s.uni = j.uni or s.pattern -> 'also' ? j.uni) and coalesce(s.pattern ->> 'lang', '') <> 'en'
       and q.subject = subj and q.qtype = 'mcq' and q.figure_svg is null and q.image_url is null
     order by random() limit 10) t;
  -- what this test already asks in this subject, so nothing repeats
  select coalesce(jsonb_agg(left(body, 120)), '[]') into av from ex_bank_questions where set_id = j.set_id and subject = subj;

  return jsonb_build_object('job', j.id, 'i', idx, 'uni', j.uni, 'set', j.set_id, 's', subj, 'n', cnt, 'start', start,
    'chapters', ch, 'examples', ex, 'avoid', av);
end $$;

-- Save one piece. When the last piece is in, the test goes live and the owner's feed says so.
create or replace function public.ex_mt_save(p_job bigint, p_i int, p_questions jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j ex_mt_jobs; c jsonb; n int; start int := 1; i int; q jsonb; subj text; left_ int; lab text; pname text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed'; end if;
  select * into j from ex_mt_jobs where id = p_job for update;
  if not found or j.status <> 'making' then raise exception 'No such test being made'; end if;
  c := j.chunks -> p_i;
  if c is null or (c ->> 'done')::boolean then raise exception 'Piece already saved'; end if;
  n := (c ->> 'n')::int; subj := c ->> 's';
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) <> n then raise exception 'Need % questions', n; end if;
  for i in 0 .. p_i - 1 loop start := start + (j.chunks -> i ->> 'n')::int; end loop;

  for i in 0 .. n - 1 loop
    q := p_questions -> i;
    if jsonb_typeof(q -> 'options') <> 'array' or jsonb_array_length(q -> 'options') <> 4
       or (q ->> 'answer')::int not between 0 and 3 or btrim(coalesce(q ->> 'stem', '')) = '' then
      raise exception 'Question % is not complete', i + 1;
    end if;
    insert into ex_bank_questions (set_id, number, subject, chapter, level, qtype, body, options, answer, explanation)
    values (j.set_id, start + i, subj,
      case when (q ->> 'ch') ~ '^[a-z][12]-[0-9]{1,2}$' then q ->> 'ch' end, 'moderate', 'mcq',
      q ->> 'stem', array(select jsonb_array_elements_text(q -> 'options')), (q ->> 'answer')::int, nullif(q ->> 'explanation', ''))
    on conflict (set_id, number) do nothing;
  end loop;

  update ex_mt_jobs set chunks = jsonb_set(chunks, array[p_i::text, 'done'], 'true'), tries = 0, last_try = null where id = j.id
    returning * into j;
  select count(*) into left_ from jsonb_array_elements(j.chunks) x where not (x ->> 'done')::boolean;
  if left_ = 0 then
    update ex_bank_sets set live = true where id = j.set_id returning label into lab;
    update ex_mt_jobs set status = 'done' where id = j.id;
    select name into pname from ex_mt_plan where uni = j.uni;
    insert into ex_activity (kind, guest, title) values ('mt', 'Othoi AI', format('%s (%s)', lab, pname));
  end if;
  return jsonb_build_object('left', left_);
end $$;

revoke all on function public.ex_mt_claim(), public.ex_mt_save(bigint, int, jsonb) from public, anon, authenticated;
grant execute on function public.ex_mt_claim(), public.ex_mt_save(bigint, int, jsonb) to service_role;

-- The owner's view of the schedule, and the way to change how often a new test goes up.
create or replace function public.ex_mt_status() returns table (uni text, name text, every_hours int, next_at timestamptz, made int, making int, failed int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  return query select p.uni, p.name, p.every_hours, p.next_at, p.made,
    (select count(*)::int from ex_mt_jobs j where j.uni = p.uni and j.status = 'making'),
    (select count(*)::int from ex_mt_jobs j where j.uni = p.uni and j.status = 'failed')
    from ex_mt_plan p order by p.uni;
end $$;

create or replace function public.ex_mt_set(p_uni text, p_every_hours int, p_now boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  if p_every_hours is not null and p_every_hours not between 6 and 720 then raise exception 'Choose between 6 hours and 30 days'; end if;
  update ex_mt_plan set every_hours = p_every_hours,
    next_at = case when p_now then now() when p_every_hours is null then null
                   else coalesce(least(next_at, now() + make_interval(hours => p_every_hours)), now() + make_interval(hours => p_every_hours)) end
   where uni = p_uni;
end $$;
grant execute on function public.ex_mt_status(), public.ex_mt_set(text, int, boolean) to authenticated;

-- Every 2 minutes, wake the Edge Function, but only when there is work.
do $$ begin perform cron.unschedule('othoi-mt'); exception when others then null; end $$;
select cron.schedule('othoi-mt', '*/2 * * * *', $cron$
  select net.http_post(url := 'https://momqgnhkbgkcgirhltmj.supabase.co/functions/v1/othoi-mt',
                       headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 150000)
   where exists (select 1 from public.ex_mt_jobs where status = 'making')
      or exists (select 1 from public.ex_mt_plan where next_at is not null and next_at <= now());
$cron$);
