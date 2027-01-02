// Admin panel: owner and admins manage people, examiner requests, exams, notices and settings.
import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  toast, errText, ROLE_NAME, isAdmin, isExaminer, bnNum, ask, sheet, fmtMarks, saveCsv, ACT_WORD, ACT_ICON, icon, timeAgo, activityRow, BN, pageFailed, avatarEl } from './common.js';
import { mathEl } from './math.js';
import { T, reasonName, chapterName } from './qtools.js';
import { SUBJECTS } from './syllabus.js';
import { questionsByIds } from './bank.js';

const app = $('#app');
const me = { profile: null, owner: false };
const TABS = [
  ['overview', 'সারাংশ'], ['online', 'অনলাইন'], ['live', 'লাইভ'], ['usage', 'ব্যবহার'], ['feedback', 'মতামত'], ['activity', 'কার্যকলাপ'], ['users', 'মানুষ'], ['reports', 'রিপোর্ট'], ['qreports', T('প্রশ্নে ভুল', 'Question reports')], ['requests', 'অনুরোধ'],
  ['exams', 'পরীক্ষা'], ['marks', 'নম্বর'], ['notices', 'নোটিশ'], ['ai', 'AI'], ['settings', 'সেটিংস'], ['log', 'কার্যলিপি'],
];

const when = t => t ? new Date(t).toLocaleString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const roleBadge = p => h('span', { class: `badge role-${p.suspended ? 'suspended' : p.role}` }, p.suspended ? 'স্থগিত' : ROLE_NAME[p.role] || p.role);

async function main() {
  if (!configured) { app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = user ? await getProfile(user) : null;
  renderTopbar(user, profile);
  app.innerHTML = '';
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'অ্যাডমিন'), h('button', { class: 'btn big gbtn', onclick: () => signIn() }, googleIcon(), 'Google দিয়ে চালিয়ে যান')));
    return;
  }
  if (!isExaminer(profile)) {
    app.append(h('div', { class: 'card warn' }, 'এই পাতা প্রতিষ্ঠাতা ও অ্যাডমিনের জন্য।'));
    return;
  }
  me.profile = profile;
  me.owner = profile.role === 'owner';
  me.admin = isAdmin(profile);
  // a teacher sees only live invigilation here
  if (!me.admin) {
    app.append(h('h1', {}, 'লাইভ পাহারা'));
    try { app.append(await live()); } catch (e) { app.append(h('div', { class: 'card warn' }, errText(e))); }
    return;
  }

  const nav = h('div', { class: 'tabs' });
  const body = h('div', { id: 'panel-body' });
  app.append(h('h1', {}, 'অ্যাডমিন'), nav, body);

  const show = async key => {
    history.replaceState(null, '', `#${key}`);
    for (const b of nav.children) b.classList.toggle('on', b.dataset.tab === key);
    body.innerHTML = '';
    body.append(h('div', { class: 'center muted', style: 'padding:30px' }, h('span', { class: 'spin' })));
    try {
      const view = await VIEWS[key]();
      body.innerHTML = '';
      body.append(view);
    } catch (e) {
      body.innerHTML = '';
      body.append(h('div', { class: 'card warn' }, errText(e)));
    }
  };
  for (const [key, label] of TABS) {
    if ((key === 'settings' || key === 'activity') && !me.owner) continue;
    nav.append(h('button', { class: 'tab', dataset: { tab: key }, onclick: () => show(key) }, label));
  }
  me.show = show;
  const start = location.hash.slice(1);
  show(TABS.some(t => t[0] === start) && !((start === 'settings' || start === 'activity') && !me.owner) ? start : 'overview');
}

async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------- online now, feature use, feedback
const PAGE_BN = { 'index.html': 'হোম', 'exams.html': 'পরীক্ষা', 'exam.html': 'পরীক্ষা দিচ্ছে', 'join.html': 'কোড দিয়ে', 'practice.html': 'অনুশীলন', 'papers.html': 'প্রশ্নব্যাংক (নতুন)', 'me.html': 'অগ্রগতি',
  'result.html': 'ফলাফল', 'bank.html': 'প্রশ্ন ব্যাংক', 'community.html': 'কমিউনিটি', 'doubt.html': 'প্রশ্ন জিজ্ঞাসা', 'admin.html': 'পরীক্ষক', 'panel.html': 'অ্যাডমিন', 'student.html': 'শিক্ষার্থী' };
