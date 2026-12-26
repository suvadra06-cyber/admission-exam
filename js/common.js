import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';
import { SUPABASE_URL, SUPABASE_KEY, APP_NAME } from './config.js';
export const APP_VERSION = '6.0';   // shown beside the name, so anyone can see which version the phone runs

export const configured = !SUPABASE_URL.startsWith('YOUR_');
export const sb = globalThis.__MOCK_SB__ || (configured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, detectSessionInUrl: true } })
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
  return el;
}

export const BN = ['ক', 'খ', 'গ', 'ঘ'];
export const EN = ['A', 'B', 'C', 'D'];
export const labelsFor = style => (style === 'en' ? EN : BN);

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const bnNum = n => String(n).replace(/[0-9]/g, d => BN_DIGITS[d]);

export function fmtMarks(x) {
  const n = Number(x);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}

export function toast(msg, kind = '') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('gone'), 3200);
  setTimeout(() => t.remove(), 3800);
}

export function errText(e) {
  return (e && (e.message || e.error_description || e.msg)) || String(e);
}

export async function getUser() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session ? data.session.user : null;
}

// Roles: owner > admin > examiner > examinee
export const ROLE_NAME = { owner: 'Owner', admin: 'Admin', examiner: 'Examiner', examinee: 'Examinee' };
export const isAdmin = p => !!p && !p.suspended && (p.role === 'owner' || p.role === 'admin' || (!p.role && p.is_admin));
export const isExaminer = p => !!p && !p.suspended && (isAdmin(p) || p.role === 'examiner');

export async function getProfile(user) {
  if (!user) return null;
  const { data } = await sb.from('ex_profiles').select('*').eq('id', user.id).maybeSingle();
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
  if (data === 'examiner') { toast('You are now an examiner.', 'good'); return { ...p, role: 'examiner', onboarded: true }; }
  toast('Examiner request sent. The owner or an admin will approve it.', 'good');
  return { ...p, onboarded: true, requested_role: 'examiner', requested_at: new Date().toISOString() };
}

export async function signIn(as) {
  if (as === 'examiner' || as === 'examinee') localStorage.setItem('ex_signin_as', as);
  else localStorage.removeItem('ex_signin_as');
  const redirectTo = location.href.split('#')[0];
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
  if (error) toast(errText(error), 'bad');
}

export async function signOut() {
  await sb.auth.signOut();
  location.href = 'index.html';
}

// Install as an app (Android Chrome shows this when the site can be installed)
let installPrompt = null;
const installBtn = h('button', { class: 'nav-link hidden', title: 'Add to your home screen',
  onclick: async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch { /* closed */ }
    installPrompt = null;
    installBtn.classList.add('hidden');
  } }, 'Install app');
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', ev => {
    ev.preventDefault();
    installPrompt = ev;
    installBtn.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; installBtn.classList.add('hidden'); });
  if ('serviceWorker' in navigator) {
    // When a new version of the site takes over, reload once so the page runs the new code at once.
    // Never during an exam (exam.html), so nobody loses their place.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || /(exam|practice)\.html$/.test(location.pathname)) return;
      reloaded = true; location.reload();
    });
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
}

// Header with app name, user and sign in/out
// The Ovikkha mark: an answered OMR bubble with a spark.
export const LOGO_SVG = '<svg viewBox="0 0 512 512" aria-hidden="true"><defs><linearGradient id="lg-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b34f2"/><stop offset="1" stop-color="#2a1a9e"/></linearGradient><linearGradient id="lg-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ff5d6"/><stop offset="1" stop-color="#21c7a8"/></linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#lg-a)"/><circle cx="236" cy="284" r="128" fill="none" stroke="#fff" stroke-width="50"/><circle cx="236" cy="284" r="74" fill="url(#lg-b)"/><path d="M206 286l22 24 42-48" fill="none" stroke="#2a1a9e" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/><path d="M396 60l16 56 56 16-56 16-16 56-16-56-56-16 56-16z" fill="#ffd166"/></svg>';
export function logoMark(cls = 'logo') {
  const s = h('span', { class: cls });
  s.innerHTML = LOGO_SVG;
  return s;
}

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H20v-3"/><path d="M9 7h7M9 11h5"/>',
  join: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 12h8M12 8v8"/>',
  grid: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ico');
  s.innerHTML = ICONS[name] || '';
  return s;
}

