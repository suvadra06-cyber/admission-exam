// Admin panel: owner and admins manage people, examiner requests, exams, notices and settings.
import { sb, configured, $, h, getUser, getProfile, renderTopbar, signIn, googleIcon, notConfiguredBox,
  toast, errText, ROLE_NAME, isAdmin } from './common.js';

const app = $('#app');
const me = { profile: null, owner: false };
const TABS = [
  ['overview', 'Overview'], ['users', 'People'], ['requests', 'Examiner requests'],
  ['exams', 'Exams'], ['notices', 'Notices'], ['ai', 'AI helper'], ['settings', 'Settings'], ['log', 'Activity log'],
];

const when = t => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const roleBadge = p => h('span', { class: `badge role-${p.suspended ? 'suspended' : p.role}` }, p.suspended ? 'Suspended' : ROLE_NAME[p.role] || p.role);

async function main() {
  if (!configured) { app.innerHTML = ''; app.append(notConfiguredBox()); return; }
  const user = await getUser();
  const profile = user ? await getProfile(user) : null;
  renderTopbar(user, profile);
  app.innerHTML = '';
  if (!user) {
    app.append(h('div', { class: 'card center' }, h('h2', {}, 'Admin panel'), h('button', { class: 'btn big', onclick: () => signIn() }, googleIcon(), 'Sign in with Google')));
    return;
  }
  if (!isAdmin(profile)) {
    app.append(h('div', { class: 'card warn' }, h('h2', {}, 'Admins only'), h('p', {}, 'The admin panel is for the site owner and the admins they choose.')));
    return;
  }
  me.profile = profile;
  me.owner = profile.role === 'owner';

  const nav = h('div', { class: 'tabs' });
  const body = h('div', { id: 'panel-body' });
  app.append(h('h1', {}, 'Admin panel'), nav, body);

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
    if (key === 'settings' && !me.owner) continue;
    nav.append(h('button', { class: 'tab', dataset: { tab: key }, onclick: () => show(key) }, label));
  }
  me.show = show;
  const start = location.hash.slice(1);
  show(TABS.some(t => t[0] === start) && !(start === 'settings' && !me.owner) ? start : 'overview');
}

async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------- overview
async function overview() {
  const o = await rpc('ex_admin_overview');
  const tile = (n, label, tab) => h('button', { class: 'stat', onclick: tab ? () => me.show(tab) : null },
    h('div', { class: 'stat-n' }, String(n ?? 0)), h('div', { class: 'small muted' }, label));
  return h('div', {},
    o.requests ? h('div', { class: 'card notice' }, h('b', {}, `${o.requests} examiner request${o.requests > 1 ? 's' : ''} waiting. `),
      h('a', { href: '#requests', onclick: e => { e.preventDefault(); me.show('requests'); } }, 'Review them')) : null,
    h('div', { class: 'stat-grid' },
      tile(o.users, 'People signed up', 'users'),
      tile(o.examinees, 'Examinees', 'users'),
      tile(o.examiners, 'Examiners', 'users'),
      tile(o.admins, 'Owner and admins', 'users'),
      tile(o.suspended, 'Suspended', 'users'),
      tile(o.exams, 'Exams', 'exams'),
      tile(o.published, 'Open now', 'exams'),
      tile(o.finished, 'Answer sheets submitted', null),
      tile(o.today, 'Exams started in the last 24 hours', null)),
    h('p', { class: 'small muted' }, o.needs_approval
      ? 'New examiners need approval from the owner or an admin.'
      : 'New examiners are approved straight away (the owner can change this in Settings).'));
}

