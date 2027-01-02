// HSC syllabus chapters used by the question bank and the practice page.
export const SUBJECTS = { phy: 'পদার্থবিজ্ঞান', chem: 'রসায়ন', math: 'উচ্চতর গণিত', bio: 'জীববিজ্ঞান', eng: 'ইংরেজি', ban: 'বাংলা', ict: 'আইসিটি', gk: 'সাধারণ জ্ঞান' };
export const SUBJECTS_EN = { phy: 'Physics', chem: 'Chemistry', math: 'Higher Math', bio: 'Biology', ban: 'Bangla', eng: 'English', ict: 'ICT', gk: 'General Knowledge' };
export const SUBJECT_ORDER = ['phy', 'chem', 'math', 'bio', 'eng', 'ban', 'ict', 'gk'];

export const CHAPTERS = {
  phy: [
    ['p1-1', 'ভৌতজগৎ ও পরিমাপ'], ['p1-2', 'ভেক্টর'], ['p1-3', 'গতিবিদ্যা'], ['p1-4', 'নিউটনিয়ান বলবিদ্যা'],
    ['p1-5', 'কাজ, শক্তি ও ক্ষমতা'], ['p1-6', 'মহাকর্ষ ও অভিকর্ষ'], ['p1-7', 'পদার্থের গাঠনিক ধর্ম'], ['p1-8', 'পর্যাবৃত্ত গতি'],
    ['p1-9', 'তরঙ্গ'], ['p1-10', 'আদর্শ গ্যাস ও গ্যাসের গতিতত্ত্ব'],
    ['p2-1', 'তাপগতিবিদ্যা'], ['p2-2', 'স্থির তড়িৎ'], ['p2-3', 'চল তড়িৎ'], ['p2-4', 'তড়িৎ প্রবাহের চৌম্বক ক্রিয়া ও চুম্বকত্ব'],
    ['p2-5', 'তাড়িতচৌম্বক আবেশ ও পরিবর্তী প্রবাহ'], ['p2-6', 'জ্যামিতিক আলোকবিজ্ঞান'], ['p2-7', 'ভৌত আলোকবিজ্ঞান'],
    ['p2-8', 'আধুনিক পদার্থবিজ্ঞানের সূচনা'], ['p2-9', 'পরমাণুর মডেল ও নিউক্লিয়ার পদার্থবিজ্ঞান'],
    ['p2-10', 'সেমিকন্ডাক্টর ও ইলেকট্রনিক্স'], ['p2-11', 'জ্যোতির্বিজ্ঞান'],
  ],
  chem: [
    ['c1-1', 'ল্যাবরেটরির নিরাপদ ব্যবহার'], ['c1-2', 'গুণগত রসায়ন'], ['c1-3', 'মৌলের পর্যায়বৃত্ত ধর্ম ও রাসায়নিক বন্ধন'],
    ['c1-4', 'রাসায়নিক পরিবর্তন'], ['c1-5', 'কর্মমুখী রসায়ন'],
    ['c2-1', 'পরিবেশ রসায়ন'], ['c2-2', 'জৈব রসায়ন'], ['c2-3', 'পরিমাণগত রসায়ন'], ['c2-4', 'তড়িৎ রসায়ন'], ['c2-5', 'অর্থনৈতিক রসায়ন'],
  ],
  math: [
    ['m1-1', 'ম্যাট্রিক্স ও নির্ণায়ক'], ['m1-2', 'ভেক্টর'], ['m1-3', 'সরলরেখা'], ['m1-4', 'বৃত্ত'], ['m1-5', 'বিন্যাস ও সমাবেশ'],
    ['m1-6', 'ত্রিকোণমিতিক অনুপাত'], ['m1-7', 'সংযুক্ত কোণ'], ['m1-8', 'ফাংশন ও লেখচিত্র'], ['m1-9', 'অন্তরীকরণ'], ['m1-10', 'যোগজীকরণ'],
    ['m2-1', 'বাস্তব সংখ্যা ও অসমতা'], ['m2-2', 'যোগাশ্রয়ী প্রোগ্রাম'], ['m2-3', 'জটিল সংখ্যা'], ['m2-4', 'বহুপদী'], ['m2-5', 'দ্বিপদী বিস্তৃতি'],
    ['m2-6', 'কণিক'], ['m2-7', 'বিপরীত ত্রিকোণমিতিক ফাংশন ও ত্রিকোণমিতিক সমীকরণ'], ['m2-8', 'স্থিতিবিদ্যা'],
    ['m2-9', 'সমতলে বস্তুকণার গতি'], ['m2-10', 'বিস্তার পরিমাপ ও সম্ভাবনা'],
  ],
  bio: [
    ['b1-1', 'কোষ ও এর গঠন'], ['b1-2', 'কোষ বিভাজন'], ['b1-3', 'কোষ রসায়ন'], ['b1-4', 'অণুজীব'], ['b1-5', 'শৈবাল ও ছত্রাক'],
    ['b1-6', 'ব্রায়োফাইটা ও টেরিডোফাইটা'], ['b1-7', 'নগ্নবীজী ও আবৃতবীজী'], ['b1-8', 'টিস্যু ও টিস্যুতন্ত্র'], ['b1-9', 'উদ্ভিদ শারীরতত্ত্ব'],
    ['b1-10', 'উদ্ভিদ প্রজনন'], ['b1-11', 'জীবপ্রযুক্তি'], ['b1-12', 'জীবের পরিবেশ, বিস্তার ও সংরক্ষণ'],
    ['b2-1', 'প্রাণীর বিভিন্নতা ও শ্রেণিবিন্যাস'], ['b2-2', 'প্রাণীর পরিচিতি'], ['b2-3', 'পরিপাক ও শোষণ'], ['b2-4', 'রক্ত ও সঞ্চালন'],
    ['b2-5', 'শ্বসন'], ['b2-6', 'বর্জ্য ও নিষ্কাশন'], ['b2-7', 'চলন ও অঙ্গচালনা'], ['b2-8', 'সমন্বয় ও নিয়ন্ত্রণ'],
    ['b2-9', 'মানব জীবনের ধারাবাহিকতা'], ['b2-10', 'মানবদেহের প্রতিরক্ষা'], ['b2-11', 'জিনতত্ত্ব ও বিবর্তন'], ['b2-12', 'প্রাণীর আচরণ'],
  ],
  eng: [['e1-1', 'Grammar'], ['e1-2', 'Vocabulary'], ['e1-3', 'Comprehension'], ['e1-4', 'Literature']],
  ban: [['n1-1', 'সাহিত্য'], ['n1-2', 'ব্যাকরণ'], ['n1-3', 'বানান ও শব্দ']],
  ict: [['i1-1', 'বিশ্ব ও বাংলাদেশ প্রেক্ষিত'], ['i1-2', 'কমিউনিকেশন সিস্টেমস ও নেটওয়ার্কিং'], ['i1-3', 'সংখ্যা পদ্ধতি ও ডিজিটাল ডিভাইস'],
    ['i1-4', 'ওয়েব ডিজাইন ও HTML'], ['i1-5', 'প্রোগ্রামিং ভাষা'], ['i1-6', 'ডেটাবেজ ম্যানেজমেন্ট সিস্টেম']],
  gk: [['g1-1', 'বাংলাদেশ'], ['g1-2', 'আন্তর্জাতিক'], ['g1-3', 'মানবিক গুণাবলি']],
};
export const CHAPTER_NAME = Object.fromEntries(Object.values(CHAPTERS).flat());

