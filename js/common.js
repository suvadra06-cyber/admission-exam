import { createClient } from './vendor/supabase-2.121.0.mjs';   // kept in this site, so pages never wait on an outside server
import { SUPABASE_URL, SUPABASE_KEY, APP_NAME } from './config.js';
import { pushRow, pushResync, pushForget, installNudge, installNow, standalone } from './push.js';
import { lang, setLang, startEnglish } from './lang.js';
export { lang };
startEnglish();
export const APP_VERSION = '9.2.0';   // shown beside the name, so anyone can see which version the phone runs

// The new look is on for everyone now (9.2.0). The old preview switch is cleared from phones that had it.
export const PREVIEW = true;
try { localStorage.removeItem('nk_preview'); } catch { /* private mode */ }
export const isPreview = () => PREVIEW;

// Which parts of the site get used: each feature counts once per visit per person (admins see the totals).
let trackOn = false; const trackQ = new Set();
export function track(feature) {
  if (!feature) return;
  try { const k = `nk_t_${feature}`; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { /* private mode */ }
  if (!trackOn) { trackQ.add(feature); return; }
  sb?.rpc('ex_track', { p_feature: String(feature).slice(0, 40) }).then(() => {}, () => {});
}
function trackStart() { if (trackOn) return; trackOn = true; const q = [...trackQ]; trackQ.clear(); q.forEach(f => sb.rpc('ex_track', { p_feature: f }).then(() => {}, () => {})); }

// Facebook, Messenger and Instagram open links in their own browser, where Google does not allow signing in.
export const inAppBrowser = () => /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|Line\/|; wv\)/i.test(navigator.userAgent || '');
export function outsideLink(url = location.href) {
  const u = new URL(url);
  return /Android/i.test(navigator.userAgent || '') ? `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u.href)};end` : u.href;
}

export const configured = !SUPABASE_URL.startsWith('YOUR_');
// Renewing the sign-in gives up after 10 s on a stalled mobile connection, so the library keeps the person signed in
// and the page offers Try again, instead of waiting for ever. Other calls (Disha AI can take long) are left as they are.
function authFetch(url, opts = {}) {
  if (!String(url).includes('/auth/v1/') || opts.signal || typeof AbortSignal?.timeout !== 'function') return fetch(url, opts);
  return fetch(url, { ...opts, signal: AbortSignal.timeout(10000) });
}
export const sb = globalThis.__MOCK_SB__ || (configured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, detectSessionInUrl: true }, global: { fetch: authFetch } })
  : null);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  if ((tag === 'button' || tag === 'a') && el.childNodes.length === 1 && el.firstChild.nodeType === 3) addIcon(el, el.textContent);
  return el;
}

// One line-icon set for the whole site. A button whose label is known gets its icon by itself,
// so the same action looks the same on every page.
const LABEL_ICON = [
  [/^(মুছে দিন|মুছুন|অ্যাকাউন্ট মুছুন|টিক ছাড়া)/, 'trash'], [/^(সেভ|বসান$|হয়েছে$|ঠিক আছে$|আবার চালু|চালু করুন|অনুমোদন)/, 'check'], [/^(\+|যোগ করুন|প্রথম|বিষয় যোগ|একটি প্রশ্ন যোগ)/, 'plus'],
  [/^(খুলুন|দেখুন|পরীক্ষার্থীর চোখে|পরীক্ষার পাতা|দেখান|শিক্ষার্থীদের দেখান)/, 'eye'], [/^(লুকান|শিক্ষার্থীদের থেকে)/, 'eyeoff'], [/লিংক কপি|^কপি/, 'copy'], [/^(গ্রুপে|শেয়ার|পাঠান|প্রকাশ করুন|জমা দিন|মন্তব্য পাঠান)/, 'send'],
  [/^(ফলাফল|ফল)/, 'chart'], [/^(PDF|র‍্যাঙ্কশিট)/, 'print'], [/^CSV/, 'download'], [/^(প্রশ্ন ল্যাব)/, 'flask'], [/^(আপলোড|ফাইল|সাইটের)/, 'upload'], [/^(ছবি$|ছবি \/|ছবি দিন|ছবি তুলুন)/, 'camera'],
  [/AI|সেরা সেট/, 'spark'], [/^(উত্তরমালা|উত্তরপত্রে)/, 'key'], [/^(হাতে লিখুন|নিজে লিখুন|লিখুন)/, 'pen'], [/^(ব্যাংক থেকে|প্রশ্নব্যাংক)/, 'bank'], [/^(নোট থেকে)/, 'note'], [/^(বদলে নতুন|আবার|রিফ্রেশ|নতুন পরীক্ষা|ফেরান|র‍্যান্ডম)/, 'redo'],
  [/^(সেটিংস)/, 'gear'], [/^প্রশ্ন$/, 'list'], [/^(ত্রুটি)/, 'alert'], [/^(বন্ধ করুন|থামান|স্থগিত|বাতিল)/, 'stop'], [/^(শুরু|পরীক্ষা শুরু|চালিয়ে)/, 'play'], [/^(জয়েন)/, 'join'], [/^(পূর্ণ সেট|বিশ্ববিদ্যালয়)/, 'uni'],
  [/^(দ্রুত)/, 'bolt'], [/^(নিজের মতো|অধ্যায়)/, 'sliders'], [/^(ভুলের খাতা|ভুলগুলো)/, 'notebook'], [/^(আরও কঠিন)/, 'up'], [/চিত্র/, 'shape'], [/^(খাতা দেখুন|খাতা)/, 'pen'], [/^(মন্তব্য)/, 'chat'], [/^(১, ২)/, 'list'],
  [/^(সারাংশ|অগ্রগতি)/, 'chart'], [/^(লিডারবোর্ড)/, 'trophy'], [/মুছুন$/, 'trash'], [/^নোটিফিকেশন/, 'bell'], [/ছাড়ুন$/, 'out'], [/^(সমাধান দিন)/, 'spark'], [/^(সব আনুন)/, 'download'], [/^(মানুষ|সদস্য)/, 'people'], [/^(অনুরোধ)/, 'user'], [/^(পরীক্ষা$)/, 'grid'], [/^(নোটিশ|ঘোষণা)/, 'bell'], [/^(কার্যলিপি)/, 'clock'], [/^(নম্বর)/, 'chart'], [/^(ব্র্যান্ড)/, 'crown'], [/^(উত্তরপত্র$)/, 'eye'], [/^(তৈরি করুন)/, 'check'],
];
function addIcon(el, text) {
  if (!/\b(btn|more-item|way|tab|sheet-item)\b/.test(el.className) || el.classList.contains('noicon') || el.closest?.('.seg')) return;
  const name = LABEL_ICON.find(([re]) => re.test(text.trim()))?.[1];
  if (name) { const t = document.createElement('span'); t.textContent = text.replace(/^\s*\+\s*/, ''); el.replaceChildren(icon(name), t); }
}
// Change a button's words without losing its icon.
export function setLabel(el, text) { const t = el.querySelector(':scope > span:not(.n)'); if (t) t.textContent = text; else { el.textContent = text; addIcon(el, text); } }

export const BN = ['ক', 'খ', 'গ', 'ঘ', 'ঙ'];
export const EN = ['A', 'B', 'C', 'D', 'E'];
// A question has four options, or five on papers that print a fifth.
export const fit = o => { const x = [...(o || [])].slice(0, 5).map(v => v || ''); while (x.length < 4) x.push(''); return x; };
export const labelsFor = style => (style === 'en' ? EN : BN);

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const EN_UI = lang() === 'en';
export const bnNum = n => EN_UI ? String(n) : String(n).replace(/[0-9]/g, d => BN_DIGITS[d]);

export function fmtMarks(x) {
  const n = Number(x);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}

export function toast(msg, kind = '') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.replaceChildren(t);   // one message at a time
  setTimeout(() => t.classList.add('gone'), 3200);
  setTimeout(() => t.remove(), 3800);
}

