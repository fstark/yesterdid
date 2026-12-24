'use strict';
// The data, where it is saved, undo and redo. Nothing here knows about the screen.
//
// project: { id, name, color, star, closed, deleted, updatedAt, created, themes }   star: place among the favourites, or null
//          created: the day, and themes: a list of names; both missing from projects made before 0.2.1
// entry:   { id, project, day, hours, position, deleted, updatedAt }   day: 'YYYY-MM-DD'; position: order in the day
// Records are marked as deleted, never removed, so that devices can be kept in sync later.

const KEY = 'yesterdid', SLOTS = 7, STEP = 0.5, DROP_HOURS = 2, DAY_HOURS = 24;
const NEW_DAYS = 7, NEW_PLACES = 3; // how long new projects keep a tile, and how many at once
const PALETTE = '#ffb8a3 #ffe07a #9fd0ff #cdb8ff #9fe3c0 #ffbfe0 #c9dd8a #e3cbb0 #9fe0e6'.split(' ');

// ---- Days, as 'YYYY-MM-DD': they sort and compare as text
const isoDay = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
const dateOf = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (day, n) => { const date = dateOf(day); date.setDate(date.getDate() + n); return isoDay(date); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const today = () => isoDay(new Date());
const yesterday = () => addDays(today(), -1);

// ---- The data
const emptyData = () => ({ format: 'yesterdid', version: 1, projects: [], entries: [], autos: { day: '', ids: [] }, settings: {} });
let data = emptyData();
let onSaveError = () => {};
let onChange = () => {}; // the user's projects or hours changed; called just before saving
const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(16).padStart(2, '0')).join('');

// Whether something read from a file or from storage really is our data
function isValid(d) {
  const id = v => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
  const day = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && isoDay(dateOf(v)) === v;
  if (d?.format !== 'yesterdid' || d.version !== 1 || !Array.isArray(d.projects) || !Array.isArray(d.entries)) return false;
  if (!Array.isArray(d.autos?.ids) || !d.autos.ids.every(id)) return false;
  const known = new Set(d.projects.map(p => p?.id));
  return known.size === d.projects.length && new Set(d.entries.map(e => e?.id)).size === d.entries.length
    && d.projects.every(p => id(p.id) && typeof p.name === 'string' && p.name && /^#[0-9a-f]{6}$/i.test(p.color)
      && (p.star === null || Number.isFinite(p.star)) && (p.created === undefined || day(p.created))
      && (p.themes === undefined || Array.isArray(p.themes) && p.themes.every(name => typeof name === 'string' && name)))
    && d.entries.every(e => id(e.id) && known.has(e.project) && day(e.day) && Number.isFinite(e.position)
      && e.hours > 0 && e.hours <= DAY_HOURS && Number.isInteger(e.hours / STEP));
}

// Returns false if there was something saved that can't be read; it is then kept aside, never overwritten silently
function load() {
  const raw = localStorage.getItem(KEY);
  data = emptyData();
  if (raw === null) return true;
  try {
    const saved = JSON.parse(raw);
    if (!isValid(saved)) throw new Error('not valid');
    data = { ...emptyData(), ...saved, settings: saved.settings ?? {} };
    return true;
  } catch {
    localStorage.setItem(`${KEY}-unreadable-${Date.now()}`, raw);
    localStorage.removeItem(KEY);
    return false;
  }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { onSaveError(); }
}

const liveProjects = () => data.projects.filter(p => !p.deleted);
const liveEntries = () => data.entries.filter(e => !e.deleted);
const projectById = id => data.projects.find(p => p.id === id);
const entryById = id => data.entries.find(e => e.id === id);
const entriesOf = day => liveEntries().filter(e => e.day === day).sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
const sumHours = list => list.reduce((total, e) => total + e.hours, 0);
const dayTotal = day => sumHours(entriesOf(day));

