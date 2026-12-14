// DeepQuiz service worker — deliberately NETWORK-FIRST.
// The app ships fixes often; an aggressive cache would pin friends to stale
// versions (we already fight the browser cache). So: always try the network,
// fall back to the last cached copy only when offline. Supabase and CDN
// requests are cross-origin and pass through untouched.
const CACHE = 'dq-v2';

self.addEventListener('install', e => { self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => outdated())
      // started here but not waited for: the new page load itself waits for this worker
      .then(list => { list.forEach(c => { c.navigate(c.url).catch(() => {}); }); })
  );
});

// The phone keeps an installed app open in the background for days, and versions from before
// 15 December 2026 never look for a newer one. But the phone updates this file on its own
// (at least once a day while the app is used), so this worker finds them: pages that can keep
// themselves up to date say so when asked, all others are loaded anew, once. Answers are
// saved one by one, so a running round continues where it was.
function outdated() {
  return self.clients.matchAll({ type: 'window' }).then(list => Promise.all(list.map(c => new Promise(done => {
    const ch = new MessageChannel(), t = setTimeout(() => done(c), 2500);
    ch.port1.onmessage = () => { clearTimeout(t); done(null); };
    try { c.postMessage({ dq: 'updates-itself?' }, [ch.port2]); } catch (_) { clearTimeout(t); done(null); }
  }))).then(r => r.filter(Boolean)));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // supabase / CDN: straight to network

  // "Network first" is not enough on its own: a plain fetch() still honours the
  // browser's HTTP cache, and GitHub Pages allows 10 minutes of caching. That meant
  // a fresh upload could keep serving the old app for minutes. Revalidate instead
  // (cheap: the server answers 304 when nothing changed).
  const revalidated = new Request(url.pathname + url.search, {
    cache: 'no-cache',
    credentials: 'same-origin'
  });

  e.respondWith(
    fetch(revalidated).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req))
  );
});

// ---------- notifications ----------
// A push arrives encrypted from the function "notify" and carries the text to show and
// the link to open. Every push must end in a visible notification (browsers insist).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) {}
  e.waitUntil(self.registration.showNotification(d.title || 'DeepQuiz', {
    body: d.body || 'There is news in one of your duels.',
    tag: d.tag || 'dq',      // one notification per duel: a newer one replaces the older
    renotify: true,
    icon: 'app-icon-192.png',
    data: { url: d.url || './' }
  }));
});

// Tapping it opens the duel: in the app window that is already open, or in a new one.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  let url = './';
  try { const u = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope); if (u.origin === location.origin) url = u.href; } catch (_) {}
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).origin === location.origin);
    if (open) { open.postMessage({ dq: 'open', url }); return open.focus(); }
    return clients.openWindow(url);
  }));
});
