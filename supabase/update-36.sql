-- Nirnayok 9.2.0: explanations and the other-language version come by themselves.
-- The Edge Function othoi-mt, called with {"job":"fill"}, asks ex_fill_claim() for one piece of work:
--   1. a paper that has no twin yet (a Bangla paper without "<id>-en", or an English "<id>-en" without its Bangla paper):
--      up to 10 of its questions to translate, saved by ex_fill_save() into the twin, which goes live when it is complete;
--   2. otherwise up to 15 questions, newest papers first, where the Bangla paper or its English twin has no explanation:
--      the AI writes the solution for the given answer in the note style, in both languages, and ex_fill_save() fills
--      only empty explanations. When the AI's own solving gives another option, nothing is saved and the question is
--      listed in ex_fill_tries (flag = 'answer') for the owner to check.
-- A schedule wakes the function every 2 minutes, only while such work is left.

create table if not exists public.ex_fill_tries (
  question_id uuid primary key references public.ex_bank_questions(id) on delete cascade,
  tries int not null default 0,
  flag text,                    -- 'answer': the AI got another option than the key
  note text,
  at timestamptz not null default now()
);
alter table public.ex_fill_tries enable row level security;
revoke all on public.ex_fill_tries from public, anon, authenticated;

create table if not exists public.ex_twin_jobs (
  src text primary key references public.ex_bank_sets(id) on delete cascade on update cascade,
  dst text not null,
  lang text not null check (lang in ('en','bn')),
  done boolean not null default false,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.ex_twin_jobs enable row level security;
revoke all on public.ex_twin_jobs from public, anon, authenticated;

-- Papers the filler leaves alone: Disha AI MTs (their maker makes both languages) and written papers.
create or replace function public.ex_fill_skip(p_id text) returns boolean
language sql immutable as $$ select p_id like 'othoi-mt-%' $$;

-- Queue twins for papers that have none.
create or replace function public.ex_twin_queue() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into ex_twin_jobs (src, dst, lang)
    select s.id, s.id || '-en', 'en' from ex_bank_sets s
     where s.id !~ '-en$' and not ex_fill_skip(s.id)
       and not exists (select 1 from ex_bank_sets t where t.id = s.id || '-en')
       and exists (select 1 from ex_bank_questions q where q.set_id = s.id)
  on conflict (src) do nothing;
  insert into ex_twin_jobs (src, dst, lang)
    select s.id, regexp_replace(s.id, '-en$', ''), 'bn' from ex_bank_sets s
     where s.id ~ '-en$' and not ex_fill_skip(s.id)
       and not exists (select 1 from ex_bank_sets t where t.id = regexp_replace(s.id, '-en$', ''))
       and exists (select 1 from ex_bank_questions q where q.set_id = s.id)
  on conflict (src) do nothing;
end $$;

-- Questions whose explanation is missing in the Bangla paper or in its English twin.
create or replace view public.ex_fill_need as
  select b.id, b.set_id, b.number, b.subject, s.created_at,
         e.id as en_id, coalesce(btrim(b.explanation), '') = '' as no_bn,
         e.id is not null and coalesce(btrim(e.explanation), '') = '' as no_en
    from ex_bank_questions b
    join ex_bank_sets s on s.id = b.set_id
    left join ex_bank_questions e on e.set_id = b.set_id || '-en' and e.number = b.number and e.subject = b.subject
   where b.set_id !~ '-en$' and b.qtype = 'mcq' and b.answer is not null
     and (coalesce(btrim(b.explanation), '') = '' or (e.id is not null and coalesce(btrim(e.explanation), '') = ''));
revoke all on public.ex_fill_need from public, anon, authenticated;

create or replace function public.ex_fill_due() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform ex_twin_queue();
  return exists (select 1 from ex_twin_jobs where not done)
      or exists (select 1 from ex_fill_need n left join ex_fill_tries t on t.question_id = n.id
                  where coalesce(t.tries, 0) < 3 and t.flag is null and (t.at is null or t.at < now() - interval '10 minutes' or t.tries = 0));
end $$;

create or replace function public.ex_fill_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare j ex_twin_jobs; src ex_bank_sets; items jsonb; sid text; n_src int; n_dst int;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed'; end if;
  perform ex_twin_queue();

  -- 1. a twin to make
  select * into j from ex_twin_jobs where not done and (claimed_at is null or claimed_at < now() - interval '5 minutes')
   order by created_at limit 1 for update skip locked;
  if found then
    select * into src from ex_bank_sets where id = j.src;
    insert into ex_bank_sets (id, uni, unit, year, label, source, origin, live, pattern, created_by)
      values (j.dst, src.uni, src.unit, src.year, src.label, src.source, src.origin, false,
              case when j.lang = 'en' then coalesce(src.pattern, '{}'::jsonb) || '{"lang":"en"}'::jsonb
                   else coalesce(src.pattern, '{}'::jsonb) - 'lang' end, src.created_by)
    on conflict (id) do nothing;
    select count(*) into n_src from ex_bank_questions where set_id = j.src;
    select count(*) into n_dst from ex_bank_questions where set_id = j.dst;
    if n_dst >= n_src then
      update ex_twin_jobs set done = true where src = j.src;
      update ex_bank_sets set live = src.live where id = j.dst;
    else
      update ex_twin_jobs set claimed_at = now() where src = j.src;
      select coalesce(jsonb_agg(jsonb_build_object('n', q.number, 's', q.subject, 'q', q.body, 'o', to_jsonb(q.options),
                                                   'x', coalesce(q.explanation, '')) order by q.number), '[]'::jsonb)
        into items
        from (select * from ex_bank_questions q where q.set_id = j.src
                 and not exists (select 1 from ex_bank_questions d where d.set_id = j.dst and d.number = q.number)
               order by q.number limit 10) q;
      return jsonb_build_object('mode', 'twin', 'src', j.src, 'dst', j.dst, 'lang', j.lang,
                                'label', src.label, 'need_label', n_dst = 0, 'items', items);
    end if;
  end if;

  -- 2. explanations, newest paper first
  select n.set_id into sid from ex_fill_need n left join ex_fill_tries t on t.question_id = n.id
   where coalesce(t.tries, 0) < 3 and t.flag is null and (t.at is null or t.at < now() - interval '10 minutes' or t.tries = 0)
   order by n.created_at desc, n.set_id limit 1;
  if sid is null then return null; end if;

  with pick as (
    select n.* from ex_fill_need n left join ex_fill_tries t on t.question_id = n.id
     where n.set_id = sid and coalesce(t.tries, 0) < 3 and t.flag is null
       and (t.at is null or t.at < now() - interval '10 minutes' or t.tries = 0)
     order by n.number limit 15
  ), mark as (
    insert into ex_fill_tries as f (question_id, tries, at) select id, 1, now() from pick
    on conflict (question_id) do update set tries = f.tries + 1, at = now()
    returning question_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'n', b.number, 's', b.subject, 'q', b.body, 'o', to_jsonb(b.options), 'a', b.answer,
           'x', coalesce(b.explanation, ''), 'tikz', left(coalesce(b.figure_tikz, ''), 1500),
           'img', b.image_url is not null and coalesce(b.figure_tikz, '') = '',
           'en_id', e.id, 'eq', e.body, 'eo', to_jsonb(e.options), 'ex', coalesce(e.explanation, '')) order by b.number), '[]'::jsonb)
    into items
    from pick p join ex_bank_questions b on b.id = p.id left join ex_bank_questions e on e.id = p.en_id
   where exists (select 1 from mark m where m.question_id = p.id);
  return jsonb_build_object('mode', 'x', 'set', sid, 'items', items);
