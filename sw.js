'use strict';
// Keeps a copy of the app so that it starts offline, and picks up new versions (js/update.js switches to them).
// release.py fills in VERSION and FILES: when they change, browsers fetch the new version in the background.
// The user's data is not here and is never touched.
const VERSION = '0.1.0-b3b6ee78';
const FILES = {
  "./": "2dd95c04ee1dae1cfcc6a98b8374f4a923f77ce5d3499a2986ffd510fcfb8a45",
  "index.html": "2dd95c04ee1dae1cfcc6a98b8374f4a923f77ce5d3499a2986ffd510fcfb8a45",
  "style.css": "bdad150a717ec38e13ea1900fbc10e896cdbb32f5f788cb9a3d11e1e2519a00e",
  "manifest.webmanifest": "d3b171d9de028f987ec1d5ae6c9c8ccc0e853c5838da91a3229cf916b97ae22c",
  "lang/en.js": "e9acff4d153438b5a1e4b710cd7b000eb75a03e025bf6c3da69c00579bb0d877",
  "lang/fr.js": "d26161d04ded9d4323c4ac47ee699fc01298c7e9f0454cc25d6a767235481159",
  "js/app.js": "d1326fe06fad654c02fb11d9f36659b961b86eff750c042bfab2ad65110ab0a1",
  "js/drag.js": "5bc70c93d3f448a0e7f982a8dbc5163edad0a1a03f59bdf37c71cf07ffccf415",
  "js/files.js": "ebe2c2d61f97ed88fcb8598751f052d1c93fc3ff6d158ab4df6705c3d02ec2a3",
  "js/motion.js": "1929a1b8cb4d04f0c53019fff6b773b6030359f753b7b0bf831a33ac024af9ac",
  "js/panel.js": "f1eee09c0e6ea2058dfd34d413818bb5e8a4a453001b42a4001a6e4367e85e8f",
  "js/store.js": "842f0cfa36327f630292f03ec06fbb9d085f6dcc7dd4c1a81e80884562dd8100",
  "js/text.js": "e8ec12a90397522413321ec6615e36476e9266facc8702bea9ba0633bd3361c4",
  "js/update.js": "05a843aa7720b3b762d47c267402468aeaac2ec47725eb7acf3fe51aa11d0010",
  "js/version.js": "38d8152591b3ef904d18c913cc635cd62dec69f41bf9c6452bdfa9de17aafc94",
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
