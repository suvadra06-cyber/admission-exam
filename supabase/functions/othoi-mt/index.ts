// Othoi AI model tests (Supabase Edge Function, Deno).
// A schedule (pg_cron, every 2 minutes) wakes this function while a test is being made. Each run asks the
// database for one piece of work, ex_mt_claim(): up to 12 questions of one subject of one test. About 4 in 10
// are real past questions, the most repeated first; the AI writes the rest on what the most repeated questions
// test, in the university's real style, and ex_mt_save() saves the piece. When the last piece is
// in, the database puts the test live as "Othoi AI MT-n". The database decides what is due and spaces the
// runs, so a stray call does nothing. Secrets: GEMINI_API_KEY (already set for ai-helper).

const DEFAULT_MODELS = "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite";
const BUDGET_MS = 120_000;

// Subjects whose real tests ask figure questions, and the kinds of figure
const FIGURES: Record<string, string> = {
  phy: 'circuits, ray diagrams, forces on a block or incline, velocity-time graphs, vectors, pendulums',
  math: 'straight lines and circles on axes, triangles with angles, graphs of functions, vectors, forces at a point',
  chem: 'structures of organic compounds, apparatus, energy diagrams',
  bio: 'labelled diagrams of cells, organs and plant parts',
};
// The same check as the database's ex_tikz_ok(): one tikzpicture, nothing that reads or writes files
function tikzOk(t: unknown): boolean {
  if (typeof t !== 'string') return false;
  const x = t.trim();
  return x.length >= 40 && x.length <= 6000 && /^\\begin\{tikzpicture\}/.test(x) && /\\end\{tikzpicture\}$/.test(x) && !/\^\^/.test(x) &&
    !/\\(input|include|write|openout|openin|read|immediate|directlua|catcode|def|let|csname|special|usepackage|documentclass|end\{document|loop|newcommand|renewcommand|jobname|outer|pdf|shipout|everypar|everyjob|lowercase|uppercase|scantokens|expandafter)/i.test(x);
}

// HSC chapters, the same list as js/syllabus.js
const CHAPTERS: Record<string, [string, string][]> = {"phy":[["p1-1","ভৌতজগৎ ও পরিমাপ"],["p1-2","ভেক্টর"],["p1-3","গতিবিদ্যা"],["p1-4","নিউটনিয়ান বলবিদ্যা"],["p1-5","কাজ, শক্তি ও ক্ষমতা"],["p1-6","মহাকর্ষ ও অভিকর্ষ"],["p1-7","পদার্থের গাঠনিক ধর্ম"],["p1-8","পর্যাবৃত্ত গতি"],["p1-9","তরঙ্গ"],["p1-10","আদর্শ গ্যাস ও গ্যাসের গতিতত্ত্ব"],["p2-1","তাপগতিবিদ্যা"],["p2-2","স্থির তড়িৎ"],["p2-3","চল তড়িৎ"],["p2-4","তড়িৎ প্রবাহের চৌম্বক ক্রিয়া ও চুম্বকত্ব"],["p2-5","তাড়িতচৌম্বক আবেশ ও পরিবর্তী প্রবাহ"],["p2-6","জ্যামিতিক আলোকবিজ্ঞান"],["p2-7","ভৌত আলোকবিজ্ঞান"],["p2-8","আধুনিক পদার্থবিজ্ঞানের সূচনা"],["p2-9","পরমাণুর মডেল ও নিউক্লিয়ার পদার্থবিজ্ঞান"],["p2-10","সেমিকন্ডাক্টর ও ইলেকট্রনিক্স"],["p2-11","জ্যোতির্বিজ্ঞান"]],"chem":[["c1-1","ল্যাবরেটরির নিরাপদ ব্যবহার"],["c1-2","গুণগত রসায়ন"],["c1-3","মৌলের পর্যায়বৃত্ত ধর্ম ও রাসায়নিক বন্ধন"],["c1-4","রাসায়নিক পরিবর্তন"],["c1-5","কর্মমুখী রসায়ন"],["c2-1","পরিবেশ রসায়ন"],["c2-2","জৈব রসায়ন"],["c2-3","পরিমাণগত রসায়ন"],["c2-4","তড়িৎ রসায়ন"],["c2-5","অর্থনৈতিক রসায়ন"]],"math":[["m1-1","ম্যাট্রিক্স ও নির্ণায়ক"],["m1-2","ভেক্টর"],["m1-3","সরলরেখা"],["m1-4","বৃত্ত"],["m1-5","বিন্যাস ও সমাবেশ"],["m1-6","ত্রিকোণমিতিক অনুপাত"],["m1-7","সংযুক্ত কোণ"],["m1-8","ফাংশন ও লেখচিত্র"],["m1-9","অন্তরীকরণ"],["m1-10","যোগজীকরণ"],["m2-1","বাস্তব সংখ্যা ও অসমতা"],["m2-2","যোগাশ্রয়ী প্রোগ্রাম"],["m2-3","জটিল সংখ্যা"],["m2-4","বহুপদী"],["m2-5","দ্বিপদী বিস্তৃতি"],["m2-6","কণিক"],["m2-7","বিপরীত ত্রিকোণমিতিক ফাংশন ও ত্রিকোণমিতিক সমীকরণ"],["m2-8","স্থিতিবিদ্যা"],["m2-9","সমতলে বস্তুকণার গতি"],["m2-10","বিস্তার পরিমাপ ও সম্ভাবনা"]],"bio":[["b1-1","কোষ ও এর গঠন"],["b1-2","কোষ বিভাজন"],["b1-3","কোষ রসায়ন"],["b1-4","অণুজীব"],["b1-5","শৈবাল ও ছত্রাক"],["b1-6","ব্রায়োফাইটা ও টেরিডোফাইটা"],["b1-7","নগ্নবীজী ও আবৃতবীজী"],["b1-8","টিস্যু ও টিস্যুতন্ত্র"],["b1-9","উদ্ভিদ শারীরতত্ত্ব"],["b1-10","উদ্ভিদ প্রজনন"],["b1-11","জীবপ্রযুক্তি"],["b1-12","জীবের পরিবেশ, বিস্তার ও সংরক্ষণ"],["b2-1","প্রাণীর বিভিন্নতা ও শ্রেণিবিন্যাস"],["b2-2","প্রাণীর পরিচিতি"],["b2-3","পরিপাক ও শোষণ"],["b2-4","রক্ত ও সঞ্চালন"],["b2-5","শ্বসন"],["b2-6","বর্জ্য ও নিষ্কাশন"],["b2-7","চলন ও অঙ্গচালনা"],["b2-8","সমন্বয় ও নিয়ন্ত্রণ"],["b2-9","মানব জীবনের ধারাবাহিকতা"],["b2-10","মানবদেহের প্রতিরক্ষা"],["b2-11","জিনতত্ত্ব ও বিবর্তন"],["b2-12","প্রাণীর আচরণ"]],"eng":[["e1-1","Grammar"],["e1-2","Vocabulary"],["e1-3","Comprehension"],["e1-4","Literature"]],"ban":[["n1-1","সাহিত্য"],["n1-2","ব্যাকরণ"],["n1-3","বানান ও শব্দ"]],"ict":[["i1-1","বিশ্ব ও বাংলাদেশ প্রেক্ষিত"],["i1-2","কমিউনিকেশন সিস্টেমস ও নেটওয়ার্কিং"],["i1-3","সংখ্যা পদ্ধতি ও ডিজিটাল ডিভাইস"],["i1-4","ওয়েব ডিজাইন ও HTML"],["i1-5","প্রোগ্রামিং ভাষা"],["i1-6","ডেটাবেজ ম্যানেজমেন্ট সিস্টেম"]],"gk":[["g1-1","বাংলাদেশ"],["g1-2","আন্তর্জাতিক"],["g1-3","মানবিক গুণাবলি"]]};
const SUBJ: Record<string, string> = { phy: "Physics (পদার্থবিজ্ঞান)", chem: "Chemistry (রসায়ন)", math: "Higher Math (উচ্চতর গণিত)", bio: "Biology (জীববিজ্ঞান)",
  eng: "English", ban: "Bangla (বাংলা)", ict: "ICT (তথ্য ও যোগাযোগ প্রযুক্তি)", gk: "General knowledge (only facts that do not change)" };
const UNI: Record<string, string> = { jnu: "Jagannath University (JnU) A unit (science)", agri: "the Agricultural universities cluster (Agri guccho / কৃষি গুচ্ছ)" };

const SOLUTION_RULE = 'Solutions (the explanation field) follow the examiner\'s own note style, one step per line, never several steps on one line, short and in the question\'s language. ' +
    'For a math question: first a line "এখানে," then each given value on its own line ($u = 0$, $a = 9.8\\,\\text{m s}^{-2}$); then a line "আমরা জানি," then the main formula on its own line, written in full; ' +
    'then the same formula with the values put in, on the next line; then each next step on its own line; the result line starts with $\\therefore$; last line "উত্তর: (খ)" with the option label. ' +
    'Always start from the full main formula and put values into it (write $h = ut + \\frac{1}{2}gt^2$ then put $u = 0$), never a shortcut formula, never a minus sign in front of a formula. ' +
    'For a theory question: one or two short lines with the reason, then the উত্তর line. No long paragraphs, no "Step 1" labels.';

const BASE_RULES_LIST = [
  'You are the question helper of "Othoi", a mock-test site for Bangladeshi university admission tests (Jagannath University A unit, Agri guccho and similar).',
  'Questions are MCQ with 4 options, or 5 when the paper prints a fifth (ঙ / E, index 4). Answers are given as an index: 0 = first option (ক / A), 1 = second (খ / B), 2 = third (গ / C), 3 = fourth (ঘ / D).',
  'Keep the language of the source: Bangla questions stay in Bangla, English stays in English. Never translate unless asked.',
  'Every question is written from one template: উদ্দীপক (if any), then the question, then four options. Inside that template write every formula, symbol, unit power, fraction, root and chemical formula in LaTeX between single dollar signs, and keep ordinary words (Bangla or English) outside the dollar signs: "বেগ $v^2 = u^2 + 2as$ হলে", "$\\sqrt{2}$", "$\\frac{1}{2}mv^2$", "$10^{-3}\\,\\text{m}$", "$\\theta = 30^\\circ$", "$\\ce{H2SO4}$", "$\\ce{2H2 + O2 -> 2H2O}$". Use $$...$$ only for a long formula on its own line. Never put Bangla words inside the dollar signs. A plain number or word needs no dollar signs.',
  'Options must not include their labels (write "২০ m/s", not "ক) ২০ m/s").',
  'A উদ্দীপক (stimulus) is a short passage, data or figure that several questions share. When questions share one, copy its full text into the uddipok field of each of those questions, and leave the stem as only the question itself.',
  'Write the উদ্দীপক text once only: never repeat it, and never put the question, its options or any note inside uddipok. Write only in Bangla or English letters (উত্তর, never उत्तर); no other scripts.',
  'If a question has a figure (circuit, graph, ray diagram, apparatus, structure), describe it in figure_text in one or two short sentences with every label and value shown on it. When you are asked to draw, recreate it in diagram_svg as one clean SVG: start with <svg, include xmlns="http://www.w3.org/2000/svg" and a viewBox, use black strokes on a white background, simple shapes and short text labels, no scripts, no external images, no styles that load anything. Keep it under 15000 characters. Leave diagram_svg null when no figure is needed or you were not asked to draw.',
  'When copying from a page: copy the text exactly as printed, word for word, with the same numbers, units and symbols. Do not rephrase, shorten, translate, add or drop anything. Only fix what is clearly a misreading of the print.',
  'You are the supervisor of this exam, and your word is final: always give one definite answer. Never write সম্ভবত, হয়তো, probably, maybe, may be, likely, or ask the examiner to check. ' +
  'Solve carefully first. If no option is exactly right, choose the option nearest to the correct result and give the correct value in one line.',
];
const BASE_RULES = [...BASE_RULES_LIST, SOLUTION_RULE].join('\n');

// The AI is the supervisor: its notes state facts, never "probably".
function firm(t: string): string {
  return t.replace(/\s*(সম্ভবত|হয়তো|সম্ভাব্য)\s*/g, ' ').replace(/\b(probably|possibly|maybe|likely)\s+/gi, '').replace(/\s{2,}/g, ' ').trim();
}

// Gemini sometimes writes LaTeX inside JSON with one backslash: "\\text" arrives as "\text", which JSON
// reads as a TAB and "ext" (likewise \frac -> form feed, \beta -> backspace, \rho -> return, \neq -> new line).
// Put the lost backslash back before parsing, so formulas show right.
function fixLatexEscapes(raw: string): string {
  return raw.replace(/\\(.)/g, (m, c: string, off: number) => {
    const rest = raw.slice(off + 2, off + 12);
    if ('tbfr'.includes(c) && /^[a-zA-Z]/.test(rest)) return '\\\\' + c;
    if (c === 'n' && /^(eq|abla|ot(?![a-zA-Z])|u(?![a-zA-Z])|e(?![a-zA-Z])|ewline)/.test(rest)) return '\\\\n';
    return m;
  });
}

const PAPER_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          ch: { type: 'STRING' }, stem: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
          answer: { type: 'INTEGER' }, explanation: { type: 'STRING' }, tikz: { type: 'STRING' },
        },
        required: ['ch', 'stem', 'options', 'answer', 'explanation'],
      },
    },
  },
  required: ['questions'],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function rpc(name: string, args: unknown) {
  const url = Deno.env.get('SUPABASE_URL'), sk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { apikey: sk!, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${name}: ${body?.message || r.status}`);
  return body;
}

// One AI call, trying the models in order until one answers.
async function write(key: string, prompt: string, deadline: number, schema: unknown = PAPER_SCHEMA, temperature = 0.7) {
  const models = (Deno.env.get('GEMINI_MODEL') || DEFAULT_MODELS).split(',').map((m) => m.trim()).filter(Boolean);
  let last = 'No model answered';
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 15_000) break;
    let think: string | null = /^gemini-3/.test(model) ? 'low' : null;
    for (let tries = 0; tries < 3; tries++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), Math.min(80_000, deadline - Date.now() - 3_000));
      let res: Response, body: any;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: BASE_RULES }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature, maxOutputTokens: 16000,
              ...(think ? { thinkingConfig: { thinkingLevel: think } } : {}) },
          }),
        });
        body = await res.json().catch(() => ({}));
      } catch (e) { last = `${model}: ${e instanceof Error ? e.message : e}`; clearTimeout(timer); break; }
      clearTimeout(timer);
      if (res.status === 400 && think && /think/i.test(body?.error?.message || '')) { think = null; continue; }
      console.log(JSON.stringify({ model, status: res.status, finish: body?.candidates?.[0]?.finishReason }));
      if (res.ok) {
        const text = (body?.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
        try { return JSON.parse(fixLatexEscapes(text)); } catch { last = `${model}: answer cut off`; break; }
      }
      last = `${model}: ${body?.error?.message || res.status}`;
      if ([400, 403].includes(res.status) && /api key|permission/i.test(last)) throw new Error(last);
      break;   // 404, 429, 5xx: next model
    }
  }
  throw new Error(last);
}

// The English version of a finished test: the same questions, word for word in exam English.
// The database keeps the answer, chapter and figure of the Bangla question, so only the words come back.
async function translate(key: string, w: any, deadline: number) {
  const items: any[] = w.items || [];
  const n = Number(w.n);
  if (items.length !== n) throw new Error(`Expected ${n} Bangla questions, got ${items.length}`);
  const list = items.map((q, k) => JSON.stringify({ k: k + 1, subject: q.s, stem: q.q, options: q.o, explanation: q.x || '' })).join('\n');
  const prompt =
    `Translate these ${n} Bangla MCQ questions of a Bangladeshi university admission model test into English, for students who studied HSC in the English version.\n` +
    'Use the standard English terms of the HSC English-version textbooks (displacement, acceleration due to gravity, electronegativity, determinant, etc.).\n' +
    'Rules: translate stem, every option and the explanation; keep the same order of questions and of options; keep every number, unit and LaTeX formula exactly as written (only translate Bangla words, and change Bangla digits to 0-9); ' +
    'never solve again, never change which option is right, never add or drop an option; options carry no labels. ' +
    'In the explanation keep one step per line and write "Here," for "এখানে,", "We know," for "আমরা জানি," and end with "Answer: (A)" style using A B C D for ক খ গ ঘ. ' +
    'English-subject questions are already English: copy them as they are. Put "" in ch and the same answer index you see as correct (it is ignored).\n\n' +
    `Questions (one JSON per line):\n${list}`;
  let got: any[] = [];
  for (let round = 0; round < 2 && got.length !== n && deadline - Date.now() > 30_000; round++) {
    const out = await write(key, prompt, deadline);
    const qs = out?.questions || [];
    if (qs.length !== n) continue;
    got = qs.map((q: any, k: number) => {
      const src = items[k];
      if (src.s === 'eng' || src.s === 'ban') return { stem: src.q, options: src.o, explanation: src.x || '' };
      return { stem: String(q?.stem || '').slice(0, 1500),
        options: (Array.isArray(q?.options) ? q.options : []).map((o: any) => String(o).replace(/^\s*[A-Dকখগঘ][).]\s*/, '').slice(0, 300)),
        explanation: String(q?.explanation || '').slice(0, 2500) };
    });
    const ok = got.every((q, k) => q.stem && q.options.length === (items[k].o || []).length && q.options.every(Boolean));
    if (!ok) got = [];
  }
  if (got.length !== n) return { error: `English version: only ${got.length} of ${n} came back; will try again` };
  const saved = await rpc('ex_mt_save', { p_job: w.job, p_i: w.i, p_questions: got });
  return { ok: true, set: w.set, english: true, n, left: saved?.left };
}


// ---- Explanations and twins for the question bank (called with {"job":"fill"}) ----
const FILL_SCHEMA = {
  type: 'OBJECT',
  properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    k: { type: 'INTEGER' }, agree: { type: 'BOOLEAN' }, figure_needed: { type: 'BOOLEAN' }, note: { type: 'STRING' },
    bn: { type: 'STRING' }, en: { type: 'STRING' } }, required: ['k', 'agree', 'bn', 'en'] } } },
  required: ['items'],
};
const TWIN_SCHEMA = {
  type: 'OBJECT',
  properties: { label: { type: 'STRING' }, items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    k: { type: 'INTEGER' }, q: { type: 'STRING' }, o: { type: 'ARRAY', items: { type: 'STRING' } }, x: { type: 'STRING' } },
    required: ['k', 'q', 'o', 'x'] } } },
  required: ['items'],
};
const BN = ['ক', 'খ', 'গ', 'ঘ', 'ঙ'], EN = ['A', 'B', 'C', 'D', 'E'];
const EN_STYLE = 'English solutions use the same note style: "Here," for "এখানে,", "We know," for "আমরা জানি," one step per line, last line "Answer: (B)" with A B C D.';

async function fillExplanations(key: string, w: any, deadline: number) {
  const items: any[] = w.items || [];
  if (!items.length) return { idle: true };
  const list = items.map((q, k) => JSON.stringify({
    k: k + 1, subject: SUBJ[q.s] || q.s, question: q.q, options: q.o,
    correct: `${BN[q.a]} / ${EN[q.a]} (index ${q.a}): ${q.o?.[q.a] ?? ''}`,
    ...(q.tikz ? { figure_tikz: q.tikz } : {}), ...(q.img ? { figure: 'a picture that you cannot see' } : {}),
    ...(q.x ? { bangla_solution_already_written: q.x } : {}), ...(q.ex ? { english_solution_already_written: q.ex } : {}),
    ...(q.eq ? { english_question: q.eq, english_options: q.eo } : {}),
  })).join('\n');
  const prompt =
    `Write the solutions of these ${items.length} MCQ questions from Bangladeshi university admission papers. The correct option of each is given from the official key.\n` +
    'For each question: solve it yourself first. agree = true when your own answer is the given correct option. ' +
    'If you get another option, set agree = false, put one line in note saying which option you got and why, and leave bn and en empty.\n' +
    'When agree is true: bn is the solution in Bangla and en is the same solution in English. ' +
    'If a Bangla solution is already written, return it unchanged as bn and translate it for en; if an English one is already written, return it unchanged as en and translate it for bn. ' +
    'English-subject questions: both bn and en are in English. Bangla-subject questions: both are in Bangla. ' +
    'If the question depends on a figure you cannot see and cannot be solved from its words, set figure_needed = true, agree = true, and leave bn and en empty.\n' +
    `${EN_STYLE}\nKeep each solution short: math in 3 to 8 lines, theory in 1 or 2 lines with the reason.\n\nQuestions (one JSON per line):\n${list}`;
  const out = await write(key, prompt, deadline, FILL_SCHEMA, 0.2);
  const got = new Map<number, any>((out?.items || []).map((r: any) => [Number(r.k), r]));
  const save = items.map((q, k) => {
    const r = got.get(k + 1);
    if (!r) return null;
    if (r.figure_needed && !r.bn) return { id: q.id, agree: false, flag: 'figure', note: 'needs the figure' };
    if (r.agree === false) return { id: q.id, agree: false, flag: 'answer', note: firm(String(r.note || '')).slice(0, 400) };
    return { id: q.id, en_id: q.en_id, agree: true, bn: firm(String(r.bn || '')), en: firm(String(r.en || '')) };
  }).filter(Boolean);
  const saved = await rpc('ex_fill_save', { p: { mode: 'x', items: save } });
  return { ok: true, set: w.set, asked: items.length, ...saved };
}

async function makeTwin(key: string, w: any, deadline: number) {
  const items: any[] = w.items || [];
  const toEn = w.lang === 'en';
  const list = items.map((q, k) => JSON.stringify({ k: k + 1, subject: q.s, question: q.q, options: q.o, solution: q.x || '' })).join('\n');
  const prompt =
    (toEn
      ? 'Translate these Bangla MCQ questions of a Bangladeshi university admission paper into English, for students who studied HSC in the English version. Use the standard terms of the HSC English-version textbooks.\n'
      : 'Translate these English MCQ questions of a Bangladeshi university admission paper into Bangla, for students who studied HSC in the Bangla version. Use the standard terms of the HSC Bangla textbooks, and Bangla digits in words.\n') +
    'Rules: translate the question, every option and the solution; keep the order of options; keep every number, unit and LaTeX formula exactly as written; never solve again or change which option is right; options carry no labels. ' +
    (toEn ? EN_STYLE : 'Bangla solutions: "এখানে,", "আমরা জানি," one step per line, last line "উত্তর: (খ)" with ক খ গ ঘ.') + ' ' +
    'English-subject and Bangla-subject questions stay in their own language: copy them as they are.' +
    (w.need_label ? ` Also translate the paper's name into label: "${w.label}".` : '') +
    `\n\nQuestions (one JSON per line):\n${list}`;
  const out = await write(key, prompt, deadline, TWIN_SCHEMA, 0.2);
  const got = new Map<number, any>((out?.items || []).map((r: any) => [Number(r.k), r]));
  const save = items.map((q, k) => {
    if (q.s === 'eng' || q.s === 'ban') return { n: q.n, q: q.q, o: q.o, x: q.x || '' };
    const r = got.get(k + 1);
    const o = (Array.isArray(r?.o) ? r.o : []).map((x: any) => String(x).replace(/^\s*[A-Eকখগঘঙ][).]\s*/, '').trim());
    if (!r?.q || o.length !== (q.o || []).length || !o.every(Boolean)) return null;
    return { n: q.n, q: String(r.q).slice(0, 4000), o, x: String(r.x || '').slice(0, 2500) };
  }).filter(Boolean);
  const saved = await rpc('ex_fill_save', { p: { mode: 'twin', src: w.src, dst: w.dst, label: w.need_label ? String(out?.label || '').trim() : '', items: save } });
  return { ok: true, twin: w.dst, asked: items.length, ...saved };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const deadline = Date.now() + BUDGET_MS;
  try {
    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) return json({ error: 'No AI key' }, 503);
    const body = await req.json().catch(() => ({}));
    if (body?.job === 'fill') {
      const f = await rpc('ex_fill_claim', {});
      if (!f) return json({ idle: true });
      return json(f.mode === 'twin' ? await makeTwin(key, f, deadline) : await fillExplanations(key, f, deadline));
    }
    const w = await rpc('ex_mt_claim', {});
    if (!w) return json({ idle: true });
    if (w.mode === 'tr') return json(await translate(key, w, deadline));

    const s = String(w.s), n = Number(w.n);
    const past: Record<string, number> = w.chapters || {};
    const total = Object.values(past).reduce((a, b) => a + b, 0);
    const chapters = (CHAPTERS[s] || []).map(([code, name]) => `${code} ${name}` + (total ? ` (${Math.round(100 * (past[code] || 0) / total)}% of past questions)` : '')).join('; ');
    // About 4 in 10 are real past questions, the most repeated first; the AI writes the rest.
    const reuse: any[] = (w.reuse || []).slice(0, n);
    const need = n - reuse.length;
    const examples = (w.examples || []).map((e: any) => `- (asked in ${e.times || 1} past paper${(e.times || 1) > 1 ? 's' : ''}) ${String(e.q).replace(/\s+/g, ' ')} | ${(e.o || []).slice(0, 4).join(' / ')}`).join('\n');
    const avoid = [...(w.avoid || []), ...reuse.map((r) => r.q)].map((t: string) => `- ${String(t).replace(/\s+/g, ' ')}`).join('\n');
    const english = s === 'eng';
    const prompt =
      `Write ${need} new MCQ questions of ${SUBJ[s]} for a full model test of ${UNI[w.uni] || w.uni}, in the same style, level and spread as its real admission test.\n` +
      (CHAPTERS[s]?.length ? `Chapters (put the chapter code in ch). Ask most from the chapters the real test asks most, and spread the rest:\n${chapters}\n\n` : 'Put "" in ch.\n\n') +
      `The past questions asked most often in these admission tests, with how many past papers asked each or a near copy of it. ` +
      `These are the topics and question types most likely to come again. Ask mainly about the concepts, formulas and question types they test, ` +
      `with new numbers and wording (never copy or lightly change them):\n${examples || '(none)'}\n\n` +
      (avoid ? `This test already has these questions; ask about other things:\n${avoid}\n\n` : '') +
      `Rules: write every question fresh, ${english ? 'in English' : 'in Bangla'}, like the real test: short stems, a mix of easy, moderate and hard the way the real test is, ` +
      'mostly numerical problems and key concepts the real test asks every year. Exactly 4 options each, all of the same kind, only one correct; wrong options are the mistakes students really make. ' +
      'Solve each question yourself before writing it, and check that the answer index points to the right option. Use only values that give clean answers. ' +
      (FIGURES[s] ? `Figure questions: the real test asks some with a figure (${FIGURES[s]}). Make about 1 in 6 of your questions such a figure question, ` +
        'with the figure as TikZ code in tikz: only one \\begin{tikzpicture} ... \\end{tikzpicture}, under 40 lines, plain TikZ with these libraries only: ' +
        'arrows.meta, calc, patterns, decorations.pathmorphing, decorations.markings, angles, quotes, shapes. Labels as $...$ math or short Bangla words. ' +
        'Put every value and label the question needs on the figure, and make the stem refer to it ("চিত্রে ..."). For every other question tikz is "". '
        : 'No question needs a figure; tikz is "". ') +
      'No two questions test the same thing. explanation is the solution in the note style.';

    let got: any[] = [];
    for (let round = 0; round < 2 && got.length < need && deadline - Date.now() > 30_000; round++) {
      const out = await write(key, prompt, deadline);
      const codes = new Set((CHAPTERS[s] || []).map(([c]) => c));
      const seen = new Set(got.map((q) => q.stem));
      for (const q of out?.questions || []) {
        const item = { ch: codes.has(String(q?.ch)) ? String(q.ch) : '', stem: firm(String(q?.stem || '')).slice(0, 1500),
          options: (Array.isArray(q?.options) ? q.options : []).slice(0, 4).map((o: any) => String(o).replace(/^\s*[কখগঘA-D][).]\s*/, '').slice(0, 300)),
          answer: Number(q?.answer), explanation: String(q?.explanation || '').slice(0, 2500), tikz: tikzOk(q?.tikz) ? String(q.tikz).trim() : '' };
        if (!item.tikz && /চিত্রে|চিত্রটি|চিত্রের|figure/i.test(item.stem)) continue;   // refers to a figure it did not draw
        if (item.stem && !seen.has(item.stem) && item.options.length === 4 && item.options.every(Boolean) && new Set(item.options).size === 4 && item.answer >= 0 && item.answer <= 3) {
          got.push(item); seen.add(item.stem);
        }
      }
    }
    if (got.length < need) return json({ error: `Only ${got.length} of ${need} questions came back; will try again` }, 200);
    // spread the past questions through the piece
    const fresh = got.slice(0, need), all: any[] = [];
    const every = reuse.length ? n / reuse.length : Infinity;
    for (let k = 0, r = 0; k < n; k++) all.push(r < reuse.length && k >= Math.floor(r * every + every / 2) - 1 ? { reuse: reuse[r++].id } : fresh.shift() ?? { reuse: reuse[r++].id });
    const saved = await rpc('ex_mt_save', { p_job: w.job, p_i: w.i, p_questions: all });
    return json({ ok: true, set: w.set, subject: s, n, past: reuse.length, left: saved?.left });
  } catch (e) {
    console.log(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
