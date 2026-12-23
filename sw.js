'use strict';
// Keeps a copy of the app so that it starts offline, and picks up new versions (js/update.js switches to them).
// release.py fills in VERSION and FILES: when they change, browsers fetch the new version in the background.
// The user's data is not here and is never touched.
const VERSION = '0.1.5-b3b6ee78';
const FILES = {
  "./": "ff22f93eb76ebff5a317c7c1d4134da1bec315c15557340bc71122020b31b8ad",
  "index.html": "ff22f93eb76ebff5a317c7c1d4134da1bec315c15557340bc71122020b31b8ad",
  "style.css": "d8ce6e374f7e59c2a932e62880c601ca7012af67064e1104ae7ef5ced2eac726",
  "manifest.webmanifest": "d3b171d9de028f987ec1d5ae6c9c8ccc0e853c5838da91a3229cf916b97ae22c",
  "lang/en.js": "9521535c4b09817543b39e77286615fc936f5a78efa19357544881e891c7d69c",
  "lang/fr.js": "012a5981d615a023e3b853dd2c22de50e22e19296f84b9048f2a1977aafc8a58",
  "js/app.js": "99e51840e3d4fb616571c3b796adbd9fce203b19b7fe7bc0ddd715d890b91c49",
  "js/drag.js": "174471a6dea5d3180b2c665d075ebbc0817a96f41c8c4eccc7c6e0bb60081a8c",
  "js/files.js": "ebe2c2d61f97ed88fcb8598751f052d1c93fc3ff6d158ab4df6705c3d02ec2a3",
  "js/motion.js": "97feff5957f106a288def8475017276bd7ff7acd5502784916cfa0911dd5b7a5",
  "js/panel.js": "f1eee09c0e6ea2058dfd34d413818bb5e8a4a453001b42a4001a6e4367e85e8f",
  "js/store.js": "8e6f049c4ece0693ed583230799a14044a56e1255ec7e014c2a73d83f94d6556",
  "js/text.js": "e8ec12a90397522413321ec6615e36476e9266facc8702bea9ba0633bd3361c4",
  "js/update.js": "e31b101a985c4af13cd00a0413da7d1d0deae7f67b30adeb4d9d0d7a65836525",
  "js/version.js": "02f3a8f58682d94b11298edd34b743716888a3ac6c8d89edc3430e83bc2a66e6",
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
