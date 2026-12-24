'use strict';
// The screen: what it shows, and what taps and keys do.
const HOUR = matchMedia('(any-pointer: coarse)').matches ? 48 : 40; // height of an hour
let active = today(); // the big column, where a tapped project goes
let last = today(); // the last of the days shown
let count = 7, query = '';
let all = false, order = 'recent'; // the list of projects: the 7 tiles or all of them, and in which order

// As many days as fit, from 3 to 7. The big column takes 1.8 times the width of the others.
function fit() {
  const width = $('week').clientWidth;
  for (let n = 7; n > 3; n--) if ((width - (n - 1) * 10) / (n + 0.8) >= 94) return n;
  return 3;
}
const firstShown = () => addDays(last, 1 - count);
const isShown = day => day >= firstShown() && day <= last;

function matches() {
  const q = plain(query), rank = ranking();
  const score = p => {
    const name = plain(p.name);
    return name.startsWith(q) ? 4 : name.includes(' ' + q) ? 3 : name.includes(q) ? 2 : themesOf(p).some(theme => plain(theme).startsWith(q)) ? 1 : 0;
  };
  return liveProjects().filter(p => !p.closed && score(p)).sort((a, b) => score(b) - score(a) || rank.indexOf(a.id) - rank.indexOf(b.id));
}
function tile(project, best) {
  const name = esc(project.name), starred = project.star !== null;
  const hours = sumHours(liveEntries().filter(e => e.project === project.id && isShown(e.day)));
  const note = isNew(project) ? t('newProject') : hours ? showHours(hours) : '';
  return `<div class="project${best ? ' best' : ''}" data-project="${project.id}" style="--c:${project.color}"><span class="name" role="button" tabindex="0">${name}</span>${
    note && `<small>${note}</small>`}<button class="star" data-star="${project.id}" aria-pressed="${starred}" aria-label="${esc(t('favourite', { name: project.name }))}">${starred ? '★' : '☆'}</button></div>`;
}
const closedNamed = name => liveProjects().find(p => p.closed && plain(p.name) === plain(name));
function newProject() {
  const old = closedNamed(query);
  if (!old) return createProject(query);
  old.closed = false;
  return old.id;
}
const openProjects = () => liveProjects().filter(p => !p.closed);
const showsAll = () => all && !query && openProjects().length > SLOTS;
const orders = () => ['recent', 'newest', 'byName', ...themeNames().length ? ['themes'] : []];
const currentOrder = () => orders().includes(order) ? order : 'recent';
// All the projects, as [title, projects]. One with several themes is under each of them.
function sections() {
  const list = openProjects(), byName = (a, b) => a.name.localeCompare(b.name, locale), by = currentOrder();
  if (by === 'byName') return [['', list.sort(byName)]];
  if (by === 'themes') {
    return [...themeNames().sort((a, b) => a.localeCompare(b, locale)).map(name => [name, list.filter(p => themesOf(p).includes(name)).sort(byName)]),
      [t('noTheme'), list.filter(p => !themesOf(p).length).sort(byName)]];
  }
  const days = new Map(list.map(p => [p.id, by === 'newest' ? p.created ?? '' : '']));
  if (by === 'recent') for (const e of liveEntries()) if (e.day > (days.get(e.project) ?? e.day)) days.set(e.project, e.day);
  const day = p => days.get(p.id), age = p => day(p) ? daysBetween(day(p), today()) : Infinity;
  list.reverse().sort((a, b) => day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0); // the latest created first when equal
  return [[t('last7'), list.filter(p => age(p) < 7)], [t('last30'), list.filter(p => age(p) >= 7 && age(p) < 30)], [t('before'), list.filter(p => age(p) >= 30)]];
}
function tiles() {
  if (showsAll()) return sections().filter(([, list]) => list.length).flatMap(([title, list]) => [title && `<h3>${esc(title)}</h3>`, ...list.map(p => tile(p))]);
  if (!query) return tileIds().map(id => tile(projectById(id)));
  const found = matches(), exact = found.some(p => plain(p.name) === plain(query));
  const list = found.slice(0, exact ? SLOTS : SLOTS - 1).map((p, n) => tile(p, n === 0));
  // 'new' creates the project, or reopens the closed one that has this name
  if (!exact) list.push(`<div class="project new${found.length ? '' : ' best'}" data-project="new"><span class="name" role="button" tabindex="0">${
    esc(closedNamed(query) ? t('reopenNamed', { name: closedNamed(query).name }) : t('create', { name: query }))}</span></div>`);
  return list.reverse(); // the best match sits next to the field
}
function block(entry) {
  const { name, color } = projectById(entry.project), hours = showHours(entry.hours);
  return `<div class="block${entry.hours === STEP ? ' half' : ''}" data-entry="${entry.id}" style="--c:${color};height:${entry.hours * HOUR}px"><span>${esc(name)}</span><b>${hours}</b><button class="del" data-del="${entry.id}" aria-label="${esc(t('deleteBlock', { name, hours }))}">×</button><div class="grip"></div></div>`;
}
const column = day => `<section class="day${day === active ? ' big' : ''}" data-day="${day}"><h2><button class="day-name" aria-pressed="${day === active}">${esc(dayTitle(day))}</button></h2><div class="day-hours">${showHours(dayTotal(day))}</div><div class="pile">${entriesOf(day).map(block).join('')}</div></section>`;

