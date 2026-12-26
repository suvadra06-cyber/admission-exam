// AI helper for examiners (Supabase Edge Function, Deno).
// Reads question-paper pages or a request, and returns MCQs with উদ্দীপক, answers,
// short explanations and simple SVG diagrams, using Google Gemini.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   GEMINI_API_KEY  the free key from aistudio.google.com (pasted by the owner)
//   GEMINI_MODEL    optional, comma list of models to try in order
//
// Every call is checked with the examiner's own sign-in through ex_ai_use(),
// which also counts it against the daily limit.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const PUBLIC_KEY = 'sb_publishable_iM3DuRpgS-BdKDzCE8Toow_RmmykrYx';
const DEFAULT_MODELS = 'gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

const QUESTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    number: { type: 'INTEGER', nullable: true },
    subject: { type: 'STRING', nullable: true },
    uddipok: { type: 'STRING', nullable: true },
    stem: { type: 'STRING' },
    options: { type: 'ARRAY', items: { type: 'STRING' } },
    answer: { type: 'INTEGER', nullable: true },
    explanation: { type: 'STRING', nullable: true },
    diagram_svg: { type: 'STRING', nullable: true },
    page: { type: 'INTEGER', nullable: true },
    figure_box: { type: 'ARRAY', items: { type: 'INTEGER' }, nullable: true },
    question_box: { type: 'ARRAY', items: { type: 'INTEGER' }, nullable: true },
  },
  required: ['stem', 'options'],
};
const MAKE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    message: { type: 'STRING' },
    questions: { type: 'ARRAY', items: QUESTION_SCHEMA },
  },
  required: ['message', 'questions'],
};
const EXPLAIN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          i: { type: 'INTEGER' },
          answer: { type: 'INTEGER', nullable: true },
          explanation: { type: 'STRING' },
        },
        required: ['i', 'explanation'],
      },
    },
  },
  required: ['items'],
};

const BOX_RULE = 'Boxes: question_box is the area of the whole question (with its options) and figure_box the area of its figure only, ' +
  'each as [ymin, xmin, ymax, xmax] scaled 0 to 1000 on its page. page is the 0-based index of the picture the question is on. ' +
  'Leave figure_box null when the question has no figure.';

const BASE_RULES = [
  'You are the question helper of "Admission OMR", a mock-test site for Bangladeshi university admission tests (Jagannath University A unit, Agri guccho and similar).',
  'Questions are MCQ with exactly 4 options. Answers are given as an index: 0 = first option (ক / A), 1 = second (খ / B), 2 = third (গ / C), 3 = fourth (ঘ / D).',
  'Keep the language of the source: Bangla questions stay in Bangla, English stays in English. Never translate unless asked.',
  'Write formulas in plain Unicode text, never LaTeX: v² = u² + 2as, √2, ×, ÷, θ, π, λ, Δ, ∞, H₂SO₄, CO₂, 10⁻³.',
  'Options must not include their labels (write "২০ m/s", not "ক) ২০ m/s").',
  'A উদ্দীপক (stimulus) is a short passage, data or figure that several questions share. When questions share one, copy its full text into the uddipok field of each of those questions, and leave the stem as only the question itself.',
  'Explanations: start with the formula or rule used, then at most three short steps, then the answer. Keep it brief, like a student\'s own note.',
  'If a question needs a figure (circuit, graph, ray diagram, apparatus, structure), recreate it in diagram_svg as one clean SVG: start with <svg, include xmlns="http://www.w3.org/2000/svg" and a viewBox, use black strokes on a white background, simple shapes and short text labels, no scripts, no external images, no styles that load anything. Keep it under 15000 characters. Leave diagram_svg null when no figure is needed.',
  'When copying from a page: copy the text exactly as printed, word for word, with the same numbers, units and symbols. Do not rephrase, shorten, translate, add or drop anything. Only fix what is clearly a misreading of the print.',
  'Never invent an answer you are unsure of: if you cannot tell the correct option, set answer to null and say so in the explanation.',
].join('\n');

function sectionText(sections: any[]) {
  if (!Array.isArray(sections) || !sections.length) return '';
  return 'Subjects in this exam (use the key in the subject field): ' +
    sections.slice(0, 20).map((s) => `${String(s.key).slice(0, 40)} = ${String(s.name || '').slice(0, 60)}`).join('; ') + '.';
}

