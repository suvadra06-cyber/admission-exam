// Service worker: lets the site install as an app and open its pages when the network drops.
// Network first, so updates show at once; only this site's own files are cached.
// Sign-in, database and AI calls go to other sites and are never touched here.
const CACHE = 'admission-omr-v1';
const SHELL = ['./', './index.html', './admin.html', './exam.html', './result.html', './panel.html',
  './css/style.css', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  ev.respondWith(
    fetch(req).then(res => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: url.pathname.endsWith('.html') || url.pathname.endsWith('/') })
      .then(hit => hit || caches.match('./index.html')))
  );
});