const choice = (kind, value, text, pressed) => `<button data-${kind}="${value}" aria-pressed="${pressed}">${esc(text)}</button>`;

function render() {
  count = fit();
  if (active < firstShown()) last = addDays(active, count - 1); // fewer days fit now: keep the big one
  if ($('find').value.trim() !== query) $('find').value = query;
  $('total').textContent = showHours(sumHours(liveEntries().filter(e => isShown(e.day))));
  $('range').textContent = showRange(firstShown(), last);
  $('goto').max = today();
  $('goto').value = active;
  $('next').disabled = last === today();
  $('back').hidden = active === today();
  $('undo').disabled = !undoable.length;
  $('redo').disabled = !redoable.length;
  const list = tiles(), scrolled = $('projects').scrollTop;
  $('which-list').hidden = openProjects().length <= SLOTS;
  $('which-list').innerHTML = choice('list', 'mine', t('mine', { n: SLOTS }), !all) + choice('list', 'all', t('all', { n: openProjects().length }), all);
  $('order').hidden = !showsAll();
  $('order').innerHTML = orders().map(name => choice('order', name, t(name), name === currentOrder())).join('');
  document.querySelector('.side').classList.toggle('all', showsAll());
  $('projects').className = query ? 'search' : '';
  $('projects').innerHTML = list.length ? list.join('') : `<p class="empty">${t('empty')}</p>`;
  if (showsAll()) $('projects').scrollTop = scrolled;
  $('hint').textContent = query ? t('hintFind') : !list.length ? ''
    : `${active === yesterday() ? t('hintYesterday') : active === today() ? t('hintToday') : t('hintDay', { day: shortDay(active) })} ${t('hintPick')}`;
  const days = Array.from({ length: count }, (_, i) => addDays(firstShown(), i));
  $('week').style.gridTemplateColumns = days.map(day => `minmax(0,${day === active ? 1.8 : 1}fr)`).join(' ');
  $('week').innerHTML = days.map(column).join('');
}

let messageTimer;
// A short message, with a button if there is something to do about it: { label, run }
function say(text, action) {
  const box = $('message'), [span, button] = box.children;
  span.textContent = text;
  button.hidden = !action;
  button.textContent = action?.label;
  button.onclick = () => { box.hidden = true; action.run(); };
  (document.querySelector('dialog[open]') ?? document.body).append(box); // an open dialog would hide it
  box.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { box.hidden = true; }, action ? 10000 : 5000);
}
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => { if (dialog.contains($('message'))) document.body.append($('message')); });
onSaveError = () => say(t('saveFailed'));