// Messages the database sends to people taking or setting exams, in Bangla.
const DB_TEXT = [
  [/exam link is not open/i, 'এই লিংকের পরীক্ষা খোলা নেই।'], [/exam is closed|not open/i, 'এই পরীক্ষা এখন বন্ধ।'],
  [/browser has already submitted/i, 'এই ব্রাউজার থেকে পরীক্ষাটি একবার দেওয়া হয়েছে।'], [/not started yet/i, 'পরীক্ষা এখনো শুরু হয়নি।'], [/live exam is over/i, 'লাইভ পরীক্ষা শেষ।'], [/result opens when/i, 'লাইভ পরীক্ষা শেষ হলে ফল দেখা যাবে।'],
  [/only members of the community/i, 'এই পরীক্ষা শুধু কমিউনিটির সদস্যদের জন্য।'], [/invite link is not valid/i, 'আমন্ত্রণ লিংকটি ঠিক নয়।'], [/guest has no account/i, 'অতিথির অ্যাকাউন্ট নেই, তাই মন্তব্য পাঠানো যায় না।'], [/already has 6 pages/i, 'সময় শেষ, বা ৬টি পাতা দেওয়া হয়ে গেছে।'], [/marks must be/i, 'নম্বর পূর্ণমানের মধ্যে দিন।'], [/premium only/i, 'এটি প্রিমিয়াম সুবিধা।'], [/please write your name/i, 'আপনার নাম লিখুন।'],
  [/please sign in|sign in first/i, 'আগে সাইন ইন করুন।'], [/account is suspended/i, 'অ্যাকাউন্টটি স্থগিত।'], [/exam is full/i, 'এই পরীক্ষায় আর জায়গা নেই।'],
  [/already submitted/i, 'আগেই জমা দেওয়া হয়েছে।'], [/browser could not be recognised/i, 'এই ব্রাউজারটি চেনা যায়নি। যে ব্রাউজারে পরীক্ষা শুরু করেছিলেন, সেখান থেকে খুলুন।'], [/time is over/i, 'সময় শেষ।'], [/attempt not found/i, 'উত্তরপত্রটি পাওয়া যায়নি।'],
  [/please choose/i, 'ঐচ্ছিক বিষয় বেছে নিন।'], [/not your exam/i, 'এটি আপনার পরীক্ষা নয়।'], [/failed to fetch|networkerror|load failed|network: |timed out|timeout|aborted/i, 'ইন্টারনেট সংযোগ দেখুন।'],
  [/daily limit|today's limit|AI papers today/i, 'আজকের AI ব্যবহারের সীমা শেষ। রাত ১২টার পর আবার পারবেন।'], [/free limit is used up/i, 'Disha AI এখন ব্যস্ত। একটু পরে চেষ্টা করুন।'],
  [/Gemini model is busy/i, 'Disha AI এখন ব্যস্ত। একটু পরে আবার চেষ্টা হচ্ছে।'], [/no Gemini key/i, 'Disha AI এখনো চালু হয়নি।'],
];
export const rawError = e => (e && (e.message || e.error_description || e.msg)) || String(e);
export function errText(e) {
  const t = rawError(e);
  return DB_TEXT.find(([re]) => re.test(t))?.[1] || t.replace(/(google )?gemini[\w.-]*/gi, 'Disha AI');
}

// If reading the sign-in takes too long (slow network, a stuck token refresh), stop waiting
// and show a way out instead of a spinner that never ends.
const SLOW_MS = 12000;
export async function getUser() {
  if (!sb) return null;
  const t = setTimeout(stuckNote, SLOW_MS);
  try {
    const { data, error } = await sb.auth.getSession();
    if (data.session) { try { sessionStorage.removeItem('nk_slow'); } catch { /* private mode */ } return data.session.user; }
    // The sign-in is still saved on the phone but could not be renewed because the internet dropped:
    // say so with Try again, rather than showing the signed-out screen as if the person had been logged out.
    if (error && (error.name === 'AuthRetryableFetchError' || error.status === 0)) throw new Error('network: sign-in could not be renewed');
    return null;
  } finally { clearTimeout(t); }
}
// Slow the first time: only Try again, since it is almost always the internet. Signing out is offered only
// if the same tab has stalled twice in a row, as a last way out of a sign-in saved wrongly on the phone.
function stuckNote() {
  if (document.getElementById('stuck-note')) return;
  let times = 1;
  try { times = Number(sessionStorage.getItem('nk_slow') || 0) + 1; sessionStorage.setItem('nk_slow', String(times)); } catch { /* private mode */ }
  const box = h('div', { class: 'card warn', id: 'stuck-note', style: 'margin:16px' },
    h('b', {}, 'লোড হতে বেশি সময় লাগছে। '), 'ইন্টারনেট ধীর মনে হচ্ছে। একটু পরে আবার চেষ্টা করুন।',
    h('div', { class: 'row', style: 'margin-top:10px;gap:8px' },
      h('button', { class: 'btn small', onclick: () => location.reload() }, 'আবার চেষ্টা করুন'),
      times >= 3 && h('button', { class: 'btn small ghost', onclick: () => {
        try { Object.keys(localStorage).filter(k => k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); sessionStorage.removeItem('nk_slow'); } catch { /* private mode */ }
        location.replace('index.html');
      } }, 'সাইন আউট করে আবার ঢুকুন')));
  (document.getElementById('app') || document.body).prepend(box);
}
// A page that could not open: a plain message with a way to try again, never a blank page or a bare code error.
// The technical text stays small underneath, so a student can send a screenshot of it.
export function pageFailed(e) {
  console.error(e);
  const app = document.getElementById('app') || document.body;
  document.body.classList.remove('in-exam');
  const en = lang() === 'en';
  app.replaceChildren(h('div', { class: 'card warn center', style: 'margin:16px' },
    h('b', {}, en ? 'This page could not open.' : 'পাতাটি খোলা যায়নি।'),
    h('p', { class: 'muted' }, en ? 'Check the internet and try again. Your saved answers are kept.' : 'ইন্টারনেট দেখে আবার চেষ্টা করুন। আপনার দেওয়া উত্তর রাখা আছে।'),
    h('div', { class: 'row', style: 'justify-content:center;gap:8px' },
      h('button', { class: 'btn', onclick: () => location.reload() }, en ? 'Try again' : 'আবার চেষ্টা করুন'),
      h('a', { class: 'btn ghost', href: 'index.html' }, en ? 'Home' : 'হোম')),
    h('p', { class: 'small muted', style: 'margin-top:8px' }, errText(e))));
}

// Any page whose start-up fails shows the problem instead of spinning for ever.
addEventListener('unhandledrejection', ev => {
  const app = document.getElementById('app');
  if (app && app.querySelector(':scope > .center > .spin')) pageFailed(ev.reason);
});

// Roles: owner > admin > examiner > examinee
export const ROLE_NAME = { owner: 'প্রতিষ্ঠাতা', admin: 'অ্যাডমিন', examiner: 'পরীক্ষক', examinee: 'শিক্ষার্থী' };
export const isAdmin = p => !!p && !p.suspended && (p.role === 'owner' || p.role === 'admin' || (!p.role && p.is_admin));
export const isExaminer = p => !!p && !p.suspended && (isAdmin(p) || p.role === 'examiner');

export async function getProfile(user) {
  if (!user) return null;
  const t = setTimeout(stuckNote, SLOW_MS);
  const { data } = await Promise.resolve(sb.from('ex_profiles').select('*').eq('id', user.id).maybeSingle()).finally(() => clearTimeout(t));
  if (data) return await applySignInChoice(data);
  return data;
}

// The person picked "Sign in as Examiner" before going to Google:
// once they are back, send the examiner request (or skip if they already are one).
async function applySignInChoice(p) {
  const want = localStorage.getItem('ex_signin_as');
  if (!want) return p;
  localStorage.removeItem('ex_signin_as');
  if (want !== 'examiner' || p.role !== 'examinee' || p.suspended) return p;
  if (p.requested_role) return p;
  const { data, error } = await sb.rpc('ex_choose_role', { p_role: 'examiner' });
  if (error) { toast(errText(error), 'bad'); return p; }
  if (data === 'examiner') { toast('আপনি এখন পরীক্ষক।', 'good'); return { ...p, role: 'examiner', onboarded: true }; }
  toast('পরীক্ষক হওয়ার অনুরোধ পাঠানো হয়েছে।', 'good');
  return { ...p, onboarded: true, requested_role: 'examiner', requested_at: new Date().toISOString() };
}

// Google sign-in. First Google's own small account picker over the page (no browser bar, names this site),
// then, if that can't show here, the full Google page as before.
const GOOGLE_CLIENT_ID = '369607119279-utjmck42n0522qfiua6f6jccgcl24m97.apps.googleusercontent.com';
let gisLoad = null, gisBusy = false, gisTried = false;
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return gisLoad ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { gisLoad = null; rej(new Error('gis')); };
    document.head.append(s);
    setTimeout(() => rej(new Error('gis timeout')), 8000);
  });
}
async function sha256hex(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
// 'ok' signed in, 'cancel' the person closed the picker, 'fallback' it couldn't show
function googlePopup() {
  return new Promise(async resolve => {
    let done = false; const end = v => { if (!done) { done = true; gisBusy = false; resolve(v); } };
    try { await loadGis(); } catch { return end('fallback'); }
    const raw = crypto.randomUUID() + crypto.randomUUID();
    const nonce = await sha256hex(raw);
    gisBusy = true;
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID, nonce, context: 'signin', auto_select: false, cancel_on_tap_outside: true,
      use_fedcm_for_prompt: true, itp_support: true,
      callback: async ({ credential }) => {
        const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: credential, nonce: raw });
        if (error) { console.warn('id token sign-in', error); return end('fallback'); }
        end('ok');
      },
    });
    const t0 = Date.now();
    google.accounts.id.prompt(n => {
      if (n.isSkippedMoment?.()) {
        const r = n.getSkippedReason?.();
        // a close faster than a person could read it means the picker never really showed
        end((r === 'user_cancel' || r === 'tap_outside') && Date.now() - t0 > 1500 ? 'cancel' : 'fallback');
      } else if (n.isNotDisplayed?.()) end('nodisplay');
    });
    setTimeout(() => { if (!done) toast(lang() === 'en' ? 'No Google window? Tap the button again.' : 'Google এর ছোট উইন্ডো না এলে বোতামটি আবার চাপুন।'); }, 4000);
  });
}

export async function signIn(as) {
  if (PREVIEW && inAppBrowser()) { inAppSheet(); return; }
  if (as === 'examiner' || as === 'examinee') localStorage.setItem('ex_signin_as', as);
  else localStorage.removeItem('ex_signin_as');
  if (gisBusy) { try { google.accounts.id.cancel(); } catch {} gisBusy = false; }
  else if (!gisTried && localStorage.getItem('ex_gis_off') !== '1') {
    // the small picker is tried once per visit; a second tap always opens the full Google page
    gisTried = true;
    const r = await googlePopup().catch(() => 'fallback');
    if (r === 'nodisplay') { try { localStorage.setItem('ex_gis_off', '1'); } catch { /* private mode */ } }
    if (r === 'ok') { location.replace(location.href.split('#')[0]); return; }
    if (r === 'cancel') return;
  }
  const redirectTo = location.href.split('#')[0];
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
  if (error) toast(errText(error), 'bad');
}

