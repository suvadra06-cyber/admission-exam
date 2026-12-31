-- JnU A unit, 2026-27 (exam 1 Jan 2027): 96 MCQ, 0.75 marks each (72 marks), 0.25 cut for a wrong answer, 1 hour.
-- Physics 32 and Chemistry 32, then Mathematics 32 or Biology 32.
update public.ex_formats set
  name = 'Jagannath University A unit (Science), 2026-27',
  info = '96 MCQ, 0.75 marks each (72 marks), 1 hour. Physics 32 and Chemistry 32, then Mathematics 32 or Biology 32. 0.25 is cut for each wrong answer.',
  duration_min = 60, marks_correct = 0.75, marks_wrong = 0.25,
  sections = '[{"key":"physics","name":"Physics","name_bn":"পদার্থবিজ্ঞান","count":32,"group":null},
   {"key":"chemistry","name":"Chemistry","name_bn":"রসায়ন","count":32,"group":null},
   {"key":"math","name":"Mathematics","name_bn":"গণিত","count":32,"group":"opt"},
   {"key":"biology","name":"Biology","name_bn":"জীববিজ্ঞান","count":32,"group":"opt"}]'::jsonb,
  pick_groups = '{"opt":1}'::jsonb
where id = 'jnu_a';

-- The real 2025-26 paper: the student picks Mathematics or Biology, as in the hall.
update public.ex_bank_sets set pattern = (coalesce(pattern, '{}'::jsonb) - 'per')
  || '{"mark":0.75,"neg":0.25,"min":60,"of":96,"must":["phy","chem"],"choose":1,"from":["math","bio"]}'
where id in ('jnu-a-2526','jnu-a-2526-en');

-- New Disha AI JnU tests come in the real shape: 32 per subject, Mathematics or Biology.
update public.ex_mt_plan set subj = '{"phy":32,"chem":32,"math":32,"bio":32}',
  rule = '{"must":["phy","chem"],"from":["math","bio"],"choose":1,"mark":0.75,"neg":0.25,"min":60,"of":96}'
where uni = 'jnu';