end $$;

-- p: {"mode":"x","items":[{"id","en_id","bn","en","agree","note"}]}
--  or {"mode":"twin","src","dst","label","items":[{"n","q","o","x"}]}
create or replace function public.ex_fill_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare it jsonb; k int := 0; bad int := 0; src text; dst text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed'; end if;
  if p->>'mode' = 'x' then
    for it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
      if coalesce((it->>'agree')::boolean, true) is false then
        update ex_fill_tries set flag = coalesce(it->>'flag', 'answer'), note = left(it->>'note', 500), at = now() where question_id = (it->>'id')::uuid;
        bad := bad + 1; continue;
      end if;
      if btrim(coalesce(it->>'bn', '')) <> '' then
        update ex_bank_questions set explanation = left(it->>'bn', 2500)
         where id = (it->>'id')::uuid and coalesce(btrim(explanation), '') = '';
      end if;
      if it->>'en_id' is not null and btrim(coalesce(it->>'en', '')) <> '' then
        update ex_bank_questions set explanation = left(it->>'en', 2500)
         where id = (it->>'en_id')::uuid and coalesce(btrim(explanation), '') = '';
      end if;
      k := k + 1;
    end loop;
    return jsonb_build_object('saved', k, 'flagged', bad);
  elsif p->>'mode' = 'twin' then
    src := p->>'src'; dst := p->>'dst';
    if not exists (select 1 from ex_twin_jobs where ex_twin_jobs.src = p->>'src' and ex_twin_jobs.dst = p->>'dst') then
      raise exception 'Unknown twin job';
    end if;
    if btrim(coalesce(p->>'label', '')) <> '' then update ex_bank_sets set label = left(p->>'label', 200) where id = dst; end if;
    for it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
      insert into ex_bank_questions (set_id, number, subject, chapter, level, qtype, marks, body, options, answer, explanation,
                                     figure_tikz, figure_svg, image_url, source)
        select dst, q.number, q.subject, q.chapter, q.level, q.qtype, q.marks, left(it->>'q', 4000),
               array(select left(x, 500) from jsonb_array_elements_text(it->'o') x), q.answer,
               nullif(left(coalesce(it->>'x', ''), 2500), ''), q.figure_tikz, q.figure_svg, q.image_url, q.source
          from ex_bank_questions q
         where q.set_id = src and q.number = (it->>'n')::int
           and jsonb_array_length(it->'o') = coalesce(array_length(q.options, 1), 0)
           and not exists (select 1 from ex_bank_questions d where d.set_id = dst and d.number = q.number);
      get diagnostics bad = row_count; k := k + bad;
    end loop;
    update ex_twin_jobs set claimed_at = null where ex_twin_jobs.src = p->>'src';
    return jsonb_build_object('saved', k);
  end if;
  raise exception 'Unknown mode';