function inAppSheet() {
  const en = lang() === 'en', ios = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const copy = async () => { try { await navigator.clipboard.writeText(location.href); toast(en ? 'Link copied' : 'লিংক কপি হয়েছে', 'good'); } catch { prompt('', location.href); } };
  sheet(h('div', { class: 'stack' }, h('h3', {}, en ? 'Open in Chrome to sign in' : 'সাইন ইন করতে Chrome-এ খুলুন'),
    h('p', { class: 'muted' }, en ? 'Google does not allow signing in inside the Messenger, Facebook or Instagram browser.' : 'Messenger, Facebook বা Instagram-এর ভেতরের ব্রাউজারে Google সাইন ইন করতে দেয় না।'),
    ios ? h('p', { class: 'small muted' }, en ? 'Tap ⋯ at the top, then Open in Safari.' : 'ওপরে ⋯ চাপুন, তারপর Open in Safari (বা ব্রাউজারে খুলুন)।')
      : h('a', { class: 'btn big', href: outsideLink() }, en ? 'Open in Chrome' : 'Chrome-এ খুলুন'),
    h('button', { class: 'btn ghost', onclick: copy }, en ? 'Copy link' : 'লিংক কপি করুন')));
}

export async function signOut() {
  await Promise.race([pushForget().catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
  try { ['nav_n', 'othoi_ping'].forEach(k => sessionStorage.removeItem(k)); } catch { /* private mode */ }
  await sb.auth.signOut({ scope: 'local' });   // local: signing out here must not sign the phone out too
  location.href = 'index.html';
}

// Install as an app: the menu row, and a bar at the bottom while the app is not installed (see push.js).
const installBtn = h('button', { class: 'sheet-item', onclick: () => installNow() });
if (typeof window !== 'undefined') {
  window.addEventListener('appinstalled', () => installBtn.classList.add('hidden'));
  setTimeout(() => { installBtn.append(icon('install'), h('span', {}, 'অ্যাপ ইনস্টল করুন')); if (standalone()) installBtn.classList.add('hidden'); }, 0);
  window.addEventListener('load', () => { if (!/(exam|check|print)\.html$/.test(location.pathname)) installNudge(); });
  if ('serviceWorker' in navigator) {
    // When a new version of the site takes over, reload once so the page runs the new code at once.
    // Never where someone may be in an exam or have unsaved work, so nobody loses their place.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const typing = [...document.querySelectorAll('textarea, input[type=text], [contenteditable=true]')].some(el => (el.value ?? el.textContent ?? '').trim());
      if (!hadController || reloaded || typing || /\/(exam|join|practice|papers|admin|bank|check|panel|doubt|community)(\.html)?$/.test(location.pathname)) return;
      reloaded = true; location.reload();
    });
    // updateViaCache none: the phone always asks the server for the newest sw.js, so an old build never sticks
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => reg.update()).catch(() => {}));
  }
}

// The Nirnayok mark (logo 15): ন, the first letter of নির্ণায়ক, whose headline runs on into a filled answer bubble. Same drawing as brand/logo.svg.
export const LOGO_SVG = '<svg aria-hidden="true" viewBox="0 0 48 48"><g transform="translate(0 -6)"><path d="M27.11 44H22.35Q22.15 42.57 21.77 41.11Q21.4 39.65 20.77 38.05Q20.14 36.45 19.15 35.45Q18.17 34.45 16.98 34.45Q15.82 34.45 15.24 35.19Q14.67 35.94 14.67 37.17Q14.67 38.12 14.84 39.04H10.21Q9.9 37.78 9.9 36.69Q9.9 34 11.57 32.13Q13.24 30.26 16.2 30.26Q20.34 30.26 22.35 34.31V24.99H8.31V21.19H29.69V24.99H27.11Z" style="fill:var(--logo-1,#5538d8)"/><path d="M6 21H33" style="stroke:var(--logo-1,#5538d8)" stroke-width="3.2" stroke-linecap="round"/><circle cx="39" cy="21" r="5.4" style="fill:var(--logo-2,#14a88a)"/><circle cx="37.6" cy="19.6" r="1.5" fill="#fff" opacity=".4"/></g></svg>';
export function logoMark(cls = 'logo') {
  const s = h('span', { class: cls });
  s.innerHTML = LOGO_SVG;
  return s;
}

// ---------------------------------------------------------------- light and dark
// Kept in this browser only: light, dark, or auto (as the phone has it). Every page's head sets it before drawing.
const THEMES = [['light', 'sun', 'লাইট'], ['dark', 'moon', 'ডার্ক'], ['auto', 'phone', 'সিস্টেম']];
const system = matchMedia('(prefers-color-scheme: dark)');
export const theme = () => { try { return localStorage.getItem('othoi_theme') || 'auto'; } catch { return 'auto'; } };
const isDark = () => document.documentElement.dataset.theme === 'dark';
function showTheme(t) {
  document.documentElement.dataset.theme = t === 'auto' ? (system.matches ? 'dark' : 'light') : t;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDark() ? '#121019' : '#faf9f7');
  $$('.theme-btn').forEach(b => b.replaceChildren(icon(isDark() ? 'sun' : 'moon')));
  $$('.side-theme').forEach(b => b.replaceChildren(icon(isDark() ? 'sun' : 'moon'), h('span', {}, isDark() ? 'লাইট মোড' : 'ডার্ক মোড')));
  $$('.theme-row button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
}
export function setTheme(t) { try { localStorage.setItem('othoi_theme', t); } catch { /* private mode */ } showTheme(t); }
system.addEventListener?.('change', () => theme() === 'auto' && showTheme('auto'));
window.addEventListener('storage', ev => ev.key === 'othoi_theme' && showTheme(theme()));   // other open tabs follow
const flip = () => setTheme(isDark() ? 'light' : 'dark');
export const themeButton = cls => h('button', { class: `theme-btn ${cls || ''}`, 'aria-label': 'লাইট বা ডার্ক মোড', onclick: flip }, icon(isDark() ? 'sun' : 'moon'));
const themeRow = () => h('div', { class: 'theme-row' }, h('div', { class: 'seg' }, ...THEMES.map(([k, ic, t]) => h('button', { class: theme() === k ? 'on' : '', dataset: { t: k }, onclick: () => setTheme(k) }, icon(ic), h('span', {}, t)))));

