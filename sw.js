'use strict';
// Keeps a copy of the app so that it starts offline, and picks up new versions (js/update.js switches to them).
// release.py fills in VERSION and FILES: when they change, browsers fetch the new version in the background.
// The user's data is not here and is never touched.
const VERSION = '0.2.0-efeb97ff';
const FILES = {
  "./": "62568672c198160b1d16d97cc0847a6be3b9c32c894d0066fc8a643dfb055b54",
  "index.html": "62568672c198160b1d16d97cc0847a6be3b9c32c894d0066fc8a643dfb055b54",
  "style.css": "029f435be08594187920590b25bd56c0d9ec3bc0c3384ca61f3f5fca278d2fe0",
  "manifest.webmanifest": "d3b171d9de028f987ec1d5ae6c9c8ccc0e853c5838da91a3229cf916b97ae22c",
  "lang/en.js": "618af55c11b855050d9fa5b23cb6f070368b84650d902796a8dd18e8f3da240a",
  "lang/fr.js": "59349839ff5c614eac31aa42eb3fb388b1b585d9270335e547d41a991c871b6a",
  "js/app.js": "3b345729883979d662d16ceebbb89be564a47d1a7fba8686672b1941175484d0",
  "js/drag.js": "174471a6dea5d3180b2c665d075ebbc0817a96f41c8c4eccc7c6e0bb60081a8c",
  "js/files.js": "ebe2c2d61f97ed88fcb8598751f052d1c93fc3ff6d158ab4df6705c3d02ec2a3",
  "js/motion.js": "97feff5957f106a288def8475017276bd7ff7acd5502784916cfa0911dd5b7a5",
  "js/panel.js": "f1eee09c0e6ea2058dfd34d413818bb5e8a4a453001b42a4001a6e4367e85e8f",
  "js/remote.js": "688dd414fc0ebbe447fa6b48c36d8340d61988cf139f25f91d57460740f463d3",
  "js/store.js": "31dc12459a50c213de0858fb11d8b2575311db17c24681d03ed5db4526b53d64",
  "js/text.js": "e8ec12a90397522413321ec6615e36476e9266facc8702bea9ba0633bd3361c4",
  "js/update.js": "e31b101a985c4af13cd00a0413da7d1d0deae7f67b30adeb4d9d0d7a65836525",
  "js/version.js": "bfa71ae84c732776c3fd9e204602a4509b1ac77530e86914d67d66d4d73ddbd0",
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