// Header: logo and name; on a phone a tab bar at the bottom (Home, Practice, Join, Dashboard or Sign in, Menu).
export function renderTopbar(user, profile) {
  const bar = $('#topbar');
  if (!bar) return;
  bar.innerHTML = '';
  const name = profile?.full_name || user?.user_metadata?.full_name || 'Signed in';
  const avatar = user?.user_metadata?.avatar_url
    ? h('img', { class: 'avatar', src: user.user_metadata.avatar_url, alt: '', referrerpolicy: 'no-referrer' })
    : user ? h('span', { class: 'avatar letter' }, (name.trim()[0] || '?').toUpperCase()) : null;
  const here = location.pathname.split('/').pop() || 'index.html';
  const link = (href, text) => h('a', { class: `nav-link${here === href ? ' on' : ''}`, href }, text);
  const nav = h('nav', { class: 'nav' }, ...[
    user ? h('div', { class: 'nav-who' }, avatar?.cloneNode(true), h('div', {}, h('div', { class: 'nav-name' }, name),
      profile?.role ? h('span', { class: `badge role-${profile.suspended ? 'suspended' : profile.role}` }, profile.suspended ? 'Suspended' : ROLE_NAME[profile.role]) : null)) : null,
    link('index.html', 'হোম'),
    link('practice.html', 'প্র্যাকটিস'),
    link('join.html', 'লিংক/কোড দিয়ে পরীক্ষা'),
    isExaminer(profile) ? link('admin.html', 'পরীক্ষক ড্যাশবোর্ড') : null,
    isAdmin(profile) ? link('panel.html', 'অ্যাডমিন') : null,
    installBtn,
    user ? h('button', { class: 'nav-link nav-out', onclick: signOut }, 'সাইন আউট') : null,
  ].filter(Boolean));
  const toggle = h('button', { class: 'menu-btn', 'aria-label': 'Menu', onclick: ev => { ev.stopPropagation(); bar.classList.toggle('open'); } },
    avatar || h('span', { class: 'burger' }, h('i'), h('i'), h('i')));
  document.addEventListener('click', ev => { if (!nav.contains(ev.target)) bar.classList.remove('open'); });
  bar.append(...[
    h('a', { class: 'brand', href: 'index.html' }, logoMark('brand-logo'), h('span', { class: 'brand-name' }, APP_NAME), h('small', { class: 'ver' }, 'v' + APP_VERSION)),
    h('div', { class: 'spacer' }),
    h('div', { class: 'top-links' },
      link('index.html', 'হোম'), link('practice.html', 'প্র্যাকটিস'), link('join.html', 'জয়েন'),
      isExaminer(profile) ? link('admin.html', 'ড্যাশবোর্ড') : null),
    user ? nav : null,
    user ? toggle : h('button', { class: 'btn small signin-top', onclick: () => signIn() }, googleIcon(), 'সাইন ইন'),
  ].filter(Boolean));
  renderTabbar(user, profile, here, () => bar.classList.toggle('open'));
  if (profile?.suspended && !$('#suspended-note')) {
    bar.after(h('div', { class: 'card warn', id: 'suspended-note', style: 'max-width:1100px;margin:12px auto 0' },
      h('b', {}, 'This account is suspended. '),
      profile.suspended_reason ? `Reason: ${profile.suspended_reason}. ` : '',
      'You cannot take or set exams. Contact the site owner if this is a mistake.'));
  }
}

function renderTabbar(user, profile, here, openMenu) {
  $('#tabbar')?.remove();
  if (document.body.classList.contains('in-exam')) return;
  const tab = (href, ic, text) => h('a', { class: `tab-i${here === href ? ' on' : ''}`, href }, icon(ic), h('span', {}, text));
  const bar = h('nav', { id: 'tabbar', 'aria-label': 'Main' },
    tab('index.html', 'home', 'হোম'),
    tab('practice.html', 'book', 'প্র্যাকটিস'),
    tab('join.html', 'join', 'জয়েন'),
    isExaminer(profile) ? tab('admin.html', 'grid', 'ড্যাশবোর্ড') : null,
    user ? h('button', { class: 'tab-i', onclick: ev => { ev.stopPropagation(); openMenu(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, icon('menu'), h('span', {}, 'মেনু'))
      : h('button', { class: 'tab-i', onclick: () => signIn() }, icon('user'), h('span', {}, 'সাইন ইন')));
  document.body.append(bar);
  document.body.classList.add('has-tabbar');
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
    h('h2', {}, 'Almost ready'),
    h('p', {}, 'The app is not connected to its database yet. Put the Supabase URL and publishable key in js/config.js (see README.md).'));
}

// Server clock offset in ms (server - local)
export async function serverOffset() {
  try {
    const t0 = Date.now();
    const { data } = await sb.rpc('ex_server_time');
    const t1 = Date.now();
    return new Date(data).getTime() - (t0 + t1) / 2;
  } catch { return 0; }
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
  const msg = 'Sign-in failed: ' + desc.replace(/\+/g, ' ');
  console.warn(msg);
  setTimeout(() => {
    const box = h('div', { class: 'card warn', id: 'auth-error' },
      h('h2', {}, 'Sign-in did not finish'),
      h('p', {}, msg),
      h('p', { class: 'small muted' }, 'Please try again in a minute. If it keeps happening, tell the site owner.'));
    const main = document.querySelector('main') || document.body;
    main.before(box);
  }, 800);
  // clean the address so a reload doesn't show it again
  history.replaceState(null, '', location.pathname);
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
    hint.className = 'lb-hint'; hint.textContent = 'Tap the picture to make it bigger';
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.append(close, big, hint);
    const done = () => { box.remove(); document.body.classList.remove('lb-open'); };
    close.onclick = done;
    box.onclick = ev => { if (ev.target === box) done(); };
    big.onclick = () => {
      if (big.classList.toggle('x2')) hint.textContent = 'Slide to move around. Tap again to fit the screen';
      else hint.textContent = 'Tap the picture to make it bigger';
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
  const fmt = s => { if (s < 10) return 'almost done'; const r = Math.round(s / 5) * 5; return r < 60 ? `about ${r} s left` : `about ${Math.floor(r / 60)} min ${String(r % 60).padStart(2, '0')} s left`; };
  const show = () => { el.textContent = left == null ? 'working out the time…' : fmt(left); };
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