const FEATURE_BN = {
  home: 'হোম (নতুন রূপ)', papers: 'প্রশ্নব্যাংক পাতা', exams: 'পরীক্ষার পাতা', 'exams:code': 'কোড দিয়ে যোগ', 'challenge:make': 'চ্যালেঞ্জ পাঠানো', 'challenge:start': 'চ্যালেঞ্জ দেওয়া',
  'lab:fill': 'ল্যাব: পুরো প্রশ্নপত্র', 'lab:swap': 'ল্যাব: প্রশ্ন বদল', 'feedback:sent': 'মতামত পাঠানো', 'feedback:closed': 'মতামত কার্ড বন্ধ',
  'practice:home': 'অনুশীলন: শুরু', 'practice:quick': 'দ্রুত টেস্ট', 'practice:set': 'প্রশ্নপত্র', 'practice:uni': 'বিশ্ববিদ্যালয়', 'practice:challenge': 'চ্যালেঞ্জের পাতা', 'practice:view': 'অনুশীলন: অন্য পাতা',
};
const featureName = f => FEATURE_BN[f] || (f.startsWith('page:') ? `পাতা: ${PAGE_BN[`${f.slice(5)}.html`] || PAGE_BN[f.slice(5)] || f.slice(5)}` : f.startsWith('practice:') ? `অনুশীলন: ${f.slice(9)}` : f);
const pageName = p => { const f = String(p || '').split('?')[0].replace(/^\//, '') || 'index.html'; return PAGE_BN[f] || PAGE_BN[`${f}.html`] || f; };

async function online() {
  const box = h('div', { class: 'stack' });
  let timer = null;
  const load = async () => {
    if (!box.isConnected && timer) { clearInterval(timer); return; }
    if (document.visibilityState !== 'visible' && timer) return;
    const d = await rpc('ex_online_now') || {};
    const now = d.now || [];
    box.replaceChildren(
      h('div', { class: 'stat-grid' },
        h('div', { class: 'stat' }, h('b', {}, bnNum(now.length)), h('span', {}, 'এখন অনলাইন')),
        h('div', { class: 'stat' }, h('b', {}, bnNum(now.filter(r => r.sitting).length)), h('span', {}, 'পরীক্ষা দিচ্ছে')),
        h('div', { class: 'stat' }, h('b', {}, bnNum(d.today || 0)), h('span', {}, 'আজ এসেছে')),
        h('div', { class: 'stat' }, h('b', {}, bnNum(d.week || 0)), h('span', {}, '৭ দিনে'))),
      h('p', { class: 'small muted' }, 'গত ৩ মিনিটে যাঁদের কোনো পাতা খোলা ছিল। প্রতি ৩০ সেকেন্ডে নতুন করে আসে।'),
      now.length ? h('div', { class: 'card list-card' }, ...now.map(r => h('div', { class: 'list-row' },
        avatarEl(r.avatar, r.name),
        h('div', { class: 'grow' }, h('b', {}, r.name), h('div', { class: 'small muted' }, `${pageName(r.page)} · ${timeAgo(r.seen_at)}`)),
        r.sitting ? h('span', { class: 'badge live' }, 'পরীক্ষায়') : r.role && r.role !== 'student' ? h('span', { class: 'badge gray' }, ROLE_NAME[r.role] || r.role) : null)))
        : h('div', { class: 'empty' }, h('p', {}, 'এই মুহূর্তে কেউ অনলাইনে নেই।')));
  };
  await load();
  timer = setInterval(() => load().catch(() => {}), 30000);
  return box;
}

async function usage() {
  const box = h('div', { class: 'stack' }), body = h('div', { class: 'stack' });
  let days = 7;
  const seg = h('div', { class: 'seg' }, ...[[7, '৭ দিন'], [30, '৩০ দিন']].map(([v, t]) => h('button', { type: 'button', class: v === days ? 'on' : '',
    onclick: ev => { days = v; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); load().catch(e => body.replaceChildren(h('div', { class: 'card warn' }, errText(e)))); } }, t)));
  const load = async () => {
    const d = await rpc('ex_usage_report', { p_days: days }) || {};
    const feats = d.features || [], top = Math.max(1, ...feats.map(f => f.people));
    const pages = feats.filter(f => f.feature.startsWith('page:')), tools = feats.filter(f => !f.feature.startsWith('page:'));
    const bars = list => h('div', { class: 'card use-list' }, ...list.map(f => h('div', { class: 'use-row' },
      h('span', { class: 'use-name' }, featureName(f.feature)),
      h('span', { class: 'use-bar' }, h('i', { style: `width:${Math.round(100 * f.people / top)}%` })),
      h('span', { class: 'use-n small' }, `${bnNum(f.people)} জন · ${bnNum(f.uses)} বার`))));
    body.replaceChildren(...[
      h('div', { class: 'stat-grid' }, h('div', { class: 'stat' }, h('b', {}, bnNum(d.people || 0)), h('span', {}, `জন ${bnNum(days)} দিনে`)),
        h('div', { class: 'stat' }, h('b', {}, bnNum((d.days || []).at(-1)?.people || 0)), h('span', {}, 'শেষ দিনে'))),
      feats.length ? null : h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো হিসাব জমেনি। শিক্ষার্থীরা সাইট ব্যবহার করলে এখানে আসবে।')),
      tools.length ? h('h3', {}, 'ফিচার') : null, tools.length ? bars(tools) : null,
      pages.length ? h('h3', {}, 'পাতা') : null, pages.length ? bars(pages) : null,
      h('p', { class: 'small muted' }, 'প্রতিটি ফিচার একজন শিক্ষার্থীর এক সেশনে একবার গোনা হয়। কী লিখেছেন বা উত্তর দিয়েছেন তা এখানে রাখা হয় না।')].filter(Boolean));
  };
  box.append(seg, body);
  await load();
  return box;
}

async function feedback() {
  const rows = await rpc('ex_feedback_list') || [];
  if (!rows.length) return h('div', { class: 'empty' }, h('p', {}, 'এখনো কোনো মতামত আসেনি।'));
  return h('div', { class: 'stack' }, h('p', { class: 'small muted' }, `${bnNum(rows.length)}টি মতামত, নতুনগুলো আগে।`),
    ...rows.map(r => h('div', { class: 'card fb-item' },
      h('div', { class: 'row', style: 'gap:10px;align-items:center' }, avatarEl(r.avatar, r.name),
        h('div', { class: 'grow' }, h('b', {}, r.name), h('div', { class: 'small muted' }, `${when(r.at)}${r.page ? ` · ${pageName(r.page)}` : ''}${r.version ? ` · v${r.version}` : ''}`))),
      r.topics ? h('div', { class: 'fb-chips' }, ...r.topics.split(',').filter(Boolean).map(t => h('span', { class: 'badge gray' }, t.trim()))) : null,
      r.body ? h('p', { class: 'fb-body' }, r.body) : null)));
}

// ---------------------------------------------------------------- overview
async function overview() {
  const o = await rpc('ex_admin_overview') || {};
  const tile = (n, label, tab) => h('button', { class: 'stat', onclick: tab ? () => me.show(tab) : null },
    h('div', { class: 'stat-n' }, bnNum(n ?? 0)), h('div', { class: 'small muted' }, label));
  return h('div', {},
    o.requests ? h('div', { class: 'card notice' }, h('b', {}, `${bnNum(o.requests)}টি পরীক্ষক অনুরোধ আছে। `),
      h('a', { href: '#requests', onclick: e => { e.preventDefault(); me.show('requests'); } }, 'দেখুন')) : null,
    h('div', { class: 'stat-grid' },
      tile(o.users, 'মোট মানুষ', 'users'),
      tile(o.examinees, 'শিক্ষার্থী', 'users'),
      tile(o.examiners, 'পরীক্ষক', 'users'),
      tile(o.admins, 'অ্যাডমিন', 'users'),
      tile(o.suspended, 'স্থগিত', 'users'),
      tile(o.exams, 'পরীক্ষা', 'exams'),
      tile(o.published, 'এখন চালু', 'exams'),
      tile(o.finished, 'জমা উত্তরপত্র', null),
      tile(o.today, 'গত ২৪ ঘণ্টায় শুরু', null)),
    h('p', { class: 'small muted' }, o.needs_approval ? 'নতুন পরীক্ষকের অনুমোদন লাগে।' : 'নতুন পরীক্ষক সাথে সাথে অনুমোদিত হয়।'));
}

// ---------------------------------------------------------------- live: who is sitting a test right now, every tick, with their clock
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const keyCache = new Map();
async function live() {
  const box = h('div', {}), note = h('p', { class: 'small muted' }, 'প্রতি ৫ সেকেন্ডে নতুন করে আসে। সবুজ সঠিক, লাল ভুল, ধূসর এখনো দেয়নি। ট্যাব বদল মানে পরীক্ষার মাঝে অন্য ট্যাব বা অ্যাপে যাওয়া।');
  let timer = null, clock = null;
  const cardCache = new Map();
  // panel.html?live=<test id> opens the watch on one test; the chips switch between tests
  let pick = new URLSearchParams(location.search).get('live') || '';
  const chips = h('div', { class: 'filters kind-tabs live-filter' });
  const keyOf = r => String(r.src === 'exam' ? r.exam_id : r.set || '');
  const clockText = d => { const s = Math.max(0, Math.floor((new Date(d) - Date.now()) / 1000)); return `${bnNum(String(Math.floor(s / 60)).padStart(2, '0'))}:${bnNum(String(s % 60).padStart(2, '0'))}`; };
  const load = async () => {
    if (!box.isConnected && timer) { clearInterval(timer); clearInterval(clock); return; }
    const all = await rpc('ex_live_list') || [];
    const groups = new Map(); all.forEach(r => { const k = keyOf(r), g = groups.get(k) || { k, title: r.title, n: 0 }; g.n++; groups.set(k, g); });
    chips.replaceChildren(...[{ k: '', title: 'সব', n: all.length }, ...groups.values(), ...(pick && !groups.has(pick) ? [{ k: pick, title: 'এই পরীক্ষা', n: 0 }] : [])].map(g =>
      h('button', { class: `tab${g.k === pick ? ' on' : ''}`, type: 'button', onclick: () => { pick = g.k; load().catch(() => {}); } }, h('span', {}, g.title), h('span', { class: 'tab-n' }, bnNum(g.n)))));
    const rows = pick ? all.filter(r => keyOf(r) === pick) : all;
    // answer keys for practice papers (bank questions), fetched once per question
    const need = [...new Set(rows.flatMap(r => r.qids || []))].filter(id => !keyCache.has(id) && /^[0-9a-f-]{36}$/.test(id));
    if (need.length) (await questionsByIds(need).catch(() => [])).forEach(q => keyCache.set(String(q.id), q.a));
    // keep a card that has not changed, so the page does not flicker and a button stays put while a teacher reaches for it
    const seen = new Map();
    box.replaceChildren(...(rows.length ? rows.map(r => {
      const id = `${r.src}|${r.user_id || r.name}|${r.attempt || keyOf(r)}`;
      const sig = JSON.stringify([r.answers, r.ticks, r.switches, r.stopped, r.deadline, Math.floor((Date.now() - new Date(r.updated_at)) / 60000), (r.qids || []).every(q => keyCache.has(q))]);
      const old = cardCache.get(id);
      if (old && old.sig === sig) { seen.set(id, old); return old.el; }
      let cells;
      if (r.src === 'practice') {
        cells = (r.qids || []).map((id, i) => { const c = r.answers?.[i + 1], a = keyCache.get(id); return { n: i + 1, c, ok: c == null || a == null ? null : c === a }; });
      } else {
        const by = new Map((r.ticks || []).map(t => [t.n, t]));
        cells = Array.from({ length: Math.max(r.total || 0, ...[...by.keys()]) }, (_, i) => { const t = by.get(i + 1); return { n: i + 1, c: t?.c, ok: t ? t.ok : null }; });
      }
      const done = cells.filter(x => x.c != null), right = done.filter(x => x.ok === true).length, wrong = done.filter(x => x.ok === false).length;
      const sw = r.switches || 0;
      const el = h('div', { class: `card live-card${r.stopped ? ' stopped' : ''}` },
        h('div', { class: 'live-top' },
          r.user_id && !String(r.name).startsWith('অতিথি') && me.admin ? h('a', { class: 'grow', href: `student.html?id=${r.user_id}` }, h('b', {}, r.name || 'শিক্ষার্থী')) : h('b', { class: 'grow' }, r.name || 'অতিথি'),
          h('span', { class: `badge ${sw ? 'warn' : 'gray'} live-sw`, title: 'অন্য ট্যাব বা অ্যাপে কতবার গেছে' }, icon('alert'), h('span', {}, `ট্যাব বদল ${bnNum(sw)}`)),
          h('span', { class: 'badge live-clock', dataset: { d: r.deadline } }, clockText(r.deadline)),
          r.stopped ? h('span', { class: 'badge bad' }, 'বন্ধ করা হয়েছে') : h('button', { class: 'btn small danger', type: 'button', onclick: () => stopOne(r) }, 'স্থগিত করুন')),
        h('div', { class: 'small muted' }, `${r.title} · ${r.src === 'exam' ? 'পরীক্ষা' : 'অনুশীলন'} · শেষ টিক ${timeAgo(r.updated_at)}`),
        h('div', { class: 'small' }, `দিয়েছে ${bnNum(done.length)}/${bnNum(cells.length)} · সঠিক ${bnNum(right)} · ভুল ${bnNum(wrong)}`),
        h('div', { class: 'live-grid' }, ...cells.map(x => h('span', { class: `lv${x.c == null ? '' : x.ok === true ? ' ok' : x.ok === false ? ' no' : ' on'}`, title: `${x.n}` }, h('i', {}, bnNum(x.n)), x.c != null ? h('b', {}, LETTERS[x.c] || '?') : null))));
      seen.set(id, { sig, el });
      return el;
    }) : [h('div', { class: 'card muted' }, pick ? 'এই পরীক্ষা এখন কেউ দিচ্ছে না। কেউ শুরু করলে এখানে দেখাবে।' : 'এখন কেউ পরীক্ষা দিচ্ছে না।')]));
    cardCache.clear(); seen.forEach((v, k) => cardCache.set(k, v));
  };
  // stop one student's sitting: what they answered is submitted, and they see that the invigilator stopped it
  const stopOne = async r => {
    if (!await ask(`${r.name || 'এই শিক্ষার্থী'}-এর পরীক্ষা বন্ধ করবেন?`, 'এখন পর্যন্ত যা দিয়েছে তা জমা হয়ে যাবে, আর বাকি প্রশ্ন দিতে পারবে না। এটা ফেরানো যায় না।', 'স্থগিত করুন', { danger: true })) return;
    const { error } = await sb.rpc('ex_live_stop', { p_src: r.src, p_user: r.user_id, p_attempt: r.attempt || null });
    if (error) { toast(errText(error), 'bad'); return; }
    toast('পরীক্ষা বন্ধ করা হয়েছে।', 'good'); load().catch(() => {});
  };
  await load();
  timer = setInterval(() => load().catch(() => {}), 5000);
  clock = setInterval(() => { if (!box.isConnected) { clearInterval(clock); clearInterval(timer); return; } box.querySelectorAll('.live-clock').forEach(b => { b.textContent = clockText(b.dataset.d); }); }, 1000);
  return h('div', {}, note, chips, box);
}

// ---------------------------------------------------------------- people
async function users() {
  const search = h('input', { type: 'search', placeholder: 'নাম বা ইমেইল' });
  const filter = h('select', {},
    h('option', { value: '' }, 'সবাই'), h('option', { value: 'owner' }, 'প্রতিষ্ঠাতা'), h('option', { value: 'admin' }, 'অ্যাডমিন'),
    h('option', { value: 'examiner' }, 'পরীক্ষক'), h('option', { value: 'examinee' }, 'শিক্ষার্থী'), h('option', { value: 'suspended' }, 'স্থগিত'));
  const list = h('div', {});
  const load = async () => {
    list.innerHTML = '';
    list.append(h('div', { class: 'muted small' }, 'লোড হচ্ছে…'));
    let rows;
    try { rows = await rpc('ex_admin_users', { p_search: search.value.trim() || null }); }
    catch (e) { list.innerHTML = ''; list.append(errText(e)); return; }
    const f = filter.value;
    const { data: prem } = await sb.from('ex_profiles').select('id, premium').eq('premium', true); const has = new Set((prem || []).map(p => p.id)); (rows || []).forEach(r => { r.premium = has.has(r.id); });
    rows = (rows || []).filter(r => !f || (f === 'suspended' ? r.suspended : r.role === f));
    list.innerHTML = '';
    if (!rows.length) { list.append(h('p', { class: 'muted' }, 'কেউ মেলেনি।')); return; }
    for (const r of rows) list.append(userRow(r, load));
  };
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
  filter.addEventListener('change', load);
  await load();
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:12px' }, search, filter),
    me.owner ? h('div', { class: 'row', style: 'margin:-4px 0 12px' }, h('button', { class: 'btn small ghost', onclick: broadcast }, 'সব শিক্ষার্থীকে মন্তব্য')) : null, list);
}

