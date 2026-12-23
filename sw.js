'use strict';
// Keeps a copy of the app so that it starts offline, and picks up new versions (js/update.js switches to them).
// release.py fills in VERSION and FILES: when they change, browsers fetch the new version in the background.
// The user's data is not here and is never touched.
const VERSION = '0.1.3-b3b6ee78';
const FILES = {
  "./": "0f52eeff7ad964d92146b4fc430e854c01befb89608c9ad21568161041c92990",
  "index.html": "0f52eeff7ad964d92146b4fc430e854c01befb89608c9ad21568161041c92990",
  "style.css": "35f74bfa571582943e161ac023dbb09b4d66b9a974a58ad4656ed5bddb2b9e6e",
  "manifest.webmanifest": "d3b171d9de028f987ec1d5ae6c9c8ccc0e853c5838da91a3229cf916b97ae22c",
  "lang/en.js": "a18402b83457238b808a55f0e10dc3d76c98dfcfe7ba2b69d976a7d8c65ec8ec",
  "lang/fr.js": "07f52c36b9a5b7a3fd1a95bd9251ac96334740b7164421a22b5fa91aaec0f6ec",
  "js/app.js": "cce1fc7611b8bb581fc14ee27aa130fbb49297b00a38484c2e4463942545deb6",
  "js/drag.js": "174471a6dea5d3180b2c665d075ebbc0817a96f41c8c4eccc7c6e0bb60081a8c",
  "js/files.js": "ebe2c2d61f97ed88fcb8598751f052d1c93fc3ff6d158ab4df6705c3d02ec2a3",
  "js/motion.js": "97feff5957f106a288def8475017276bd7ff7acd5502784916cfa0911dd5b7a5",
  "js/panel.js": "f1eee09c0e6ea2058dfd34d413818bb5e8a4a453001b42a4001a6e4367e85e8f",
  "js/store.js": "8e6f049c4ece0693ed583230799a14044a56e1255ec7e014c2a73d83f94d6556",
  "js/text.js": "e8ec12a90397522413321ec6615e36476e9266facc8702bea9ba0633bd3361c4",
  "js/update.js": "e31b101a985c4af13cd00a0413da7d1d0deae7f67b30adeb4d9d0d7a65836525",
  "js/version.js": "73bf481667b5562c00fea9d3b667754d7d802e3219774160f36214c1821a17a0",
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
  if (ev.request.method !== 'GET' || new URL(ev.request.url).origin !== location.origin) return;
  ev.respondWith(caches.match(ev.request, { cacheName: CACHE, ignoreSearch: true }).then(copy => copy ?? fetch(ev.request)));
});
