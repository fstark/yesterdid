'use strict';
// Keeps a copy of the app so that it starts offline, and picks up new versions.
// release.py fills in VERSION from the files' contents: when it changes, browsers fetch the new version in the
// background and use it the next time the app opens. The user's data is not here and is never touched.
const VERSION = 'c0d98e370126';
const FILES = ["./", "index.html", "style.css", "manifest.webmanifest", "lang/en.js", "lang/fr.js", "js/app.js", "js/drag.js", "js/files.js", "js/motion.js", "js/panel.js", "js/store.js", "js/text.js", "js/xlsx.js", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon.svg"];
const CACHE = `yesterdid-${VERSION}`;

self.addEventListener('install', ev => {
  // reload: skip the browser's own cache, which may still hold the previous version
  ev.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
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
