// The site's own words in English, for people who pick English in the menu.
// Only the site's menus, tabs, buttons and headings change. Questions, answers, names and anything people
// wrote stay as they are (each exam has its own English version for that).
export const lang = () => { try { return localStorage.getItem('othoi_lang') === 'en' ? 'en' : 'bn'; } catch { return 'bn'; } };
export function setLang(l) { try { localStorage.setItem('othoi_lang', l); } catch { /* private mode */ } location.reload(); }

const W = {
  // navigation and menu
  'লাইভ পরীক্ষা': 'Live exam', 'প্রশ্নব্যাংক': 'Question bank', 'প্রশ্ন দেখুন': 'View questions', 'পরীক্ষা দিন': 'Take exam', 'আরও বিকল্প': 'More options',
  'প্রশ্নপত্র ডাউনলোড (PDF)': 'Download paper (PDF)', 'উত্তর ও ব্যাখ্যাসহ ডাউনলোড (PDF)': 'Download with answers (PDF)', 'লিংক শেয়ার করুন': 'Share link',
  'লিখিত প্রশ্ন': 'Written questions', 'অধ্যায়ভিত্তিক পরীক্ষা': 'Chapter-wise exam', 'নিজের মতো পরীক্ষা': 'Custom exam', 'ভুলের খাতা': 'Mistakes', 'বিস্তারিত': 'Details',
  'প্রস্তুতি সেট': 'Practice sets', 'বিষয়': 'Subject', 'প্রশ্নসংখ্যা': 'Questions', 'প্রশ্নব্যাংকে ফিরুন': 'Back to the question bank',
  'হোম': 'Home', 'পরীক্ষা': 'Exams', 'কমিউনিটি': 'Community', 'অ্যাডমিন': 'Admin', 'মেনু': 'Menu', 'অনুশীলন': 'Practice', 'জয়েন': 'Join',
  'অগ্রগতি': 'Progress', 'মন্তব্য': 'Remarks', 'লিডারবোর্ড': 'Leaderboard', 'প্রশ্ন জিজ্ঞাসা': 'Ask a question', 'নতুন পরীক্ষা': 'New exam',
  'প্রশ্নব্যাংক': 'Question bank', 'সাইন ইন': 'Sign in', 'সাইন আউট': 'Sign out', 'লাইট': 'Light', 'ডার্ক': 'Dark', 'ফোনের মতো': 'Like phone',
  'লাইট মোড': 'Light mode', 'ডার্ক মোড': 'Dark mode', 'লাইট বা ডার্ক মোড': 'Light or dark mode', 'অ্যাপ হিসেবে বসান': 'Install as an app',
  'ভাষা': 'Language', 'রিপোর্ট বা অনুরোধ': 'Report or request', 'নোটিফিকেশন': 'Notifications', 'সব দেখুন': 'See all',
  // roles
  'মালিক': 'Owner', 'পরীক্ষক': 'Examiner', 'শিক্ষার্থী': 'Student', 'অতিথি': 'Guest', 'স্থগিত': 'Suspended', 'সবাই': 'Everyone',
  // admin panel
  'অ্যাপ ইনস্টল করুন': 'Install app', 'রিপোর্ট বা অনুরোধ': 'Report or request', 'সমস্যা জানান': 'Report a problem', 'প্রশ্ন চাই': 'Request questions',
  'শিক্ষার্থীর পাতা': 'Student page', 'সব শিক্ষার্থীকে মন্তব্য': 'Remark to all students', 'আবার দিতে দিন': 'Let them retake', 'উত্তরপত্র': 'Answer sheet',
  'পরীক্ষাগুলো': 'Exams', 'অনুশীলনগুলো': 'Practice tests', 'পাঠানো মন্তব্য': 'Remarks sent', 'রিপোর্টগুলো': 'Reports', 'সাম্প্রতিক কার্যকলাপ': 'Recent activity',
  'মন্তব্য পাঠান': 'Send remark', 'প্রিমিয়াম দিন': 'Give premium', 'প্রিমিয়াম আছে': 'Premium on', 'প্রিমিয়াম': 'Premium', 'উত্তর দিন': 'Reply', 'শেষ করুন': 'Mark done', 'আবার খুলুন': 'Reopen',
  'খোলা': 'Open', 'শেষ': 'Done', 'সব': 'All', 'সব দেখুন': 'See all', 'নোটিফিকেশন চালু করুন': 'Turn on notifications', 'পাঠান': 'Send', 'ফিরে যান': 'Back', 'অনুশীলন': 'Practice', 'গড়': 'Average',
  'CSV (সব নম্বর)': 'CSV (all marks)', 'আপনি প্রিমিয়াম সদস্য': 'You are a premium member', 'ভাষা': 'Language',
  'সারাংশ': 'Overview', 'মানুষ': 'People', 'অনুরোধ': 'Requests', 'নম্বর': 'Marks', 'নোটিশ': 'Notices', 'কার্যকলাপ': 'Activity',
  'সেটিংস': 'Settings', 'কার্যলিপি': 'Log', 'রিপোর্ট': 'Reports', 'মোট মানুষ': 'People in all', 'এখন চালু': 'Open now', 'জমা উত্তরপত্র': 'Answer sheets in',
  'গত ২৪ ঘণ্টায় শুরু': 'Started in 24 hours', 'মালিকের সেটিংস': "Owner's settings", 'প্রিমিয়াম দিন': 'Give premium', 'প্রিমিয়াম আছে': 'Premium on',
  'স্থগিত করুন': 'Suspend', 'চালু করুন': 'Turn on', 'বন্ধ করুন': 'Turn off', 'নাম বা ইমেইল': 'Name or email', 'নাম খুঁজুন': 'Search names',
  'সব': 'All', 'নতুন যোগ': 'Sign-ups', 'সাইটে আসা': 'Visits', 'এখনো কিছু নেই।': 'Nothing yet.', 'কেউ মেলেনি।': 'No one matched.',
  'শুধু আপনি (মালিক) এটা দেখতে পান।': 'Only you (the owner) can see this.', 'মন্তব্য পাঠান': 'Send a remark', 'মন্তব্য লিখুন': 'Write a remark',
  'সব শিক্ষার্থীকে মন্তব্য': 'Remark to all students', 'খোলা': 'Open', 'শেষ': 'Done', 'শেষ করুন': 'Mark done', 'আবার খুলুন': 'Open again',
  'সমস্যা': 'Problem', 'প্রশ্ন চাই': 'Question request', 'উত্তর দিন': 'Reply', 'শিক্ষার্থীর পাতা': "Student's page", 'আবার দিতে দিন': 'Let them sit again',
  'পরীক্ষাগুলো': 'Exams', 'অনুশীলনগুলো': 'Practice tests', 'পাঠানো মন্তব্য': 'Remarks sent', 'রিপোর্টগুলো': 'Reports', 'সাম্প্রতিক কার্যকলাপ': 'Recent activity',
  // common buttons and words
  'ফিরে যান': 'Back', 'পাঠান': 'Send', 'সেভ করুন': 'Save', 'সেভ হয়েছে': 'Saved', 'মুছে দিন': 'Delete', 'হ্যাঁ, মুছে দিন': 'Yes, delete',
  'হ্যাঁ': 'Yes', 'বাতিল': 'Cancel', 'বন্ধ': 'Close', 'ঠিক আছে': 'OK', 'খুলুন': 'Open', 'দেখুন': 'View', 'রিফ্রেশ': 'Refresh', 'আরও': 'More',
  'আরও দেখান': 'Show more', 'শুরু': 'Start', 'শুরু করুন': 'Start', 'পরীক্ষা শুরু': 'Start exam', 'জমা দিন': 'Submit', 'পরেরটি': 'Next',
  'ফলাফল': 'Results', 'উত্তরপত্র': 'Answer sheet', 'উত্তরমালা': 'Answer key', 'প্রশ্ন': 'Questions', 'শেয়ার': 'Share', 'লিংক কপি করুন': 'Copy link',
  'লিংক কপি হয়েছে': 'Link copied', 'সঠিক': 'Right', 'ভুল': 'Wrong', 'উত্তর নেই': 'No answer', 'সমাধান': 'Solution', 'সমাধান দিন': 'Solve',
  'নাম': 'Name', 'বিষয়': 'Subject', 'সময় (মিনিট)': 'Time (minutes)', 'পূর্ণমান': 'Full marks', 'প্রশ্নসংখ্যা': 'Questions', 'লাইভ': 'Live',
  'খসড়া': 'Draft', 'লোড হচ্ছে…': 'Loading…', 'লিখুন': 'Write', 'যোগ করুন': 'Add', 'সরান': 'Remove', 'বদলে দিন': 'Change',
  'PDF ডাউনলোড': 'Download PDF', 'উত্তরসহ PDF': 'PDF with answers', 'PDF / প্রিন্ট': 'PDF / print', 'স্বাগতম': 'Welcome', 'আপনার জন্য': 'For you',
  'দুর্বল অধ্যায়': 'Weak chapters', 'ভুলের খাতা': 'Mistake notebook', 'সাম্প্রতিক পরীক্ষা': 'Recent exams', 'সব পরীক্ষা': 'All exams',
  'Disha AI আপনার জন্য আসল পরীক্ষার মতো পূর্ণ প্রশ্নপত্র বানায়': 'Disha AI makes you a full paper in the real exam pattern', 'Disha AI প্রশ্নপত্র': 'Disha AI paper', 'Disha AI-এর প্রশ্ন': 'Disha AI question', 'বদলে নতুন': 'Make another', 'পূর্ণ মডেল টেস্ট': 'Full model test',
  'আসল পরীক্ষার মতো পূর্ণ প্রশ্নপত্র, প্রশ্নব্যাংকের আসল প্রশ্ন থেকে আপনার জন্য বেছে বানানো।': 'A full paper like the real exam, picked for you from real questions in the bank.',
  'আমার পরীক্ষা': 'My exams', 'দ্রুত পরীক্ষা': 'Quick test', 'নিজের মতো পরীক্ষা': 'Custom test', 'বিশ্ববিদ্যালয়': 'University',
  'মেধাতালিকা': 'Merit list', 'এই সপ্তাহ': 'This week', 'এই মাস': 'This month', 'সব সময়': 'All time', 'সর্বোচ্চ': 'Highest', 'গড়': 'Average',
  'অংশ নিয়েছে': 'Took part', 'জমা দিয়েছে': 'Submitted', 'ট্যাব বদলেছে': 'Switched tabs', 'খাতা দেখুন': 'Mark scripts', 'প্রশ্ন ল্যাব': 'Question lab',
  'পরীক্ষার কোড বা লিংক': 'Exam code or link', 'পরীক্ষায় যান': 'Go to the exam', 'নতুন কমিউনিটি': 'New community', 'নতুন চ্যানেল': 'New channel',
  'সদস্য দেখুন': 'Members', 'নোটিফিকেশন চালু করুন': 'Turn on notifications', 'Google দিয়ে চালিয়ে যান': 'Continue with Google',
  'পদার্থবিজ্ঞান': 'Physics', 'রসায়ন': 'Chemistry', 'জীববিজ্ঞান': 'Biology', 'উচ্চতর গণিত': 'Higher Math', 'গণিত': 'Math', 'ইংরেজি': 'English', 'বাংলা': 'Bangla',
  'সাধারণ জ্ঞান': 'General knowledge', 'মডেল টেস্ট': 'Model test', 'প্রিমিয়াম': 'Premium',
  // 8.7.0: palette, question reports, result extras, chapter heatmap
  'পার্সেন্টাইল': 'Percentile', 'ভুলে কাটা': 'Lost to wrong answers', 'ভুল জানান': 'Report', 'জানানো হয়েছে': 'Reported', 'অধ্যায় হিটম্যাপ': 'Chapter heatmap', 'প্রশ্নে ভুল': 'Question reports',
};
// Words that start a longer label, like "← ফলাফল".
const PREFIX = [['← ', '← ']];

