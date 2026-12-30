/* Opens the app from the phone's own copy when the internet is slow or gone. It never touches songs being played or anything private.
   To switch it off for everyone: replace this whole file with the two lines below and publish.
     self.addEventListener('install', () => self.skipWaiting());
     self.addEventListener('activate', e => e.waitUntil(caches.delete('app-v1').then(() => self.registration.unregister())));  */
const BOX = 'app-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

async function put(key, r){ if (r.ok || r.type === 'opaque') await (await caches.open(BOX)).put(key, r.clone()).catch(() => {}); return r; }
/* The page itself: always the newest one, but after 3 seconds without an answer the saved one opens. */
async function page(e){
  const fresh = fetch(e.request).then(r => put('index.html', r)); e.waitUntil(fresh.catch(() => {}));
  const old = await caches.match('index.html'); if (!old) return fresh;
  return Promise.race([fresh, new Promise(r => setTimeout(r, 3000, old))]).then(r => r.ok ? r : old, () => old);
}
/* Telegram's script and the letters: the saved one straight away, a new one for next time. */
async function soon(e){
  const old = await caches.match(e.request), fresh = fetch(e.request).then(r => put(e.request, r));
  if (!old) return fresh; e.waitUntil(fresh.catch(() => {})); return old;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), here = u.origin === location.origin; if (e.request.method !== 'GET') return;
  if (here && e.request.mode === 'navigate') e.respondWith(page(e));
  else if (u.href === 'https://telegram.org/js/telegram-web-app.js' || u.host === 'fonts.googleapis.com') e.respondWith(soon(e));
  else if (here && /\/(singers\/|logo-)/.test(u.pathname)) e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(r => put(e.request, r))));   // a changed photo gets a new file name
});