// One remark to every student (not suspended). It shows under Remarks on each one's progress page.
async function broadcast() {
  let n = 0; try { n = await rpc('ex_owner_student_count'); } catch { /* shown on send */ }
  const box = h('textarea', { rows: 5, placeholder: 'সব শিক্ষার্থীর জন্য মন্তব্য লিখুন', maxlength: 2000 });
  const msg = h('p', { class: 'small', style: 'margin:0;color:var(--bad)' });
  const send = h('button', { class: 'btn', onclick: async () => {
    if (!box.value.trim()) return box.focus();
    send.disabled = true; msg.textContent = '';
    const { data, error } = await sb.rpc('ex_owner_broadcast', { p_body: box.value.trim() });
    send.disabled = false;
    if (error) { msg.textContent = errText(error); return; }
    close(); toast(`${bnNum(data)} জন শিক্ষার্থীকে পাঠানো হয়েছে।`, 'good');
  } }, `${bnNum(n)} জনকে পাঠান`);
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, 'সব শিক্ষার্থীকে মন্তব্য'),
    h('p', { class: 'small muted', style: 'margin:0' }, `${bnNum(n)} জন শিক্ষার্থীর মন্তব্যে যাবে (স্থগিতরা বাদে)। পাঠানোর পর ফেরানো যায় না।`), box, msg,
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'), send)));
  setTimeout(() => box.focus(), 50);
}

