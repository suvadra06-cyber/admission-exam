-- Nirnayok 8.2.0: the AI is now called Disha AI (it was Othoi AI).
-- Renames the AI's name on model tests already made, and in the database functions that make new ones.
-- Set ids (othoi-mt-...) stay as they are, so links and saved results keep working.
update ex_bank_sets set label = replace(label, 'Othoi AI', 'Disha AI'), source = replace(source, 'Othoi AI', 'Disha AI')
  where label like '%Othoi AI%' or source like '%Othoi AI%';
update ex_activity set guest = 'Disha AI' where guest = 'Othoi AI';
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosrc like '%Othoi AI%' loop
    def := replace(pg_get_functiondef(f.oid), 'Othoi AI', 'Disha AI');
    execute def;
  end loop;
end $$;
select (select count(*) from ex_bank_sets where label like '%Disha AI%') as disha_sets,
       (select count(*) from ex_bank_sets where label like '%Othoi AI%' or source like '%Othoi AI%') as othoi_left,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc like '%Othoi AI%') as functions_left;
