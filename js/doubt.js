// The AI doubt solver: a typed question or a photo, and a short step-by-step solution comes back.
import { $, h, sb, configured, getUser, getProfile, renderTopbar, signIn, googleIcon, toast, errText, icon, bnNum } from './common.js';
import { mathEl } from './math.js';
import { callHelper } from './aihelper.js';
import { photoButtons, blobToBase64 } from './photo.js';

const app = $('#app');
async function main() {
  const user = configured ? await getUser() : null;
  renderTopbar(user, await getProfile(user)); app.replaceChildren();
  if (!user) { app.append(h('div', { class: 'card center join-card gate' }, icon('help'), h('h1', {}, 'প্রশ্ন জিজ্ঞাসা'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  let pics = [];
  const text = h('textarea', { rows: 3, maxlength: 3000, placeholder: 'প্রশ্ন লিখুন, বা ছবি দিন (৪টি পর্যন্ত)' }), prev = h('div', { class: 'lab-fig doubt-pics' }), out = h('div', {});
  const paint = () => prev.replaceChildren(...pics.map((b, i) => h('span', { class: 'doubt-pic' }, h('img', { src: b.url ||= URL.createObjectURL(b), alt: '' }),
    h('button', { class: 'linkbtn', onclick: () => { pics.splice(i, 1); paint(); } }, 'সরান'))));
  const solved = r => [mathEl('div', { class: 'qbody doubt-q' }, r.question), r.solution ? mathEl('div', { class: 'pr-sol' }, r.solution) : h('div', { class: 'muted' }, r.note || 'সমাধান পাওয়া যায়নি।'),
    r.answer ? h('div', { class: 'doubt-a' }, h('span', {}, 'উত্তর: '), mathEl('b', {}, r.answer)) : null];
  const go = h('button', { class: 'btn big', onclick: async () => {
    if (!text.value.trim() && !pics.length) return text.focus();
    go.disabled = true;
    const card = h('div', { class: 'card' }, h('div', { class: 'busyline' }, h('span', { class: 'spin' }), 'সমাধান লেখা হচ্ছে…')); out.prepend(card);
    try {
      const images = await Promise.all(pics.map(async b => ({ mime: 'image/jpeg', data: await blobToBase64(b) })));
      const r = await callHelper({ mode: 'doubt', text: text.value.trim(), images });
      const items = r.items || (r.solution ? [r] : []);
      if (!items.length) throw new Error(r.note || 'সমাধান পাওয়া যায়নি। আরও স্পষ্ট ছবি দিন।');
      card.replaceChildren(...(items.length === 1 ? solved(items[0]) : items.map((it, i) => h('div', { class: 'doubt-item' }, h('div', { class: 'doubt-n' }, `প্রশ্ন ${bnNum(i + 1)}`), ...solved(it)))),
        h('div', { class: 'small muted pr-src' }, 'AI-এর লেখা, মিলিয়ে নেবেন'));
      text.value = ''; pics = []; paint();
    } catch (e) { card.replaceChildren(h('div', { class: 'muted' }, errText(e))); toast(errText(e), 'bad'); }
    go.disabled = false;
  } }, 'সমাধান দিন');
  app.append(h('h1', { class: 'pr-title' }, 'প্রশ্ন জিজ্ঞাসা'), h('div', { class: 'card stack' }, text, prev, photoButtons(async b => { pics.push(b); paint(); }, { max: 4, count: () => pics.length }), go), out);
}
main().catch(e => app.replaceChildren(h('div', { class: 'card warn' }, errText(e))));