// Why someone is suspended (may be left empty). Resolves to null when cancelled.
function askReason(name) {
  return new Promise(ok => {
    let v = null;
    const inp = h('input', { type: 'text', placeholder: 'কারণ (ঐচ্ছিক)' });
    const close = sheet(h('div', { class: 'stack' }, h('h3', {}, `${name}-কে স্থগিত করবেন?`), inp,
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'),
        h('button', { class: 'btn danger', onclick: () => { v = inp.value.trim(); close(); } }, 'স্থগিত করুন'))), { onClose: () => ok(v) });
  });
}

function userRow(r, reload) {
  const self = r.id === me.profile.id;
  const isOwner = r.role === 'owner';
  const canTouch = !self && !isOwner && (me.owner || r.role !== 'admin');
  const roles = me.owner ? ['examinee', 'examiner', 'admin'] : ['examinee', 'examiner'];
  const sel = h('select', { disabled: !canTouch }, ...[...new Set([r.role, ...roles])].map(x =>
    h('option', { value: x, selected: x === r.role, disabled: x === 'owner' }, ROLE_NAME[x])));
  sel.addEventListener('change', async () => {
    const to = sel.value;
    if (to === 'admin' && !await ask('অ্যাডমিন বানাবেন?', `${r.full_name || r.email} মানুষ, পরীক্ষা, নোটিশ আর প্রশ্নব্যাংক বদলাতে পারবে।`, 'হ্যাঁ, বানান')) { sel.value = r.role; return; }
    const { error } = await sb.rpc('ex_admin_set_role', { p_user: r.id, p_role: to });
    if (error) { sel.value = r.role; return toast(errText(error), 'bad'); }
    toast(`${r.full_name || 'এই মানুষটি'} এখন ${ROLE_NAME[to]}।`, 'good');
    reload();
  });
  const susp = canTouch ? h('button', { class: `btn small ${r.suspended ? 'ghost' : 'danger'}`, onclick: async () => {
    let reason = null;
    if (!r.suspended) {
      reason = await askReason(r.full_name || r.email);
      if (reason === null) return;
    }
    const { error } = await sb.rpc('ex_admin_set_suspended', { p_user: r.id, p_on: !r.suspended, p_reason: reason || null });
    if (error) return toast(errText(error), 'bad');
    toast(r.suspended ? 'আবার চালু হয়েছে।' : 'স্থগিত করা হয়েছে।', 'good');
    reload();
  } }, r.suspended ? 'চালু করুন' : 'স্থগিত করুন') : null;

  return h('div', { class: 'card user-row' },
    r.avatar_url ? h('img', { class: 'avatar', src: r.avatar_url, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'avatar' }),
    h('div', { class: 'grow' },
      h('div', {}, h('a', { href: `student.html?id=${r.id}`, class: 'name-link' }, h('b', {}, r.full_name || '(নাম নেই)')), ' ', roleBadge(r), r.premium ? h('span', { class: 'badge', style: 'margin-left:4px' }, 'প্রিমিয়াম') : null, self ? h('span', { class: 'small muted' }, ' (আপনি)') : null,
        r.requested_role ? h('span', { class: 'badge warn', style: 'margin-left:6px' }, 'পরীক্ষক হতে চায়') : null),
      h('div', { class: 'small muted' }, r.email || ''),
      h('div', { class: 'small muted' }, `${when(r.created_at)} থেকে · বানিয়েছে ${bnNum(r.exams_made)} · দিয়েছে ${bnNum(r.attempts)}`),
      r.suspended && r.suspended_reason ? h('div', { class: 'small', style: 'color:var(--bad)' }, `কারণ: ${r.suspended_reason}`) : null),
    h('div', { class: 'user-actions' }, sel, h('a', { class: 'btn small ghost', href: `student.html?id=${r.id}` }, 'শিক্ষার্থীর পাতা'), me.owner && !self ? h('button', { class: 'btn small ghost', onclick: () => remarkSheet(r) }, 'মন্তব্য') : null, !self && !isOwner ? h('button', { class: `btn small ghost${r.premium ? ' on' : ''}`, onclick: async () => {
      const { error } = await sb.rpc('ex_admin_set_premium', { p_user: r.id, p_on: !r.premium }); if (error) return toast(errText(error), 'bad'); toast(r.premium ? 'প্রিমিয়াম বন্ধ হয়েছে' : 'প্রিমিয়াম চালু হয়েছে', 'good'); reload();
    } }, r.premium ? 'প্রিমিয়াম আছে' : 'প্রিমিয়াম দিন') : null, susp));
}

