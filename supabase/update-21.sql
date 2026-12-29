-- Nirnayok 8.5.0: new Disha AI MTs stopped after update 17, because ex_mt_claim() named a column "k2",
-- the same name as one of its variables ("column reference k2 is ambiguous"). Rename the column.
do $$
declare def text;
begin
  def := pg_get_functiondef('public.ex_mt_claim()'::regprocedure);
  def := replace(def, 'jsonb_object_agg(chapter, k2)', 'jsonb_object_agg(chapter, n_ch)');
  def := replace(def, 'count(*) k2 from ex_bank_questions', 'count(*) n_ch from ex_bank_questions');
  execute def;
end $$;
select position('n_ch' in prosrc) > 0 as fixed, position('count(*) k2' in prosrc) = 0 as old_gone from pg_proc where proname = 'ex_mt_claim';