const SKIP = 'script,style,textarea,input,.qtext,.opts,.opt,.qimg,.katex,.pdf-sheet,.pre,[data-noi18n],[contenteditable]';
const tr = s => {
  const t = s.trim();
  if (!t) return null;
  if (W[t]) return s.replace(t, W[t]);
  for (const [p] of PREFIX) if (t.startsWith(p) && W[t.slice(p.length)]) return s.replace(t, p + W[t.slice(p.length)]);
  return null;
};
function walk(root) {
  if (root.nodeType === 3) { const p = root.parentElement; if (p && !p.closest(SKIP)) { const v = tr(root.nodeValue); if (v != null) root.nodeValue = v; } return; }
  if (root.nodeType !== 1 || root.closest?.(SKIP)) return;
  for (const a of ['placeholder', 'aria-label', 'title']) { const v = root.getAttribute?.(a); if (v) { const n = tr(v); if (n != null) root.setAttribute(a, n); } }
  if (root.tagName === 'OPTION') { const v = tr(root.textContent); if (v != null) root.textContent = v; return; }
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n = it.nextNode();
  while (n) {
    if (n.nodeType === 1) {
      if (n.closest(SKIP) && n.tagName !== 'OPTION') { n = nextOutside(it, n); continue; }
      for (const a of ['placeholder', 'aria-label', 'title']) { const v = n.getAttribute(a); if (v) { const x = tr(v); if (x != null) n.setAttribute(a, x); } }
    } else if (!n.parentElement?.closest(SKIP) || n.parentElement?.tagName === 'OPTION') { const v = tr(n.nodeValue); if (v != null) n.nodeValue = v; }
    n = it.nextNode();
  }
}
function nextOutside(it, el) { let n = it.nextNode(); while (n && el.contains(n)) n = it.nextNode(); return n; }

export function startEnglish() {
  if (lang() !== 'en') return;
  document.documentElement.lang = 'en';
  const go = () => {
    walk(document.body);
    new MutationObserver(list => { for (const m of list) { if (m.type === 'characterData') walk(m.target); else m.addedNodes.forEach(walk); } })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
}
