// Communities: an examiner's place for their students. The examiner makes channels and posts notices; students only read.
import { $, h, sb, configured, getUser, getProfile, renderTopbar, signIn, googleIcon, toast, errText, bnNum, qparam, isExaminer, icon, sheet, ask, moreMenu } from './common.js';
import { linkSheet } from './examiner.js';

const app = $('#app');
const inviteLink = c => `${new URL('.', location.href).href}community.html?join=${c.invite_code}`;
const when = t => new Date(t).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const KIND = { notice: ['bell', 'নোটিশ'], exam: ['grid', 'নতুন পরীক্ষা'], live: ['clock', 'লাইভ পরীক্ষা'], result: ['chart', 'ফলাফল'] };
let user, profile;

const copy = async t => { try { await navigator.clipboard.writeText(t); toast('লিংক কপি হয়েছে', 'good'); } catch { linkSheet(t); } };
const ok = r => { if (r.error) { toast(errText(r.error), 'bad'); return false; } return true; };

async function main() {
  user = configured ? await getUser() : null; profile = await getProfile(user);
  renderTopbar(user, profile); app.replaceChildren();
  const code = qparam('join');
  if (code) return joinPage(code);
  if (!user) { app.append(h('div', { class: 'card center join-card gate' }, icon('people'), h('h1', {}, 'কমিউনিটি'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান'))); return; }
  const id = qparam('id');
  return id ? room(id) : list();
}

async function joinPage(code) {
  const { data: c, error } = await sb.rpc('ex_community_info', { p_code: code });
  if (error || !c) { app.append(h('div', { class: 'card warn join-card' }, 'আমন্ত্রণ লিংকটি ঠিক নয়।')); return; }
  if (c.joined) { location.replace(`community.html?id=${c.id}`); return; }
  const go = h('button', { class: 'btn big', onclick: async () => { go.disabled = true; const { data, error: e } = await sb.rpc('ex_community_join', { p_code: code }); if (e) { go.disabled = false; return toast(errText(e), 'bad'); } location.replace(`community.html?id=${data}`); } }, 'যোগ দিন');
  app.append(h('div', { class: 'card center join-card gate' }, icon('people'), h('h1', {}, c.name), c.about ? h('p', { class: 'muted' }, c.about) : null, h('p', { class: 'small muted' }, `${c.host || ''} · ${bnNum(c.members)} জন সদস্য`),
    user ? go : h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে যোগ দিন')));
}

function edit(c, done) {
  const name = h('input', { type: 'text', maxlength: 60, placeholder: 'নাম', value: c?.name || '' }), about = h('textarea', { maxlength: 300, placeholder: 'পরিচিতি (ঐচ্ছিক)' }, c?.about || '');
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, c ? 'কমিউনিটির তথ্য' : 'নতুন কমিউনিটি'), name, about, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => {
    if (!name.value.trim()) return name.focus();
    const row = { name: name.value.trim(), about: about.value.trim() || null };
    const r = c ? await sb.from('ex_communities').update(row).eq('id', c.id).select().single() : await sb.from('ex_communities').insert(row).select().single();
    if (ok(r)) { close(); done(r.data); }
  } }, 'সেভ করুন'))));
  name.focus();
}