// ---------------------------------------------------------------- people
async function users() {
  const search = h('input', { type: 'search', placeholder: 'Search by name or email' });
  const filter = h('select', {},
    h('option', { value: '' }, 'Everyone'), h('option', { value: 'owner' }, 'Owner'), h('option', { value: 'admin' }, 'Admins'),
    h('option', { value: 'examiner' }, 'Examiners'), h('option', { value: 'examinee' }, 'Examinees'), h('option', { value: 'suspended' }, 'Suspended'));
  const list = h('div', {});
  const load = async () => {
    list.innerHTML = '';
    list.append(h('div', { class: 'muted small' }, 'Loading…'));
    let rows;
    try { rows = await rpc('ex_admin_users', { p_search: search.value.trim() || null }); }
    catch (e) { list.innerHTML = ''; list.append(errText(e)); return; }
    const f = filter.value;
    rows = (rows || []).filter(r => !f || (f === 'suspended' ? r.suspended : r.role === f));
    list.innerHTML = '';
    if (!rows.length) { list.append(h('p', { class: 'muted' }, 'Nobody matches.')); return; }
    for (const r of rows) list.append(userRow(r, load));
  };
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
  filter.addEventListener('change', load);
  await load();
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:12px' }, search, filter), list);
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
    if (to === 'admin' && !confirm(`Make ${r.full_name || r.email} an admin? Admins can manage people, exams and notices.`)) { sel.value = r.role; return; }
    const { error } = await sb.rpc('ex_admin_set_role', { p_user: r.id, p_role: to });
    if (error) { sel.value = r.role; return toast(errText(error), 'bad'); }
    toast(`${r.full_name || 'They'} ${to === 'admin' ? 'is now an admin' : `is now an ${to}`}.`, 'good');
    reload();
  });
  const susp = canTouch ? h('button', { class: `btn small ${r.suspended ? 'ghost' : 'danger'}`, onclick: async () => {
    let reason = null;
    if (!r.suspended) {
      reason = prompt(`Suspend ${r.full_name || r.email}? They won't be able to take or set exams.\nReason (optional):`, '');
      if (reason === null) return;
    }
    const { error } = await sb.rpc('ex_admin_set_suspended', { p_user: r.id, p_on: !r.suspended, p_reason: reason || null });
    if (error) return toast(errText(error), 'bad');
    toast(r.suspended ? 'Unsuspended.' : 'Suspended.', 'good');
    reload();
  } }, r.suspended ? 'Unsuspend' : 'Suspend') : null;

  return h('div', { class: 'card user-row' },
    r.avatar_url ? h('img', { class: 'avatar', src: r.avatar_url, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'avatar' }),
    h('div', { class: 'grow' },
      h('div', {}, h('b', {}, r.full_name || '(no name)'), ' ', roleBadge(r), self ? h('span', { class: 'small muted' }, ' (you)') : null,
        r.requested_role ? h('span', { class: 'badge warn', style: 'margin-left:6px' }, 'wants examiner') : null),
      h('div', { class: 'small muted' }, r.email || ''),
      h('div', { class: 'small muted' }, `Joined ${when(r.created_at)}. ${r.exams_made} exams made, ${r.attempts} exams taken`
        + (r.last_attempt ? `, last on ${when(r.last_attempt)}` : '') + '.'),
      r.suspended && r.suspended_reason ? h('div', { class: 'small', style: 'color:var(--bad)' }, `Suspended: ${r.suspended_reason}`) : null),
    h('div', { class: 'user-actions' }, sel, susp));
}

