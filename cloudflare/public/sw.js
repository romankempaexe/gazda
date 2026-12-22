// Service worker Family Grid (jeden pre rozcestník aj všetky podaplikácie):
// - aplikácia sa otvorí aj bez internetu (posledná verzia stránky + posledné údaje z pamäte telefónu),
// - push notifikácie – každá podaplikácia s vlastnou ikonou (Gazda, Nákupy, Zdravko, Skládko, QuickStash, Financie).
//
// Stratégia: najprv sieť (aby sa nové verzie prejavili hneď), pri výpadku pamäť.
// Volania /api/* sa neukladajú nikdy.

const CACHE = 'family-grid-v28';
const APPS = ['family', 'gazda', 'nakupy', 'zdravko', 'skladko', 'quickstash', 'financie', 'kontakty', 'gym'];
const SHELL = [
  '/',
  '/shared/app.css',
  '/shared/fg.js',
  '/shared/back.js',
  '/shared/fg.css',
  '/grid.js',
  '/gazda/',
  '/gazda/app.js',
  '/nakupy/',
  '/nakupy/app.js',
  '/nakupy/produkty.js',
  '/nakupy/letaky.js',
  '/skladko/',
  '/skladko/app.js',
  '/skladko/skladko.css',
  '/zdravko/',
  '/zdravko/app.js',
  '/zdravko/data.js',
  '/zdravko/drugs.js',
  '/zdravko/doctors.js',
  '/zdravko/fever.js',
  '/zdravko/supplements.js',
  '/zdravko/zdravko.css',
  '/quickstash/',
  '/quickstash/app.js',
  '/quickstash/quickstash.css',
  '/financie/',
  '/financie/app.js',
  '/financie/financie.css',
  '/kontakty/',
  '/kontakty/app.js',
  '/kontakty/kontakty.css',
  '/gym/',
  '/gym/app.js',
  '/gym/exercises.js',
  '/gym/gym.css',
  ...APPS.flatMap((a) => ['/icons/' + a + '/icon.svg', '/icons/' + a + '/icon-192.png', '/icons/' + a + '/badge-96.png']),
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Stránky sa ukladajú bez parametrov v adrese (napr. /gazda/?akcia=nakup → /gazda/).
  const key = req.mode === 'navigate' ? url.pathname : req;
  event.respondWith(
    fetch(req)
      .then((res) => {
        // presmerovanie (napr. /?akcia=…) neukladaj – patrí k inej adrese
        if (res.ok && !res.redirected && url.pathname !== '/manifest.webmanifest') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(key, copy));
        }
        return res;
      })
      .catch(() => caches.match(key).then((hit) => hit || Response.error()))
  );
});

// ---- Push notifikácie ----------------------------------------------------------

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  // Staré správy bez „app“ sú z Gazdy.
  const app = APPS.includes(data.app) ? data.app : 'gazda';
  // nákup sa skončil – zavri jeho staré upozornenie „pridaj to hneď“, nič nové neukazuj
  if (data.close) {
    if (!data.tag) return;
    event.waitUntil(
      self.registration.getNotifications({ tag: app + ':' + data.tag }).then((list) => list.forEach((n) => n.close()))
    );
    return;
  }
  const names = { family: 'Family Grid', gazda: 'Gazda', nakupy: 'Nákupy', zdravko: 'Zdravko', skladko: 'Skládko', quickstash: 'QuickStash', financie: 'Financie', kontakty: 'Kontakty', gym: 'GYM' };
  event.waitUntil(
    self.registration.showNotification(data.title || names[app], {
      body: data.body || '',
      tag: data.tag ? app + ':' + data.tag : undefined,
      renotify: Boolean(data.tag),
      // vlastná ikona (napr. zelená pri doplnku výživy) – len z /icons/
      icon: /^\/icons\/[a-z-]+\/icon-192\.png$/.test(data.icon || '') ? data.icon : '/icons/' + app + '/icon-192.png',
      badge: '/icons/' + app + '/badge-96.png',
      lang: 'sk',
      data: { url: data.url || (app === 'family' ? '/' : '/' + app + '/') },
    })
  );
});

// Ťuknutie na notifikáciu: prepni otvorený Family Grid na správnu podaplikáciu, inak ho otvor.
self.addEventListener('notificationclick', (event) => {
  // časovač lieku zo Zdravka ostáva v lište, kým ho človek nezotrie
  if (!String(event.notification.tag).startsWith('zdravko:medtimer-')) event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const open = list.find((c) => c.url.startsWith(self.location.origin) && 'focus' in c);
      if (!open) return self.clients.openWindow(url);
      const samePage = new URL(open.url).pathname === new URL(url).pathname;
      // aj na tej istej stránke, keď upozornenie otvára niečo konkrétne (napr. /nakupy/?nakup=<id>)
      if ((!samePage || new URL(url).search) && 'navigate' in open) {
        try {
          const moved = await open.navigate(url);
          return (moved || open).focus();
        } catch (e) {
          // nekontrolované okno – otvor nové
          return self.clients.openWindow(url);
        }
      }
      return open.focus();
    })
  );
});