async function list() {
  const { data, error } = await sb.rpc('ex_my_nav');
  if (error) throw error;
  const inp = h('input', { type: 'text', placeholder: 'আমন্ত্রণ কোড বা লিংক', 'aria-label': 'আমন্ত্রণ কোড বা লিংক' });
  const go = () => { const m = inp.value.trim().match(/(?:join=)?([0-9a-z]{6,12})\s*$/i); if (m) location.href = `community.html?join=${m[1].toLowerCase()}`; else inp.focus(); };
  app.append(h('div', { class: 'page-head' }, h('h1', {}, 'কমিউনিটি'), isExaminer(profile) ? h('button', { class: 'btn', onclick: () => edit(null, c => { location.href = `community.html?id=${c.id}`; }) }, '+ নতুন') : null),
    ...data.communities.map(c => h('a', { class: 'card comm', href: `community.html?id=${c.id}` }, h('span', { class: 'comm-i' }, c.name.trim()[0]), h('b', { class: 'grow' }, c.name), c.mine ? h('span', { class: 'badge' }, 'আপনার') : null, c.unread ? h('i', { class: 'dot-n' }, bnNum(c.unread)) : null)),
    data.communities.length ? '' : h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো কমিউনিটিতে নেই।')), h('div', { class: 'card' }, h('div', { class: 'codebox' }, inp, h('button', { class: 'btn', onclick: go }, 'জয়েন'))));
}

async function room(id) {
  const [{ data: c, error }, { data: chans }, { data: posts }, { data: exams }] = await Promise.all([
    sb.from('ex_communities').select('*').eq('id', id).maybeSingle(), sb.from('ex_channels').select('*').eq('community_id', id).order('position').order('created_at'),
    sb.from('ex_posts').select('*').eq('community_id', id).order('created_at', { ascending: false }).limit(200), sb.from('ex_exams').select('id, title, status, live, starts_at, duration_min, share_code').eq('community_id', id).in('status', ['published', 'closed']).order('created_at', { ascending: false })]);
  if (error || !c) { app.append(h('div', { class: 'card warn' }, 'কমিউনিটি পাওয়া যায়নি।')); return; }
  const mine = c.created_by === user.id || ['owner', 'admin'].includes(profile.role);
  sb.rpc('ex_community_read', { p_community: id }).then(() => {});
  let ch = '';
  const feed = h('div', {}), tabs = h('div', { class: 'tabs' });
  const reload = () => { app.replaceChildren(); room(id); };
  const paint = () => {
    tabs.replaceChildren(...[{ id: '', name: 'সবার জন্য' }, ...chans].map(x => h('button', { class: `tab noicon${x.id === ch ? ' on' : ''}`, onclick: () => { ch = x.id; paint(); } }, x.id ? icon('hash') : icon('bell'), h('span', {}, x.name))),
      mine ? h('button', { class: 'tab', 'aria-label': 'চ্যানেল যোগ করুন', onclick: addChannel }, icon('plus')) : '');
    // the first tab shows everything, a channel only its own
    const show = posts.filter(p => !ch || p.channel_id === ch);
    const ex = p => { const e = exams.find(x => x.id === p.exam_id); return e ? h('a', { class: 'btn small', href: `join.html?c=${e.share_code}` }, e.status === 'published' ? 'পরীক্ষায় যান' : 'দেখুন') : null; };
    feed.replaceChildren(mine ? composer() : '', ...show.map(p => h('article', { class: 'card post' }, h('span', { class: `post-i ${p.kind}` }, icon(KIND[p.kind][0])), h('div', { class: 'grow' }, h('div', { class: 'small muted' }, KIND[p.kind][1], ' · ', when(p.created_at), !ch && p.channel_id ? ` · #${chans.find(x => x.id === p.channel_id)?.name || ''}` : ''),
      h('h3', {}, p.title), p.body ? h('p', { class: 'pre' }, p.body) : null, ex(p)), mine ? moreMenu([h('button', { class: 'more-item danger', onclick: async () => { if (await ask('নোটিশটি মুছবেন?', p.title, 'মুছে দিন', { danger: true }) && ok(await sb.from('ex_posts').delete().eq('id', p.id))) { posts.splice(posts.indexOf(p), 1); paint(); } } }, 'মুছে দিন')]) : null)),
      show.length ? '' : h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো নোটিশ নেই।')));
  };
  const composer = () => {
    let kind = 'notice';
    const title = h('input', { type: 'text', maxlength: 140, placeholder: 'শিরোনাম' }), body = h('textarea', { rows: 2, maxlength: 3000, placeholder: 'বিস্তারিত (ঐচ্ছিক)' });
    const exam = h('select', { class: 'hidden', 'aria-label': 'পরীক্ষা' }, h('option', { value: '' }, 'পরীক্ষা বেছে নিন'), ...exams.map(e => h('option', { value: e.id }, e.title)));
    const kinds = h('div', { class: 'seg' }, ...Object.entries(KIND).map(([k, [, t]]) => h('button', { type: 'button', class: k === kind ? 'on' : '', onclick: ev => { kind = k; kinds.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); exam.classList.toggle('hidden', k === 'notice'); } }, t)));
    exam.onchange = () => { const e = exams.find(x => x.id === exam.value); if (e && !title.value) title.value = kind === 'result' ? `${e.title}: ফলাফল প্রকাশ` : e.live && e.starts_at ? `${e.title}: ${when(e.starts_at)}` : e.title; };
    const btn = h('button', { class: 'btn', onclick: async () => {
      if (!title.value.trim()) return title.focus();
      btn.disabled = true;
      const r = await sb.from('ex_posts').insert({ community_id: id, channel_id: ch || null, kind, title: title.value.trim(), body: body.value.trim() || null, exam_id: exam.value || null }).select().single();
      btn.disabled = false; if (ok(r)) { posts.unshift(r.data); paint(); toast('সবার কাছে পাঠানো হয়েছে', 'good'); }
    } }, 'পাঠান');
    return h('details', { class: 'card' }, h('summary', {}, h('b', {}, ch ? `#${chans.find(x => x.id === ch)?.name}-এ নোটিশ দিন` : 'সবাইকে নোটিশ দিন')), h('div', { class: 'stack' }, kinds, exam, title, body, h('div', { class: 'actions' }, btn)));
  };
  const addChannel = () => {
    const n = h('input', { type: 'text', maxlength: 40, placeholder: 'যেমন: ব্যাচ ১, পদার্থবিজ্ঞান' });
    const close = sheet(h('div', { class: 'stack' }, h('h3', {}, 'নতুন চ্যানেল'), n, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => {
      if (!n.value.trim()) return n.focus();
      const r = await sb.from('ex_channels').insert({ community_id: id, name: n.value.trim(), position: chans.length }).select().single();
      if (ok(r)) { chans.push(r.data); ch = r.data.id; close(); paint(); }
    } }, 'যোগ করুন')))); n.focus();
  };
  const members = async () => {
    const { data, error: e } = await sb.rpc('ex_community_members', { p_community: id }); if (e) return toast(errText(e), 'bad');
    const box = h('div', { class: 'list' }, ...data.map(m => { const row = h('div', { class: 'topic' }, h('span', { class: 'grow' }, m.name || 'নাম নেই'), h('button', { class: 'linkbtn', onclick: async () => { if (ok(await sb.from('ex_members').delete().eq('community_id', id).eq('user_id', m.user_id))) row.remove(); } }, 'বাদ দিন')); return row; }));
    sheet(h('div', {}, h('h3', {}, `সদস্য (${bnNum(data.length)})`), data.length ? box : h('p', { class: 'muted' }, 'এখনো কেউ যোগ দেয়নি।')));
  };
  const cur = () => chans.find(x => x.id === ch);
  app.append(h('a', { class: 'backlink', href: 'community.html' }, '← কমিউনিটি'), h('div', { class: 'page-head' }, h('div', { class: 'grow' }, h('h1', {}, c.name), c.about ? h('div', { class: 'small muted' }, c.about) : null),
    mine ? h('button', { class: 'btn', onclick: () => copy(inviteLink(c)) }, 'আমন্ত্রণ লিংক কপি') : null,
    moreMenu(mine ? [h('button', { class: 'more-item', onclick: members }, 'সদস্য দেখুন'), h('a', { class: 'more-item', href: `admin.html?new=1&community=${id}` }, 'নতুন পরীক্ষা নিন'), h('button', { class: 'more-item', onclick: () => edit(c, reload) }, 'সেটিংস'),
      h('button', { class: 'more-item danger', onclick: async () => { if (!cur()) return toast('আগে একটি চ্যানেল খুলুন।'); if (await ask('চ্যানেলটি মুছবেন?', `#${cur().name} আর এর নোটিশগুলো মুছে যাবে।`, 'মুছে দিন', { danger: true }) && ok(await sb.from('ex_channels').delete().eq('id', ch))) reload(); } }, 'চ্যানেলটি মুছুন'),
      h('button', { class: 'more-item danger', onclick: async () => { if (await ask('কমিউনিটি মুছবেন?', `“${c.name}”, এর সব চ্যানেল, নোটিশ আর সদস্যতা মুছে যাবে।`, 'মুছে দিন', { danger: true }) && ok(await sb.from('ex_communities').delete().eq('id', id))) location.href = 'community.html'; } }, 'কমিউনিটি মুছুন')]
      : [globalThis.Notification?.permission === 'default' ? h('button', { class: 'more-item', onclick: async () => { toast(await Notification.requestPermission() === 'granted' ? 'নোটিফিকেশন চালু হয়েছে' : 'নোটিফিকেশন বন্ধ আছে'); } }, 'নোটিফিকেশন চালু করুন') : null,
        h('button', { class: 'more-item danger', onclick: async () => { if (await ask('কমিউনিটি ছাড়বেন?', '', 'হ্যাঁ, ছাড়ুন', { danger: true }) && ok(await sb.from('ex_members').delete().eq('community_id', id).eq('user_id', user.id))) location.href = 'community.html'; } }, 'কমিউনিটি ছাড়ুন')])),
  exams.filter(e => e.status === 'published').length ? h('div', { class: 'exam-grid slim' }, ...exams.filter(e => e.status === 'published').slice(0, 6).map(e => h('a', { class: 'card comm', href: `join.html?c=${e.share_code}` }, h('span', { class: 'comm-i' }, icon(e.live ? 'clock' : 'grid')), h('span', { class: 'grow' }, h('b', {}, e.title), h('div', { class: 'small muted' }, e.live ? when(e.starts_at) : `${bnNum(e.duration_min)} মিনিট`)), e.live ? h('span', { class: 'badge live' }, 'লাইভ') : null))) : '', tabs, feed);
  paint();
}
main().catch(e => app.replaceChildren(h('div', { class: 'card warn' }, errText(e))));
