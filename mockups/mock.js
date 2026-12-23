// Shared behaviour for the mockups. Throwaway code: nothing is saved, a refresh resets it.
const DROP_HOURS = 2, STEP = 0.5;
const DAYS = ['Thu 17', 'Fri 18', 'Sat 19', 'Sun 20', 'Mon 21', 'Tue 22', 'Wed 23'];
const YESTERDAY = 5, TODAY = 6;
const PROJECTS = [
  { name: 'Acme website', color: '#ff9d76' },
  { name: 'Yesterdid', color: '#ffd24a' },
  { name: 'Conference talk', color: '#7fc8f8' },
  { name: 'Admin', color: '#c9b6f2' },
  { name: 'Learning', color: '#8fdcb5' },
];
let nextId = 1;
let entries = [
  [0, 0, 4], [3, 0, 1.5], [0, 1, 6], [2, 3, 2], [0, 4, 4], [3, 4, 1], [4, 4, 2], [1, 5, 2],
].map(([project, day, hours]) => ({ id: nextId++, project, day, hours }));

const $ = id => document.getElementById(id);
const sum = test => entries.filter(test).reduce((total, e) => total + e.hours, 0);
const dayTotal = day => sum(e => e.day === day);
const dayLabel = d => d === TODAY ? 'Today' : d === YESTERDAY ? 'Yesterday' : DAYS[d];
const add = (project, day) => {
  const hours = Math.min(DROP_HOURS, 24 - dayTotal(day));
  if (hours > 0) entries.push({ id: nextId++, project, day, hours });
};

// A negative px means blocks grow upwards, so dragging the edge up adds time.
// Clicking a project adds it to defaultDay(), so dragging is never the only way.
const projectList = () => PROJECTS.map((p, i) =>
  `<button class="project p${i}" draggable="true" data-project="${i}" style="--c:${p.color}">${p.name}<small>${sum(e => e.project === i)}h</small></button>`).join('');
const blocks = (day, px) => entries.filter(e => e.day === day).map(e =>
  `<div class="block p${e.project}" draggable="true" data-entry="${e.id}" data-px="${px}" style="--c:${PROJECTS[e.project].color};height:${e.hours * Math.abs(px)}px">
    <span>${PROJECTS[e.project].name}</span><b>${e.hours}h</b>
    <button class="del" data-del="${e.id}" aria-label="Delete ${PROJECTS[e.project].name}, ${e.hours}h">×</button><div class="grip"></div></div>`).join('');

let dragged = null, resizing = null;
const clearOver = () => document.querySelectorAll('.over').forEach(el => el.classList.remove('over'));

document.addEventListener('dragstart', ev => {
  const el = ev.target.closest('[data-project],[data-entry]');
  if (resizing || !el) return ev.preventDefault();
  dragged = { ...el.dataset };
  ev.dataTransfer.setData('text/plain', 'yesterdid');
});
document.addEventListener('dragover', ev => {
  clearOver();
  const zone = ev.target.closest('[data-day]');
  if (!zone || !dragged) return;
  ev.preventDefault();
  zone.classList.add('over');
});
document.addEventListener('drop', ev => {
  const zone = ev.target.closest('[data-day]');
  if (!zone || !dragged) return;
  ev.preventDefault();
  const day = +zone.dataset.day;
  if (dragged.project !== undefined) add(+dragged.project, day);
  else {
    const entry = entries.find(e => e.id === +dragged.entry);
    if (entry.day !== day && dayTotal(day) + entry.hours <= 24) entry.day = day;
  }
  draw();
});
document.addEventListener('dragend', () => { dragged = null; clearOver(); });

document.addEventListener('pointerdown', ev => {
  if (!ev.target.matches('.grip')) return;
  const el = ev.target.closest('[data-entry]');
  const entry = entries.find(e => e.id === +el.dataset.entry);
  resizing = { entry, y: ev.clientY, hours: entry.hours, px: +el.dataset.px };
  ev.preventDefault();
});
document.addEventListener('pointermove', ev => {
  if (!resizing) return;
  const { entry, y, hours, px } = resizing;
  const wanted = Math.round((hours + (ev.clientY - y) / px) / STEP) * STEP;
  const room = 24 - dayTotal(entry.day) + entry.hours;
  const next = Math.max(STEP, Math.min(wanted, room));
  if (next !== entry.hours) { entry.hours = next; draw(); }
});
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { resizing = null; });

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-del],[data-project],[data-add],[data-sub],[data-pick]');
  if (!el) return;
  const { del, project, add: plus, sub, pick } = el.dataset;
  if (del) entries = entries.filter(e => e.id !== +del);
  else if (project !== undefined) add(+project, defaultDay());
  else if (plus) add(...plus.split(',').map(Number));
  else if (sub) {
    const [p, d] = sub.split(',').map(Number);
    const last = entries.filter(e => e.project === p && e.day === d).pop();
    last.hours -= STEP;
    entries = entries.filter(e => e.hours > 0);
  } else pickDay(+pick);
  draw();
});
