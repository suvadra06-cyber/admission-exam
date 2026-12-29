// Push notifications (they reach the phone even when the app is closed) and the "install the app" nudge.
import { sb, h, icon, toast, sheet, logoMark, errText } from './common.js';
import { SUPABASE_URL } from './config.js';

const FN = `${SUPABASE_URL}/functions/v1/push`;
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const inAppBrowser = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|MicroMessenger|Snapchat|TikTok/.test(ua);
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (standalone()) ls.set('nk_installed', '1');

/* ---------- push ---------- */

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// on | off | blocked | ios-install (iPhone needs the app on the home screen first) | none
export async function pushState() {
  if (isIOS && !standalone()) return 'ios-install';
  if (!pushSupported()) return 'none';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function serverKey() {
  const r = await fetch(FN);
  if (!r.ok) throw new Error('নোটিফিকেশন সার্ভার এখন সাড়া দিচ্ছে না');
  const { key } = await r.json();
  if (!key) throw new Error('no key');
  return key;
}
// the service worker may fail to start (blocked storage, old browser): don't wait for it forever
const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('অ্যাপটি এই ব্রাউজারে পুরো চালু হয়নি। পাতাটি আবার খুলুন।')), 10000))]);
const keyBytes = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4)), c => c.charCodeAt(0));

async function save(sub) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('ex_push_save', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}

// Turn on: asks the phone's permission (must run from a tap), subscribes, saves it for this account.
export async function pushOn() {
  if (!pushSupported()) throw new Error('এই ব্রাউজারে নোটিফিকেশন চলে না');
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error(p === 'denied' ? 'নোটিফিকেশন ব্লক করা আছে। ব্রাউজারের সাইট সেটিংস থেকে চালু করুন।' : 'অনুমতি দেওয়া হয়নি');
  const reg = await swReady();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await serverKey()) });
  await save(sub);
  ls.set('nk_push_user', (await sb.auth.getUser()).data.user?.id || '');
}

export async function pushOff() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await sb.rpc('ex_push_drop', { p_endpoint: sub.endpoint }).then(() => {}, () => {});
  await sub.unsubscribe().catch(() => {});
}

// On sign-out: this phone stops getting the account's notifications, so the next person using it doesn't see them.
// The phone keeps its permission, and the next account to sign in here is linked to it again (pushResync).
export async function pushForget() {
  try { sessionStorage.removeItem('nk_push_sync'); localStorage.removeItem('nk_push_user'); } catch { /* private mode */ }
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await sb.rpc('ex_push_drop', { p_endpoint: sub.endpoint }).then(() => {}, () => {});
}

// On each visit: if this phone already said yes, make sure the server has it for whoever is signed in now.
export async function pushResync(userId) {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    if (sessionStorage.getItem('nk_push_sync') === userId) return;
    const reg = await swReady();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await serverKey()) });
    await save(sub);
    sessionStorage.setItem('nk_push_sync', userId); ls.set('nk_push_user', userId);
  } catch { /* try again next visit */ }
}

// The row in the menu: a switch, and a test once it is on.
export function pushRow() {
  const row = h('div', { class: 'push-row' });
  const draw = async () => {
    const st = await pushState();
    if (st === 'none') { row.replaceChildren(); return; }
    const sw = h('button', { class: `switch ${st === 'on' ? 'on' : ''}`, role: 'switch', 'aria-checked': String(st === 'on'), 'aria-label': 'নোটিফিকেশন' });
    const note = { on: 'নতুন পরীক্ষা, কমিউনিটি পোস্ট ও মন্তব্য ফোনে আসবে', off: 'অ্যাপ বন্ধ থাকলেও খবর পাবেন', blocked: 'ব্রাউজারে ব্লক করা আছে: সাইট সেটিংস থেকে Notifications চালু করুন', 'ios-install': 'iPhone-এ আগে অ্যাপটি হোম স্ক্রিনে যোগ করুন' }[st];
    sw.onclick = async () => {
      if (st === 'ios-install') { installSteps(); return; }
      if (st === 'blocked') { toast(note); return; }
      sw.disabled = true;
      try { if (st === 'on') await pushOff(); else { await pushOn(); toast('নোটিফিকেশন চালু হয়েছে', 'ok'); } } catch (e) { toast(errText(e), 'bad'); }
      draw();
    };
    const test = st === 'on' ? h('button', { class: 'btn small ghost', onclick: async ev => {
      ev.target.disabled = true;
      const { error } = await sb.rpc('ex_push_test');
      toast(error ? errText(error) : 'পরীক্ষামূলক নোটিফিকেশন পাঠানো হয়েছে', error ? 'bad' : 'ok');
      setTimeout(() => { ev.target.disabled = false; }, 4000);
    } }, 'পরীক্ষা করুন') : null;
    row.replaceChildren(h('div', { class: 'push-head' }, icon('bell'), h('div', { class: 'grow' }, h('b', {}, 'নোটিফিকেশন'), h('small', {}, note)), sw), ...(test ? [test] : []));
  };
  draw();
  return row;
}