// ---- Changes and undo. Everything the user does goes through change(), or begin() and commit() when it lasts.
const undoable = [], redoable = []; // states to go back to, the latest one last
let before = null;
const currentState = () => JSON.stringify({ projects: data.projects, entries: data.entries, autos: data.autos });
const begin = () => { before = currentState(); };
function commit() {
  settleTiles();
  const old = JSON.parse(before), now = new Date().toISOString();
  let changed = false;
  for (const kind of ['projects', 'entries']) {
    const known = new Map(old[kind].map(r => [r.id, JSON.stringify(r)]));
    for (const record of data[kind]) {
      if (known.get(record.id) === JSON.stringify(record)) continue;
      record.updatedAt = now;
      changed = true;
    }
  }
  if (changed) {
    undoable.push(before);
    if (undoable.length > 100) undoable.shift();
    redoable.length = 0; // a new change: what was undone can't come back
    data.settings.firstUse ??= today();
    onChange();
    save();
  }
  before = null;
  return changed;
}
function change(action) { begin(); action(); return commit(); }

// Going back, or forward again, is a change like any other for the records' dates. Returns the days it touched.
const undo = () => travel(undoable, redoable);
const redo = () => travel(redoable, undoable);
function travel(from, to) {
  if (!from.length) return null;
  to.push(currentState());
  const old = JSON.parse(from.pop()), now = new Date().toISOString(), days = new Set();
  for (const kind of ['projects', 'entries']) {
    const current = new Map(data[kind].map(r => [r.id, r]));
    const result = old[kind].map(record => {
      const latest = current.get(record.id);
      current.delete(record.id);
      if (JSON.stringify(latest) === JSON.stringify(record)) return record;
      if (record.day) days.add(record.day);
      if (latest?.day) days.add(latest.day);
      return { ...record, updatedAt: now };
    });
    for (const added of current.values()) {
      if (added.day && !added.deleted) days.add(added.day);
      result.push({ ...added, deleted: true, updatedAt: now });
    }
    data[kind] = result;
  }
  data.autos = old.autos;
  settleTiles();
  onChange();
  save();
  return [...days];
}

// ---- The 7 tiles: favourites in their order, then new projects and those used on the most different days lately
const favourites = () => liveProjects().filter(p => p.star !== null && !p.closed).sort((a, b) => a.star - b.star);
const isNew = p => Boolean(p.created) && daysBetween(p.created, today()) < NEW_DAYS;
// The latest first. Projects are stored in the order they were created.
const newProjects = () => liveProjects().filter(p => !p.closed && p.star === null && isNew(p)).slice(-NEW_PLACES).reverse();
function ranking() {
  const since = addDays(today(), -30), used = new Map();
  for (const e of liveEntries()) {
    if (!used.has(e.project)) used.set(e.project, { recent: new Set(), last: '' });
    const use = used.get(e.project);
    if (e.day >= since) use.recent.add(e.day);
    if (e.day > use.last) use.last = e.day;
  }
  const recent = p => used.get(p.id)?.recent.size ?? 0, last = p => used.get(p.id)?.last ?? '';
  const fresh = newProjects();
  return liveProjects().filter(p => !p.closed)
    .sort((a, b) => fresh.includes(b) - fresh.includes(a) || recent(b) - recent(a) || (last(a) < last(b) ? 1 : last(a) > last(b) ? -1 : 0)).map(p => p.id);
}
// After any change: drop what no longer belongs, make room for favourites, fill the gaps. The rest stays in place.
function settleTiles() {
  const stars = favourites().map(p => p.id), rank = ranking(), room = Math.max(0, SLOTS - stars.length);
  let ids = data.autos.ids.filter(id => rank.includes(id) && !stars.includes(id));
  for (const { id } of newProjects()) if (!ids.includes(id)) ids.push(id);
  while (ids.length > room) {
    const least = ids.reduce((a, b) => rank.indexOf(b) > rank.indexOf(a) ? b : a);
    ids = ids.filter(id => id !== least);
  }
  for (const id of rank) if (ids.length < room && !ids.includes(id) && !stars.includes(id)) ids.push(id);
  data.autos.ids = ids;
}
// Once a day at most, let the automatic tiles follow what is really used. Those that stay keep their place.
function refreshTiles() {
  if (data.autos.day === today()) return;
  const stars = favourites().map(p => p.id);
  const best = ranking().filter(id => !stars.includes(id)).slice(0, Math.max(0, SLOTS - stars.length));
  data.autos = { day: today(), ids: [...data.autos.ids.filter(id => best.includes(id)), ...best.filter(id => !data.autos.ids.includes(id))] };
  if (data.projects.length) save();
}
const tileIds = () => [...favourites().map(p => p.id), ...data.autos.ids];