// ---------------------------------------------------------------- requests
async function requests() {
  const rows = (await rpc('ex_admin_users', { p_search: null }) || []).filter(r => r.requested_role);
  const wrap = h('div', {});
  if (!rows.length) { wrap.append(h('div', { class: 'card' }, h('p', { class: 'muted', style: 'margin:0' }, 'কোনো অনুরোধ নেই।'))); return wrap; }
  for (const r of rows) {
    const decide = ok => async () => {
      const { error } = await sb.rpc('ex_admin_decide_request', { p_user: r.id, p_approve: ok });
      if (error) return toast(errText(error), 'bad');
      toast(ok ? `${r.full_name || 'এই মানুষটি'} এখন পরীক্ষক।` : 'অনুরোধ বাতিল হয়েছে।', 'good');
      me.show('requests');
    };
    wrap.append(h('div', { class: 'card user-row' },
      r.avatar_url ? h('img', { class: 'avatar', src: r.avatar_url, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'avatar' }),
      h('div', { class: 'grow' }, h('b', {}, r.full_name || '(নাম নেই)'), h('div', { class: 'small muted' }, r.email || ''),
        h('div', { class: 'small muted' }, `${when(r.requested_at)} · পরীক্ষা দিয়েছে ${bnNum(r.attempts)}`)),
      h('div', { class: 'user-actions' },
        h('button', { class: 'btn small', onclick: decide(true) }, 'অনুমোদন'),
        h('button', { class: 'btn small ghost', onclick: decide(false) }, 'বাতিল'))));
  }
  return wrap;
}

// ---------------------------------------------------------------- exams
async function exams() {
  const rows = await rpc('ex_admin_exams') || [];
  const wrap = h('div', {}, h('p', { class: 'small' }, h('a', { href: 'admin.html' }, '+ নতুন পরীক্ষা')));
  if (!rows.length) { wrap.append(h('div', { class: 'card muted' }, 'এখনো পরীক্ষা নেই।')); return wrap; }
  const badge = { draft: ['warn', 'খসড়া'], published: ['good', 'চালু'], closed: ['gray', 'বন্ধ'] };
  for (const e of rows) {
    const setStatus = st => async () => {
      if (st === 'published' && !e.questions) return toast('এই পরীক্ষায় এখনো প্রশ্ন নেই।', 'bad');
      const { error } = await sb.from('ex_exams').update({ status: st }).eq('id', e.id);
      if (error) return toast(errText(error), 'bad');
      toast(st === 'published' ? 'চালু হয়েছে।' : 'বন্ধ হয়েছে।', 'good');
      me.show('exams');
    };
    const [cls, txt] = badge[e.status] || ['gray', e.status];
    wrap.append(h('div', { class: 'card user-row' },
      h('div', { class: 'grow' },
        h('div', {}, h('b', {}, e.title), ' ', h('span', { class: `badge ${cls}` }, txt)),
        h('div', { class: 'small muted' }, `${e.creator || 'অজানা'} · ${bnNum(e.questions)}টি প্রশ্ন · ${bnNum(e.finished)}/${bnNum(e.attempts)} জমা`)),
      h('div', { class: 'user-actions' },
        h('a', { class: 'btn small ghost', href: `admin.html?exam=${e.id}` }, 'খুলুন'),
        e.status !== 'published' ? h('button', { class: 'btn small', onclick: setStatus('published') }, 'চালু করুন') : null,
        e.status === 'published' ? h('button', { class: 'btn small ghost', onclick: setStatus('closed') }, 'বন্ধ করুন') : null)));
  }
  return wrap;
}

// ---------------------------------------------------------------- notices
async function notices() {
  const { data, error } = await sb.from('ex_announcements').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  const title = h('input', { type: 'text', placeholder: 'শিরোনাম' });
  const body = h('textarea', { rows: 3, placeholder: 'বিস্তারিত (ঐচ্ছিক)' });
  const wrap = h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'নতুন নোটিশ'),
      
      title, h('div', { style: 'height:8px' }), body,
      h('button', { class: 'btn', style: 'margin-top:10px', onclick: async () => {
        if (!title.value.trim()) return toast('শিরোনাম লিখুন।', 'bad');
        const { error: e2 } = await sb.from('ex_announcements').insert({ title: title.value.trim(), body: body.value.trim() || null });
        if (e2) return toast(errText(e2), 'bad');
        toast('নোটিশ দেওয়া হয়েছে।', 'good');
        me.show('notices');
      } }, 'প্রকাশ করুন')));
  for (const n of data || []) {
    wrap.append(h('div', { class: 'card user-row' },
      h('div', { class: 'grow' }, h('b', {}, n.title), ' ', h('span', { class: `badge ${n.active ? '' : 'gray'}` }, n.active ? 'দেখাচ্ছে' : 'লুকানো'),
        n.body ? h('div', { class: 'small', style: 'white-space:pre-line' }, n.body) : null,
        h('div', { class: 'small muted' }, when(n.created_at))),
      h('div', { class: 'user-actions' },
        h('button', { class: 'btn small ghost', onclick: async () => {
          const { error: e2 } = await sb.from('ex_announcements').update({ active: !n.active }).eq('id', n.id);
          if (e2) return toast(errText(e2), 'bad');
          me.show('notices');
        } }, n.active ? 'লুকান' : 'দেখান'),
        h('button', { class: 'btn small danger', onclick: async () => {
          if (!await ask('নোটিশটি মুছবেন?', n.title, 'মুছে দিন', { danger: true })) return;
          const { error: e2 } = await sb.from('ex_announcements').delete().eq('id', n.id);
          if (e2) return toast(errText(e2), 'bad');
          me.show('notices');
        } }, 'মুছে দিন'))));
  }
  return wrap;
}

// ---------------------------------------------------------------- settings (owner)
async function settings() {
  const o = await rpc('ex_admin_overview') || {};
  const box = h('input', { type: 'checkbox', checked: !!o.needs_approval });
  box.addEventListener('change', async () => {
    const { error } = await sb.rpc('ex_owner_settings', { p_examiner_needs_approval: box.checked });
    if (error) { box.checked = !box.checked; return toast(errText(error), 'bad'); }
    toast('সেভ হয়েছে', 'good');
  });
  return h('div', { class: 'card' }, h('h2', {}, 'প্রতিষ্ঠাতার সেটিংস'),
    h('label', { style: 'display:flex;gap:8px;align-items:center' }, box, 'নতুন পরীক্ষকের অনুমোদন লাগবে'),
    null);
}