// A card on the home page asking once (and again after a week) to turn notifications on.
export async function pushCard() {
  const st = await pushState();
  if (st !== 'off' || Notification.permission !== 'default') return null;
  if (Date.now() - Number(ls.get('nk_push_later') || 0) < 7 * 864e5) return null;
  const card = h('div', { class: 'nudge push-nudge' },
    h('span', { class: 'nudge-ic' }, icon('bell')),
    h('div', { class: 'grow' }, h('b', {}, 'নতুন পরীক্ষার খবর ফোনেই পান'), h('small', {}, 'Disha AI মডেল টেস্ট, লাইভ পরীক্ষা ও মন্তব্য এলে জানিয়ে দেব')),
    h('div', { class: 'nudge-btns' },
      h('button', { class: 'btn small', onclick: async () => {
        try { await pushOn(); toast('নোটিফিকেশন চালু হয়েছে', 'ok'); card.remove(); } catch (e) { toast(errText(e), 'bad'); }
      } }, 'চালু করুন'),
      h('button', { class: 'btn small ghost', onclick: () => { ls.set('nk_push_later', String(Date.now())); card.remove(); } }, 'পরে')));
  return card;
}

/* ---------- install ---------- */

let promptEv = null;
window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); promptEv = ev; });
window.addEventListener('appinstalled', () => { ls.set('nk_installed', '1'); promptEv = null; document.querySelector('.install-bar')?.remove(); });
export const canPrompt = () => !!promptEv;

async function installedAlready() {
  if (standalone() || ls.get('nk_installed')) return true;
  try { return !!(await navigator.getInstalledRelatedApps?.())?.length; } catch { return false; }
}

// How to install where the browser has no install button of its own.
export function installSteps() {
  const steps = isIOS
    ? ['Safari-তে সাইটটি খুলুন (অন্য অ্যাপের ভেতরের ব্রাউজারে হবে না)', 'নিচের শেয়ার বাটনে ট্যাপ করুন (বর্গের ভেতর থেকে ওপরে তীর)', '"Add to Home Screen" বেছে নিন, তারপর "Add"']
    : inAppBrowser
      ? ['ওপরের ⋮ বা ••• মেনুতে ট্যাপ করুন', '"Open in Chrome" বা "ব্রাউজারে খুলুন" বেছে নিন', 'Chrome-এ খুললে "ইনস্টল করুন" বাটন আসবে']
      : ['ওপরের ডান কোণে Chrome-এর ⋮ মেনুতে ট্যাপ করুন', '"অ্যাপ ইনস্টল করুন" বা "হোম স্ক্রিনে যোগ করুন" বেছে নিন', '"ইনস্টল করুন" চাপুন'];
  sheet(h('div', { class: 'install-sheet' },
    h('div', { class: 'install-hero' }, logoMark('install-logo'), h('div', {}, h('h3', {}, 'নির্ণায়ক অ্যাপ ইনস্টল করুন'))),
    h('ol', { class: 'install-steps' }, ...steps.map(s => h('li', {}, s))),
    h('button', { class: 'btn block', 'data-close': '' }, 'ঠিক আছে')));
}

export async function installNow() {
  if (promptEv) {
    promptEv.prompt();
    const { outcome } = await promptEv.userChoice.catch(() => ({}));
    promptEv = null;
    if (outcome === 'accepted') { ls.set('nk_installed', '1'); document.querySelector('.install-bar')?.remove(); }
    return;
  }
  installSteps();
}

// The bar at the bottom that says the app is not installed yet. Hidden for 3 days after "×".
export async function installNudge() {
  if (document.body.classList.contains('in-exam') || document.querySelector('.install-bar')) return;
  if (Date.now() - Number(ls.get('nk_install_later') || 0) < 3 * 864e5) return;
  await new Promise(r => setTimeout(r, 2500));   // give the browser time to offer its own install button
  if (await installedAlready()) return;
  if (!promptEv && !isIOS && !isAndroid) return;   // a computer without an install button: nothing to show
  if (document.body.classList.contains('in-exam')) return;
  const bar = h('div', { class: 'install-bar', role: 'dialog', 'aria-label': 'অ্যাপ ইনস্টল' },
    h('span', { class: 'ib-logo' }, logoMark('ib-mark')),
    h('div', { class: 'grow' }, h('b', {}, 'নির্ণায়ক অ্যাপটি ফোনে রাখুন'), h('small', {}, 'দ্রুত খুলবে, নতুন পরীক্ষার নোটিফিকেশন পাবেন')),
    h('button', { class: 'btn small', onclick: installNow }, icon('install'), 'ইনস্টল'),
    h('button', { class: 'ib-x', 'aria-label': 'বন্ধ করুন', onclick: () => { ls.set('nk_install_later', String(Date.now())); bar.remove(); } }, '×'));
  document.body.append(bar);
}