// ---------------------------------------------------------------- requests
async function requests() {
  const rows = (await rpc('ex_admin_users', { p_search: null }) || []).filter(r => r.requested_role);
  const wrap = h('div', {});
  if (!rows.length) { wrap.append(h('div', { class: 'card' }, h('p', { class: 'muted', style: 'margin:0' }, 'No examiner requests right now.'))); return wrap; }
  for (const r of rows) {
    const decide = ok => async () => {
      const { error } = await sb.rpc('ex_admin_decide_request', { p_user: r.id, p_approve: ok });
      if (error) return toast(errText(error), 'bad');
      toast(ok ? `${r.full_name || 'They'} can now set exams.` : 'Request turned down.', 'good');
      me.show('requests');
    };
    wrap.append(h('div', { class: 'card user-row' },
      r.avatar_url ? h('img', { class: 'avatar', src: r.avatar_url, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'avatar' }),
      h('div', { class: 'grow' }, h('b', {}, r.full_name || '(no name)'), h('div', { class: 'small muted' }, r.email || ''),
        h('div', { class: 'small muted' }, `Asked ${when(r.requested_at)}. ${r.attempts} exams taken.`)),
      h('div', { class: 'user-actions' },
        h('button', { class: 'btn small', onclick: decide(true) }, 'Approve'),
        h('button', { class: 'btn small ghost', onclick: decide(false) }, 'Turn down'))));
  }
  return wrap;
}

// ---------------------------------------------------------------- exams
async function exams() {
  const rows = await rpc('ex_admin_exams') || [];
  const wrap = h('div', {}, h('p', { class: 'small muted' }, 'Every exam on the site, from every examiner. ', h('a', { href: 'admin.html' }, 'Make a new exam')));
  if (!rows.length) { wrap.append(h('div', { class: 'card muted' }, 'No exams yet.')); return wrap; }
  const badge = { draft: ['gray', 'Draft'], published: ['', 'Open'], closed: ['warn', 'Closed'] };
  for (const e of rows) {
    const setStatus = st => async () => {
      if (st === 'published' && !e.questions) return toast('This exam has no questions yet.', 'bad');
      const { error } = await sb.from('ex_exams').update({ status: st }).eq('id', e.id);
      if (error) return toast(errText(error), 'bad');
      toast(st === 'published' ? 'Opened for examinees.' : st === 'closed' ? 'Closed.' : 'Moved back to draft.', 'good');
      me.show('exams');
    };
    const [cls, txt] = badge[e.status] || ['gray', e.status];
    wrap.append(h('div', { class: 'card user-row' },
      h('div', { class: 'grow' },
        h('div', {}, h('b', {}, e.title), ' ', h('span', { class: `badge ${cls}` }, txt)),
        h('div', { class: 'small muted' }, `By ${e.creator || 'unknown'}. ${e.questions} questions, ${e.attempts} attempts (${e.finished} submitted). Made ${when(e.created_at)}.`)),
      h('div', { class: 'user-actions' },
        h('a', { class: 'btn small ghost', href: `admin.html?exam=${e.id}` }, 'Edit'),
        e.status !== 'published' ? h('button', { class: 'btn small', onclick: setStatus('published') }, 'Open') : null,
        e.status === 'published' ? h('button', { class: 'btn small ghost', onclick: setStatus('closed') }, 'Close') : null)));
  }
  return wrap;
}

// ---------------------------------------------------------------- notices
async function notices() {
  const { data, error } = await sb.from('ex_announcements').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  const title = h('input', { type: 'text', placeholder: 'Title, e.g. JnU A unit model test opens Friday 8 PM' });
  const body = h('textarea', { rows: 3, placeholder: 'More detail (optional)' });
  const wrap = h('div', {},
    h('div', { class: 'card' }, h('h2', {}, 'New notice'),
      h('p', { class: 'small muted' }, 'Active notices show at the top of the home page for everyone.'),
      title, h('div', { style: 'height:8px' }), body,
      h('button', { class: 'btn', style: 'margin-top:10px', onclick: async () => {
        if (!title.value.trim()) return toast('Write a title first.', 'bad');
        const { error: e2 } = await sb.from('ex_announcements').insert({ title: title.value.trim(), body: body.value.trim() || null });
        if (e2) return toast(errText(e2), 'bad');
        toast('Notice posted.', 'good');
        me.show('notices');
      } }, 'Post notice')));
  for (const n of data || []) {
    wrap.append(h('div', { class: 'card user-row' },
      h('div', { class: 'grow' }, h('b', {}, n.title), ' ', h('span', { class: `badge ${n.active ? '' : 'gray'}` }, n.active ? 'Showing' : 'Hidden'),
        n.body ? h('div', { class: 'small', style: 'white-space:pre-line' }, n.body) : null,
        h('div', { class: 'small muted' }, when(n.created_at))),
      h('div', { class: 'user-actions' },
        h('button', { class: 'btn small ghost', onclick: async () => {
          const { error: e2 } = await sb.from('ex_announcements').update({ active: !n.active }).eq('id', n.id);
          if (e2) return toast(errText(e2), 'bad');
          me.show('notices');
        } }, n.active ? 'Hide' : 'Show'),
        h('button', { class: 'btn small danger', onclick: async () => {
          if (!confirm('Delete this notice for good?')) return;
          const { error: e2 } = await sb.from('ex_announcements').delete().eq('id', n.id);
          if (e2) return toast(errText(e2), 'bad');
          me.show('notices');
        } }, 'Delete'))));
  }
  return wrap;
}