const ICONS = {
  flag: '<path d="M5.5 21V3.5M5.5 4h12l-2.5 4.25L17.5 12.5h-12"/>',
  nums: '<rect x="3.5" y="3.5" width="5" height="5" rx="1.2"/><rect x="9.5" y="3.5" width="5" height="5" rx="1.2"/><rect x="15.5" y="3.5" width="5" height="5" rx="1.2"/><rect x="3.5" y="9.5" width="5" height="5" rx="1.2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.2"/><rect x="15.5" y="9.5" width="5" height="5" rx="1.2"/><rect x="3.5" y="15.5" width="5" height="5" rx="1.2"/><rect x="9.5" y="15.5" width="5" height="5" rx="1.2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3"/><path d="M9 7h7M9 11h5"/>',
  join: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 12h8M12 8v8"/>',
  grid: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  bank: '<ellipse cx="12" cy="5.5" rx="8" ry="2.8"/><path d="M4 5.5v13c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8v-13"/><path d="M4 12c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.2 10"/>',
  out: '<path d="M14 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h8"/><path d="M10 12h10M17 8.5l3.5 3.5-3.5 3.5"/>',
  install: '<path d="M12 4v11M8 11.5l4 4 4-4"/><path d="M5 20h14"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z"/>',
  cap: '<path d="M12 5 2.5 9.5 12 14l9.5-4.5z"/><path d="M6.5 11.5V16c1.5 1.6 3.4 2.3 5.5 2.3s4-.7 5.5-2.3v-4.5M21.5 9.5V15"/>',
  pen: '<path d="M4 20l1-4.5L16.5 4a1.8 1.8 0 0 1 2.6 0l.9.9a1.8 1.8 0 0 1 0 2.6L8.5 19z"/><path d="M14.5 6l3.5 3.5"/>',
  bolt: '<path d="M13 3 5 13.5h6L10.5 21 19 10.5h-6z"/>',
  stack: '<path d="M12 3.5 3 8l9 4.5L21 8z"/><path d="M3 12.5l9 4.5 9-4.5"/><path d="M3 16.5 12 21l9-4.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  check: '<path d="M4.5 12.5l5 5L19.5 7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeoff: '<path d="M4 4l16 16M9.5 5.9A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6 7.7A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 3.5-.7"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  send: '<path d="M20.5 3.5 10 14M20.5 3.5 14 20.5l-4-6.5-6.5-4z"/>', chart: '<path d="M4 4v16h16"/><path d="M8 15l3.5-4 3 2.5L20 7.5"/>',
  print: '<path d="M7 8V3.5h10V8M7 17H4.5V10A2 2 0 0 1 6.5 8h11a2 2 0 0 1 2 2v7H17"/><path d="M7 14h10v6.5H7z"/>', download: '<path d="M12 4v11M8 11.5l4 4 4-4M5 20h14"/>', upload: '<path d="M12 16V5M8 8.5l4-4 4 4M5 20h14"/>',
  flask: '<path d="M9.5 3.5h5M10.5 3.5V10L5 18.5a1.5 1.5 0 0 0 1.3 2.2h11.4a1.5 1.5 0 0 0 1.3-2.2L13.5 10V3.5"/><path d="M7.8 14.5h8.4"/>',
  camera: '<path d="M4 7.5h3.5L9 5h6l1.5 2.5H20a1 1 0 0 1 1 1V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  key: '<circle cx="8" cy="15.5" r="4"/><path d="M11 12.5 20 3.5M16.5 7l2.5 2.5"/>', note: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8.5h5M9 12.5h7M9 16h5"/>', redo: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.5"/><path d="M20 4.5v5h-5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.7M12 18.5v2.7M2.8 12h2.7M18.5 12h2.7M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/>', stop: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/>', play: '<path d="M7.5 4.5v15l12-7.5z"/>',
  uni: '<path d="M12 3.5 3 8.5h18zM5 11.5v6M9.5 11.5v6M14.5 11.5v6M19 11.5v6M3 20.5h18"/>', sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  notebook: '<path d="M6.5 3.5H19v17H6.5zM6.5 3.5v17M4 7.5h2.5M4 12h2.5M4 16.5h2.5"/><path d="M10.5 9.5l4.5 4.5M15 9.5l-4.5 4.5"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', shape: '<circle cx="8" cy="15.5" r="5"/><path d="M12 11.5V4h8v8h-5"/>',
  chat: '<path d="M4 5h16v11.5h-9L6.5 20v-3.5H4z"/>', people: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.3a3.5 3.5 0 0 1 0 6.4M18 14.3a6.5 6.5 0 0 1 3.5 5.7"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>', crown: '<path d="M4 18.5 3 7.5l5 4 4-6.5 4 6.5 5-4-1 11z"/>',
  trophy: '<path d="M7.5 4h9v6a4.5 4.5 0 0 1-9 0zM7.5 5.5H4V7a3.5 3.5 0 0 0 3.5 3.5M16.5 5.5H20V7a3.5 3.5 0 0 1-3.5 3.5M12 14.5v3.5M8 20.5h8M9.5 18h5"/>', flame: '<path d="M12 3c.5 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2.5 1.5-3.5 2-5.5 1.5.8 2 2 2 3.5C12 10 12.5 6.5 12 3z"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>', hash: '<path d="M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h16M3.5 15h16"/>', help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.7 2.2c-.8.5-1.2 1-1.2 1.8M12 16.7v.1"/>',
  rotate: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4 9.5"/><path d="M4 4.5v5h5"/>', crop: '<path d="M7 2.5V17h14.5M2.5 7H17v14.5"/>', undo: '<path d="M8 5 3.5 9.5 8 14M3.5 9.5H14a5.5 5.5 0 0 1 0 11H9"/>', tick: '<path d="M4.5 12.5l5 5L19.5 7"/>', cross: '<path d="M6 6l12 12M18 6 6 18"/>', text: '<path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6"/>', eraser: '<path d="M8.5 19.5 3.5 14.5l10-10 7 7-8 8zM8.5 9.5l7 7M8.5 19.5h12"/>',
  spark: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/><path d="M19 16v4M17 18h4"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>', target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>', pin: '<path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  dots: '<circle cx="12" cy="5.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="18.5" r="1.3" fill="currentColor"/>',
};
// One start button; a tap on it shows the two versions, both the same colour. The one the student taps lights up and starts.
// opts: [{ label, run(btn) } or { label, href }]. With one option the start button runs it straight away.
export function startChoice(opts, { label = 'শুরু করুন', cls = '' } = {}) {
  opts = opts.filter(Boolean);
  const mk = (o, text, extra = '', ...pre) => {
    const pick = ev => { box.querySelectorAll('.vpick').forEach(x => x.classList.remove('picked')); if (ev) ev.currentTarget.classList.add('picked'); o.run?.(ev?.currentTarget); };
    return o.href ? h('a', { class: `btn ${cls} ${extra}`, href: o.href, onclick: pick }, ...pre, text) : h('button', { class: `btn ${cls} ${extra}`, onclick: pick }, ...pre, text);
  };
  const box = h('span', { class: 'start-choice' });
  if (opts.length === 1) { box.append(mk(opts[0], h('span', {}, label), '', icon('play'))); return box; }
  const start = h('button', { class: `btn ${cls}`, onclick: () => box.replaceChildren(...opts.map(o => mk(o, o.label, 'ghost vpick'))) }, icon('play'), h('span', {}, label));
  box.append(start);
  return box;
}
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ico');
  s.innerHTML = ICONS[name] || '';
  return s;
}