// The universities, in the order shown. Each pattern: questions per subject, marks, cut per wrong answer, minutes.
// pick: the candidate answers one of these subjects. A past paper with its own rule (pattern in the bank) follows that rule instead.
// A university with no paper in the bank shows "শীঘ্রই আসছে".
export const UNIS = {
  buet: { name: 'বাংলাদেশ প্রকৌশল বিশ্ববিদ্যালয়', short: 'BUET', session: 'প্রাক-নির্বাচনি', subj: { math: 34, phy: 33, chem: 33 }, mark: 1, neg: 0.25, min: 60, of: 100 },
  du: { name: 'ঢাকা বিশ্ববিদ্যালয়', short: 'DU', session: 'ক ইউনিট', subj: { phy: 15, chem: 15, math: 15, bio: 15 }, mark: 1, neg: 0.25, min: 45, of: 60 },
  ruet: { name: 'রাজশাহী প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়', short: 'RUET', subj: { math: 35, phy: 35, chem: 30 }, mark: 1, neg: 0.25, min: 60, of: 100 },
  kuet: { name: 'খুলনা প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়', short: 'KUET', subj: { math: 30, phy: 30, chem: 30, eng: 10 }, mark: 1, neg: 0.25, min: 90, of: 100 },
  cuet: { name: 'চট্টগ্রাম প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়', short: 'CUET', subj: { math: 30, phy: 30, chem: 30, eng: 10 }, mark: 1, neg: 0.25, min: 105, of: 100 },
  med: { name: 'মেডিকেল (MBBS)', short: 'মেডিকেল', session: '২০২৫-২৬', subj: { bio: 30, chem: 25, phy: 15, eng: 15, gk: 15 }, mark: 1, neg: 0.25, min: 75, of: 100 },
  gst: { name: 'GST গুচ্ছ', short: 'GST', session: 'A ইউনিট', subj: { phy: 25, chem: 25, math: 25, bio: 25 }, mark: 1, neg: 0.25, min: 60, of: 100 },
  ru: { name: 'রাজশাহী বিশ্ববিদ্যালয়', short: 'RU', session: 'C ইউনিট', subj: { phy: 25, chem: 25, math: 30 }, mark: 1.25, neg: 0.25, min: 60, of: 80 },
  cu: { name: 'চট্টগ্রাম বিশ্ববিদ্যালয়', short: 'CU', session: 'A ইউনিট', subj: { ban: 10, eng: 15, phy: 25, chem: 25, math: 25, bio: 25 }, pick: ['math', 'bio'], mark: 1, neg: 0.25, min: 60, of: 100 },
  ju: { name: 'জাহাঙ্গীরনগর বিশ্ববিদ্যালয়', short: 'JU', session: 'A ইউনিট', subj: { phy: 22, chem: 22, math: 22, ban: 3, eng: 3, ict: 8 }, mark: 1, neg: 0.2, min: 55, of: 80 },
  sust: { name: 'শাহজালাল বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়', short: 'SUST', subj: { phy: 25, chem: 25, math: 25, eng: 10 }, mark: 1, neg: 0.25, min: 90, of: 85 },
  agri: { name: 'কৃষি বিশ্ববিদ্যালয় (গুচ্ছ)', short: 'কৃষি', session: '২০২৫-২৬', subj: { eng: 10, bio: 30, phy: 20, chem: 20, math: 20 }, mark: 1, neg: 0.25, min: 60, of: 100 },
  // held: this session's real exam is over, so exams and model tests put up before this day leave For you and the Exams tab
  // (papers stay in the bank; anything new put up after the day still shows)
  jnu: { name: 'জগন্নাথ বিশ্ববিদ্যালয়', short: 'JnU', session: 'A ইউনিট ২০২৬-২৭', held: '2027-01-02', subj: { phy: 32, chem: 32, math: 32, bio: 32 }, pick: ['math', 'bio'], mark: 0.75, neg: 0.25, min: 60, of: 96 },
};
// Exam tracks: each target exam's pattern from its 2026-27 circular, so a student can sit a full mock in that exact
// format, drawn from the whole question bank (English papers first). uses: copy the pattern from UNIS.
// wt: a subject's marks as a multiple of `mark` (RUET and KUET give English 2 marks against 6). calc: the circular
// allows (true) or bans (false) a calculator. A track whose question count or marking isn't published shows `soon`.
export const TRACKS = [
  { k: 'buet', short: 'BUET', name: 'বাংলাদেশ প্রকৌশল বিশ্ববিদ্যালয়', calc: true,
    soon: 'শুধু লিখিত পরীক্ষা: গণিত, পদার্থ, রসায়ন, প্রতিটিতে ২০টি প্রশ্ন, প্রতিটি ১০ নম্বর, ৩ ঘণ্টা। লিখিত মক আসছে।' },
  { k: 'ruet', short: 'RUET', name: 'রাজশাহী প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়', session: '২০২৬-২৭',
    subj: { math: 20, phy: 20, chem: 20, eng: 20 }, mark: 6, wt: { eng: 1 / 3 }, neg: 1.5, min: 150, of: 80 },
  { k: 'kuet', short: 'KUET', name: 'খুলনা প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়', session: '২০২৬-২৭',
    subj: { math: 25, phy: 25, chem: 25, eng: 25 }, mark: 6, wt: { eng: 1 / 3 }, neg: 1.5, min: 180, of: 100 },
  { k: 'iut', short: 'IUT', name: 'ইসলামিক ইউনিভার্সিটি অব টেকনোলজি', session: 'প্রকৌশল',
    subj: { math: 35, phy: 35, chem: 15, eng: 15 }, mark: 1, neg: 0.25, min: 120, of: 100 },
  { k: 'mist', short: 'MIST', name: 'মিলিটারি ইনস্টিটিউট অব সায়েন্স অ্যান্ড টেকনোলজি',
    soon: 'লিখিত পরীক্ষা: গণিত ৮০, পদার্থ ৬০, রসায়ন ৪০, ইংরেজি ২০, মোট ২০০, ৩ ঘণ্টা। প্রশ্নসংখ্যা সার্কুলারে নেই।' },
  { k: 'med', uses: 'med', short: 'Medical/Dental', name: 'মেডিকেল ও ডেন্টাল (MBBS/BDS)', session: '২০২৬-২৭' },
  { k: 'du', uses: 'du', short: 'DU A', name: 'ঢাকা বিশ্ববিদ্যালয় বিজ্ঞান ইউনিট', session: 'MCQ অংশ', calc: false },
  { k: 'gst', uses: 'gst', short: 'GST', name: 'GST গুচ্ছ', session: 'A ইউনিট' },
  { k: 'bup', short: 'BUP', name: 'বাংলাদেশ ইউনিভার্সিটি অব প্রফেশনালস (FST)', calc: true,
    soon: '১ ঘণ্টা, মোট ৬০ নম্বর, প্রতিটি অংশ ২০, ভুলে −০.৫০। প্রশ্নসংখ্যা সার্কুলারে নেই।' },
  { k: 'iba', short: 'IBA', name: 'IBA, ঢাকা বিশ্ববিদ্যালয় (BBA)', soon: 'ইংরেজি, গণিত ও অ্যানালিটিক্যাল। প্রশ্নসংখ্যা ও নম্বর প্রকাশ করেনি।' },
  { k: 'pvt', short: 'NSU/BRACU/AUST', name: 'প্রাইভেট বিশ্ববিদ্যালয়',
    soon: 'প্রত্যেকের নিজের প্যাটার্ন। AUST: ৩২০ নম্বর, ১ ঘণ্টা ৪৫ মিনিট, প্রশ্নসংখ্যা প্রকাশ করেনি।' },
].map(t => (t.uses ? { ...UNIS[t.uses], ...t, of: UNIS[t.uses].of } : t));

export const LEVELS = [['easy', 'সহজ'], ['moderate', 'মাঝারি'], ['difficult', 'কঠিন']];
export const QTYPES = [['', 'সব ধরন'], ['math', 'গাণিতিক'], ['concept', 'ধারণা'], ['formula', 'সূত্র'], ['fact', 'তথ্য'], ['multi', 'বহুপদী']];
