'use strict';
// New versions download in the background (sw.js), then the app switches to them by itself: at a quiet moment, when
// nothing is being dragged, typed or shown in a dialog. The days shown and the undo and redo steps are carried over.
const CARRY = 'yesterdid.update', QUIET = 3000;
const carried = (() => {
  try {
    const value = JSON.parse(sessionStorage.getItem(CARRY));
    sessionStorage.removeItem(CARRY);
    return value;
  } catch { return null; }
})();
let lastTouched = 0;
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'keydown']) document.addEventListener(type, () => { lastTouched = performance.now(); }, true);

function switchVersion() {
  if (busy() || sending || query || document.querySelector('dialog[open]') || !$('message').hidden) return;
  if (!document.hidden && performance.now() - lastTouched < QUIET) return;
  if (carried && performance.now() < 60000) return; // just switched: never loop
  try { sessionStorage.setItem(CARRY, JSON.stringify({ active, last, undo: undoable, redo: redoable })); } catch { return; } // wait for the next launch
  location.reload();
}
function watchForUpdates() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  let installed = Boolean(navigator.serviceWorker.controller), waiting = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (installed && !waiting) { waiting = true; setInterval(switchVersion, 500); }
    installed = true; // the first one is this very version, being kept for offline use
  });
  navigator.serviceWorker.register('sw.js').then(registration => {
    if (!registration) return; // switched off in this browser
    const check = () => registration.update().catch(() => {});
    // A tablet brings the app back without reloading it, so look then too, and every hour if it stays open
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 3600000);
  }).catch(() => {});
}
