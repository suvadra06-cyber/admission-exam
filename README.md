# Admission OMR: university admission mock exams

A small web app where students sign in with Google and sit a timed mock admission test on a virtual OMR sheet. An admin uploads a question paper as JPG, PNG or PDF, and the app turns it into questions with OMR bubbles.

## What it does

- **Google sign-in** through Supabase Auth.
- **Exam styles:** Jagannath University A unit and the Agri guccho (combined agricultural universities) test, with their time, marks and negative marking built in. Every number can be changed per exam.
- **Upload to OMR sheet:** the admin page reads a PDF's text layer, or reads photos and scanned pages with OCR (Bangla and English), finds the questions, the four options, subject headings and any answer key, and cuts a picture of each question from the paper so formulas and figures look right. The admin checks and fixes everything before publishing.
- **Answers lock:** once a bubble is filled it cannot be changed. The database refuses any change, not just the page, and refuses answers after the time ends.
- **Result page:** score with negative marking, right/wrong/not answered, subject-wise marks, rank among everyone who sat the exam, and the answer sheet with correct answers and explanations.

Everything runs on free tools: static pages (GitHub Pages works), Supabase free plan, pdf.js and Tesseract.js in the browser.

## Your setup (already filled in)

- Database: the Supabase project `admission-exam` (`momqgnhkbgkcgirhltmj`, free plan, organization "Admission OMR"). The exam tables, functions and the `exam-images` bucket are in place, and `js/config.js` has its URL and publishable key.
- Code: https://github.com/suvadra06-cyber/admission-exam (private).
- Site address once Pages is on: https://suvadra06-cyber.github.io/admission-exam/

Left for the account owner:
1. **Turn on the site.** GitHub's free plan only hosts public repositories. In the repository: Settings → General → Danger Zone → Change visibility → Public. Then Settings → Pages → Source: Deploy from a branch → `main`, folder `/ (root)` → Save. The site appears at the address above after a minute or two. (The code holds only the publishable key, which is meant to be public.)
2. **Google sign-in key** (step 3 below), with these values:
   - Authorized JavaScript origin: `https://suvadra06-cyber.github.io`
   - Authorized redirect URI: `https://momqgnhkbgkcgirhltmj.supabase.co/auth/v1/callback`
3. **Supabase:** in the admission-exam project, Authentication → Sign In / Providers → Google: paste the Client ID and secret, turn it on. Authentication → URL Configuration → Redirect URLs → add `https://suvadra06-cyber.github.io/admission-exam/**`.
4. Sign in once on the site, then tell Claude so it can make your account admin (or run the SQL in step 4 below).

## Roles

- **Owner:** suvadra06@gmail.com. Set in `ex_settings`, so the first sign-in with that Google account becomes the owner. Nobody can remove, demote, suspend or edit the owner. Only the owner adds or removes admins and changes owner settings.
- **Admin:** uses the Admin panel (`panel.html`): people (search, change role, suspend with a reason), examiner requests, every exam (open, close, edit), notices on the home page, and the activity log.
- **Examiner:** uploads a question paper (JPG or PDF), checks the questions, sets the answers and marking, opens the exam and sees each examinee's marks (`admin.html`, "My exams"). An examiner sees only their own exams and answer keys.
- **Examinee:** takes open exams on the OMR sheet. Everyone starts as an examinee. "Sign in as Examiner" sends an examiner request, which the owner or an admin approves (the owner can turn approval off).

All of this is enforced in the database (row-level security and functions in `supabase/update-2.sql`), not just hidden in the page.

## Templates

