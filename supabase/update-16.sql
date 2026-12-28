-- Othoi update 16: every Othoi AI MT also gets an English version.
-- When a test is done, ex_mt_claim() queues its English twin (set id "<id>-en", job num = -n) before any new
-- test. The Edge Function translates 12 questions at a time; ex_mt_save() keeps the subject, chapter, answer
-- and figure of the Bangla question and stores only the translated words. The twin goes live when complete.

create or replace function public.ex_mt_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p ex_mt_plan; j ex_mt_jobs; d ex_mt_jobs; c jsonb; k text; n int; parts int; i int; start int := 1; idx int := -1; sid text;
  subj text; cnt int; ex jsonb; ch jsonb; av jsonb; base text; items jsonb; pat jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed'; end if;

  if not exists (select 1 from ex_mt_jobs where status = 'making') then
    -- first, the English version of a finished test that has none yet
    select * into d from ex_mt_jobs x where x.status = 'done' and x.num > 0
       and not exists (select 1 from ex_mt_jobs t where t.uni = x.uni and t.num = -x.num) order by x.id limit 1;
    if found then
      select count(*) into n from ex_bank_questions where set_id = d.set_id;
      c := '[]'::jsonb; parts := greatest(1, ceil(n / 12.0));
      for i in 1..parts loop
        c := c || jsonb_build_array(jsonb_build_object('s', 'tr', 'n', (n * i) / parts - (n * (i - 1)) / parts, 'done', false));
      end loop;
      select pattern into pat from ex_bank_sets where id = d.set_id;
      insert into ex_bank_sets (id, uni, unit, year, label, source, origin, live, pattern, created_by)
        select d.set_id || '-en', s.uni, s.unit, s.year, s.label, s.source, 'ai', false, coalesce(pat, '{}'::jsonb) || '{"lang":"en"}'::jsonb, null
          from ex_bank_sets s where s.id = d.set_id
        on conflict (id) do nothing;
      insert into ex_mt_jobs (uni, num, set_id, chunks) values (d.uni, -d.num, d.set_id || '-en', c);
    else
      -- otherwise start the next test that is due (one at a time)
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

  if j.num < 0 then
    base := left(j.set_id, -3);
    select coalesce(jsonb_agg(jsonb_build_object('n', number, 's', subject, 'q', body, 'o', options, 'x', explanation) order by number), '[]')
      into items from ex_bank_questions where set_id = base and number between start and start + cnt - 1;
    return jsonb_build_object('mode', 'tr', 'job', j.id, 'i', idx, 'uni', j.uni, 'set', j.set_id, 's', 'tr', 'n', cnt, 'start', start, 'items', items);
  end if;

  select coalesce(jsonb_object_agg(chapter, k2), '{}') into ch from (
    select q.chapter, count(*) k2 from ex_bank_questions q join ex_bank_sets s on s.id = q.set_id
     where s.origin = 'past' and (s.uni = j.uni or s.pattern -> 'also' ? j.uni) and coalesce(s.pattern ->> 'lang', '') <> 'en'
       and q.subject = subj and q.chapter is not null group by q.chapter) t;
  select coalesce(jsonb_agg(jsonb_build_object('q', left(body, 220), 'o', options)), '[]') into ex from (
    select q.body, q.options from ex_bank_questions q join ex_bank_sets s on s.id = q.set_id
     where s.origin = 'past' and (s.uni = j.uni or s.pattern -> 'also' ? j.uni) and coalesce(s.pattern ->> 'lang', '') <> 'en'
       and q.subject = subj and q.qtype = 'mcq' and q.figure_svg is null and q.image_url is null
     order by random() limit 10) t;
  select coalesce(jsonb_agg(left(body, 120)), '[]') into av from ex_bank_questions where set_id = j.set_id and subject = subj;

  return jsonb_build_object('job', j.id, 'i', idx, 'uni', j.uni, 'set', j.set_id, 's', subj, 'n', cnt, 'start', start,
    'chapters', ch, 'examples', ex, 'avoid', av);
end $$;

