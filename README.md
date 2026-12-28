# Nirnayok (নির্ণায়ক)

University admission mock exams for Bangladesh: practice from real past papers, live and private exams, written answers checked by hand, communities, and an AI doubt solver.
The pages are plain files on GitHub Pages. Sign-in, data and AI run on Supabase (free plan) and Google Gemini (free tier).

Live: https://suvadra06-cyber.github.io/admission-exam/

## Putting v7.3 online (in this order)

1. **Database.** Supabase project `admission-exam` > SQL Editor. Run `supabase/update-9.sql` (skip if already run), then `supabase/update-10.sql`. Both can be run again safely.
   If `update-7.sql` and `update-8.sql` were never run, run those first.
2. **Functions.** Edge Functions:
   - `ai-helper`: replace with `supabase/functions/ai-helper/index.ts`. "Verify JWT" **on**. The secret `GEMINI_API_KEY` stays as it is.
   - `written` (new): `supabase/functions/written/index.ts`. "Verify JWT" **off**, because guests send photos too. The function checks every call itself.
3. **Site files.** Upload everything else in one commit, over the old files. Delete these old ones from the repository: `bank/bank.json`, `bank/build.mjs`, `bank/src/`, `test/`, `phone-preview.html`, `supabase/bank-seed.sql`.
4. **Questions.** Sign in as the owner > Menu > প্রশ্নব্যাংক > **সব আনো**. It brings in every paper in `bank/import/`.

## Adding past papers to the question bank

A paper is a *set*: university, unit, year, name and **source**. A set without a source is refused. Three ways:

- **On the site:** Menu > প্রশ্নব্যাংক > + প্রশ্নপত্র. Give photos or PDFs (several at once), check what was read, save.
- **A file:** Menu > প্রশ্নব্যাংক > ⋯ > ফাইল থেকে আনো, with a `.json` or `.txt` file in the shape below.
- **SQL Editor:** `select public.ex_bank_import('…json…'::jsonb);`

**A paper in two languages.** Import it twice: the Bangla one with an id such as `jnu-agri-prep-1`, the English one with the same id plus `-en`, and `"pattern": {"lang": "en"}` in its set. Practice then shows one card with a বাংলা / English choice. `"pattern": {"also": ["agri"]}` shows a set under a second university too.

JSON:

```json
{
  "set": { "id": "jnu-a-2526", "uni": "jnu", "unit": "A", "year": 2025, "label": "জবি A ইউনিট ২০২৫-২৬",
           "source": "Book name, page 12 (or a link)", "origin": "past", "live": true },
  "replace": true,
  "questions": [
    { "subject": "phy", "chapter": "p1-3", "level": "moderate", "body": "প্রশ্ন, সূত্র $v=u+at$ এভাবে",
      "options": ["$1$", "$2$", "$3$", "$4$"], "answer": 1, "explanation": "সমাধান",
      "figure_svg": null, "figure_tikz": null, "image_url": null }
  ]
}
```

- `id`: small letters, digits and `-`. Importing the same `id` again **replaces** that paper's questions; `"replace": false` adds to them.
- `uni`: `buet`, `du`, `ruet`, `kuet`, `cuet`, `med`, `gst`, `ru`, `cu`, `ju`, `sust`, `agri`, `jnu`. `subject`: `phy`, `chem`, `math`, `bio`, `eng`, `ban`, `ict`, `gk`.
- `answer`: 0 = ক, 1 = খ, 2 = গ, 3 = ঘ, 4 = ঙ, or null when not known (such a question is kept but not used in tests).
- `year`: the first year of the session (2024-25 is `2024`). `pattern` in the set (optional): `{"mark":1,"neg":0.25,"min":60,"of":100}`, the paper's own rule.
- A written question: `"qtype": "written", "marks": 10, "options": [], "answer": null`, with the model answer in `explanation`.
- `chapter`: the codes in `js/syllabus.js`, or null. "AI দিয়ে অধ্যায় বসাও" on the set's page fills them in.
- `origin`: `past` for real papers, `ai` for AI-made ones. Never save AI-made questions as `past`.

Text file, one question a line (here the answer is **1 to 4**):

```
@set|jnu-a-2526|jnu|A|জবি A ইউনিট ২০২৫-২৬|2025|Book name, page 12
phy|p1-3|প্রশ্ন|ক|খ|গ|ঘ|2|সমাধান
```

## Files

- **Pages:** `index` (sign-in, home), `practice`, `join` and `exam` (sitting an exam), `result`, `me` (progress, remarks, leaderboard), `community`, `doubt`, `admin` (examiner), `check` (marking written answers), `bank` (question bank), `panel` (admin), `print`, `privacy`.
- **js/:** one file per page with the same name (`home` for `index`, `bankpage` for `bank`), and shared parts: `common` (sign-in, navigation, icons, sheets), `examiner` (share, results, Question Lab), `photo` (camera, crop, rotate), `guard` (counts tab switches),
  `bank` (reads the bank), `aihelper` (AI calls, figure check), `autoread` + `reader` + `parser` + `layout` (reading papers), `math` (KaTeX), `syllabus` (chapters and exam patterns).