function notesText(ctx: any) {
  const parts: string[] = [];
  if (ctx?.rules) parts.push('House rules from the site owner (follow them):\n' + String(ctx.rules).slice(0, 6000));
  const notes = Array.isArray(ctx?.notes) ? ctx.notes : [];
  if (notes.length) {
    parts.push('Reference notes from the site owner. Explain in the same style and use these facts where they fit:\n' +
      notes.map((n: any) => `# ${n.title}${n.subject ? ' (' + n.subject + ')' : ''}\n${n.body}`).join('\n\n'));
  }
  return parts.join('\n\n');
}

function cleanSvg(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  let t = s.trim();
  const a = t.indexOf('<svg');
  const b = t.lastIndexOf('</svg>');
  if (a < 0 || b < 0) return null;
  t = t.slice(a, b + 6);
  if (t.length > 60000) return null;
  t = t.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/xmlns=/.test(t)) t = t.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return t;
}

function cleanBox(b: unknown): number[] | null {
  if (!Array.isArray(b) || b.length !== 4) return null;
  const n = b.map((x) => Math.max(0, Math.min(1000, Math.round(Number(x)))));
  if (n.some((x) => !Number.isFinite(x)) || n[2] <= n[0] || n[3] <= n[1]) return null;
  return n;
}

function cleanQuestion(q: any) {
  const opts = Array.isArray(q?.options) ? q.options.map((o: unknown) => String(o ?? '').slice(0, 1000)) : [];
  while (opts.length < 4) opts.push('');
  const ans = Number.isInteger(q?.answer) && q.answer >= 0 && q.answer <= 3 ? q.answer : null;
  return {
    number: Number.isInteger(q?.number) ? q.number : null,
    subject: q?.subject ? String(q.subject).slice(0, 40) : null,
    uddipok: q?.uddipok ? String(q.uddipok).slice(0, 6000) : null,
    stem: String(q?.stem ?? '').slice(0, 4000),
    options: opts.slice(0, 4),
    answer: ans,
    explanation: q?.explanation ? String(q.explanation).slice(0, 3000) : null,
    diagram_svg: cleanSvg(q?.diagram_svg),
    page: Number.isInteger(q?.page) && q.page >= 0 && q.page < 10 ? q.page : null,
    figure_box: cleanBox(q?.figure_box),
    question_box: cleanBox(q?.question_box),
  };
}