// ---------------------------------------------------------------- log
// ---------------------------------------------------------------- activity (owner only)
// Who joined, signed in, sat an exam or practised, newest first. Opening it clears the count on the menu.
async function activity() {
  // filter chips instead of a drop-down: one tap shows one kind
  let kind = '';
  const KINDS = [['', 'সব'], ['exam', 'পরীক্ষা'], ['practice', 'অনুশীলন'], ['signup', 'নতুন যোগ'], ['report', 'রিপোর্ট'], ['mt', 'Disha AI মডেল টেস্ট'], ['login', 'সাইন ইন'], ['visit', 'সাইটে আসা']];
  const chips = h('div', { class: 'act-chips' }, ...KINDS.map(([k, t]) => h('button', { class: `chip${k ? '' : ' on'}`, dataset: { k }, onclick: ev => {
    kind = k; chips.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); load().catch(e => toast(errText(e), 'bad'));
  } }, t)));
  const list = h('div', { class: 'card act-list' });
  const load = async () => {
    list.replaceChildren(h('div', { class: 'center', style: 'padding:24px' }, h('span', { class: 'spin' })));
    const rows = await rpc('ex_owner_activity', { p_limit: 300, p_kind: kind || null }) || [];
    list.replaceChildren(...(rows.length ? rows.map(r => activityRow(r, {
      extra: r.user_id && !['login', 'visit', 'report'].includes(r.kind) ? h('button', { class: 'act-btn', title: 'মন্তব্য পাঠান', 'aria-label': 'মন্তব্য পাঠান', onclick: () => remarkSheet({ id: r.user_id, full_name: r.name }) }, icon('chat')) : null,
    })) : [h('p', { class: 'muted', style: 'margin:0' }, 'এখনো কিছু নেই।')]));
  };
  await load();
  sb.rpc('ex_owner_seen').then(() => document.querySelectorAll('.bell-open .dot-n').forEach(d => d.remove()), () => {});
  return h('div', {}, chips, h('p', { class: 'small muted', style: 'margin:0 0 10px' }, 'শুধু আপনি (প্রতিষ্ঠাতা) এটা দেখতে পান।'), list);
}

// The owner writes a remark to any student; it shows under Remarks on their progress page.
function remarkSheet(r) {
  const box = h('textarea', { rows: 4, placeholder: 'মন্তব্য লিখুন', maxlength: 2000 });
  const msg = h('p', { class: 'small', style: 'margin:0;color:var(--bad)' });
  const send = h('button', { class: 'btn', onclick: async () => {
    if (!box.value.trim()) return box.focus();
    send.disabled = true;
    msg.textContent = '';
    const { error } = await sb.rpc('ex_owner_remark', { p_user: r.id, p_body: box.value.trim() });
    send.disabled = false;
    if (error) { msg.textContent = errText(error); return toast(errText(error), 'bad'); }
    toast('মন্তব্য পাঠানো হয়েছে।', 'good'); close();
  } }, 'পাঠান');
  const close = sheet(h('div', { class: 'stack' }, h('h3', {}, `${r.full_name || r.email || 'শিক্ষার্থী'}-কে মন্তব্য`), box, msg,
    h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'), send)));
  setTimeout(() => box.focus(), 50);
}

async function log() {
  const rows = await rpc('ex_admin_log_list', { p_limit: 200 }) || [];
  const words = {
    set_role: 'ভূমিকা বদলেছে:', approve_examiner: 'পরীক্ষক অনুমোদন দিয়েছে:', reject_examiner: 'অনুরোধ বাতিল করেছে:',
    premium_on: 'প্রিমিয়াম দিয়েছে:', premium_off: 'প্রিমিয়াম বন্ধ করেছে:', suspend: 'স্থগিত করেছে:', unsuspend: 'আবার চালু করেছে:', settings: 'সেটিংস বদলেছে', ai_settings: 'AI সেটিংস বদলেছে',
    reset_attempt: 'আবার দিতে দিয়েছে:', broadcast: 'সব শিক্ষার্থীকে মন্তব্য পাঠিয়েছে', report_done: 'রিপোর্ট শেষ করেছে:', report_open: 'রিপোর্ট আবার খুলেছে:',
  };
  const wrap = h('div', { class: 'card' });
  if (!rows.length) { wrap.append(h('p', { class: 'muted', style: 'margin:0' }, 'এখনো কিছু নেই।')); return wrap; }
  for (const r of rows) {
    wrap.append(h('div', { class: 'log-row' },
      h('span', { class: 'small muted' }, when(r.at)), ' ',
      h('b', {}, r.actor_name || 'কেউ'), ` ${words[r.action] || r.action} `,
      r.target_name ? h('b', {}, r.target_name) : null,
      detailText(r) ? h('span', { class: 'muted' }, ` (${detailText(r)})`) : null));
  }
  return wrap;
}

function detailText(r) {
  const d = r.detail;
  if (!d) return '';
  if (d.from && d.to) return `${ROLE_NAME[d.from] || d.from} → ${ROLE_NAME[d.to] || d.to}`;
  if (d.reason) return `কারণ: ${d.reason}`;
  if (d.exam) return `${d.exam}${d.score != null ? `, নম্বর ছিল ${bnNum(fmtMarks(d.score))}` : ''}`;
  if (d.students != null) return `${bnNum(d.students)} জন`;
  if ('examiner_needs_approval' in d) return d.examiner_needs_approval ? 'অনুমোদন লাগবে' : 'অনুমোদন লাগবে না';
  return '';
}

async function ai() {
  const st = await rpc('ex_ai_settings_get');
  const rules = h('textarea', { rows: 6, placeholder: 'যেমন: আগে সূত্র, তারপর প্রতি লাইনে এক ধাপ।' }, st.rules || '');
  const daily = h('input', { type: 'number', min: 0, max: 1000, value: st.daily_limit, disabled: !me.owner });
  const site = h('input', { type: 'number', min: 0, max: 5000, value: st.site_limit, disabled: !me.owner });
  const wrap = h('div', {});
  wrap.append(h('div', { class: 'card' },
    h('h2', {}, 'Disha AI'),
    h('p', { class: 'small muted' }, `আজ ব্যবহার: ${bnNum(st.used_today)}`),
    h('label', { class: 'field' }, h('span', {}, 'AI যে নিয়ম মানবে'), rules),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', {}, 'প্রতি পরীক্ষক, দিনে'), daily),
      h('label', { class: 'field' }, h('span', {}, 'পুরো সাইট, দিনে'), site)),
    me.owner ? null : h('p', { class: 'small muted' }, 'সীমা শুধু প্রতিষ্ঠাতা বদলাতে পারে।'),
    h('button', { class: 'btn', onclick: async () => {
      try {
        await rpc('ex_ai_settings_set', { p_rules: rules.value, p_daily: me.owner ? Number(daily.value) : null, p_site: me.owner ? Number(site.value) : null });
        toast('সেভ হয়েছে', 'good');
      } catch (e) { toast(errText(e), 'bad'); }
    } }, 'সেভ করুন')));

  // Disha AI model tests: how often a new MT-n goes up for each university (owner only)
  if (me.owner) {
    const box = h('div', { class: 'card' }, h('h2', {}, 'Disha AI মডেল টেস্ট'),
      h('p', { class: 'small muted' }, 'Disha AI নিজে আসল প্যাটার্নে পূর্ণ মডেল টেস্ট (MT-১, MT-২ …) বানিয়ে প্রশ্নব্যাংকে প্রকাশ করে।'));
    const rows = h('div', { class: 'stack' }); box.append(rows); wrap.append(box);
    const EVERY = [['', 'নিজে থেকে নয়'], ['24', 'প্রতিদিন'], ['72', '৩ দিনে একটি'], ['168', 'সপ্তাহে একটি']];
    const loadMt = async () => {
      let list = [];
      try { list = await rpc('ex_mt_status') || []; } catch (e) { rows.replaceChildren(h('p', { class: 'small muted' }, errText(e))); return; }
      rows.replaceChildren(...list.map(p => {
        const sel = h('select', { 'aria-label': `${p.name}: কত দিন পরপর` }, ...EVERY.map(([v, t]) => h('option', { value: v, selected: String(p.every_hours ?? '') === v }, t)),
          ...(p.every_hours && !EVERY.some(([v]) => v === String(p.every_hours)) ? [h('option', { value: String(p.every_hours), selected: true }, `${bnNum(p.every_hours)} ঘণ্টায় একটি`)] : []));
        sel.onchange = async () => { try { await rpc('ex_mt_set', { p_uni: p.uni, p_every_hours: sel.value ? Number(sel.value) : null, p_now: false }); toast('সেভ হয়েছে', 'good'); loadMt(); } catch (e) { toast(errText(e), 'bad'); } };
        return h('div', { class: 'row', style: 'align-items:center;margin:0' },
          h('div', { class: 'grow' }, h('b', {}, p.name), h('div', { class: 'small muted' }, [`প্রকাশ: ${bnNum(p.made - p.making - p.failed)}টি`, p.making ? 'একটি তৈরি হচ্ছে' : '', p.failed ? `${bnNum(p.failed)}টি আটকে গেছে` : '',
            p.next_at ? `পরেরটা: ${when(p.next_at)}` : ''].filter(Boolean).join(' · '))),
          sel, h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', disabled: p.making > 0, onclick: async () => {
            try { await rpc('ex_mt_set', { p_uni: p.uni, p_every_hours: p.every_hours, p_now: true }); toast('Disha AI নতুনটি বানানো শুরু করবে', 'good'); loadMt(); } catch (e) { toast(errText(e), 'bad'); }
          } }, 'এখনই একটি'));
      }));
    };
    loadMt();
  }

  // notes library
  const list = h('div', {});
  const load = async () => {
    const { data, error } = await sb.from('ex_ai_notes').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    list.innerHTML = '';
    if (!data.length) list.append(h('p', { class: 'small muted' }, 'এখনো নোট নেই।'));
    for (const n of data) {
      list.append(h('div', { class: 'ai-note' },
        h('div', { class: 'row', style: 'align-items:center;margin:0' },
          h('b', {}, n.title), n.subject ? h('span', { class: 'badge' }, n.subject) : null,
          n.active ? null : h('span', { class: 'badge warn' }, 'বন্ধ'),
          h('div', { class: 'spacer' }),
          h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: async () => {
            const { error } = await sb.from('ex_ai_notes').update({ active: !n.active }).eq('id', n.id);
            if (error) return toast(errText(error), 'bad'); load();
          } }, n.active ? 'বন্ধ করুন' : 'চালু করুন'),
          h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: async () => {
            if (!await ask('নোটটি মুছবেন?', n.title, 'মুছে দিন', { danger: true })) return;
            const { error } = await sb.from('ex_ai_notes').delete().eq('id', n.id);
            if (error) return toast(errText(error), 'bad'); load();
          } }, 'মুছে দিন')),
        h('div', { class: 'small', style: 'white-space:pre-wrap' }, n.body)));
    }
  };
  const t = h('input', { type: 'text', placeholder: 'যেমন: প্রাসের সূত্র' });
  const subj = h('input', { type: 'text', placeholder: 'ঐচ্ছিক, যেমন: physics' });
  const b = h('textarea', { rows: 4, placeholder: 'সূত্র, তথ্য বা নমুনা সমাধান' });
  wrap.append(h('div', { class: 'card' },
    h('h2', {}, 'AI যে নোট পড়ে'),
    
    h('label', { class: 'field' }, h('span', {}, 'শিরোনাম'), t),
    h('label', { class: 'field' }, h('span', {}, 'বিষয়'), subj),
    h('label', { class: 'field' }, h('span', {}, 'নোট'), b),
    h('button', { class: 'btn', onclick: async () => {
      if (!t.value.trim() || !b.value.trim()) return toast('শিরোনাম আর নোট লিখুন।', 'bad');
      const { error } = await sb.from('ex_ai_notes').insert({ title: t.value.trim(), subject: subj.value.trim() || null, body: b.value.trim() });
      if (error) return toast(errText(error), 'bad');
      t.value = ''; subj.value = ''; b.value = ''; load();
    } }, 'যোগ করুন'),
    list));
  await load();
  return wrap;
}