// ---------------------------------------------------------------- settings (owner)
async function settings() {
  const o = await rpc('ex_admin_overview');
  const box = h('input', { type: 'checkbox', checked: !!o.needs_approval });
  box.addEventListener('change', async () => {
    const { error } = await sb.rpc('ex_owner_settings', { p_examiner_needs_approval: box.checked });
    if (error) { box.checked = !box.checked; return toast(errText(error), 'bad'); }
    toast('Saved.', 'good');
  });
  return h('div', { class: 'card' }, h('h2', {}, 'Owner settings'),
    h('label', { style: 'display:flex;gap:8px;align-items:center' }, box, 'New examiners need approval before they can set exams'),
    h('p', { class: 'small muted' }, 'When this is off, anyone who signs in as an examiner can set exams straight away.'),
    h('p', { class: 'small muted' }, 'You are the owner. Nobody can remove, demote or suspend the owner, and only the owner can add or remove admins.'));
}

// ---------------------------------------------------------------- log
async function log() {
  const rows = await rpc('ex_admin_log_list', { p_limit: 200 }) || [];
  const words = {
    set_role: 'changed the role of', approve_examiner: 'approved examiner', reject_examiner: 'turned down examiner',
    suspend: 'suspended', unsuspend: 'unsuspended', settings: 'changed settings', ai_settings: 'changed the AI helper settings',
  };
  const wrap = h('div', { class: 'card' });
  if (!rows.length) { wrap.append(h('p', { class: 'muted', style: 'margin:0' }, 'Nothing yet.')); return wrap; }
  for (const r of rows) {
    wrap.append(h('div', { class: 'log-row' },
      h('span', { class: 'small muted' }, when(r.at)), ' ',
      h('b', {}, r.actor_name || 'Someone'), ` ${words[r.action] || r.action} `,
      r.target_name ? h('b', {}, r.target_name) : null,
      detailText(r) ? h('span', { class: 'muted' }, ` (${detailText(r)})`) : null));
  }
  return wrap;
}

function detailText(r) {
  const d = r.detail;
  if (!d) return '';
  if (d.from && d.to) return `${ROLE_NAME[d.from] || d.from} to ${ROLE_NAME[d.to] || d.to}`;
  if (d.reason) return `reason: ${d.reason}`;
  if ('examiner_needs_approval' in d) return d.examiner_needs_approval ? 'examiner approval on' : 'examiner approval off';
  return '';
}

