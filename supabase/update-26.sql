-- update-26: tell students when a new test is put up.
-- 1. An exam is published: public exams go to everyone who turned notifications on;
--    community exams go to that community's members; private exams send nothing.
-- 2. A full question paper (not a Disha AI one, which ex_push_on_mt already covers)
--    is added to the bank as live: one notice, and at most one every 10 minutes,
--    so a big import does not send a pile of notices. English twins (-en) send nothing.

create or replace function public.ex_push_on_exam()
returns trigger language plpgsql security definer set search_path = public as $$
declare body text;
begin
  if new.status <> 'published' or (tg_op = 'UPDATE' and old.status = 'published') then return null; end if;
  body := left(new.title, 120) || case when new.live and new.starts_at is not null
            then ' · শুরু ' || to_char(new.starts_at at time zone 'Asia/Dhaka', 'DD Mon, HH12:MI AM') else ' · এখন দেওয়া যাবে' end;
  if new.visibility = 'public' then
    insert into ex_push_queue (user_id, title, body, url, tag)
      values (null, case when new.live then 'নতুন লাইভ পরীক্ষা' else 'নতুন পরীক্ষা' end, body, format('exam.html?id=%s', new.id), 'exam-' || new.id);
  elsif new.visibility = 'community' and new.community_id is not null then
    insert into ex_push_queue (user_id, title, body, url, tag)
      select m.user_id, case when new.live then 'নতুন লাইভ পরীক্ষা' else 'নতুন পরীক্ষা' end, body, format('join.html?c=%s', new.share_code), 'exam-' || new.id
      from ex_members m join ex_push_subs s on s.user_id = m.user_id
      where m.community_id = new.community_id and m.user_id is distinct from new.created_by
      group by m.user_id;
  end if;
  return null;
end $$;
drop trigger if exists ex_push_on_exam on public.ex_exams;
create trigger ex_push_on_exam after insert or update of status on public.ex_exams for each row execute function public.ex_push_on_exam();

create or replace function public.ex_push_on_bank()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.origin, '') <> 'ai' and new.live and new.id not like '%-en'
     and (tg_op = 'INSERT' or not coalesce(old.live, false))
     and not exists (select 1 from ex_push_queue where tag = 'bank' and created_at > now() - interval '10 minutes') then
    insert into ex_push_queue (user_id, title, body, url, tag)
      values (null, 'নতুন প্রশ্নপত্র', left(new.label, 120) || ' এখন দেওয়া যাবে', format('practice.html?set=%s', new.id), 'bank');
  end if;
  return null;
end $$;
drop trigger if exists ex_push_on_bank on public.ex_bank_sets;
create trigger ex_push_on_bank after insert or update of live on public.ex_bank_sets for each row execute function public.ex_push_on_bank();