create or replace function public.ex_mt_save(p_job bigint, p_i int, p_questions jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j ex_mt_jobs; c jsonb; n int; start int := 1; i int; q jsonb; subj text; left_ int; lab text; pname text; src ex_bank_questions;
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
    if j.num < 0 then
      -- English version: the words are new, everything else is the Bangla question's
      select * into src from ex_bank_questions where set_id = left(j.set_id, -3) and number = start + i;
      if not found then raise exception 'Question % has no Bangla original', start + i; end if;
      if btrim(coalesce(q ->> 'stem', '')) = '' or jsonb_typeof(q -> 'options') <> 'array'
         or jsonb_array_length(q -> 'options') <> coalesce(array_length(src.options, 1), 0) then
        raise exception 'Question % is not complete', i + 1;
      end if;
      insert into ex_bank_questions (set_id, number, subject, chapter, level, qtype, marks, body, options, answer, explanation, figure_tikz, figure_svg, image_url, source)
      values (j.set_id, src.number, src.subject, src.chapter, src.level, src.qtype, src.marks,
        q ->> 'stem', array(select jsonb_array_elements_text(q -> 'options')), src.answer, nullif(q ->> 'explanation', ''),
        src.figure_tikz, src.figure_svg, src.image_url, src.source)
      on conflict (set_id, number) do nothing;
    else
      if jsonb_typeof(q -> 'options') <> 'array' or jsonb_array_length(q -> 'options') <> 4
         or (q ->> 'answer')::int not between 0 and 3 or btrim(coalesce(q ->> 'stem', '')) = '' then
        raise exception 'Question % is not complete', i + 1;
      end if;
      insert into ex_bank_questions (set_id, number, subject, chapter, level, qtype, body, options, answer, explanation)
      values (j.set_id, start + i, subj,
        case when (q ->> 'ch') ~ '^[a-z][12]-[0-9]{1,2}$' then q ->> 'ch' end, 'moderate', 'mcq',
        q ->> 'stem', array(select jsonb_array_elements_text(q -> 'options')), (q ->> 'answer')::int, nullif(q ->> 'explanation', ''))
      on conflict (set_id, number) do nothing;
    end if;
  end loop;

  update ex_mt_jobs set chunks = jsonb_set(chunks, array[p_i::text, 'done'], 'true'), tries = 0, last_try = null where id = j.id
    returning * into j;
  select count(*) into left_ from jsonb_array_elements(j.chunks) x where not (x ->> 'done')::boolean;
  if left_ = 0 then
    update ex_bank_sets set live = true where id = j.set_id returning label into lab;
    update ex_mt_jobs set status = 'done' where id = j.id;
    select name into pname from ex_mt_plan where uni = j.uni;
    insert into ex_activity (kind, guest, title)
      values ('mt', 'Othoi AI', format('%s (%s)%s', lab, pname, case when j.num < 0 then ', English' else '' end));
  end if;
  return jsonb_build_object('left', left_);
end $$;

revoke all on function public.ex_mt_claim(), public.ex_mt_save(bigint, int, jsonb) from public, anon, authenticated;
grant execute on function public.ex_mt_claim(), public.ex_mt_save(bigint, int, jsonb) to service_role;

-- the schedule's "made" count is about Bangla tests; English twins are counted apart
create or replace function public.ex_mt_status() returns table (uni text, name text, every_hours int, next_at timestamptz, made int, making int, failed int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ex_is_owner() then raise exception 'Owner only'; end if;
  return query select p.uni, p.name, p.every_hours, p.next_at, p.made,
    (select count(*)::int from ex_mt_jobs j where j.uni = p.uni and j.status = 'making'),
    (select count(*)::int from ex_mt_jobs j where j.uni = p.uni and j.status = 'failed')
    from ex_mt_plan p order by p.uni;
end $$;

-- wake the function for English twins too
do $$ begin perform cron.unschedule('othoi-mt'); exception when others then null; end $$;
select cron.schedule('othoi-mt', '*/2 * * * *', $cron$
  select net.http_post(url := 'https://momqgnhkbgkcgirhltmj.supabase.co/functions/v1/othoi-mt',
                       headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 150000)
   where exists (select 1 from public.ex_mt_jobs where status = 'making')
      or exists (select 1 from public.ex_mt_plan where next_at is not null and next_at <= now())
      or exists (select 1 from public.ex_mt_jobs x where x.status = 'done' and x.num > 0
                  and not exists (select 1 from public.ex_mt_jobs t where t.uni = x.uni and t.num = -x.num));
$cron$);
notify pgrst, 'reload schema';
