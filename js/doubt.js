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
  let pic = null;
  const text = h('textarea', { rows: 3, maxlength: 3000, placeholder: 'প্রশ্নটি লিখুন, বা ছবি দিন' }), prev = h('div', { class: 'lab-fig' }), out = h('div', {});
  const setPic = b => { pic = b; prev.replaceChildren(...(b ? [h('img', { src: URL.createObjectURL(b), alt: '' }), h('button', { class: 'linkbtn', onclick: () => setPic(null) }, 'সরান')] : [])); };
  const go = h('button', { class: 'btn big', onclick: async () => {
    if (!text.value.trim() && !pic) return text.focus();
    go.disabled = true;
    const card = h('div', { class: 'card' }, h('div', { class: 'busyline' }, h('span', { class: 'spin' }), 'সমাধান লেখা হচ্ছে…')); out.prepend(card);
    try {
      const r = await callHelper({ mode: 'doubt', text: text.value.trim(), images: pic ? [{ mime: 'image/jpeg', data: await blobToBase64(pic) }] : [] });
      if (!r.solution) throw new Error(r.note || 'সমাধান পাওয়া যায়নি। আরও স্পষ্ট ছবি দিন।');
      card.replaceChildren(mathEl('div', { class: 'qbody doubt-q' }, r.question), mathEl('div', { class: 'pr-sol' }, r.solution), r.answer ? h('div', { class: 'doubt-a' }, h('span', {}, 'উত্তর: '), mathEl('b', {}, r.answer)) : null, h('div', { class: 'small muted pr-src' }, 'AI-এর লেখা, মিলিয়ে নেবেন'));
      text.value = ''; setPic(null);
    } catch (e) { card.replaceChildren(h('div', { class: 'muted' }, errText(e))); toast(errText(e), 'bad'); }
    go.disabled = false;
  } }, 'সমাধান দিন');
  app.append(h('h1', { class: 'pr-title' }, 'প্রশ্ন জিজ্ঞাসা'), h('div', { class: 'card stack' }, text, prev, photoButtons(async b => setPic(b), { max: 1 }), go), out);
}
main().catch(e => app.replaceChildren(h('div', { class: 'card warn' }, errText(e))));
