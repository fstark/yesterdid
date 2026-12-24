'use strict';
// Keeps a copy of the app so that it starts offline, and picks up new versions (js/update.js switches to them).
// release.py fills in VERSION and FILES: when they change, browsers fetch the new version in the background.
// The user's data is not here and is never touched.
const VERSION = '0.2.1-efeb97ff';
const FILES = {
  "./": "2b53680041f6dba75b126be60333d6bf4f6001cf24433fca265492025bb2d000",
  "index.html": "2b53680041f6dba75b126be60333d6bf4f6001cf24433fca265492025bb2d000",
  "style.css": "ee9084734288f117bddc557e31ca83a126aaa8b6bb86d3fa94ae658cb1badad1",
  "manifest.webmanifest": "d3b171d9de028f987ec1d5ae6c9c8ccc0e853c5838da91a3229cf916b97ae22c",
  "lang/en.js": "896e239df227d1193cad3c735d614d80adab9cc532d27848ccd5706b6f784e27",
  "lang/fr.js": "afd7aa3e00cf27f51266f0c7d873b39f8933dac53955f3ae4215071dcd6bf8ce",
  "js/app.js": "fc6c7a90a99627cf826e7c895850de1cbc18b55b410999abe3db94aa71db746c",
  "js/drag.js": "7dbf87487ebe10330e305b389485140281c9de034710515e79632ecce4bdeb8c",
  "js/files.js": "ebe2c2d61f97ed88fcb8598751f052d1c93fc3ff6d158ab4df6705c3d02ec2a3",
  "js/motion.js": "97feff5957f106a288def8475017276bd7ff7acd5502784916cfa0911dd5b7a5",
  "js/panel.js": "e57c5e81b58f3f33e443466e498fb9e66b6f2b6fb7ba5f353d45a3c66d69126a",
  "js/remote.js": "688dd414fc0ebbe447fa6b48c36d8340d61988cf139f25f91d57460740f463d3",
  "js/store.js": "f8536245456a8359be222daddcb188a690c89542362073cf16f649fe48022bc4",
  "js/text.js": "e8ec12a90397522413321ec6615e36476e9266facc8702bea9ba0633bd3361c4",
  "js/update.js": "e31b101a985c4af13cd00a0413da7d1d0deae7f67b30adeb4d9d0d7a65836525",
  "js/version.js": "10903ec104bfdd5a25751ee8b36e82e7db62f62457ccc73c6fc00d9732f0902d",
  "js/xlsx.js": "2b2ce4bf8b33c4f771fce3f7a703fc372138283be939a65c47ccdd2bf4889527",
  "icons/icon-180.png": "561232d524e61e554e37374a96bbb2b98b0802e63c04c49e9ce7e90f891009bd",
  "icons/icon-192.png": "32a05a9795b6a145e11ad63d7b79b21b287850938f147d05f8a1f3c6cef571c1",
  "icons/icon-512.png": "6f2bc52ce88131ced7cab0b6f48f168964722d3f0968f048a130257876913eda",
  "icons/icon.svg": "97bb31212a5a3268182b48101e3f61138c10f99b7c94366abedab8a5ec9d2df7"
};
const CACHE = `yesterdid-${VERSION}`;

// Each file must be exactly the one that was released: a mix of two versions is refused, and tried again later
async function fetchFile([path, hash]) {
  const response = await fetch(new Request(path, { cache: 'reload' })); // not from the browser's own cache
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()));
  if (!response.ok || [...digest].map(b => b.toString(16).padStart(2, '0')).join('') !== hash) throw new Error(`${path} is not version ${VERSION}`);
  return [path, response];
}
self.addEventListener('install', ev => {
  ev.waitUntil((async () => {
    const files = await Promise.all(Object.entries(FILES).map(fetchFile));
    const cache = await caches.open(CACHE);
    await Promise.all(files.map(([path, response]) => cache.put(path, response)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('yesterdid-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', ev => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  ev.respondWith(caches.match(ev.request, { cacheName: CACHE, ignoreSearch: true }).then(copy => copy ?? fetch(ev.request)));
});
