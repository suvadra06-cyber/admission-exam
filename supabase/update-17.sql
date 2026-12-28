-- Othoi update 17: Othoi AI MTs are built from the most asked past questions.
-- Each past question gets seen_n: in how many past papers it, or a near copy of it, was asked (found by comparing
-- the words of every pair of questions of a subject; tools/repeats.py). seen_key groups the near copies.
-- About 4 in 10 questions of every MT are real past questions, the most repeated first, and the AI writes the rest
-- on what those repeated questions test. Questions with a figure come with their TikZ figure.

alter table public.ex_bank_questions add column if not exists seen_n smallint not null default 1;
alter table public.ex_bank_questions add column if not exists seen_key int;
create index if not exists ex_bank_questions_seen on public.ex_bank_questions (subject, seen_n desc) where seen_n > 1;

update public.ex_bank_questions q set seen_n = v.n, seen_key = v.k
  from (values
('agri-2526',7,4,2739),
('agri-bau-1516',17,4,2739),
('agri-sau-1718',14,4,2739),
('agri-syl-1415',13,4,2739),
('agri-2526',36,2,739),
('agri-bau-1819',27,2,739),
('agri-2526',59,3,1549),
('agri-bau-1718',55,3,1549),
('agri-g-1920',48,3,1549),
('agri-2526',68,2,1707),
('agri-g-2122',42,2,1707),
('agri-2526',72,2,1394),
('agri-cvasu-1718',48,2,1394),
('agri-bau-1114',6,2,2515),
('agri-syl-1213',15,2,2515),
('agri-bau-1114',10,3,636),
('agri-bau-1314',16,3,636),
('agri-bau-1718',11,3,636),
('agri-bau-1114',13,2,2518),
('agri-syl-1213',18,2,2518),
('agri-bau-1114',18,2,2520),
('agri-syl-1213',20,2,2520),
('agri-bau-1114',21,2,1136),
('agri-cvasu-1415',22,2,1136),
('agri-bau-1114',22,2,2524),
('agri-syl-1213',24,2,2524),
('agri-bau-1114',24,2,2526),
('agri-syl-1213',26,2,2526),
('agri-bau-1114',25,2,2446),
('agri-syl-1114',31,2,2446),
('agri-bau-1114',27,2,2529),
('agri-syl-1213',29,2,2529),
('agri-bau-1114',30,2,2519),
('agri-syl-1213',19,2,2519),
('agri-bau-1114',31,2,214),
('agri-bau-1213',46,2,214),
('agri-bau-1114',38,2,1858),
('agri-sau-1114',45,2,1858),
('agri-bau-1114',41,2,2388),
('agri-sau-1819',42,2,2388),
('agri-bau-1114',43,7,2999),
('agri-bau-1819',49,7,2999),
('agri-cvasu-1314',90,7,2999),
('agri-sau-1114',50,7,2999),
('agri-sau-1617',34,7,2999),
('agri-syl-1718',38,7,2999),
('jnu-a-2425-s1',23,7,2999),
('agri-bau-1114',44,2,1927),
('agri-sau-1213',40,2,1927),
('agri-bau-1114',47,3,1576),
('agri-bau-1718',82,3,1576),
('agri-g-1920',75,3,1576),
('agri-bau-1114',50,2,766),
('agri-bau-1819',54,2,766),
('agri-bau-1114',51,2,924),
('agri-cvasu-1213',57,2,924),
('agri-bau-1114',56,4,2933),
('agri-bau-1415',62,4,2933),
('agri-bau-1617',61,4,2933),
('agri-syl-1617',50,4,2933),
('agri-bau-1114',57,2,610),
('agri-bau-1617',63,2,610),
('agri-bau-1114',60,2,446),
('agri-bau-1415',58,2,446),
('agri-bau-1114',68,2,1582),
('agri-g-1920',81,2,1582),
('agri-bau-1213',1,2,471),
('agri-bau-1516',3,2,471),
('agri-bau-1213',11,2,254),
('agri-bau-1314',17,2,254),
('agri-bau-1213',30,2,419),
('agri-bau-1415',31,2,419),
('agri-bau-1213',32,2,296),
('agri-bau-1314',59,2,296),
('agri-bau-1213',36,2,505),
('agri-bau-1516',37,2,505),
('agri-bau-1213',44,7,4043),
('agri-bau-1617',35,7,4043),
('agri-g-1920',36,7,4043),
('buet-pre-2425',96,7,4043),
('cu-a-2425-01',64,7,4043),
('jnu-a-2425-s2',15,7,4043),
('med-2425',65,7,4043),
('agri-bau-1213',48,2,344),
('agri-bau-1314',107,2,344),
('agri-bau-1213',51,2,2930),
('agri-syl-1617',47,2,2930),
('agri-bau-1213',53,2,357),
('agri-bau-1314',120,2,357),
('agri-bau-1213',55,2,2937),
('agri-syl-1617',54,2,2937),
('agri-bau-1213',56,3,781),
('agri-bau-1314',127,3,781),
('agri-bau-1819',69,3,781),
('agri-bau-1213',60,2,376),
('agri-bau-1314',139,2,376),
('agri-bau-1213',63,2,379),
('agri-bau-1314',142,2,379),
('agri-bau-1213',68,3,946),
('agri-bau-1314',149,3,946),
('agri-cvasu-1213',79,3,946),
('agri-bau-1213',69,4,1100),
('agri-cvasu-1114',72,4,1100),
('agri-cvasu-1314',152,4,1100),
('agri-sau-1114',70,4,1100),
('agri-bau-1314',1,2,1888),
('agri-sau-1213',1,2,1888),
('agri-bau-1314',2,2,2089),
('agri-sau-1415',1,2,2089),
('agri-bau-1314',5,2,715),
('agri-bau-1819',3,2,715),
('agri-bau-1314',7,2,717),
('agri-bau-1819',5,2,717),
('agri-bau-1314',11,3,1818),
('agri-bau-1718',10,3,1818),
('agri-sau-1114',5,3,1818),
('agri-bau-1314',12,3,876),
('agri-bau-1718',9,3,876),
('agri-cvasu-1213',9,3,876),
('agri-bau-1314',13,2,554),
('agri-bau-1617',7,2,554),
('agri-bau-1314',14,2,723),
('agri-bau-1819',11,2,723),
('agri-bau-1314',19,2,1967),
('agri-sau-1314',15,2,1967),
('agri-bau-1314',22,3,726),
('agri-bau-1516',13,3,726),
('agri-bau-1819',14,3,726),
('agri-bau-1314',30,3,727),
('agri-bau-1516',20,3,727),
('agri-bau-1819',15,3,727),
('agri-bau-1314',31,2,2360),
('agri-sau-1819',14,2,2360),
('agri-bau-1314',32,2,2740),
('agri-syl-1415',14,2,2740),
('agri-bau-1314',33,2,489),
('agri-bau-1516',21,2,489),
('agri-bau-1314',34,2,563),
('agri-bau-1617',16,2,563),
('agri-bau-1314',35,3,2150),
('agri-sau-1415',13,3,2150),
('agri-sau-1516',1,3,2150),
('agri-bau-1314',38,2,492),
('agri-bau-1516',24,2,492),
('agri-bau-1314',39,3,4109),
('agri-bau-1516',25,3,4109),
('med-2526',31,3,4109),
('agri-bau-1314',41,2,496),
('agri-bau-1516',28,2,496),
('agri-bau-1314',43,2,497),
('agri-bau-1314',49,2,497),
('agri-bau-1516',29,2,497),
('agri-bau-1314',46,2,412),
('agri-bau-1415',24,2,412),
('agri-bau-1314',48,2,498),
('agri-bau-1516',30,2,498),
('agri-bau-1314',56,3,3060),
('agri-bau-1415',32,3,3060),
('agri-syl-1819',19,3,3060),
('agri-bau-1314',71,2,665),
('agri-bau-1718',40,2,665),
('agri-bau-1314',72,2,509),
('agri-bau-1516',41,2,509),
('agri-bau-1314',76,2,511),
('agri-bau-1516',43,2,511),
('agri-bau-1314',81,2,1017),
('agri-cvasu-1314',69,2,1017),
('agri-bau-1314',84,4,2761),
('agri-cvasu-1314',72,4,2761),
('agri-cvasu-1415',39,4,2761),
('agri-syl-1415',35,4,2761),
('agri-bau-1314',86,5,1855),
('agri-bau-1415',51,5,1855),
('agri-sau-1114',42,5,1855),
('agri-syl-1213',39,5,1855),
('agri-syl-1415',36,5,1855),
('agri-bau-1314',93,2,2122),
('agri-sau-1415',34,2,2122),
('agri-bau-1314',95,2,2766),
('agri-syl-1415',40,2,2766),
('agri-bau-1314',97,2,443),
('agri-bau-1415',55,2,443),
('agri-bau-1314',98,4,1545),
('agri-cvasu-1314',94,4,1545),
('agri-cvasu-1516',39,4,1545),
('agri-g-1920',44,4,1545),
('agri-bau-1314',99,2,3077),
('agri-syl-1819',36,2,3077),
('agri-bau-1314',102,2,690),
('agri-bau-1718',65,2,690),
('agri-bau-1314',103,2,455),
('agri-bau-1415',67,2,455),
('agri-bau-1314',110,2,530),
('agri-bau-1314',111,2,530),
('agri-bau-1516',62,2,530),
('agri-bau-1314',125,2,453),
('agri-bau-1415',65,2,453),
('agri-bau-1314',131,2,2696),
('agri-syl-1314',118,2,2696),
('agri-bau-1314',133,2,710),
('agri-bau-1718',85,2,710),
('agri-bau-1314',136,2,1946),
('agri-sau-1213',59,2,1946),
('agri-bau-1314',138,2,460),
('agri-bau-1415',72,2,460),
('agri-bau-1314',145,2,467),
('agri-bau-1415',79,2,467),
('agri-bau-1314',150,2,2266),
('agri-sau-1617',52,2,2266),
('agri-bau-1314',151,3,1103),
('agri-cvasu-1213',69,3,1103),
('agri-cvasu-1314',155,3,1103),
('agri-bau-1415',1,2,627),
('agri-bau-1718',2,2,627),
('agri-bau-1415',8,3,2731),
('agri-bau-1718',7,3,2731),
('agri-syl-1415',5,3,2731),
('agri-bau-1415',10,2,477),
('agri-bau-1516',9,2,477),
('agri-bau-1415',11,3,3586),
('cu-a-2425-01',27,3,3586),
('jnu-a-2425-s3',1,3,3586),
('agri-bau-1415',12,2,725),
('agri-bau-1819',13,2,725),
('agri-bau-1415',19,2,1604),
('agri-g-2021',14,2,1604),
('agri-bau-1415',21,2,643),
('agri-bau-1718',18,2,643),
('agri-bau-1415',22,2,3648),
('jnu-a-2526',31,2,3648),
('agri-bau-1415',33,2,1908),
('agri-sau-1213',21,2,1908),
('agri-bau-1415',35,4,1616),
('agri-g-1920',27,4,1616),
('agri-g-2021',26,4,1616),
('agri-sau-1415',26,4,1616),
('agri-bau-1415',40,2,580),
('agri-bau-1617',33,2,580),
('agri-bau-1415',43,4,2180),
('agri-bau-1516',42,4,2180),
('agri-g-1920',37,4,2180),
('agri-sau-1516',31,4,2180),
('agri-bau-1415',48,2,818),
('agri-cvasu-1114',31,2,818),
('agri-bau-1415',69,2,2693),
('agri-syl-1314',115,2,2693),
('agri-bau-1415',70,2,2768),
('agri-syl-1415',42,2,2768),
('agri-bau-1415',73,3,3099),
('agri-syl-1516',66,3,3099),
('agri-syl-1819',58,3,3099),
('agri-bau-1516',6,2,2887),
('agri-syl-1617',4,2,2887),
('agri-bau-1516',7,2,551),
('agri-bau-1617',4,2,551),
('agri-bau-1516',10,3,722),
('agri-bau-1617',8,3,722),
('agri-bau-1819',10,3,722),
('agri-bau-1516',14,2,639),
('agri-bau-1718',14,2,639),
('agri-bau-1516',18,2,641),
('agri-bau-1718',16,2,641),
('agri-bau-1516',22,2,646),
('agri-bau-1718',21,2,646),
('agri-bau-1516',23,3,647),
('agri-bau-1617',18,3,647),
('agri-bau-1718',22,3,647),
('agri-bau-1516',33,2,2624),
('agri-syl-1314',46,2,2624),
('agri-bau-1516',34,2,2006),
('agri-sau-1314',54,2,2006),
('agri-bau-1516',35,2,1531),
('agri-g-1920',30,2,1531),
('agri-bau-1516',50,2,1031),
('agri-cvasu-1314',83,2,1031),
('agri-bau-1516',59,2,2040),
('agri-sau-1314',88,2,2040),
('agri-bau-1516',78,2,1581),
('agri-g-1920',80,2,1581),
('agri-bau-1617',12,2,3050),
('agri-syl-1819',9,2,3050),
('agri-bau-1617',40,3,2453),
('agri-cvasu-1114',35,3,2453),
('agri-syl-1114',38,3,2453),
('agri-bau-1617',42,2,3072),
('agri-syl-1819',31,2,3072),
('agri-bau-1617',51,2,3440),
('gst-a-2526',69,2,3440),
('agri-bau-1617',57,2,1058),
('agri-cvasu-1314',110,2,1058),
('agri-bau-1617',64,2,2857),
('agri-syl-1516',53,2,2857),
('agri-bau-1617',75,2,711),
('agri-bau-1718',86,2,711),
('agri-bau-1718',30,2,1139),
('agri-cvasu-1415',25,2,1139),
('agri-bau-1718',33,2,3979),
('med-2425',1,2,3979),
('agri-bau-1718',36,2,2307),
('agri-sau-1718',32,2,2307),
('agri-bau-1718',39,2,1378),
('agri-cvasu-1718',32,2,1378),
('agri-bau-1718',53,2,1922),
('agri-sau-1213',35,2,1922),
('agri-bau-1718',59,3,3542),
('agri-cvasu-1114',40,3,3542),
('jnu-a-2425-s1',21,3,3542),
('agri-bau-1718',64,2,3008),
('agri-syl-1718',47,2,3008),
('agri-bau-1718',73,2,2935),
('agri-syl-1617',52,2,2935),
('agri-bau-1718',77,2,2138),
('agri-sau-1415',50,2,2138),
('agri-bau-1718',80,3,1580),
('agri-cvasu-1114',65,3,1580),
('agri-g-1920',79,3,1580),
('agri-bau-1819',23,2,1524),
('agri-g-1920',23,2,1524),
('agri-bau-1819',24,2,1688),
('agri-g-2122',23,2,1688),
('agri-bau-1819',29,2,3569),
('jnu-a-2425-s2',16,2,3569),
('agri-bau-1819',45,7,3709),
('agri-cvasu-1114',41,7,3709),
('agri-sau-1314',70,7,3709),
('agri-sau-1718',42,7,3709),
('cu-a-2425-01',85,7,3709),
('jnu-a-2425-s3',20,7,3709),
('jnu-a-2526',92,7,3709),
('agri-bau-1819',51,2,3572),
('jnu-a-2425-s2',19,2,3572),
('agri-bau-1819',55,4,3312),
('agri-cvasu-1314',107,4,3312),
('agri-g-2223',43,4,3312),
('cu-a-2425-01',97,4,3312),
('agri-bau-1819',70,2,1250),
('agri-cvasu-1516',56,2,1250),
('agri-bau-1819',73,2,1579),
('agri-g-1920',78,2,1579),
('agri-cvasu-1114',3,4,3955),
('agri-cvasu-1213',2,4,3955),
('agri-sau-1718',7,4,3955),
('ju-a-1920',14,4,3955),
('agri-cvasu-1114',7,3,1596),
('agri-cvasu-1213',3,3,1596),
('agri-g-2021',6,3,1596),
('agri-cvasu-1114',11,2,2280),
('agri-sau-1718',5,2,2280),
('agri-cvasu-1114',12,2,1281),
('agri-cvasu-1617',9,2,1281),
('agri-cvasu-1114',33,5,2838),
('agri-cvasu-1314',75,5,2838),
('agri-sau-1114',41,5,2838),
('agri-sau-1213',32,5,2838),
('agri-syl-1516',34,5,2838),
('agri-cvasu-1114',52,3,1166),
('agri-cvasu-1314',111,3,1166),
('agri-cvasu-1415',52,3,1166),
('agri-cvasu-1114',68,3,2489),
('agri-cvasu-1415',70,3,2489),
('agri-syl-1114',74,3,2489),
('agri-cvasu-1114',71,2,1080),
('agri-cvasu-1314',132,2,1080),
('agri-cvasu-1114',73,2,1046),
('agri-cvasu-1314',98,2,1046),
('agri-cvasu-1213',16,2,3384),
('gst-a-2526',13,2,3384),
('agri-cvasu-1213',50,4,3977),
('agri-sau-1114',49,4,3977),
('agri-sau-1415',33,4,3977),
('ju-a-1920',36,4,3977),
('agri-cvasu-1213',53,2,1047),
('agri-cvasu-1314',99,2,1047),
('agri-cvasu-1213',56,4,3082),
('agri-g-1920',59,4,3082),
('agri-syl-1516',44,4,3082),
('agri-syl-1819',41,4,3082),
('agri-cvasu-1213',62,3,2559),
('agri-cvasu-1314',117,3,2559),
('agri-syl-1213',59,3,2559),
('agri-cvasu-1213',74,2,3101),
('agri-syl-1819',60,2,3101),
('agri-cvasu-1213',75,2,1414),
('agri-cvasu-1718',68,2,1414),
('agri-cvasu-1213',78,2,1073),
('agri-cvasu-1314',125,2,1073),
('agri-cvasu-1314',5,2,1116),
('agri-cvasu-1415',2,2,1116),
('agri-cvasu-1314',19,2,2595),
('agri-syl-1314',17,2,2595),
('agri-cvasu-1314',26,3,3999),
('agri-sau-1617',13,3,3999),
('med-2425',21,3,3999),
('agri-cvasu-1314',27,2,1128),
('agri-cvasu-1415',14,2,1128),
('agri-cvasu-1314',67,2,2017),
('agri-sau-1314',65,2,2017),
('agri-cvasu-1314',71,2,3000),
('agri-syl-1718',39,2,3000),
('agri-cvasu-1314',74,2,1540),
('agri-g-1920',39,2,1540),
('agri-cvasu-1314',77,7,3699),
('agri-sau-1114',43,7,3699),
('agri-syl-1314',75,7,3699),
('agri-syl-1617',38,7,3699),
('gst-a-2425',42,7,3699),
('jnu-a-2425-s1',17,7,3699),
('jnu-a-2526',82,7,3699),
('agri-cvasu-1314',88,3,1307),
('agri-cvasu-1516',38,3,1307),
('agri-cvasu-1617',35,3,1307),
('agri-cvasu-1314',101,2,3009),
('agri-syl-1718',48,2,3009),
('agri-cvasu-1314',129,2,2863),
('agri-syl-1516',59,2,2863),
('agri-cvasu-1314',138,2,1180),
('agri-cvasu-1415',66,2,1180),
('agri-cvasu-1314',154,2,2954),
('agri-syl-1617',71,2,2954),
('agri-cvasu-1415',10,2,2224),
('agri-sau-1617',10,2,2224),
('agri-cvasu-1415',65,2,1572),
('agri-g-1920',71,2,1572),
('agri-cvasu-1516',41,2,2563),
('agri-syl-1213',63,2,2563),
('agri-cvasu-1516',49,3,2932),
('agri-cvasu-1819',49,3,2932),
('agri-syl-1617',49,3,2932),
('agri-cvasu-1516',52,2,1402),
('agri-cvasu-1718',56,2,1402),
('agri-cvasu-1516',59,2,1729),
('agri-g-2122',64,2,1729),
('agri-cvasu-1516',72,2,2275),
('agri-sau-1617',61,2,2275),
('agri-cvasu-1617',7,2,1431),
('agri-cvasu-1819',3,2,1431),
('agri-cvasu-1617',33,2,1543),
('agri-g-1920',42,2,1543),
('agri-cvasu-1718',38,2,1460),
('agri-cvasu-1819',32,2,1460),
('agri-cvasu-1718',41,2,2457),
('agri-syl-1114',42,2,2457),
('agri-g-1920',32,2,2012),
('agri-sau-1314',60,2,2012),
('agri-g-1920',41,2,2540),
('agri-syl-1213',40,2,2540),
('agri-g-1920',47,4,3697),
('agri-syl-1114',40,4,3697),
('jnu-a-2425-s1',19,4,3697),
('jnu-a-2526',80,4,3697),
('agri-g-1920',53,2,1710),
('agri-g-2122',45,2,1710),
('agri-g-2021',20,3,2298),
('agri-sau-1617',17,3,2298),
('agri-sau-1718',23,3,2298),
('agri-g-2021',40,2,3604),
('jnu-a-2425-s3',19,2,3604),
('agri-g-2021',41,2,1703),
('agri-g-2122',38,2,1703),
('agri-g-2021',46,3,3691),
('jnu-a-2425-s2',23,3,3691),
('jnu-a-2526',74,3,3691),
('agri-g-2021',75,2,2214),
('agri-sau-1516',65,2,2214),
('agri-g-2122',49,2,3459),
('gst-a-2526',88,2,3459),
('agri-g-2223',44,2,2663),
('agri-syl-1314',85,2,2663),
('agri-sau-1114',1,2,1955),
('agri-sau-1314',3,2,1955),
('agri-sau-1114',11,2,2599),
('agri-syl-1314',21,2,2599),
('agri-sau-1114',25,2,2450),
('agri-syl-1114',35,2,2450),
('agri-sau-1213',12,2,2735),
('agri-syl-1415',9,2,2735),
('agri-sau-1213',20,2,2822),
('agri-syl-1516',18,2,2822),
('agri-sau-1213',28,2,2378),
('agri-sau-1819',32,2,2378),
('agri-sau-1213',43,2,3456),
('gst-a-2526',85,2,3456),
('agri-sau-1213',45,2,2257),
('agri-sau-1617',43,2,2257),
('agri-sau-1213',53,2,2054),
('agri-sau-1314',102,2,2054),
('agri-sau-1314',4,2,3042),
('agri-syl-1819',1,2,3042),
('agri-sau-1314',8,2,2517),
('agri-syl-1213',17,2,2517),
('agri-sau-1314',82,2,3079),
('agri-syl-1819',38,2,3079),
('agri-sau-1314',99,2,3107),
('agri-syl-1819',66,2,3107),
('agri-sau-1314',117,2,4044),
('med-2425',66,2,4044),
('agri-sau-1415',38,2,2686),
('agri-syl-1314',108,2,2686),
('agri-sau-1415',59,3,2956),
('agri-syl-1415',76,3,2956),
('agri-syl-1617',73,3,2956),
('agri-sau-1516',10,2,3177),
('buet-pre-2425',62,2,3177),
('agri-sau-1516',53,2,4104),
('med-2526',26,2,4104),
('agri-sau-1617',16,2,4021),
('med-2425',43,2,4021),
('agri-sau-1617',33,2,2313),
('agri-sau-1718',38,2,2313),
('agri-sau-1718',4,2,2352),
('agri-sau-1819',6,2,2352),
('agri-sau-1718',44,3,3446),
('agri-sau-1819',43,3,3446),
('gst-a-2526',75,3,3446),
('agri-syl-1213',31,2,2991),
('agri-syl-1718',30,2,2991),
('agri-syl-1213',35,2,2993),
('agri-syl-1718',32,2,2993),
('agri-syl-1213',67,2,2689),
('agri-syl-1314',111,2,2689),
('agri-syl-1314',36,2,2824),
('agri-syl-1516',20,2,2824),
('agri-syl-1314',43,2,3061),
('agri-syl-1819',20,2,3061),
('agri-syl-1314',82,2,3001),
('agri-syl-1718',40,2,3001),
('agri-syl-1314',90,2,3085),
('agri-syl-1819',44,2,3085),
('agri-syl-1314',91,2,3014),
('agri-syl-1718',53,2,3014),
('agri-syl-1314',116,2,2782),
('agri-syl-1415',56,2,2782),
('agri-syl-1314',117,2,3095),
('agri-syl-1819',54,2,3095),
('agri-syl-1415',23,2,2906),
('agri-syl-1617',23,2,2906),
('agri-syl-1415',32,2,2917),
('agri-syl-1617',34,2,2917),
('agri-syl-1415',52,2,2938),
('agri-syl-1617',55,2,2938),
('agri-syl-1516',52,2,4014),
('med-2425',36,2,4014),
('agri-syl-1819',3,2,4182),
('med-mix',4,2,4182),
('buet-pre-2425',10,2,3606),
('jnu-a-2425-s3',21,2,3606),
('buet-pre-2425',28,2,3687),
('jnu-a-2526',70,2,3687),
('cu-a-2425-01',41,2,4143),
('med-2526',65,2,4143),
('gst-a-2425',13,2,3373),
('gst-a-2526',2,2,3373),
('gst-a-2425',36,2,3970),
('ju-a-1920',29,2,3970),
('jnu-a-2425-s1',24,2,3609),
('jnu-a-2425-s3',24,2,3609),
('jnu-a-2425-s2',18,2,3692),
('jnu-a-2526',75,2,3692)
  ) as v(set_id, num, n, k)
 where q.set_id = v.set_id and q.number = v.num;