// The line above the days: how to install on an iPad, a problem with the automatic backup, or a reminder to back up
function showBanner() {
  const { firstUse, lastBackup, installSeen, reminded } = data.settings;
  // standalone is false in Safari and true from the home screen; Macs have it too, but no touch screen
  const install = navigator.standalone === false && navigator.maxTouchPoints > 1 && !installSeen;
  const stuck = !install && remote() && trouble, sentAt = remote()?.sentAt;
  const lastCopy = [lastBackup, sentAt && isoDay(new Date(sentAt))].filter(Boolean).sort().at(-1), since = lastCopy ?? firstUse;
  const remind = !install && !stuck && (!remote() || remote().pending) && since && daysBetween(since, today()) > 7
    && reminded !== today() && liveEntries().length > 0;
  $('banner').hidden = !install && !stuck && !remind;
  $('banner-text').textContent = install ? t('install') : stuck ? serverStatus() : t(lastCopy ? 'remind' : 'remindNever');
  $('banner-act').textContent = t(install ? 'understood' : stuck ? 'solve' : 'backupNow');
  $('banner-act').onclick = install ? () => { data.settings.installSeen = true; save(); showBanner(); } : stuck ? solveTrouble : backUp;
  $('banner-hide').hidden = install || Boolean(stuck);
  $('banner-hide').textContent = t('later1');
}
$('banner-hide').addEventListener('click', () => { data.settings.reminded = today(); save(); showBanner(); });

// ---- Actions
// Makes a day the big one: in place if it is on screen, otherwise moving to it
function goTo(day) {
  if (day > today()) day = today();
  if (isShown(day)) {
    active = day;
    return draw({ widen: true });
  }
  const slide = Math.sign(daysBetween(last, day));
  active = day;
  last = day === yesterday() ? today() : day; // yesterday always comes with today
  draw({ slide });
}
// By as many days as are shown. The last one is the big one.
function showUpTo(day) {
  const slide = Math.sign(daysBetween(last, day));
  active = last = day < today() ? day : today();
  draw(slide ? { slide } : { widen: true });
}
const goEarlier = () => showUpTo(addDays(last, -count));
const goLater = () => showUpTo(addDays(last, count));
// what: { project } for new time ('new' creates the project being typed), or { entry } to move a block
function dropTime({ project, entry }, day, spot, from, duration = 240) {
  let id = null;
  change(() => {
    if (entry) id = moveTime(entry, day, spot);
    else if (dayTotal(day) < DAY_HOURS) id = addTime(project === 'new' ? newProject() : project, day, spot);
  });
  if (!id) say(t('dayFull'));
  else if (!entry && query) {
    query = '';
    if (matchMedia('(any-pointer: coarse)').matches) $('find').blur(); // puts the on-screen keyboard away
  }
  draw(id ? { placed: { id, from, duration } } : {});
}
function dropStar(id, target, after) {
  change(() => moveStar(id, target, after));
  draw();
}
// step: undo or redo
function stepThrough(step) {
  const days = step();
  if (!days) return;
  // Show what changed if it is out of sight
  if (days.length && !days.some(isShown)) goTo(days.sort().at(-1));
  else draw();
}
// A new favourite may have the colour of another tile: offer to change it
function checkColor(id) {
  const twin = colorTwin(id), color = freeColor(id);
  if (!twin || !color) return;
  say(t('sameColor', { name: projectById(id).name, other: twin.name }), {
    label: t('changeColor'), run: () => { change(() => { projectById(id).color = color; }); draw(); },
  });
}
function toggleStar(id) {
  const project = projectById(id);
  if (project.star === null && favourites().length === SLOTS) {
    $('full-title').textContent = t('fullTitle', { name: project.name });
    $('choices').innerHTML = favourites().map(p =>
      `<button class="project swap" data-replace="${p.id}" data-by="${id}" style="--c:${p.color}"><span class="name">${esc(p.name)}</span><small>${t('takeOff')}</small></button>`).join('');
    $('full').showModal();
    return; // the search stays as it was, in case of Cancel
  }
  change(() => setStar(id, project.star === null));
  query = '';
  draw();
  document.querySelector(`[data-star="${id}"]`)?.focus({ preventScroll: true });
  if (projectById(id).star !== null) checkColor(id);
}

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-star],[data-del],[data-replace],[data-close],[data-project],[data-day]');
  if (!el) return;
  if (el.dataset.star) toggleStar(el.dataset.star);
  else if (el.dataset.del) { change(() => { entryById(el.dataset.del).deleted = true; }); draw(); }
  else if (el.dataset.replace) {
    change(() => replaceStar(el.dataset.replace, el.dataset.by));
    query = '';
    $('full').close();
    draw();
    checkColor(el.dataset.by);
  } else if (el.hasAttribute('data-close')) el.closest('dialog').close();
  else if (el.dataset.day) {
    if (el.dataset.day !== active) goTo(el.dataset.day);
    if (!ev.detail) document.querySelector('.big .day-name').focus(); // from the keyboard
  } else dropTime({ project: el.dataset.project }, active, {}, el.getBoundingClientRect(), 420);
});
// Which projects are listed, and in which order
document.querySelector('.side').addEventListener('click', ev => {
  const el = ev.target.closest('[data-list],[data-order]');
  if (!el) return;
  if (el.dataset.list) { all = el.dataset.list === 'all'; query = ''; }
  else order = el.dataset.order;
  $('projects').scrollTop = 0;
  draw();
  document.querySelector(el.dataset.list ? `[data-list="${el.dataset.list}"]` : `[data-order="${el.dataset.order}"]`).focus();
});
$('prev').addEventListener('click', goEarlier);
$('next').addEventListener('click', goLater);
$('back').addEventListener('click', () => showUpTo(today()));
$('undo').addEventListener('click', () => stepThrough(undo));
$('redo').addEventListener('click', () => stepThrough(redo));
// A transparent date field covers the dates; tapping it opens the calendar, but a mouse needs this nudge
$('goto').addEventListener('click', ev => { try { ev.target.showPicker(); } catch { /* the field still works by itself */ } });
$('goto').addEventListener('change', ev => { if (ev.target.value) goTo(ev.target.value); });
$('find').addEventListener('input', ev => { query = ev.target.value.trim(); draw(); });
$('open-menu').addEventListener('click', () => {
  const { lastBackup } = data.settings;
  $('last-backup').textContent = remote() ? serverStatus() : lastBackup ? t('lastBackup', { day: longDay(lastBackup) }) : t('neverBackedUp');
  $('version').textContent = t('version', { version: APP_VERSION });
  $('language').value = data.settings.language ?? '';
  $('menu').showModal();
});
$('language').addEventListener('change', ev => {
  data.settings.language = ev.target.value || null;
  save();
  setLanguage(data.settings.language);
  $('menu').close();
  render();
  showBanner();
});
document.addEventListener('keydown', ev => {
  if (document.querySelector('dialog[open]')) return; // dialogs handle their own keys
  if (dragged || resizing) return;
  const command = ev.metaKey || ev.ctrlKey, typing = ev.target.matches('input') && ev.target.value;
  const key = ev.key.toLowerCase(), step = !command ? null : key === 'z' ? (ev.shiftKey ? redo : undo) : key === 'y' && ev.ctrlKey ? redo : null;
  if (step && !typing) { ev.preventDefault(); return stepThrough(step); }
  if (!ev.target.matches('input') && !command && !ev.altKey) {
    if (ev.key === 'ArrowLeft') return goEarlier();
    if (ev.key === 'ArrowRight') return goLater();
  }
  if (ev.key === 'Escape') { query = ''; draw(); }
  else if (ev.key === 'Enter' && ev.target.id === 'find' && query) document.querySelector('.best .name').click();
  else if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('.name[role]')) { ev.preventDefault(); ev.target.click(); }
});

