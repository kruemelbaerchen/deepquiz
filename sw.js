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
  );
});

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