- **brand/:** the logo (light, dark, one colour) and the logo with the name, as SVG. **icons/:** app icons.
- **bank/import/:** ready question sets, one file each, listed in `index.json`. **fonts/:** Hind Siliguri and Quicksand, open licence.
- **supabase/:** run in order: `schema`, `storage`, `update-2`, `3`, `5`, `6`, `7`, `8`, `9`, `10`.

**A new circular came out?** Change the numbers in `UNIS` at the end of `js/syllabus.js` (practice) and in the table `ex_formats` (exam templates).
**Changed any file?** Raise `CACHE` in `sw.js`, so phones drop their old copies.

## Dark mode

The switch is the sun or moon at the top (in the side menu on a computer); মেনু also has লাইট, ডার্ক and ফোনের মতো. The choice stays in that browser. All colours are the variables at the top of `css/style.css`: the first block is light, `html[data-theme=dark]` is dark. Printed papers are always white.

## Roles

- **Owner** (`suvadra06@gmail.com`, in `ex_settings`): everything. Nobody can remove or demote the owner.
- **Admin:** people, examiner requests, all exams, notices, the question bank, every student's marks, premium on or off.
- **Examiner:** their own communities, exams, answer keys and results only.
- **Student:** takes exams and practises. **Guest:** joins a private exam by link with only a name; the examiner chooses whether one browser can take it more than once.

All of it is enforced in the database with row-level security, not only hidden on the page.

**Premium** (own name and logo on printed papers) is switched on by an admin in অ্যাডমিন > মানুষ. There is no online payment in the site.

## How it keeps an exam fair

- Questions reach a student only after they start; correct answers are in a table students can never read.
- The first mark is final: the database refuses any change. The deadline is kept on the server.
- Leaving the page for another tab or app is counted and shown to the examiner. Nothing is blocked.

## Templates

**Jagannath University A unit (2026-27):** 72 MCQ, 24 each from three subjects (Physics, Chemistry, then Mathematics or Biology), 1 mark each, 0.25 cut per wrong answer, 1 hour. Source: bdnews24, 12 Dec 2026 (https://bangla.bdnews24.com/bangladesh/xm2b687jnp). The article gives 72 questions, 24 per subject and the 0.25 cut but doesn't name the subjects, so the subject list follows the 2025-26 rule; change it in the exam settings if needed.

**Jagannath University A unit (2025-26):** 96 MCQ (Physics 32, Chemistry 32, Mathematics or Biology 32), 0.75 each, 0.25 cut, 1 hour. Prothom Alo, 22 Nov and 4 Dec 2025.

**Agri guccho:** 100 MCQ (English 10, Zoology 15, Botany 15, Physics 20, Chemistry 20, Mathematics 20), 1 mark each, 0.25 cut, 1 hour. No 2026-27 pattern was published yet, so this is the 2025-26 pattern: bdnews24, 24 Nov 2025 (https://bangla.bdnews24.com/campus/5923a47764cc); Prothom Alo (https://www.prothomalo.com/education/admission/50e3ceqp39).

**Hybrid:** not an official exam. A mixed template made for this app: Physics 25, Chemistry 25, Mathematics 20, Biology 20, English 10; 100 MCQ, 1 mark, 0.25 cut, 1 hour. Everything is editable.

**Negative marking:** each exam picks none, 20%, 25%, 33%, 50%, 100% or a custom amount. The percent is of one right answer's marks, so 25% on a 1-mark question cuts 0.25. A blank answer cuts nothing. Subjects, counts and optional subjects ("pick 1 of Mathematics or Biology") are editable per exam.

## First-time setup (already done for this project)

1. **Database.** In the Supabase project, open SQL Editor and run `supabase/schema.sql`, then `supabase/storage.sql`. All tables start with `ex_`, so they can live in a project that already has other tables. Running them again is safe.
2. **Keys.** In `js/config.js`, put the project URL and the publishable (anon) key from Supabase → Project Settings → API.
3. **Google sign-in** (only the Google account owner can do this):
   1. Go to https://console.cloud.google.com, create a project (any name, e.g. "Othoi").
   2. APIs & Services → OAuth consent screen: choose External, fill the app name and your email, add the scopes `email`, `profile`, `openid`, save. Then press **Publish app** so anyone can sign in (these basic scopes need no Google review).
   3. APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
      - Authorized JavaScript origins: the site address, e.g. `https://<your-github-name>.github.io` (and `http://localhost:8000` for testing).
      - Authorized redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`
   4. Copy the Client ID and Client secret into Supabase → Authentication → Sign In / Providers → Google, turn it on, save.
   5. Supabase → Authentication → URL Configuration: Site URL = the site address; add the same address (with `/**`) to Redirect URLs.
4. **Make yourself admin.** Sign in once on the site, then in SQL Editor run:
   ```sql
   update public.ex_profiles set is_admin = true
    where id = (select id from auth.users order by created_at limit 1);
   ```
   (or pick your row by its id from Authentication → Users).
5. **Host.** Any static host works. For GitHub Pages: push this folder to a repository, Settings → Pages → Deploy from branch → `main` / root. To test on your computer: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