// ---- Start
let lastToday = today();
// The app may stay open for days: when the date changes, start again from today, unless looking at the past
function checkDate() {
  if (today() === lastToday || busy()) return;
  if (last === lastToday || last > today()) active = last = today();
  lastToday = today();
  refreshTiles();
  render();
  showBanner();
}
const readable = load();
setLanguage(data.settings.language);
if (carried) {
  const day = carried.active ?? carried.end; // 'end' before 0.1.3
  if (day <= today()) {
    active = day;
    last = carried.last ?? (day === yesterday() ? today() : day);
  }
  undoable.push(...carried.undo);
  redoable.push(...carried.redo ?? []); // versions before 0.1.2 had none
}
refreshTiles();
render();
showBanner();
if (!readable) say(t('unreadable'));
else if (carried) say(t('updated', { version: APP_VERSION }));
setInterval(checkDate, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDate(); });
// Changed in another tab: take that version
window.addEventListener('storage', ev => {
  if (ev.key !== KEY || busy()) return;
  load();
  undoable.length = redoable.length = 0;
  render();
});
// Turning the tablet or resizing the window changes how many days fit; the big day stays the same
new ResizeObserver(() => requestAnimationFrame(() => { if (fit() !== count) render(); })).observe($('week'));
navigator.storage?.persist?.(); // asks the browser not to clear the data when space runs low

watchServer();
watchForUpdates();