async function ai() {
  const st = await rpc('ex_ai_settings_get');
  const rules = h('textarea', { rows: 6, placeholder: 'For example: Keep Bangla questions in Bangla. Write explanations formula first, in 2 or 3 lines.' }, st.rules || '');
  const daily = h('input', { type: 'number', min: 0, max: 1000, value: st.daily_limit, disabled: !me.owner });
  const site = h('input', { type: 'number', min: 0, max: 5000, value: st.site_limit, disabled: !me.owner });
  const wrap = h('div', {});
  wrap.append(h('div', { class: 'card' },
    h('h2', {}, 'AI helper'),
    h('p', { class: 'small muted' }, `Used today: ${st.used_today} times. It reads question papers with Google Gemini, fixes OCR mistakes and keeps figures. The Gemini key is kept in Supabase, not here.`),
    h('label', { class: 'field' }, h('span', {}, 'House rules the AI follows'), rules),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', {}, 'Uses per examiner per day'), daily),
      h('label', { class: 'field' }, h('span', {}, 'Uses for the whole site per day'), site)),
    me.owner ? null : h('p', { class: 'small muted' }, 'Only the owner can change the limits.'),
    h('button', { class: 'btn', onclick: async () => {
      try {
        await rpc('ex_ai_settings_set', { p_rules: rules.value, p_daily: me.owner ? Number(daily.value) : null, p_site: me.owner ? Number(site.value) : null });
        toast('AI settings saved', 'good');
      } catch (e) { toast(errText(e), 'bad'); }
    } }, 'Save')));

  // notes library
  const list = h('div', {});
  const load = async () => {
    const { data, error } = await sb.from('ex_ai_notes').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    list.innerHTML = '';
    if (!data.length) list.append(h('p', { class: 'small muted' }, 'No notes yet.'));
    for (const n of data) {
      list.append(h('div', { class: 'ai-note' },
        h('div', { class: 'row', style: 'align-items:center;margin:0' },
          h('b', {}, n.title), n.subject ? h('span', { class: 'badge' }, n.subject) : null,
          n.active ? null : h('span', { class: 'badge warn' }, 'off'),
          h('div', { class: 'spacer' }),
          h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: async () => {
            const { error } = await sb.from('ex_ai_notes').update({ active: !n.active }).eq('id', n.id);
            if (error) return toast(errText(error), 'bad'); load();
          } }, n.active ? 'Turn off' : 'Turn on'),
          h('button', { class: 'btn ghost small', style: 'flex:0 0 auto', onclick: async () => {
            if (!confirm(`Delete the note "${n.title}"? This can't be undone.`)) return;
            const { error } = await sb.from('ex_ai_notes').delete().eq('id', n.id);
            if (error) return toast(errText(error), 'bad'); load();
          } }, 'Delete')),
        h('div', { class: 'small', style: 'white-space:pre-wrap' }, n.body)));
    }
  };
  const t = h('input', { type: 'text', placeholder: 'Title, e.g. Projectile motion formulas' });
  const subj = h('input', { type: 'text', placeholder: 'Subject (optional), e.g. physics' });
  const b = h('textarea', { rows: 4, placeholder: 'Formulas, facts or a sample explanation in the style you want' });
  wrap.append(h('div', { class: 'card' },
    h('h2', {}, 'Notes the AI reads'),
    h('p', { class: 'small muted' }, 'The newest 12 notes that are on go with every request, so explanations follow your style and facts.'),
    h('label', { class: 'field' }, h('span', {}, 'Title'), t),
    h('label', { class: 'field' }, h('span', {}, 'Subject'), subj),
    h('label', { class: 'field' }, h('span', {}, 'Note'), b),
    h('button', { class: 'btn', onclick: async () => {
      if (!t.value.trim() || !b.value.trim()) return toast('Write a title and the note.', 'bad');
      const { error } = await sb.from('ex_ai_notes').insert({ title: t.value.trim(), subject: subj.value.trim() || null, body: b.value.trim() });
      if (error) return toast(errText(error), 'bad');
      t.value = ''; subj.value = ''; b.value = ''; load();
    } }, 'Add note'),
    list));
  await load();
  return wrap;
}

const VIEWS = { overview, users, requests, exams, notices, ai, settings, log };

main().catch(e => { app.innerHTML = ''; app.append(h('div', { class: 'card warn' }, errText(e))); });