// Every student's marks, in exams and in practice.
async function marks() {
  const search = h('input', { type: 'search', placeholder: 'নাম বা ইমেইল' }), list = h('div', { class: 'card' });
  const load = async () => {
    const rows = await rpc('ex_admin_marks', { p_search: search.value.trim() || null });
    list.replaceChildren(...(rows.length ? rows.map(r => h('div', { class: 'topic' }, h('span', { class: 'grow' }, r.user_id ? h('a', { href: `student.html?id=${r.user_id}` }, h('b', {}, r.name || r.email)) : h('b', {}, r.name || r.email), h('div', { class: 'small muted' }, `${r.title} · ${when(r.at)}`)), h('span', { class: `badge ${r.kind === 'exam' ? '' : 'gray'}` }, r.kind === 'exam' ? 'পরীক্ষা' : 'অনুশীলন'), h('b', {}, bnNum(Number(r.score)) + (r.full_marks ? `/${bnNum(Number(r.full_marks))}` : '')))) : [h('p', { class: 'muted' }, 'এখনো কিছু নেই।')]));
  };
  let t; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => load().catch(e => toast(errText(e), 'bad')), 300); });
  await load();
  const csv = h('button', { class: 'btn ghost', onclick: async () => {
    csv.disabled = true;
    try {
      const all = await rpc('ex_admin_marks_export') || [];
      saveCsv(`Nirnayok marks ${new Date().toISOString().slice(0, 10)}`, ['Name', 'Email', 'Role', 'Kind', 'Title', 'Score', 'Full marks', 'Right', 'Wrong', 'Blank', 'Date'],
        all.map(r => [r.name || '', r.email || '', r.role, r.kind, r.title, fmtMarks(r.score), r.full_marks ?? '', r.correct ?? '', r.wrong ?? '', r.skipped ?? '', r.at ? new Date(r.at).toLocaleString() : '']));
      toast(`${bnNum(all.length)}টি নম্বর ফাইলে সেভ হয়েছে`, 'good');
    } catch (e) { toast(errText(e), 'bad'); }
    csv.disabled = false;
  } }, 'CSV (সব নম্বর)');
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:12px' }, search, csv, h('a', { class: 'btn ghost', href: 'me.html#board' }, 'লিডারবোর্ড')), list);
}