// Who is on the site now: a small ping when a page opens and every minute while it is on screen (admins see the list).
let beat = null;
function heartbeat(file) {
  const page = document.body.classList.contains('in-exam') ? 'exam' : file.replace(/\.html$/, '');
  const send = () => { if (document.visibilityState === 'visible') sb.rpc('ex_here', { p_page: beat.page }).then(() => {}, () => {}); };
  if (beat) { beat.page = page; return; }
  beat = { page };
  send();
  setInterval(send, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') send(); });
}

// Navigation, the way Orbi does it: a tab bar at the bottom on a phone, a rail at the side on a laptop.
// Everything that is not a main page sits in one menu sheet, which opens over the page wherever the page is scrolled.
export function renderTopbar(user, profile) {
  const bar = $('#topbar');
  if (!bar) return;
  bar.innerHTML = ''; document.body.classList.remove('has-back');
  const file = (f => (f && !f.includes('.') ? `${f}.html` : f || 'index.html'))(location.pathname.split('/').pop());   // Cloudflare serves /papers for papers.html
  // in the new look a paper's own pages (practice.html?uni=, ?set=, ?view=) belong to the Question Bank tab
  const qp = new URLSearchParams(location.search), paperPage = PREVIEW && file === 'practice.html' && !qp.get('mode') && !qp.get('challenge') && (qp.get('uni') || qp.get('set') || qp.get('view'));
  const here = paperPage ? 'papers.html' : { 'exam.html': 'join.html', 'result.html': 'index.html', 'print.html': 'admin.html', 'check.html': 'admin.html', 'bank.html': 'panel.html' }[file] || file;
  const name = profile?.full_name || user?.user_metadata?.full_name || 'আমি';
  const avatar = () => (user?.user_metadata?.avatar_url
    ? h('img', { class: 'avatar', src: user.user_metadata.avatar_url, alt: '', referrerpolicy: 'no-referrer' })
    : h('span', { class: 'avatar letter' }, (name.trim()[0] || '?').toUpperCase()));
  const brand = cls => h('a', { class: `brand ${cls}`, href: 'index.html', 'aria-label': APP_NAME }, logoMark('brand-logo'),
    h('span', { class: 'brand-name' }, APP_NAME), h('small', { class: 'ver' }, `v${APP_VERSION}`));

  // new look: the owner can walk round the site as a student sees it (index.html?view=student or ?as=student) until they go back to their own home
  const vq = new URLSearchParams(location.search);
  if (PREVIEW && isExaminer(profile)) {
    if (vq.get('view') === 'student' || vq.get('as') === 'student') sessionStorage.setItem('as_student', '1');
    else if (file === 'index.html' || file === '') sessionStorage.removeItem('as_student');
  }
  const peek = PREVIEW && isExaminer(profile) && sessionStorage.getItem('as_student') === '1';
  const ex = isExaminer(profile) && !peek;
  // Teachers get a teacher's menu: no practice, joining, progress or leaderboard, since they don't sit exams.
  const main = ex ? [
    ['index.html', 'home', 'হোম'], ['admin.html', 'grid', 'লাইভ পরীক্ষা'], ['community.html', 'people', 'কমিউনিটি'],
    isAdmin(profile) ? ['panel.html', 'shield', 'অ্যাডমিন'] : ['doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা'],
  ] : [
    [peek ? 'index.html?view=student' : 'index.html', 'home', 'হোম'], ['practice.html', 'book', 'অনুশীলন'], ['join.html', 'join', 'লাইভ পরীক্ষা'], ['me.html', 'chart', 'অগ্রগতি'],
  ];
  const more = !user ? [] : ex ? [
    ['me.html', 'user', 'প্রোফাইল'], ['admin.html?new=1', 'pen', 'নতুন পরীক্ষা'],
    isAdmin(profile) ? ['doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা'] : null,
    isAdmin(profile) ? ['bank.html', 'bank', 'প্রশ্নব্যাংক'] : null,
  ].filter(Boolean) : [
    PREVIEW ? ['papers.html', 'bank', 'প্রশ্নব্যাংক'] : null,   // new look: the question bank has its own page, opened from the menu and the home
    ['community.html', 'people', 'কমিউনিটি'], ['me.html#remarks', 'chat', 'মন্তব্য'], ['me.html#board', 'trophy', 'লিডারবোর্ড'], ['doubt.html', 'help', 'প্রশ্ন জিজ্ঞাসা'],
  ].filter(Boolean);
  const link = cls => ([href, ic, text]) => h('a', { class: cls, href, 'data-nav': href, 'aria-current': here === href.split('?')[0] ? 'page' : null }, icon(ic), h('span', {}, text));

  let nav = null;
  const menu = () => {
    sheet(h('div', { class: 'menu-sheet' },
      h('a', { class: 'nav-who', href: 'me.html', 'data-close': '' }, avatar(), h('div', { class: 'grow' }, h('div', { class: 'nav-name' }, name),
        profile?.role ? h('span', { class: `badge role-${profile.suspended ? 'suspended' : profile.role}` }, profile.suspended ? 'স্থগিত' : ROLE_NAME[profile.role]) : null)),
      ...more.map(link('sheet-item')), ...(nav?.communities || []).map(c => link('sheet-item sub')([`community.html?id=${c.id}`, 'hash', c.name])),
      !isAdmin(profile) ? h('button', { class: 'sheet-item', onclick: () => reportSheet() }, icon('alert'), h('span', {}, 'রিপোর্ট বা অনুরোধ')) : null,
      pushRow(), themeRow(), langRow(), installBtn, h('button', { class: 'sheet-item danger', onclick: signOut }, icon('out'), h('span', {}, 'সাইন আউট'))));
    badges();
  };
  // small counts beside Remarks and each community
  const badges = () => {
    if (!nav) return;
    const put = (href, n) => $$(`[data-nav="${href}"]`).forEach(a => { a.querySelector('.dot-n')?.remove(); if (n) a.append(h('i', { class: 'dot-n' }, n > 9 ? '৯+' : bnNum(n))); });
    let all = nav.remarks; put('me.html#remarks', nav.remarks);
    for (const c of nav.communities) { put(`community.html?id=${c.id}`, c.unread); all += c.unread; }
    put('community.html', nav.communities.reduce((n, c) => n + c.unread, 0));
    $$('.menu-open').forEach(b => { b.querySelector('.dot-n')?.remove(); if (all) b.append(h('i', { class: 'dot-n' }, all > 9 ? '৯+' : bnNum(all))); });
  };

  $('#tabbar')?.remove(); $('#sidenav')?.remove();
  document.body.classList.add('has-nav');
  const owner = profile?.role === 'owner' && !profile.suspended;
  const bell = cls => h('button', { class: `${cls} bell-open`, onclick: owner ? bellSheet : inboxSheet, 'aria-label': 'নোটিফিকেশন' }, icon('bell'), cls === 'side-i' ? h('span', {}, 'নোটিফিকেশন') : null);
  // a back button on every page that is not a main tab (and on a tab page opened deeper, with ?... or #...)
  const roots = ['index.html', 'exams.html', 'practice.html', 'papers.html', 'join.html', 'me.html', 'admin.html', 'community.html', 'panel.html'];
  if (!document.body.classList.contains('in-exam') && (!roots.includes(file) || location.search)) {
    const parent = { 'result.html': 'me.html', 'student.html': 'panel.html', 'bank.html': 'panel.html', 'print.html': 'admin.html', 'check.html': 'admin.html', 'doubt.html': 'index.html', 'privacy.html': 'index.html' }[file] || file;
    document.body.classList.add('has-back');
    bar.append(h('button', { class: 'back-btn', type: 'button', 'aria-label': 'ফিরে যান', title: 'ফিরে যান', onclick: () => {
      const own = document.querySelector('#app .backlink'); if (own) { own.click(); return; }   // the page knows best where back is
      const same = document.referrer && new URL(document.referrer).origin === location.origin;
      if (same && history.length > 1) history.back(); else location.href = parent === file ? 'index.html' : parent;
    } }, icon('back')));
  }
  bar.append(brand('top-brand'));
  if (user && !profile?.suspended) bar.append(bell('bell-btn'));   // the owner's bell shows site activity; everyone else's, their own news
  bar.append(themeButton());
  const slim = false;   // the five-place bar was tried in the preview; the old tabs stay
  footer();
  if (document.body.classList.contains('in-exam')) return;
  const last = cls => (user ? h('button', { class: `${cls} menu-open`, onclick: menu, 'aria-label': 'মেনু' }, icon('menu'), h('span', {}, 'মেনু'))
    : h('button', { class: cls, onclick: () => signIn() }, icon('user'), h('span', {}, 'সাইন ইন')));
  const comms = h('div', { class: 'side-sub' });
  const side = h('nav', { id: 'sidenav', 'aria-label': 'Main' }, brand('side-brand'), ...main.map(link('side-i')), ...more.map(link('side-i')), user && !profile?.suspended ? bell('side-i') : null, comms, h('div', { class: 'spacer' }), h('button', { class: 'side-i side-theme', onclick: flip, 'aria-label': 'লাইট বা ডার্ক মোড' }), last('side-i'));
  comms.remove(); side.querySelector('[data-nav="community.html"]')?.after(comms);
  if (slim) bar.append(user ? h('button', { class: 'me-btn menu-open', type: 'button', onclick: menu, 'aria-label': 'মেনু' }, avatar())
    : h('button', { class: 'btn small me-in', type: 'button', onclick: () => signIn() }, 'সাইন ইন'));
  document.body.append(h('nav', { id: 'tabbar', class: slim ? 'five' : null, 'aria-label': 'Main' }, ...main.map(link('tab-i')), slim ? null : last('tab-i')), side);
  showTheme(theme());
  if (user) sb.rpc('ex_my_nav').then(({ data }) => {
    if (!data?.communities) return;
    nav = data;
    comms.replaceChildren(...nav.communities.slice(0, 6).map(c => link('side-i sub')([`community.html?id=${c.id}`, 'hash', c.name])));
    badges(); announce(nav);
  }, () => {});
  if (user) pushResync(user.id);
  // once per tab, a signed-in visit shows in the owner's activity feed
  if (user) { try { if (!sessionStorage.getItem('othoi_ping')) { sessionStorage.setItem('othoi_ping', '1'); sb.rpc('ex_ping').then(() => {}, () => {}); } } catch { /* private mode */ } }
  if (user) { trackStart(); track(`page:${file.replace(/\.html$/, '')}`); heartbeat(file); }
  // admins see how many reports wait; the owner's bell counts everything new on the site
  if (isAdmin(profile)) sb.rpc('ex_reports_open').then(({ data: n }) => {
    if (!n) return;
    $$('[data-nav="panel.html"]').forEach(a => { a.querySelector('.dot-n')?.remove(); a.append(h('i', { class: 'dot-n' }, n > 9 ? '৯+' : bnNum(n))); });
  }, () => {});
  if (owner) watchBell(); else if (user && !profile?.suspended) watchInbox();

  if (profile?.suspended && !$('#suspended-note')) {
    bar.after(h('div', { class: 'card warn', id: 'suspended-note' }, h('b', {}, 'অ্যাকাউন্টটি স্থগিত। '),
      profile.suspended_reason ? `কারণ: ${profile.suspended_reason}` : 'ভুল হলে সাইটের প্রতিষ্ঠাতাকে জানান।'));
  }
}

const LANGS = [['bn', 'বাংলা'], ['en', 'English']];
const langRow = () => h('div', { class: 'theme-row lang-row', 'data-noi18n': '1' }, h('div', { class: 'seg' }, ...LANGS.map(([k, t]) =>
  h('button', { class: lang() === k ? 'on' : '', onclick: () => lang() !== k && setLang(k) }, icon('globe'), h('span', {}, t)))));

// ---------------------------------------------------------------- the owner's bell
export const ACT_WORD = { mt: 'নতুন মডেল টেস্ট প্রকাশ করেছে', signup: 'নতুন যোগ দিয়েছে', login: 'সাইন ইন করেছে', visit: 'সাইটে এসেছে', exam: 'পরীক্ষা দিয়েছে', practice: 'অনুশীলন করেছে', report: 'রিপোর্ট পাঠিয়েছে' };
export const ACT_ICON = { mt: 'spark', signup: 'user', login: 'join', visit: 'eye', exam: 'grid', practice: 'book', report: 'alert' };
const ago = t => {
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  if (EN_UI) return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return m < 1 ? 'এইমাত্র' : m < 60 ? `${bnNum(m)} মিনিট আগে` : m < 1440 ? `${bnNum(Math.round(m / 60))} ঘণ্টা আগে` : new Date(t).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
};
export const timeAgo = ago;
// One line of site activity, the same everywhere: photo with a small coloured sign of what happened, who did what, the mark, when.
// Tapping the row opens that student; extra buttons (like "send a remark") go on the right.
export function activityRow(r, { extra = null } = {}) {
  const name = r.name || 'অতিথি';
  const face = r.avatar ? h('img', { class: 'act-face', src: r.avatar, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: 'act-face letter' }, name.trim()[0] || '?');
  const pct = r.score != null && r.full_marks ? Math.round(r.score / r.full_marks * 100) : null;
  const href = r.kind === 'report' ? 'panel.html#reports' : r.user_id ? `student.html?id=${r.user_id}` : null;
  const main = h(href ? 'a' : 'div', { class: 'act-main', href },
    h('span', { class: `act-av k-${r.kind}` }, face, h('span', { class: 'act-k' }, icon(ACT_ICON[r.kind] || 'clock'))),
    h('span', { class: 'act-t' }, h('span', {}, h('b', {}, name), ` ${ACT_WORD[r.kind] || r.kind}`),
      r.title ? h('span', { class: 'act-sub' }, r.title) : null),
    h('span', { class: 'act-r' }, r.score != null ? h('b', { class: `act-score${pct == null ? '' : pct >= 60 ? ' good' : pct < 33 ? ' bad' : ''}` }, `${bnNum(fmtMarks(r.score))}${r.full_marks ? `/${bnNum(fmtMarks(r.full_marks))}` : ''}`) : null,
      h('span', { class: 'act-at' }, ago(r.at))));
  return h('div', { class: `act-row${r.seen === false ? ' new' : ''}` }, main, extra);
}
let bellLast = null;
function setBell(n) {
  $$('.bell-open').forEach(b => { b.querySelector('.dot-n')?.remove(); if (n) b.append(h('i', { class: 'dot-n' }, n > 9 ? '৯+' : bnNum(n))); });
}
async function checkBell() {
  const { data: n, error } = await sb.rpc('ex_owner_unseen');
  if (error) return;
  if (bellLast != null && n > bellLast) {
    const { data: rows } = await sb.rpc('ex_owner_activity', { p_limit: 1 });
    const r = rows?.[0], line = r ? `${r.name || 'অতিথি'} ${ACT_WORD[r.kind] || r.kind}${r.title ? `: ${r.title}` : ''}` : `${bnNum(n - bellLast)}টি নতুন কার্যকলাপ`;
    if (document.hidden && globalThis.Notification?.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration();
      reg?.showNotification(APP_NAME, { body: line, icon: 'icons/icon-192.png', badge: 'icons/favicon-48.png', tag: 'othoi-owner', data: { url: 'panel.html#activity' } });
    } else toast(line);
  }
  bellLast = n; setBell(n);
}
function watchBell() {
  checkBell();
  setInterval(() => { if (!document.hidden || globalThis.Notification?.permission === 'granted') checkBell(); }, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkBell(); });
}
async function bellSheet() {
  const list = h('div', { class: 'bell-list' }, h('div', { class: 'center', style: 'padding:24px' }, h('span', { class: 'spin' })));
  const perm = globalThis.Notification?.permission === 'default' ? h('button', { class: 'btn small ghost', onclick: async ev => {
    const r = await Notification.requestPermission(); ev.target.closest('button').remove();
    toast(r === 'granted' ? 'নোটিফিকেশন চালু হয়েছে' : 'নোটিফিকেশন বন্ধ আছে', r === 'granted' ? 'good' : '');
  } }, 'নোটিফিকেশন চালু করুন') : null;
  sheet(h('div', { class: 'stack' }, h('div', { class: 'page-head slim' }, h('h3', { class: 'grow', style: 'margin:0' }, 'নোটিফিকেশন'), perm), list,
    h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: 'panel.html#reports' }, 'রিপোর্ট'), h('a', { class: 'btn', href: 'panel.html#activity' }, 'সব দেখুন'))), { wide: true });
  const { data, error } = await sb.rpc('ex_owner_activity', { p_limit: 30 });
  if (error) { list.replaceChildren(h('p', { class: 'muted' }, errText(error))); return; }
  list.replaceChildren(...(data.length ? data.map(r => activityRow(r)) : [h('p', { class: 'muted' }, 'এখনো কিছু নেই।')]));
  if (data.some(r => !r.seen)) sb.rpc('ex_owner_seen').then(() => { bellLast = 0; setBell(0); }, () => {});
}