create or replace function public.ex_mt_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p ex_mt_plan; j ex_mt_jobs; d ex_mt_jobs; c jsonb; k text; n int; parts int; i int; start int := 1; idx int := -1; sid text;
  subj text; cnt int; ex jsonb; ru jsonb; k2 int; ch jsonb; av jsonb; base text; items jsonb; pat jsonb;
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
  -- About 4 in 10 questions of each piece are real past questions, the most repeated first: those asked in the
  -- most past papers (seen_n), this university's papers before others, one per group of near copies, never one
  -- already used in this university's earlier tests. Figure questions come with their TikZ figure.
  k2 := floor(cnt * 0.4);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'q', left(body, 160), 'times', seen_n) order by ord), '[]') into ru from (
    select id, body, seen_n, row_number() over (order by seen_n desc, own desc, r) ord from (
      select distinct on (coalesce(q.seen_key::text, q.id::text)) q.id, q.body, q.seen_n,
             (s.uni = j.uni or s.pattern -> 'also' ? j.uni) own, random() r
        from ex_bank_questions q join ex_bank_sets s on s.id = q.set_id
       where s.origin = 'past' and coalesce(s.pattern ->> 'lang', '') <> 'en' and s.live
         and q.subject = subj and q.qtype = 'mcq' and q.answer is not null and coalesce(array_length(q.options, 1), 0) between 4 and 5
         and not exists (select 1 from ex_bank_questions u join ex_bank_sets us on us.id = u.set_id
                          where us.origin = 'ai' and us.uni = j.uni and u.source = 'repeat:' || coalesce(q.seen_key::text, 'q' || q.id))
       order by coalesce(q.seen_key::text, q.id::text), (s.uni = j.uni or s.pattern -> 'also' ? j.uni) desc, random()) c
     where seen_n >= 2 or own) t
   where ord <= k2;

  -- what the AI writes from: the most repeated past questions of this subject (how many papers asked each)
  select coalesce(jsonb_agg(jsonb_build_object('q', left(body, 220), 'o', options, 'times', seen_n) order by seen_n desc), '[]') into ex from (
   select * from (
    select distinct on (coalesce(q.seen_key::text, q.id::text)) q.body, q.options, q.seen_n, random() r
      from ex_bank_questions q join ex_bank_sets s on s.id = q.set_id
     where s.origin = 'past' and coalesce(s.pattern ->> 'lang', '') <> 'en'
       and q.subject = subj and q.qtype = 'mcq' and q.figure_svg is null and q.image_url is null
     order by coalesce(q.seen_key::text, q.id::text), (s.uni = j.uni or s.pattern -> 'also' ? j.uni) desc) d
   order by seen_n desc, r limit 14) t;
  select coalesce(jsonb_agg(left(body, 120)), '[]') into av from ex_bank_questions where set_id = j.set_id and subject = subj;

  return jsonb_build_object('job', j.id, 'i', idx, 'uni', j.uni, 'set', j.set_id, 's', subj, 'n', cnt, 'start', start,
    'chapters', ch, 'examples', ex, 'avoid', av, 'reuse', ru);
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
notify pgrst, 'reload schema';