// ---------------------------------------------------------------- reports and question requests from students
async function reports() {
  const seg = h('div', { class: 'seg' }), list = h('div', { class: 'card' });
  let status = 'open';
  const load = async () => {
    const rows = await rpc('ex_reports_list', { p_status: status }) || [];
    list.replaceChildren(...(rows.length ? rows.map(r => h('div', { class: 'report-row' },
      h('div', { class: 'row', style: 'align-items:center;gap:6px;margin:0;flex-wrap:wrap' },
        h('span', { class: `badge ${r.kind === 'request' ? '' : 'warn'}` }, r.kind === 'request' ? 'প্রশ্ন চাই' : 'সমস্যা'),
        r.user_id ? h('a', { href: `student.html?id=${r.user_id}` }, h('b', {}, r.name || 'কেউ')) : h('b', {}, r.name || 'কেউ'),
        h('span', { class: 'small muted' }, timeAgo(r.created_at)), r.page ? h('span', { class: 'small muted' }, `· ${r.page}`) : null),
      h('p', {}, r.body),
      h('div', { class: 'row', style: 'gap:8px;margin:0;flex-wrap:wrap' },
        r.status === 'open' ? h('button', { class: 'btn small', onclick: () => reply(r) }, 'উত্তর দিন') : null,
        h('button', { class: 'btn small ghost', onclick: async () => {
          try { await rpc('ex_report_done', { p_report: r.id, p_done: r.status === 'open', p_reply: null }); load(); } catch (e) { toast(errText(e), 'bad'); }
        } }, r.status === 'open' ? 'শেষ করুন' : 'আবার খুলুন'))))
      : [h('p', { class: 'muted', style: 'margin:0' }, status === 'open' ? 'কোনো খোলা রিপোর্ট নেই।' : 'এখনো কিছু নেই।')]));
  };
  const reply = r => {
    const box = h('textarea', { rows: 4, maxlength: 2000, placeholder: 'উত্তর লিখুন (শিক্ষার্থীর মন্তব্যে যাবে)' });
    const msg = h('p', { class: 'small', style: 'margin:0;color:var(--bad)' });
    const send = h('button', { class: 'btn', onclick: async () => {
      if (!box.value.trim()) return box.focus();
      send.disabled = true;
      const { error } = await sb.rpc('ex_report_done', { p_report: r.id, p_done: true, p_reply: box.value.trim() });
      send.disabled = false;
      if (error) { msg.textContent = errText(error); return; }
      close(); toast('উত্তর পাঠানো হয়েছে, রিপোর্টটি শেষ হিসেবে রাখা হলো।', 'good'); load();
    } }, 'পাঠান');
    const close = sheet(h('div', { class: 'stack' }, h('h3', {}, `${r.name || 'শিক্ষার্থী'}-কে উত্তর`), h('p', { class: 'small muted pre', style: 'margin:0' }, r.body), box, msg,
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'ফিরে যান'), send)));
    setTimeout(() => box.focus(), 50);
  };
  seg.append(...[['open', 'খোলা'], ['done', 'শেষ'], [null, 'সব']].map(([k, t], i) => h('button', { class: i ? '' : 'on', onclick: ev => {
    status = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); load().catch(e => toast(errText(e), 'bad'));
  } }, t)));
  await load();
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:12px;align-items:center' }, seg,
    h('span', { class: 'small muted' }, 'শিক্ষার্থীরা মেনুর "রিপোর্ট বা অনুরোধ" থেকে পাঠায়।')), list);
}

// ---------------------------------------------------------------- reports on single questions (from practice and exam reviews)
async function qreports() {
  const seg = h('div', { class: 'seg' }), list = h('div', { class: 'card' });
  let status = 'open';
  const load = async () => {
    const rows = await rpc('ex_qreports_list', { p_status: status }) || [];
    list.replaceChildren(...(rows.length ? rows.map(r => {
      const opts = (r.options || []).map((o, i) => h('div', { class: `qr-opt${i === r.answer ? ' ok' : ''}` }, h('b', {}, BN[i] || i + 1), mathEl('span', {}, o || '')));
      return h('div', { class: 'report-row qr-row' },
        h('div', { class: 'row', style: 'align-items:center;gap:6px;margin:0;flex-wrap:wrap' },
          h('span', { class: 'badge warn' }, `${bnNum(r.n)} ${T('জন', r.n === 1 ? 'report' : 'reports')}`),
          h('b', {}, r.set_label || '—'), r.number ? h('span', { class: 'small muted' }, `#${bnNum(r.number)}`) : null,
          h('span', { class: 'small muted' }, [SUBJECTS[r.subject] || r.subject, r.chapter ? chapterName(r.chapter) : '', r.source === 'exam' ? T('পরীক্ষা', 'Exam') : ''].filter(Boolean).join(' · ')),
          h('span', { class: 'small muted' }, timeAgo(r.last_at))),
        mathEl('div', { class: 'qbody qr-body' }, r.body || ''), r.image ? h('span', { class: 'badge gray' }, T('চিত্র আছে', 'Has figure')) : null,
        opts.length ? h('div', { class: 'qr-opts' }, ...opts) : null,
        h('div', { class: 'chips qr-reasons' }, ...Object.entries(r.reasons || {}).map(([k, c]) => h('span', { class: 'badge bad' }, `${reasonName(k)} ×${bnNum(c)}`))),
        ...(r.notes || []).map(n => h('p', { class: 'small muted qr-note' }, `“${n}”`)),
        h('div', { class: 'row', style: 'gap:8px;margin:0;flex-wrap:wrap' },
          h('button', { class: 'btn small ghost', onclick: async () => {
            try { await rpc('ex_qreport_done', { p_source: r.source, p_question: r.question_id, p_done: r.status === 'open' }); load(); } catch (e) { toast(errText(e), 'bad'); }
          } }, r.status === 'open' ? 'শেষ করুন' : 'আবার খুলুন')));
    }) : [h('p', { class: 'muted', style: 'margin:0' }, status === 'open' ? T('কোনো খোলা রিপোর্ট নেই।', 'No open reports.') : T('এখনো কিছু নেই।', 'Nothing yet.'))]));
  };
  seg.append(...[['open', 'খোলা'], ['done', 'শেষ'], [null, 'সব']].map(([k, t], i) => h('button', { class: i ? '' : 'on', onclick: ev => {
    status = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === ev.currentTarget)); load().catch(e => toast(errText(e), 'bad'));
  } }, t)));
  await load();
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:12px;align-items:center' }, seg), list);
}

const VIEWS = { overview, online, usage, feedback, live, users, requests, reports, qreports, exams, marks, notices, ai, activity, settings, log };

main().catch(pageFailed);