**Jagannath University A unit (2026-27):** 72 MCQ, 24 each from three subjects (Physics, Chemistry, then Mathematics or Biology), 1 mark each, 0.25 cut per wrong answer, 1 hour. Source: bdnews24, 12 Dec 2026 (https://bangla.bdnews24.com/bangladesh/xm2b687jnp). The article gives 72 questions, 24 per subject and the 0.25 cut but doesn't name the subjects, so the subject list follows the 2025-26 rule; change it in the exam settings if needed.

**Jagannath University A unit (2025-26):** 96 MCQ (Physics 32, Chemistry 32, Mathematics or Biology 32), 0.75 each, 0.25 cut, 1 hour. Prothom Alo, 22 Nov and 4 Dec 2025.

**Agri guccho:** 100 MCQ (English 10, Zoology 15, Botany 15, Physics 20, Chemistry 20, Mathematics 20), 1 mark each, 0.25 cut, 1 hour. No 2026-27 pattern was published yet, so this is the 2025-26 pattern: bdnews24, 24 Nov 2025 (https://bangla.bdnews24.com/campus/5923a47764cc); Prothom Alo (https://www.prothomalo.com/education/admission/50e3ceqp39).

**Hybrid:** not an official exam. A mixed template made for this app: Physics 25, Chemistry 25, Mathematics 20, Biology 20, English 10; 100 MCQ, 1 mark, 0.25 cut, 1 hour. Everything is editable.

**Negative marking:** each exam picks none, 20%, 25%, 33%, 50%, 100% or a custom amount. The percent is of one right answer's marks, so 25% on a 1-mark question cuts 0.25. A blank answer cuts nothing. Subjects, counts and optional subjects ("pick 1 of Mathematics or Biology") are editable per exam.

## AI helper

OCR is free and runs on the phone, but it misreads Bangla and can't copy figures. The AI helper fixes that with Google Gemini:

- **AI reading** (step 1, "Reading" menu): sends each page to Gemini, which copies every question word for word with its উদ্দীপক, options and answer. Each figure is cut from the paper exactly, and Gemini also redraws it, so you can pick either.
- **Fix with AI** (on each question): re-reads one question that OCR got wrong, from its picture.
- **AI helper card**: writes new questions from a request or a উদ্দীপক, and writes short explanations.
- **Admin panel → AI helper**: house rules, daily limits and notes the AI reads.

The server part is the Edge Function `supabase/functions/ai-helper` (verify JWT on). It needs one secret, `GEMINI_API_KEY`, a free key from aistudio.google.com, pasted by the owner in Supabase → Edge Functions → Secrets. Optional `GEMINI_MODEL` (comma list) changes which models it tries. Pages sent to the free Gemini tier may be used by Google to improve its models.

## Files

- `index.html`, `exam.html`, `result.html`, `admin.html` (examiner), `panel.html` (admin panel): the pages.
- `js/`: `common.js` (Supabase client, helpers), `home.js`, `exam.js`, `result.js`, `admin.js`, and the paper reader: `reader.js` (PDF/photo → lines), `layout.js` (two-column detection), `parser.js` (lines → questions).
- `supabase/schema.sql`: tables, security rules and functions. `supabase/storage.sql`: the picture bucket. `supabase/update-2.sql`: roles, admin panel, templates. `supabase/update-3.sql`: AI helper limits and notes. Run them in that order in the Supabase SQL editor; each can be run again safely.

## Setup

1. **Database.** In the Supabase project, open SQL Editor and run `supabase/schema.sql`, then `supabase/storage.sql`. All tables start with `ex_`, so they can live in a project that already has other tables. Running them again is safe.
2. **Keys.** In `js/config.js`, put the project URL and the publishable (anon) key from Supabase → Project Settings → API.
3. **Google sign-in** (only the Google account owner can do this):
   1. Go to https://console.cloud.google.com, create a project (any name, e.g. "Admission OMR").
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

## Making an exam

1. Admin → pick the format → Create.
2. Upload the paper (several photos in order, or a PDF). Two-column papers are handled.
3. Check each question: number, subject, text, options, the right answer (radio), the picture. Yellow cards need a look. Paste or tap the answer key if the paper had none.
4. Save all → Publish. Signed-in users then see it on the home page.

If you change the key or the marking after people have submitted, the app works out every score again.

## How the lock works

- Questions only reach a student after they start, and only for the subjects they chose. Correct answers are in a separate table students can never read.
- Answers are saved through one database function that only inserts. A second click returns the first answer; a database trigger refuses any update, even from the owner's dashboard.
- The deadline is kept on the server (with 10 seconds of grace for slow networks), so changing the phone's clock or the page doesn't add time.

## Install as an app
The site has a web app manifest (`manifest.webmanifest`), icons in `icons/` and a small service worker (`sw.js`).
On Android Chrome, tap **Install app** in the top bar, or the browser menu > **Add to Home screen** / **Install app**.
The service worker only caches this site's own files (network first); sign-in, database and AI calls are never cached.
When you change files, bump `CACHE` in `sw.js` (for example `admission-omr-v2`) so phones drop old copies.

## Automatic upload (v4)

Uploading a paper in **Automatic** mode runs four steps on its own:

1. Each page goes to Google Gemini as soon as it opens (two pages at a time). Gemini copies every question word for word into the template (উদ্দীপক, question, four options), writes formulas in LaTeX (`$v^2 = u^2 + 2as$`, `$\ce{H2SO4}$`), finds each figure and describes it; the figure itself is cut from the paper.
2. The free OCR reads the same pages and every question is cross-checked. Where the two disagree, Gemini looks again at that question with both readings.
3. Questions with no solution on the paper get one from Gemini in the examiner's note style (এখানে, আমরা জানি, one step per line).
4. Every question is kept, even more than the format needs, and numbered 1, 2, 3… in paper order. Untick the ones you don't want and press **Remove unticked**.

**Fix with AI** and **Draw figure with AI** on each question are a second check. Formulas are shown with KaTeX.
**Printable PDF** (print.html) lays the saved paper out in two columns with the answer key and solutions; "Save as PDF" uses the browser's print dialog.
On a laptop the exam page shows a paper-style OMR sheet beside the questions (with a "Bigger OMR sheet" button); phones keep the one-column layout.