end $$;

revoke all on function public.ex_fill_claim(), public.ex_fill_save(jsonb), public.ex_fill_due(), public.ex_twin_queue() from public, anon, authenticated;
grant execute on function public.ex_fill_claim(), public.ex_fill_save(jsonb) to service_role;

-- The owner sees what is left and which answers the AI questioned.
create or replace function public.ex_fill_status() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not ex_is_admin() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'left', (select count(*) from ex_fill_need),
    'twins', (select count(*) from ex_twin_jobs where not done),
    'flags', (select coalesce(jsonb_agg(jsonb_build_object('set', q.set_id, 'n', q.number, 'note', t.note) order by q.set_id, q.number), '[]'::jsonb)
                from ex_fill_tries t join ex_bank_questions q on q.id = t.question_id where t.flag = 'answer'));
end $$;
grant execute on function public.ex_fill_status() to authenticated;

do $$ begin perform cron.unschedule('nirnayok-fill'); exception when others then null; end $$;
select cron.schedule('nirnayok-fill', '1-59/2 * * * *', $cron$
  select net.http_post(url := 'https://momqgnhkbgkcgirhltmj.supabase.co/functions/v1/othoi-mt',
                       headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"job":"fill"}'::jsonb, timeout_milliseconds := 150000)
   where public.ex_fill_due();
$cron$);
