// Service worker: lets the site install as an app and open its pages when the network drops.
// This site's own files: network first, so updates show at once.
// Libraries with a fixed version (supabase-js, pdf.js, OCR, KaTeX) and fonts: kept after the first
// download, so pages open fast. Sign-in, database and AI calls are never touched here.
const CACHE = 'nirnayok-v9-2-1';
const LIBS = 'othoi-libs-v2';
const LIB_HOSTS = ['esm.sh', 'cdn.jsdelivr.net', 'tessdata.projectnaptha.com'];
const SHELL = ['./', './index.html', './admin.html', './exam.html', './join.html', './result.html', './panel.html', './student.html', './js/student.js', './js/lang.js', './js/push.js', './js/vendor/supabase-2.121.0.mjs',
  './print.html', './exams.html', './papers.html', './practice.html', './bank.html', './me.html', './community.html', './doubt.html', './check.html', './css/style.css', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
  ...[400, 500, 600, 700].flatMap(w => [`./fonts/hind-bengali-${w}.woff2`, `./fonts/hind-latin-${w}.woff2`]), './fonts/quicksand-700.woff2', './fonts/kalpurush-400.woff2',
  ...['common', 'config', 'home', 'exam', 'guard', 'result', 'practice', 'bank', 'syllabus', 'math', 'aihelper', 'me', 'community', 'doubt', 'photo', 'pdf', 'qtools', 'exams', 'examcards', 'feedback', 'duo'].map(f => `./js/${f}.js`)];

self.addEventListener('install', ev => {
  // file by file, so one failed download on a weak network doesn't leave the whole app uncached
  ev.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== LIBS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    // only versioned library files and font files: they never change at the same address
    const pinned = /@\d+\.\d+/.test(url.pathname) || url.hostname === 'tessdata.projectnaptha.com';
    if (!LIB_HOSTS.includes(url.hostname) || !pinned) return;
    ev.respondWith(caches.open(LIBS).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') c.put(req, res.clone()).catch(() => {});
      return res;
    }))));
    return;
  }
  // fonts and icons never change at the same address: take them from the cache when there
  if (/\/(fonts|icons)\//.test(url.pathname)) {
    ev.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); }
      return res;
    })));
    return;
  }
  ev.respondWith(
    // no-cache: always ask the server whether the file changed, so a phone never runs an old version
    fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: url.pathname.endsWith('.html') || url.pathname.endsWith('/') })
      // only a page falls back to the home page; a missing script, style or font fails cleanly
      .then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});

// A push from the server (new test, post, remark or announcement): show it even when the app is closed.
self.addEventListener('push', ev => {
  let m = {};
  try { m = ev.data ? ev.data.json() : {}; } catch { m = { body: ev.data?.text() }; }
  ev.waitUntil(self.registration.showNotification(m.title || 'নির্ণায়ক', {
    body: m.body || 'নতুন বার্তা আছে', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
    tag: m.tag || undefined, renotify: !!m.tag, data: { url: m.url || './' },
  }));
});

// A tap on a notification opens the page it is about, in the app window if one is open.
self.addEventListener('notificationclick', ev => {
  ev.notification.close();
  const url = new URL(ev.notification.data?.url || './', self.registration.scope).href;
  ev.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    // never take a window away from an exam or a practice test in progress: open a new one instead
    const w = list.find(c => c.url.startsWith(self.registration.scope) && !/\/(exam|join|practice)\.html/.test(new URL(c.url).pathname));
    return w ? w.navigate(url).then(c => (c || w).focus()).catch(() => self.clients.openWindow(url)) : self.clients.openWindow(url);
  }));
});