// ---------------------------------------------------------------- a student's own bell
// New exams, Disha AI model tests, new question papers, notices, community posts and remarks, newest first.
const INBOX_ICON = { notice: 'bell', exam: 'grid', live: 'clock', mt: 'spark', bank: 'book', post: 'hash', remark: 'chat' };
const INBOX_WORD = { notice: 'নোটিশ', exam: 'নতুন পরীক্ষা', live: 'লাইভ পরীক্ষা', mt: 'মডেল টেস্ট', bank: 'প্রশ্নপত্র', post: 'কমিউনিটি', remark: 'মন্তব্য' };
let inboxLast = null;
async function checkInbox() {
  const { data, error } = await sb.rpc('ex_inbox', { p_limit: 30 });
  if (error || !data) return;
  const n = data.unread || 0;
  if (inboxLast != null && n > inboxLast && !document.hidden) toast(data.items?.[0]?.t || `${bnNum(n)}টি নতুন খবর`);
  inboxLast = n; setBell(n);
}
function watchInbox() {
  checkInbox();
  setInterval(() => { if (!document.hidden) checkInbox(); }, 90000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkInbox(); });
}
async function inboxSheet() {
  const list = h('div', { class: 'bell-list' }, h('div', { class: 'center', style: 'padding:24px' }, h('span', { class: 'spin' })));
  const pushBox = h('div');
  const empty = () => h('p', { class: 'muted center inbox-empty', style: 'padding:16px' }, 'এখনো কোনো নোটিফিকেশন নেই।');
  const clearBtn = h('button', { class: 'btn small ghost hidden', type: 'button', onclick: async () => {
    if (!await ask('সব নোটিফিকেশন মুছবেন?', 'তালিকাটি খালি হয়ে যাবে। নতুন খবর এলে আবার দেখাবে।', 'সব মুছুন', { danger: true })) return;
    const { error } = await sb.rpc('ex_inbox_clear');
    if (error) return toast(errText(error), 'bad');
    [...list.children].forEach((r, i) => setTimeout(() => r.classList.add('out'), i * 30));
    setTimeout(() => { list.replaceChildren(empty()); clearBtn.classList.add('hidden'); }, 260 + list.children.length * 30);
  } }, icon('trash'), h('span', {}, 'সব মুছুন'));
  sheet(h('div', { class: 'stack' }, h('div', { class: 'page-head slim' }, h('h3', { class: 'grow', style: 'margin:0' }, 'নোটিফিকেশন'), clearBtn), pushBox, list), { wide: true });
  import('./push.js').then(m => pushBox.replaceChildren(m.pushRow()), () => {});
  const { data, error } = await sb.rpc('ex_inbox', { p_limit: 40 });
  if (error) { list.replaceChildren(h('p', { class: 'muted' }, errText(error))); return; }
  const items = data?.items || [];
  // each row: tap to open; swipe it left, or press its bin, to delete it
  const drop = async (row, r) => {
    row.classList.add('out');
    const { error: e } = await sb.rpc('ex_inbox_hide', { p_id: r.id });
    if (e) { row.classList.remove('out'); row.querySelector('.swipe-in').style.transform = ''; toast(errText(e), 'bad'); return; }
    setTimeout(() => { row.remove(); if (!list.children.length) { list.append(empty()); clearBtn.classList.add('hidden'); } }, 240);
  };
  const rowOf = r => {
    const inner = h('a', { class: `act-row inbox-row swipe-in${r.new ? ' new' : ''}`, href: r.u },
      h('span', { class: 'act-main' },
        h('span', { class: `inbox-ic k-${r.k}` }, icon(INBOX_ICON[r.k] || 'bell')),
        h('span', { class: 'act-t' }, h('span', {}, h('small', { class: 'inbox-k' }, INBOX_WORD[r.k] || ''), h('b', {}, r.t)), r.b ? h('span', { class: 'act-sub' }, r.b) : null),
        h('span', { class: 'act-r' }, h('span', { class: 'act-at' }, ago(r.at)))));
    const row = h('div', { class: 'swipe-row' }, h('span', { class: 'swipe-bin', 'aria-hidden': 'true' }, icon('trash')), inner,
      r.id ? h('button', { class: 'inbox-x', type: 'button', 'aria-label': 'মুছুন', title: 'মুছুন', onclick: () => drop(row, r) }, icon('x')) : null);
    if (!r.id) return row;
    let x0 = null, y0 = 0, dx = 0, side = false;
    inner.addEventListener('touchstart', ev => { x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; dx = 0; side = false; inner.style.transition = 'none'; }, { passive: true });
    inner.addEventListener('touchmove', ev => {
      if (x0 == null) return;
      dx = Math.min(0, ev.touches[0].clientX - x0);
      if (!side && Math.abs(ev.touches[0].clientY - y0) > Math.abs(dx)) { x0 = null; inner.style.transform = ''; return; }
      if (Math.abs(dx) > 8) side = true;
      inner.style.transform = `translateX(${dx}px)`; row.classList.toggle('arm', dx < -90);
    }, { passive: true });
    inner.addEventListener('touchend', () => {
      if (x0 == null) return;
      x0 = null; inner.style.transition = '';
      if (dx < -90) { inner.style.transform = 'translateX(-110%)'; drop(row, r); } else { inner.style.transform = ''; row.classList.remove('arm'); }
    });
    inner.addEventListener('click', ev => { if (side) { ev.preventDefault(); side = false; } });
    return row;
  };
  list.replaceChildren(...(items.length ? items.map(rowOf) : [empty()]));
  if (items.some(r => r.id)) clearBtn.classList.remove('hidden');
  if (data?.unread) sb.rpc('ex_inbox_read').then(() => { inboxLast = 0; setBell(0); }, () => {});
}

// ---------------------------------------------------------------- a report or a question request to the admins
export function reportSheet(preset = '') {
  let kind = 'problem';
  const hint = { problem: 'কী সমস্যা হয়েছে? কোন পরীক্ষা বা প্রশ্নে?', request: 'কোন বিশ্ববিদ্যালয়, ইউনিট বা সালের প্রশ্ন চান?' };
  const box = h('textarea', { rows: 5, maxlength: 2000, placeholder: hint.problem }, preset);
  const seg = h('div', { class: 'seg' }, ...[['problem', 'সমস্যা জানান'], ['request', 'প্রশ্ন চাই']].map(([k, t], i) => h('button', { class: i ? '' : 'on', onclick: ev => {
    kind = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); box.placeholder = hint[k];
  } }, t)));
  const msg = h('p', { class: 'small', style: 'margin:0;color:var(--bad)' });
  const send = h('button', { class: 'btn', onclick: async () => {
    if (box.value.trim().length < 3) return box.focus();
    send.disabled = true; msg.textContent = '';
    const { error } = await sb.rpc('ex_report_send', { p_kind: kind, p_body: box.value.trim(), p_page: location.pathname.split('/').pop() + location.search });
    send.disabled = false;
    if (error) { msg.textContent = errText(error); return; }
    close(); toast('পাঠানো হয়েছে। অ্যাডমিনরা দেখবেন, উত্তর আসবে মন্তব্যে।', 'good');
  } }, 'পাঠান');
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, 'রিপোর্ট বা অনুরোধ'),
    h('p', { class: 'small muted', style: 'margin:0' }, 'সাইটের অ্যাডমিনরা দেখবেন। উত্তর দিলে আপনার মন্তব্যে আসবে।'), seg, box, msg,
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'), send)));
  setTimeout(() => box.focus(), 50);
}

