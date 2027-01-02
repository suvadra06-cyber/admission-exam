// The feedback card on the home page: a short, polite ask for ideas. It closes with × or a swipe to the side,
// stays away for 14 days after that, and for 60 days after someone has sent their thoughts.
import { sb, h, toast, errText, APP_VERSION, track } from './common.js';

const HIDE = 'nk_fb_hide', SENT = 'nk_fb_sent', DAY = 86400000;
const TOPICS = ['নতুন ফিচার', 'প্রশ্ন ও মডেল টেস্ট', 'সাইটের গতি', 'দেখতে কেমন', 'সমস্যা বা ত্রুটি', 'অন্য কিছু'];

const since = k => { try { return Date.now() - Number(localStorage.getItem(k) || 0); } catch { return Infinity; } };
const stamp = k => { try { localStorage.setItem(k, String(Date.now())); } catch { /* private mode */ } };

export function feedbackCard() {
  if (since(HIDE) < 14 * DAY || since(SENT) < 60 * DAY) return null;
  const picked = new Set();
  const chips = h('div', { class: 'fb-chips' }, ...TOPICS.map(t => h('button', { type: 'button', class: 'fb-chip', 'aria-pressed': 'false', onclick: ev => {
    const b = ev.currentTarget, on = !picked.has(t);
    if (on) picked.add(t); else picked.delete(t);
    b.setAttribute('aria-pressed', String(on));
  } }, t)));
  const text = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'কী ভালো লাগছে, কী যোগ হলে আরও কাজে লাগবে, কোথায় অসুবিধা হচ্ছে…', 'aria-label': 'আপনার মতামত' });
  const send = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!picked.size && !text.value.trim()) { text.focus(); return; }
    send.disabled = true;
    const { error } = await sb.rpc('ex_feedback_send', { p_topics: [...picked].join(', '), p_body: text.value.trim(), p_page: 'home', p_version: APP_VERSION });
    if (error) { send.disabled = false; toast(errText(error), 'bad'); return; }
    stamp(SENT); track('feedback:sent');
    card.replaceChildren(h('div', { class: 'fb-thanks' }, h('b', {}, 'ধন্যবাদ!'), h('p', { class: 'small muted' }, 'আপনার মতামত আমরা পেয়েছি। প্রতিটি পরামর্শ আমরা পড়ি।')));
    setTimeout(() => close(false), 3500);
  } }, 'পাঠান');
  const close = (asked = true) => {
    if (asked) { stamp(HIDE); track('feedback:closed'); }
    card.classList.add('gone'); setTimeout(() => card.remove(), 240);
  };
  const card = h('section', { class: 'card fb-card', 'aria-label': 'মতামত' },
    h('button', { class: 'x', type: 'button', 'aria-label': 'বন্ধ করুন', title: 'বন্ধ করুন', onclick: () => close() }, '×'),
    h('div', { class: 'fb-k small muted' }, 'আপনার মতামত'),
    h('h3', {}, 'নির্ণায়ক আরও ভালো করতে আপনার পরামর্শ দিন'),
    h('p', { class: 'small muted' }, 'কোন বিষয়ে বলতে চান, বেছে নিন। চাইলে দু-এক লাইন লিখুন। লেখাটি সরাসরি নির্ণায়ক টিমের কাছে যায়।'),
    chips, text, h('div', { class: 'fb-act' }, send, h('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'এখন না')));

  // swipe it away to either side
  let x0 = null, y0 = 0, dx = 0;
  card.addEventListener('touchstart', ev => { if (ev.target.closest('textarea, button')) return; x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; dx = 0; card.style.transition = 'none'; }, { passive: true });
  card.addEventListener('touchmove', ev => {
    if (x0 == null) return;
    dx = ev.touches[0].clientX - x0;
    if (Math.abs(ev.touches[0].clientY - y0) > Math.abs(dx)) { x0 = null; card.style.transform = ''; return; }
    card.style.transform = `translateX(${dx}px)`; card.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 300));
  }, { passive: true });
  card.addEventListener('touchend', () => {
    if (x0 == null) return;
    x0 = null; card.style.transition = '';
    if (Math.abs(dx) > 90) { card.style.transform = `translateX(${dx > 0 ? 110 : -110}%)`; close(); }
    else { card.style.transform = ''; card.style.opacity = ''; }
  });
  return card;
}

// 9.2.0: the ask comes once, as a small pop-up, and only to students who already know the site:
// used on at least 5 different days, with an account at least a week old. A new sign-in never sees it.
const ASKED = 'nk_fb_asked', DAYS = 'nk_days';
function useDays() {
  try {
    const today = new Date().toLocaleDateString('en-CA'), d = JSON.parse(localStorage.getItem(DAYS) || '[]');
    if (!d.includes(today)) { d.push(today); localStorage.setItem(DAYS, JSON.stringify(d.slice(-30))); }
    return d.length;
  } catch { return 0; }
}
export function feedbackPopup(profile, sheet) {
  const days = useDays();
  try { if (localStorage.getItem(ASKED) || localStorage.getItem(SENT)) return; } catch { return; }
  const age = profile?.created_at ? Date.now() - new Date(profile.created_at).getTime() : 0;
  if (days < 5 || age < 7 * DAY) return;
  setTimeout(() => {
    if (document.querySelector('.sheet-back') || document.hidden) return;   // never on top of something they are doing
    stamp(ASKED); track('feedback:shown');
    const picked = new Set();
    const chips = h('div', { class: 'fb-chips' }, ...TOPICS.map(t => h('button', { type: 'button', class: 'fb-chip', 'aria-pressed': 'false', onclick: ev => {
      const b = ev.currentTarget, on = !picked.has(t);
      if (on) picked.add(t); else picked.delete(t);
      b.setAttribute('aria-pressed', String(on));
    } }, t)));
    const text = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'কী ভালো লাগছে, কী যোগ হলে আরও কাজে লাগবে…', 'aria-label': 'আপনার মতামত' });
    const body = h('div', { class: 'fb-pop' });
    const send = h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!picked.size && !text.value.trim()) { text.focus(); return; }
      send.disabled = true;
      const { error } = await sb.rpc('ex_feedback_send', { p_topics: [...picked].join(', '), p_body: text.value.trim(), p_page: 'home', p_version: APP_VERSION });
      if (error) { send.disabled = false; toast(errText(error), 'bad'); return; }
      stamp(SENT); track('feedback:sent');
      body.replaceChildren(h('div', { class: 'fb-thanks' }, h('b', {}, 'ধন্যবাদ!'), h('p', { class: 'small muted' }, 'আপনার মতামত আমরা পেয়েছি।')));
      setTimeout(() => close(), 2200);
    } }, 'পাঠান');
    body.append(h('h3', {}, 'নির্ণায়ক কেমন লাগছে?'), h('p', { class: 'small muted' }, 'কোথায় আরও ভালো করা যায়, জানালে আমরা সেভাবে সাজাব।'),
      chips, text, h('div', { class: 'actions' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { track('feedback:closed'); close(); } }, 'এখন না'), send));
    const close = sheet(body);
  }, 4000);
}
