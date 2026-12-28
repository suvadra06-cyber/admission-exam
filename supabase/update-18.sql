-- Othoi update 18: Othoi AI MTs get figure questions drawn with real TikZ.
-- The AI writes the TikZ code of a figure question (figure_tikz). The database cannot run LaTeX, so a GitHub Actions
-- job (.github/workflows/tikz.yml, every 10 minutes) asks the tikz-sync Edge Function for figures still to draw, draws
-- them with XeLaTeX + dvisvgm exactly like the bank's figures, and sends back the SVGs. tikz-sync lets in only that
-- repository's own Actions runs (GitHub's signed OIDC token), so no secret is kept anywhere.
-- A finished test waits (status 'figures') until its figures are drawn, then goes live. A figure that will not draw,
-- or one still waiting after 3 hours, is replaced by one of the most repeated past questions of the same subject.

alter table public.ex_mt_jobs drop constraint if exists ex_mt_jobs_status_check;
alter table public.ex_mt_jobs add constraint ex_mt_jobs_status_check check (status in ('making', 'figures', 'done', 'failed'));

-- TikZ the drawing job may run: one tikzpicture, no file or shell access, not too long
create or replace function public.ex_tikz_ok(t text) returns boolean language sql immutable as $$
  select t is not null and length(t) between 40 and 6000
     and t ~ '^\s*\\begin\{tikzpicture\}' and t ~ '\\end\{tikzpicture\}\s*$'
     and t !~ '\^\^' and t !~* '\\(input|include|write|openout|openin|read|immediate|directlua|catcode|def|let|csname|special|usepackage|documentclass|end\{document|loop|newcommand|renewcommand|jobname|outer|pdf|shipout|everypar|everyjob|lowercase|uppercase|scantokens|expandafter)'
$$;

create or replace function public.ex_mt_finish(p_job bigint) returns void
language plpgsql security definer set search_path = public as $$
declare j ex_mt_jobs; lab text; pname text;
begin
  select * into j from ex_mt_jobs where id = p_job for update;
  if not found or j.status not in ('making', 'figures') then return; end if;
  if exists (select 1 from ex_bank_questions where set_id = j.set_id and figure_tikz is not null and figure_svg is null and image_url is null) then
    update ex_mt_jobs set status = 'figures', last_try = now() where id = j.id;
    return;
  end if;
  update ex_bank_sets set live = true where id = j.set_id returning label into lab;
  update ex_mt_jobs set status = 'done' where id = j.id;
  select name into pname from ex_mt_plan where uni = j.uni;
  insert into ex_activity (kind, guest, title)
    values ('mt', 'Othoi AI', format('%s (%s)%s', lab, pname, case when j.num < 0 then ', English' else '' end));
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
    elsif q ? 'reuse' then
      -- a real past question, copied with its answer, solution and figure
      select * into src from ex_bank_questions x where x.id = (q ->> 'reuse')::uuid
         and exists (select 1 from ex_bank_sets s where s.id = x.set_id and s.origin = 'past');
      if not found or src.subject <> subj then raise exception 'Question % is not a past question of this subject', i + 1; end if;
      insert into ex_bank_questions (set_id, number, subject, chapter, level, qtype, marks, body, options, answer, explanation, figure_tikz, figure_svg, image_url, source)
      values (j.set_id, start + i, subj, src.chapter, src.level, 'mcq', src.marks, src.body, src.options, src.answer, src.explanation,
        src.figure_tikz, src.figure_svg, src.image_url, 'repeat:' || coalesce(src.seen_key::text, 'q' || src.id))
      on conflict (set_id, number) do nothing;
    else
      if jsonb_typeof(q -> 'options') <> 'array' or jsonb_array_length(q -> 'options') <> 4
         or (q ->> 'answer')::int not between 0 and 3 or btrim(coalesce(q ->> 'stem', '')) = '' then
        raise exception 'Question % is not complete', i + 1;
      end if;
      insert into ex_bank_questions (set_id, number, subject, chapter, level, qtype, body, options, answer, explanation, figure_tikz)
      values (j.set_id, start + i, subj,
        case when (q ->> 'ch') ~ '^[a-z][12]-[0-9]{1,2}$' then q ->> 'ch' end, 'moderate', 'mcq',
        q ->> 'stem', array(select jsonb_array_elements_text(q -> 'options')), (q ->> 'answer')::int, nullif(q ->> 'explanation', ''),
        case when public.ex_tikz_ok(q ->> 'tikz') then q ->> 'tikz' end)
      on conflict (set_id, number) do nothing;
    end if;
  end loop;

  update ex_mt_jobs set chunks = jsonb_set(chunks, array[p_i::text, 'done'], 'true'), tries = 0, last_try = null where id = j.id
    returning * into j;
  select count(*) into left_ from jsonb_array_elements(j.chunks) x where not (x ->> 'done')::boolean;
  if left_ = 0 then perform public.ex_mt_finish(j.id); end if;
  return jsonb_build_object('left', left_);