// A spreadsheet file from rows. A cell that starts like a formula gets a quote mark, so a spreadsheet never runs it.
export function saveCsv(file, head, rows) {
  const cell = v => { let s = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: `${file.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'nirnayok'}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// The line at the bottom of every page.
export function footer() {
  if ($('#footer')) return;
  document.body.append(h('footer', { id: 'footer' }, `© 2026 ${APP_NAME}, by Suvadra`));
}

// While the site is open in the background, a new community notice also shows as a phone or desktop notification (if allowed).
async function announce(nav) {
  const n = nav.communities.reduce((t, c) => t + c.unread, 0) + nav.remarks;
  const before = Number(sessionStorage.getItem('nav_n') || 0);
  try { sessionStorage.setItem('nav_n', n); } catch { /* full */ }
  if (n > before && document.hidden && globalThis.Notification?.permission === 'granted') {
    const reg = await navigator.serviceWorker?.getRegistration();
    reg?.showNotification(APP_NAME, { body: `${bnNum(n)}টি নতুন বার্তা`, icon: 'icons/icon-192.png', badge: 'icons/favicon-48.png', tag: 'othoi', data: { url: 'community.html' } });
  }
}

// A random id this browser keeps for one purpose: "one submission per browser". It holds nothing about the person.
export function deviceId() {
  try {
    let d = localStorage.getItem('othoi_device') || localStorage.getItem('ovk_device');   // ovk_device: the key before v7
    if (!d) d = crypto.randomUUID();
    localStorage.setItem('othoi_device', d);
    return d;
  } catch { return null; }
}

// Hide all navigation while someone sits an exam.
export function enterExam() {
  document.body.classList.add('in-exam');
  $('#tabbar')?.remove(); $('#sidenav')?.remove(); $('#footer')?.remove();
}

// A sheet that slides up from the bottom on a phone and sits in the middle on a laptop. Returns close().
export function sheet(content, { wide = false, onClose } = {}) {
  const back = h('div', { class: 'sheet-back' });
  const box = h('div', { class: `sheet${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'sheet-grab' }), content);
  const esc = ev => { if (ev.key === 'Escape') close(); };
  const close = () => { document.removeEventListener('keydown', esc); back.remove(); if (!$('.sheet-back')) document.body.classList.remove('sheet-open'); onClose?.(); };
  // A tap beside the sheet closes it, unless something is typed in it (on phones the keyboard closing can move a tap there).
  const typed = () => [...box.querySelectorAll('textarea, input[type=text], input:not([type])')].some(x => x.value.trim());
  back.addEventListener('click', ev => { if ((ev.target === back && !typed()) || ev.target.closest('.sheet-item, [data-close]')) setTimeout(close, 0); });
  // Pressing a button keeps the keyboard open, so the page doesn't jump under the finger before the tap lands.
  box.addEventListener('mousedown', ev => { if (ev.target.closest('button') && document.activeElement?.matches?.('textarea, input')) ev.preventDefault(); });
  document.addEventListener('keydown', esc);
  // pull the sheet down by its top to close it, as on a phone's own sheets
  let y0 = null, dy = 0;
  box.addEventListener('touchstart', ev => { if (box.scrollTop > 0 || ev.target.closest('textarea, input, select, .swipe-row')) { y0 = null; return; } y0 = ev.touches[0].clientY; dy = 0; }, { passive: true });
  box.addEventListener('touchmove', ev => {
    if (y0 == null) return;
    dy = ev.touches[0].clientY - y0;
    if (dy <= 0) { box.style.transform = ''; return; }
    box.style.transition = 'none'; box.style.transform = `translateY(${dy}px)`; back.style.background = `rgba(18,14,30,${Math.max(0.08, 0.45 - dy / 700)})`;
  }, { passive: true });
  box.addEventListener('touchend', () => {
    if (y0 == null) return;
    y0 = null; box.style.transition = '';
    if (dy > 110) { box.classList.add('sheet-drop'); setTimeout(close, 180); } else { box.style.transform = ''; back.style.background = ''; }
  });
  back.append(box); document.body.append(back); document.body.classList.add('sheet-open');
  return close;
}

// A sideways swipe on an element: left goes to the next thing, right to the one before. Vertical scrolling is left alone,
// and so are swipes that start in a row that scrolls sideways itself, or in a field.
export function onSwipe(el, next, prev) {
  let x0 = null, y0 = 0, t0 = 0;
  el.addEventListener('touchstart', ev => {
    if (ev.touches.length > 1 || ev.target.closest('input, textarea, select, .uni-tabs, .chips, .h-scroll, .swipe-row, .fb-card, [data-noswipe]')) { x0 = null; return; }
    x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  el.addEventListener('touchend', ev => {
    if (x0 == null) return;
    const dx = ev.changedTouches[0].clientX - x0, dy = ev.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - t0 > 700) return;
    (dx < 0 ? next : prev)?.();
  }, { passive: true });
}

// "Are you sure?" in the site's own look. Resolves to true or false.
export function ask(title, text, yes = 'হ্যাঁ', { danger = false, no = 'ফিরে যান' } = {}) {
  return new Promise(ok => {
    let answer = false;
    const close = sheet(h('div', {}, h('h3', {}, title), text ? h('p', { class: 'muted' }, text) : null,
      h('div', { class: 'actions' },
        h('button', { class: 'btn ghost', onclick: () => close() }, no),
        h('button', { class: `btn ${danger ? 'danger' : ''}`, onclick: () => { answer = true; close(); } }, yes))), { onClose: () => ok(answer) });
  });
}

// A small "⋯" menu, so a card shows one or two buttons and keeps the rest a tap away.
// The list floats above the page (moved to <body> while open), so no card or sticky bar can hide it,
// and it opens upward when there is no room below, e.g. a toolbar near the bottom of a phone screen.
let openMenu = null;
export function moreMenu(items, label = '⋯') {
  const menu = h('div', { class: 'more-menu', role: 'menu' }, ...items.filter(Boolean));
  const sum = h('summary', { class: 'btn ghost small', 'aria-label': 'More' }, label);
  const d = h('details', { class: 'more' }, sum, menu);
  const place = () => {
    const vv = window.visualViewport;
    const vh = vv ? vv.height : innerHeight, vw = vv ? vv.width : innerWidth;
    const r = sum.getBoundingClientRect();
    menu.style.maxHeight = '';
    const full = menu.scrollHeight + 2, below = vh - r.bottom - 10, above = r.top - 10;
    const down = full <= below || below >= above;
    const room = Math.max(140, down ? below : above);
    menu.style.maxHeight = `${Math.floor(room)}px`;
    const mh = Math.min(full, room), mw = menu.offsetWidth;
    let left = r.right - mw;
    if (left < 8) left = r.left;
    left = Math.max(8, Math.min(left, vw - mw - 8));
    Object.assign(menu.style, { top: `${Math.round(down ? r.bottom + 4 : r.top - 4 - mh)}px`, left: `${Math.round(left)}px` });
  };
  const close = () => { if (d.open) d.open = false; };
  d._close = close;
  d.addEventListener('toggle', () => {
    if (d.open) {
      if (openMenu && openMenu !== d) openMenu._close();
      openMenu = d;
      document.body.append(menu);
      menu.classList.add('floating');
      place();
    } else {
      menu.classList.remove('floating');
      d.append(menu);
      if (openMenu === d) openMenu = null;
    }
  });
  d._place = place;
  d._menu = menu;
  menu.addEventListener('click', ev => {
    const it = ev.target.closest('.more-item');
    if (!it || it.disabled) return;
    // a file picker needs its input in the page a moment longer
    setTimeout(close, it.tagName === 'LABEL' ? 400 : 0);
  });
  return d;
}
if (typeof document !== 'undefined') {
  // tap outside closes; a scroll of the page moves the list with its button
  document.addEventListener('click', ev => {
    if (openMenu && !openMenu.contains(ev.target) && !openMenu._menu.contains(ev.target)) openMenu._close();
  }, true);
  const follow = ev => {
    if (!openMenu || openMenu._menu.contains(ev.target)) return;
    const r = openMenu.firstChild.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) openMenu._close(); else openMenu._place();
  };
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', () => openMenu?._place());
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') openMenu?._close(); });
}

export function googleIcon() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 48 48');
  s.setAttribute('class', 'gicon');
  s.innerHTML = '<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>';
  return s;
}

export function notConfiguredBox() {
  return h('div', { class: 'card warn' },
    h('h2', {}, 'ডেটাবেস যুক্ত হয়নি'),
    h('p', {}, 'js/config.js ফাইলে Supabase URL আর publishable key বসান।'));
}

// Server clock offset in ms (server - local)
export async function serverOffset() {
  // a failed call returns no time: never turn that into an offset (it would make the timer wrong by years)
  for (let i = 0; i < 3; i++) {
    try {
      const t0 = Date.now();
      const { data, error } = await sb.rpc('ex_server_time');
      const t1 = Date.now();
      const at = data ? new Date(data).getTime() : NaN;
      if (!error && Number.isFinite(at)) return at - (t0 + t1) / 2;
    } catch { /* try again */ }
    await new Promise(r => setTimeout(r, 600 * (i + 1)));
  }
  console.warn('server time not reached; using the phone clock');
  return 0;
}

export function sectionName(sections, key) {
  const s = (sections || []).find(x => x.key === key);
  return s ? (s.name_bn ? `${s.name_bn}` : s.name) : key;
}

// If sign-in failed, Supabase sends the person back with the error in the
// address. Show it instead of silently showing the sign-in button again.
(function showAuthErrorFromUrl() {
  const q = new URLSearchParams(location.search);
  const hsh = new URLSearchParams(location.hash.replace(/^#/, ''));
  const desc = q.get('error_description') || hsh.get('error_description');
  if (!desc) return;
  const msg = 'সাইন ইন হয়নি: ' + desc.replace(/\+/g, ' ');
  console.warn(msg);
  setTimeout(() => {
    const box = h('div', { class: 'card warn', id: 'auth-error' },
      h('h2', {}, 'সাইন ইন শেষ হয়নি'),
      h('p', {}, msg),
      h('p', { class: 'small muted' }, 'একটু পরে আবার চেষ্টা করুন।'));
    const main = document.querySelector('main') || document.body;
    main.before(box);
  }, 800);
  // clean the address so a reload doesn't show it again, keeping the exam code or id in it
  ['error', 'error_code', 'error_description'].forEach(k => q.delete(k));
  const rest = q.toString();
  history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''));
})();