const themesOf = p => p.themes ?? [];
const themeNames = () => [...new Set(liveProjects().flatMap(themesOf))];

// ---- What the user can do. Call these inside change().
function createProject(name) {
  const count = (list, color) => list.filter(p => p.color === color).length;
  const tiles = tileIds().map(projectById), all = liveProjects();
  const color = PALETTE.reduce((a, b) => (count(tiles, b) - count(tiles, a) || count(all, b) - count(all, a)) < 0 ? b : a);
  const project = { id: newId(), name, color, star: null, closed: false, deleted: false, created: today(), themes: [] };
  data.projects.push(project);
  return project.id;
}
// Two halves in whole steps; the first gets the extra step when they can't be equal
const halves = hours => { const first = Math.ceil(hours / 2 / STEP) * STEP; return [first, hours - first]; };

// Puts an entry in a day: before another one, in the middle of one (splitting it), or at the end
function place(entry, day, { before: beforeId, split: splitId } = {}) {
  let others = entriesOf(day).filter(e => e !== entry);
  others.forEach((e, i) => { if (i && e.position - others[i - 1].position < 1e-6) others.forEach((o, n) => { o.position = n; }); });
  entry.day = day;
  const outer = others.find(e => e.id === splitId);
  if (outer) {
    const next = others[others.indexOf(outer) + 1]?.position ?? outer.position + 3;
    const [first, second] = halves(outer.hours), third = (next - outer.position) / 3;
    outer.hours = first;
    entry.position = outer.position + third;
    data.entries.push({ ...outer, id: newId(), hours: second, position: outer.position + 2 * third });
    return;
  }
  const at = others.findIndex(e => e.id === beforeId);
  if (at < 0) entry.position = others.length ? others.at(-1).position + 1 : 0;
  else entry.position = at ? (others[at - 1].position + others[at].position) / 2 : others[0].position - 1;
}
// Both return the entry's id, or null when the day is full
function addTime(project, day, spot) {
  const hours = Math.min(DROP_HOURS, DAY_HOURS - dayTotal(day));
  if (hours <= 0) return null;
  const entry = { id: newId(), project, day, hours, position: 0, deleted: false };
  data.entries.push(entry);
  place(entry, day, spot);
  return entry.id;
}
function moveTime(id, day, spot) {
  const entry = entryById(id);
  if (entry.day !== day && dayTotal(day) + entry.hours > DAY_HOURS) return null;
  const order = () => entriesOf(day).map(e => e.id).join(), old = { order: order(), day: entry.day, position: entry.position };
  place(entry, day, spot);
  if (old.day === day && old.order === order()) entry.position = old.position; // dropped back where it was
  return id;
}
function setStar(id, starred) {
  const project = projectById(id);
  if (starred) project.star = Math.max(0, ...favourites().map(p => p.star)) + 1;
  else {
    project.star = null;
    data.autos.ids.unshift(id); // it keeps a tile until the next daily refresh
  }
}
function setTheme(id, name, on) {
  const project = projectById(id), others = themesOf(project).filter(other => other !== name);
  project.themes = on ? [...others, name] : others;
}
function replaceStar(oldId, newOne) {
  projectById(newOne).star = projectById(oldId).star;
  projectById(oldId).star = null;
}

// Puts a favourite just before or after another one
function moveStar(id, target, after) {
  const ids = favourites().map(p => p.id).filter(other => other !== id);
  ids.splice(ids.indexOf(target) + (after ? 1 : 0), 0, id);
  ids.forEach((other, i) => { projectById(other).star = i; });
}

// ---- Backups
const backupText = () => JSON.stringify({ format: data.format, version: data.version, savedAt: new Date().toISOString(),
  projects: data.projects, entries: data.entries, autos: data.autos }, null, 1);
function readBackup(text) {
  try { const backup = JSON.parse(text); return isValid(backup) ? backup : null; } catch { return null; }
}
function restoreBackup(backup) {
  undoable.push(currentState());
  redoable.length = 0;
  data.projects = backup.projects;
  data.entries = backup.entries;
  data.autos = backup.autos;
  data.settings.firstUse ??= today();
  settleTiles();
  onChange();
  save();
}