async function callGemini(key: string, system: string, parts: any[], schema: any) {
  const models = (Deno.env.get('GEMINI_MODEL') || DEFAULT_MODELS).split(',').map((m) => m.trim()).filter(Boolean);
  let lastErr = 'No model answered';
  for (const model of models) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2, maxOutputTokens: 32768 },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      const text = (body?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
      if (!text) { lastErr = 'Gemini sent an empty answer' + (body?.candidates?.[0]?.finishReason ? ` (${body.candidates[0].finishReason})` : ''); continue; }
      try { return { model, data: JSON.parse(text) }; } catch { lastErr = 'Gemini\'s answer was cut off. Try fewer pages at a time.'; continue; }
    }
    const msg = body?.error?.message || res.statusText;
    if (res.status === 400 && /api key/i.test(msg)) throw new Error('The Gemini key is not valid. The owner can paste a new one in Supabase.');
    if (res.status === 403) throw new Error('Gemini refused the key: ' + msg);
    lastErr = `${model}: ${msg}`;
    // 404 = model not available, 429 = this model's free limit is used up, 5xx = busy: try the next model
    if (![400, 404, 429, 500, 503].includes(res.status)) break;
  }
  throw new Error(lastErr.includes('429') || /quota|rate/i.test(lastErr)
    ? 'Gemini\'s free limit is used up for now. Try again in a minute, or tomorrow.' : lastErr);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first' }, 401);
    const body = await req.json().catch(() => null);
    if (!body?.exam_id) return json({ error: 'Missing exam' }, 400);
    const mode = body.mode === 'explain' ? 'explain' : 'make'; // 'fix' is handled inside 'make'

    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) return json({ error: 'The AI helper has no Gemini key yet. The owner pastes it in Supabase > Edge Functions > Secrets as GEMINI_API_KEY.' }, 503);

    // Who is asking, may they edit this exam, and are they within today's limit?
    const url = Deno.env.get('SUPABASE_URL');
    const apikey = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || PUBLIC_KEY;
    const check = await fetch(`${url}/rest/v1/rpc/ex_ai_use`, {
      method: 'POST',
      headers: { apikey, Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_exam: body.exam_id }),
    });
    const ctx = await check.json().catch(() => ({}));
    if (!check.ok) return json({ error: ctx?.message || 'Not allowed' }, 403);


    const system = [BASE_RULES, sectionText(body.sections), notesText(ctx)].filter(Boolean).join('\n\n');

    if (mode === 'explain') {
      const qs = Array.isArray(body.questions) ? body.questions.slice(0, 40) : [];
      if (!qs.length) return json({ error: 'No questions to explain' }, 400);
      const list = qs.map((q: any) =>
        `#${q.i}\n${q.uddipok ? 'উদ্দীপক: ' + String(q.uddipok).slice(0, 3000) + '\n' : ''}${String(q.body || '').slice(0, 3000)}\n` +
        (q.options || []).slice(0, 4).map((o: string, k: number) => `${k}. ${String(o).slice(0, 500)}`).join('\n') +
        `\nGiven answer index: ${Number.isInteger(q.correct) ? q.correct : 'unknown'}`).join('\n\n');
      const prompt = 'Write a short explanation for each question below, in the question\'s own language. ' +
        'If a given answer is wrong or unknown, put the correct index in answer and say so at the start of the explanation; otherwise repeat the given index.\n\n' + list;
      const out = await callGemini(key, system, [{ text: prompt }], EXPLAIN_SCHEMA);
      const items = (out.data?.items || []).map((it: any) => ({
        i: it.i, answer: Number.isInteger(it.answer) && it.answer >= 0 && it.answer <= 3 ? it.answer : null,
        explanation: String(it.explanation || '').slice(0, 3000),
      }));
      return json({ items, model: out.model, used_today: ctx.used_today, limit: ctx.limit });
    }

    // make: pages (images) and/or a written request
    const parts: any[] = [];
    const images = Array.isArray(body.images) ? body.images.slice(0, 4) : [];
    for (const img of images) {
      if (!img?.data || typeof img.data !== 'string' || img.data.length > 6_000_000) continue;
      const mime = ['image/jpeg', 'image/png', 'image/webp'].includes(img.mime) ? img.mime : 'image/jpeg';
      parts.push({ inline_data: { mime_type: mime, data: img.data } });
    }
    const ask = String(body.text || '').slice(0, 8000).trim();
    let task: string;
    const explain = !!body.explain;
    if (images.length && body.mode === 'fix') {
      const ocr = String(body.ocr || '').slice(0, 6000);
      task = 'This picture is cut from an admission-test question paper and holds one question (maybe with its উদ্দীপক and a figure). ' +
        'A text reader (OCR) read it badly. Copy the question exactly as printed into one question: উদ্দীপক if any, stem, four options, ' +
        'the answer if it is marked or you can solve it, and redraw its figure as SVG if it has one. ' + BOX_RULE +
        (ocr ? '\nThe OCR text, which has mistakes:\n' + ocr : '') + '\nPut what you fixed in message, in one line.';
    } else if (images.length) {
      task = 'These are pages of an admission-test question paper. Copy every MCQ on them, in order, exactly as printed: ' +
        'its number, its উদ্দীপক if it has one, its stem and its four options. Give the answer from the answer key if the paper has one, ' +
        'otherwise solve it, and set answer to null if you are not sure. Redraw each figure as SVG. ' + BOX_RULE +
        (explain ? ' Add a short explanation to each.' : ' Leave explanation null.') +
        ' Put a one-line summary for the examiner in message (how many questions, and anything you could not read).';
      if (ask) task += '\nThe examiner adds: ' + ask;
    } else if (ask) {
      task = 'The examiner asks:\n' + ask + '\n\nIf they ask for questions, write them as admission-test style MCQs with answers, short explanations and SVG figures where needed. ' +
        'If they give a উদ্দীপক, write questions on it and copy it into uddipok. If they only ask something, answer in message and return no questions.';
    } else {
      return json({ error: 'Send a page or write a request' }, 400);
    }
    if (body.count && Number.isInteger(body.count)) task += `\nWrite about ${Math.min(30, Math.max(1, body.count))} questions.`;
    parts.push({ text: task });

    const out = await callGemini(key, system, parts, MAKE_SCHEMA);
    const questions = (out.data?.questions || []).slice(0, 60).map(cleanQuestion).filter((q: any) => q.stem || q.uddipok);
    return json({ message: String(out.data?.message || '').slice(0, 2000), questions, model: out.model, used_today: ctx.used_today, limit: ctx.limit });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