export function qparam(name) {
  return new URLSearchParams(location.search).get(name);
}

// ---- No zoom on the site (owner's choice), plus tap-to-enlarge for figures ----
(function lockZoomAndFigures() {
  if (typeof document === 'undefined' || window.__zoomLocked) return;
  window.__zoomLocked = true;
  const stop = e => e.preventDefault();
  // Desktop: Ctrl/Cmd + wheel, Ctrl/Cmd + plus/minus/zero.
  document.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '_', '0'].includes(e.key)) e.preventDefault();
  });
  // Phones: pinch (iPhone Safari ignores user-scalable=no, so stop the gesture too).
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, stop, { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // Double-tap zoom.
  let lastTap = 0;
  document.addEventListener('touchend', e => {
    const now = Date.now();
    if (now - lastTap < 300 && !e.target.closest('input, textarea, select, button, a, .opt, .bubble')) e.preventDefault();
    lastTap = now;
  }, { passive: false });

  // Figures: tap to see bigger. Tap the big picture again for 2x, then to close.
  document.addEventListener('click', e => {
    const img = e.target.closest('img.qimg, .figbox img');
    if (!img || img.closest('.lightbox') || img.closest('.cropwrap')) return;
    e.preventDefault();
    const big = document.createElement('img');
    big.src = img.currentSrc || img.src;
    big.alt = img.alt || '';
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'lb-close'; close.textContent = '✕';
    const hint = document.createElement('div');
    hint.className = 'lb-hint'; hint.textContent = 'বড় করতে ছবিতে চাপুন';
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.append(close, big, hint);
    const done = () => { box.remove(); document.body.classList.remove('lb-open'); };
    close.onclick = done;
    box.onclick = ev => { if (ev.target === box) done(); };
    big.onclick = () => {
      if (big.classList.toggle('x2')) hint.textContent = 'আবার চাপলে ছোট হবে';
      else hint.textContent = 'বড় করতে ছবিতে চাপুন';
    };
    document.addEventListener('keydown', function esc(ev) { if (ev.key === 'Escape') { done(); document.removeEventListener('keydown', esc); } });
    document.body.classList.add('lb-open');
    document.body.append(box);
  });
})();

// "About 1 min 20 s left" from how far a job has come. The estimate counts down every second
// and is corrected each time the job reports progress (0 to 1).
export function etaClock(el) {
  const t0 = Date.now();
  let left = null, timer = null;
  const fmt = s => { if (s < 10) return 'প্রায় শেষ'; const r = Math.round(s / 5) * 5; return r < 60 ? `আর ~${bnNum(r)} সেকেন্ড` : `আর ~${bnNum(Math.floor(r / 60))} মি ${bnNum(String(r % 60).padStart(2, '0'))} সে`; };
  const show = () => { el.textContent = left == null ? 'সময় হিসাব হচ্ছে…' : fmt(left); };
  const tick = () => { if (left != null) left = Math.max(5, left - 1); show(); };
  timer = setInterval(tick, 1000); show();
  return {
    update(p) {
      const spent = (Date.now() - t0) / 1000;
      if (!(p > 0.04) || spent < 3) return;
      const guess = spent * (1 - p) / p;
      // smooth the jumps: move a third of the way toward the new guess, never more than 30 % up at once
      left = left == null ? guess : Math.min(left * 1.3 + 5, left + (guess - left) / 3);
      show();
    },
    stop(text = '') { clearInterval(timer); el.textContent = text; },
  };
}

// A pasted link or a bare code both work.
export function codeFrom(text) {
  const t = String(text || '').trim();
  const m = t.match(/[?&]c=([A-Za-z0-9]+)/);
  return (m ? m[1] : t).replace(/[^A-Za-z0-9]/g, '').toLowerCase().slice(0, 16);
}

// Tabs over an answer sheet: All, Correct, Wrong, Skipped, each with its count. A tap hides the
// question cards (anything with data-kind inside root) that don't match. tabs: [[kind, label, count], ...]
export function kindTabs(root, tabs) {
  const el = h('div', { class: 'filters kind-tabs', role: 'tablist' }, ...tabs.map(([k, label, c], i) => h('button', { class: `tab${i ? '' : ' on'}`, type: 'button', dataset: { k }, onclick: ev => {
    el.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b === ev.currentTarget));
    root.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('hidden', k !== 'all' && x.dataset.kind !== k));
  } }, h('span', {}, label), c != null ? h('span', { class: 'tab-n' }, bnNum(c)) : null)));
  return el;
}

// For the owner and admins: which tests students are sitting right now, how many on each, and a
// button that opens live invigilation for that test (panel.html#live). Refreshes every 15 seconds.
export function liveNow() {
  const box = h('div', { class: 'live-now' });
  let t = null;
  const load = async () => {
    if (t && !box.isConnected) { clearInterval(t); return; }
    const { data, error } = await sb.rpc('ex_live_list');
    if (error) { box.replaceChildren(); return; }
    const now = Date.now(), by = new Map();
    for (const r of data || []) {
      if (r.deadline && new Date(r.deadline) < now - 60000) continue;
      const id = String(r.src === 'exam' ? r.exam_id : r.set || ''), g = by.get(id) || { id, title: r.title, n: 0 };
      g.n++; by.set(id, g);
    }
    const groups = [...by.values()].sort((a, b) => b.n - a.n), total = groups.reduce((s, g) => s + g.n, 0);
    box.replaceChildren(h('div', { class: `card live-now-c${total ? ' on' : ''}` },
      h('div', { class: 'live-now-h' }, h('span', { class: 'live-dot' }), h('b', { class: 'grow' }, 'লাইভ পাহারা'),
        total ? h('span', { class: 'badge live' }, `${bnNum(total)} জন দিচ্ছে`) : null,
        h('a', { class: 'btn ghost small', href: 'panel.html#live' }, total ? 'সবাই' : 'খুলুন')),
      ...(groups.length ? groups.map(g => h('a', { class: 'live-now-r', href: `panel.html?live=${encodeURIComponent(g.id)}#live` },
        h('span', { class: 'grow' }, g.title || 'পরীক্ষা'), h('span', { class: 'small muted' }, `${bnNum(g.n)} জন`), icon('eye')))
        : [h('div', { class: 'small muted' }, 'এখন কেউ পরীক্ষা দিচ্ছে না। কেউ শুরু করলে এখানে দেখাবে।')])));
  };
  load().catch(() => {});
  t = setInterval(() => load().catch(() => {}), 15000);
  return box;
}

// A person's photo, or the first letter of their name when there is no photo.
export const avatarEl = (url, name, cls = '') => (url ? h('img', { class: `avatar ${cls}`, src: url, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: `avatar letter ${cls}` }, (name || '?').trim()[0] || '?'));

// Another student's profile, opened from a leaderboard, a merit list or a challenge: what they wrote about
// themselves and their practice numbers. No email and no answers.
export async function peerSheet(uid) {
  if (!uid) return;
  const body = h('div', { class: 'peer' }, h('div', { class: 'center', style: 'padding:30px' }, h('span', { class: 'spin' })));
  sheet(body);
  const [{ data: p, error }, { UNIS }] = await Promise.all([sb.rpc('ex_peer_profile', { p_user: uid }), import('./syllabus.js')]);
  if (error || !p) { body.replaceChildren(h('p', { class: 'muted center' }, error ? errText(error) : 'এই প্রোফাইল দেখা যাচ্ছে না।')); return; }
  const facts = [
    p.institution ? ['cap', p.institution] : null,
    p.hsc_year ? ['calendar', `HSC ${bnNum(p.hsc_year)}`] : null,
    p.target_uni && UNIS[p.target_uni] ? ['target', `লক্ষ্য: ${UNIS[p.target_uni].short}`] : null,
    p.district ? ['pin', p.district] : null,
  ].filter(Boolean);
  const stat = (n, label) => h('div', { class: 'peer-stat' }, h('b', {}, n), h('span', {}, label));
  body.replaceChildren(...[
    h('div', { class: 'peer-top' }, avatarEl(p.avatar, p.name, 'big'),
      h('div', { class: 'grow' }, h('h2', {}, p.name, p.me ? h('span', { class: 'small muted' }, ' (আপনি)') : null),
        h('div', { class: 'prof-badges' }, p.role && p.role !== 'examinee' ? h('span', { class: `badge role-${p.role}` }, ROLE_NAME[p.role] || p.role) : null,
          p.premium ? h('span', { class: 'badge prem' }, icon('crown'), h('span', {}, 'প্রিমিয়াম')) : null,
          p.joined ? h('span', { class: 'small muted' }, `যোগ দিয়েছে ${new Date(p.joined).toLocaleDateString(EN_UI ? 'en-GB' : 'bn-BD', { month: 'short', year: 'numeric' })}`) : null))),
    p.bio ? h('p', { class: 'prof-bio' }, p.bio) : null,
    facts.length ? h('div', { class: 'prof-facts' }, ...facts.map(([ic, t]) => h('span', { class: 'prof-fact' }, icon(ic), t))) : null,
    h('div', { class: 'peer-stats' }, stat(bnNum(p.points || 0), 'পয়েন্ট'), stat(bnNum(p.week || 0), 'এই সপ্তাহে'), stat(bnNum(p.streak || 0), 'দিনের ধারা'),
      stat(bnNum(p.tests || 0), 'পরীক্ষা'), stat(p.avg == null ? '—' : `${bnNum(p.avg)}%`, 'গড় নম্বর'))].filter(Boolean));
}
