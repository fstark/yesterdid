'use strict';
// Automatic backup: after each change, a copy of the data goes to the server (server/server.py), if a code was entered.
// data.settings.server: { code, device, version, pending, sentAt }   version: the server's last copy that this device
// knows about; pending: there are changes to send. Settings stay on the device: the code is never in a backup.
const SERVER = 'api/copy', SEND_AFTER = 1500;
const remote = () => data.settings.server;
let sendTimer, sendingCopy = false, changes = 0;
let trouble = null; // what stops the backup until the user acts: 'code' (refused), 'conflict' (another device sent hours)

async function ask(method, code, body) {
  const response = await fetch(SERVER, { method, body, cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${code}`, ...body && { 'Content-Type': 'application/json' } } });
  if (![200, 401, 409].includes(response.status)) throw new Error(`the server answered ${response.status}`);
  return { ...await response.json(), status: response.status };
}
onChange = () => {
  changes++;
  if (!remote()) return;
  remote().pending = true;
  clearTimeout(sendTimer);
  sendTimer = setTimeout(sendCopy, SEND_AFTER);
};
async function sendCopy() {
  if (!remote()?.pending || sendingCopy || trouble) return;
  sendingCopy = true;
  const { code, device, version } = remote(), upTo = changes;
  let answer = null;
  try { answer = await ask('PUT', code, JSON.stringify({ device, base: version, data: JSON.parse(backupText()) })); } catch { /* offline: later */ }
  sendingCopy = false;
  if (remote()?.device !== device) return sendCopy(); // turned off, or on again, meanwhile
  if (answer?.status === 200) {
    Object.assign(remote(), { version: answer.version, sentAt: new Date().toISOString(), pending: changes !== upTo });
    save();
    if (remote().pending) sendTimer = setTimeout(sendCopy, SEND_AFTER);
  } else if (answer) trouble = answer.status === 401 ? 'code' : 'conflict';
  showBanner();
  showServer();
}

// Returns the text of what went wrong, or null
async function connect(typed) {
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return t('wrongCode');
  let copy;
  try { copy = await ask('GET', code); } catch { return t('noServer'); }
  if (copy.status !== 200) return t('wrongCode');
  if (copy.version && !isValid(copy.data)) return t('noServer');
  // Version 0 until the user has chosen between two sets of hours: the server then refuses to replace its own
  data.settings.server = { code, device: newId(), version: 0, pending: true };
  trouble = null;
  save();
  if (copy.version) chooseCopy(copy);
  else sendCopy();
  return null;
}
function disconnect() {
  delete data.settings.server;
  trouble = null;
  save();
  showBanner();
}

// ---- The server has hours that didn't come from this device
let offered = null;
function chooseCopy(copy) {
  const content = d => JSON.stringify([d.projects, d.entries]);
  offered = copy;
  if (content(copy.data) === content(data)) return adopt();
  if (!liveProjects().length) return takeCopy();
  trouble = 'conflict';
  showBanner();
  const hours = list => showHours(sumHours(list.filter(e => !e.deleted)));
  $('which-text').textContent = t('whichText', { when: moment(copy.savedAt), hours: hours(copy.data.entries), hoursHere: hours(data.entries) });
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('which').showModal();
}
// This device now has what the server has
function adopt() {
  Object.assign(remote(), { version: offered.version, sentAt: offered.savedAt, pending: false });
  trouble = null;
  save();
  showBanner();
}
function takeCopy() {
  restoreBackup(offered.data);
  adopt();
  draw();
  say(t('restored'));
}
$('take-server').addEventListener('click', () => { $('which').close(); takeCopy(); });
$('keep-device').addEventListener('click', () => {
  $('which').close();
  Object.assign(remote(), { version: offered.version, pending: true });
  trouble = null;
  save();
  showBanner();
  sendCopy();
});
// From the banner: do something about what stops the backup
async function solveTrouble() {
  if (trouble === 'code') return openServer();
  try {
    const copy = await ask('GET', remote().code);
    if (copy.status === 200 && isValid(copy.data)) return chooseCopy(copy);
  } catch { /* said below */ }
  say(t('noServer'));
}

// ---- The dialog, from the menu
const moment = iso => new Date(iso).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' });
function serverStatus() {
  const { pending, sentAt } = remote();
  if (trouble) return t(trouble === 'code' ? 'codeRefused' : 'conflict');
  return pending ? t('notSent') + (sentAt ? ' ' + t('sent', { when: moment(sentAt) }) : '') : t('sent', { when: moment(sentAt) });
}
function showServer() {
  const on = Boolean(remote()) && trouble !== 'code';
  $('server-status').hidden = !remote();
  if (remote()) $('server-status').textContent = serverStatus();
  $('server-code').hidden = $('connect').hidden = on;
  $('disconnect').hidden = !remote();
}
function openServer() {
  $('menu').close();
  $('code').value = '';
  $('server-error').textContent = '';
  showServer();
  $('server').showModal();
}
$('open-server').addEventListener('click', openServer);
$('server-code').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('connect').disabled = true;
  const problem = await connect($('code').value);
  $('connect').disabled = false;
  $('server-error').textContent = problem ?? '';
  if (problem) return;
  $('code').blur();
  if (!$('which').open) { $('server').close(); if ($('message').hidden) say(t('serverOn')); }
});
$('disconnect').addEventListener('click', () => { disconnect(); $('server').close(); say(t('serverOff')); });

function watchServer() {
  if (!location.protocol.startsWith('http')) { $('open-server').hidden = true; return; }
  sendCopy();
  setInterval(sendCopy, 60000);
  window.addEventListener('online', sendCopy);
  document.addEventListener('visibilitychange', sendCopy); // also when leaving, without waiting
}