end $$;


-- figures still to draw
create or replace function public.ex_tikz_todo() returns table (id uuid, tikz text)
language sql stable security definer set search_path = public as $$
  select q.id, q.figure_tikz from ex_bank_questions q join ex_mt_jobs j on j.set_id = q.set_id
   where j.status = 'figures' and q.figure_tikz is not null and q.figure_svg is null and q.image_url is null
     and public.ex_tikz_ok(q.figure_tikz)
   order by j.id, q.number limit 40
$$;

-- a drawn figure, or null when it would not draw (the question is then swapped for a real past question)
create or replace function public.ex_tikz_put(p_id uuid, p_svg text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed'; end if;
  return public.ex_tikz_apply(p_id, p_svg);
end $$;

create or replace function public.ex_tikz_apply(p_id uuid, p_svg text) returns text
language plpgsql security definer set search_path = public as $$
declare q ex_bank_questions; j ex_mt_jobs; src ex_bank_questions;
begin
  select * into q from ex_bank_questions where id = p_id for update;
  if not found or q.figure_tikz is null or q.figure_svg is not null then return 'skip'; end if;
  select * into j from ex_mt_jobs where set_id = q.set_id and status = 'figures';
  if not found then return 'skip'; end if;
  if p_svg is not null and p_svg ~ '^<svg' and length(p_svg) < 300000 and p_svg !~* '<script|<foreignobject|javascript:|\son[a-z]+\s*=|<image|href\s*=\s*[''"]?(http|data)' then
    update ex_bank_questions set figure_svg = p_svg where id = p_id;
  else
    -- swap for a most repeated past question of the subject, not used before in this university's tests
    select x.* into src from ex_bank_questions x join ex_bank_sets s on s.id = x.set_id
     where s.origin = 'past' and coalesce(s.pattern ->> 'lang', '') <> 'en' and s.live and x.subject = q.subject and x.qtype = 'mcq'
       and x.answer is not null and coalesce(array_length(x.options, 1), 0) between 4 and 5
       and not exists (select 1 from ex_bank_questions u join ex_bank_sets us on us.id = u.set_id
                        where us.origin = 'ai' and us.uni = j.uni and u.source = 'repeat:' || coalesce(x.seen_key::text, 'q' || x.id))
     order by x.seen_n desc, random() limit 1;
    if not found then
      update ex_bank_questions set figure_tikz = null where id = p_id;   -- keep the question without its figure
    else
      update ex_bank_questions set chapter = src.chapter, level = src.level, marks = src.marks, body = src.body, options = src.options,
        answer = src.answer, explanation = src.explanation, figure_tikz = src.figure_tikz, figure_svg = src.figure_svg, image_url = src.image_url,
        source = 'repeat:' || coalesce(src.seen_key::text, 'q' || src.id)
       where id = p_id;
    end if;
  end if;
  perform public.ex_mt_finish(j.id);
  return 'ok';
end $$;

-- figures that waited 3 hours: the drawing job is not running, so swap those questions and put the test live
create or replace function public.ex_tikz_expire() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select q.id from ex_bank_questions q join ex_mt_jobs j on j.set_id = q.set_id
            where j.status = 'figures' and j.last_try < now() - interval '3 hours'
              and q.figure_tikz is not null and q.figure_svg is null and q.image_url is null loop
    perform public.ex_tikz_apply(r.id, null);
  end loop;
  for r in select id from ex_mt_jobs where status = 'figures' and last_try < now() - interval '3 hours' loop
    perform public.ex_mt_finish(r.id);
  end loop;
end $$;

revoke all on function public.ex_mt_save(bigint, int, jsonb), public.ex_mt_finish(bigint), public.ex_tikz_todo(),
  public.ex_tikz_put(uuid, text), public.ex_tikz_apply(uuid, text), public.ex_tikz_expire() from public, anon, authenticated;
grant execute on function public.ex_mt_save(bigint, int, jsonb), public.ex_mt_finish(bigint), public.ex_tikz_todo(),
  public.ex_tikz_put(uuid, text), public.ex_tikz_expire() to service_role;

do $$ begin perform cron.unschedule('othoi-figures'); exception when others then null; end $$;
select cron.schedule('othoi-figures', '*/30 * * * *', $cron$ select public.ex_tikz_expire(); $cron$);
notify pgrst, 'reload schema';
