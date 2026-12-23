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

const esc = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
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
    <span>${esc(PROJECTS[e.project].name)}</span><b>${e.hours}h</b>
    <button class="del" data-del="${e.id}" aria-label="Delete ${esc(PROJECTS[e.project].name)}, ${e.hours}h">×</button><div class="grip"></div></div>`).join('');

let dragged = null, resizing = null;
const marker = document.body.appendChild(document.createElement('div'));
marker.className = 'marker';
const clearOver = () => {
  document.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
  marker.style.display = 'none';
};
// Where a drop at height y lands: the block it goes before in the day's order, or none for the end.
// With a negative px the day's order runs from the bottom up.
// Over the middle third of another project's block, the drop splits that block instead.
function dropSpot(zone, y) {
  const others = [...zone.querySelectorAll('[data-entry]')].filter(el => el.dataset.entry !== dragged.entry);
  const up = others.length > 0 && +others[0].dataset.px < 0;
  const project = dragged.project ?? entries.find(e => e.id === +dragged.entry).project;
  const split = others.find(el => {
    const box = el.getBoundingClientRect(), target = entries.find(e => e.id === +el.dataset.entry);
    return target.hours > STEP && target.project !== +project && Math.abs(y - box.top - box.height / 2) < box.height / 6;
  });
  const before = others.find(el => {
    const box = el.getBoundingClientRect(), middle = box.top + box.height / 2;
    return up ? y > middle : y < middle;
  });
  return { before, split, last: others.at(-1), up };
}
// Two halves in whole steps; the first gets the extra step when they can't be equal.
const halves = hours => {
  const first = Math.ceil(hours / 2 / STEP) * STEP;
  return [first, hours - first];
};
function showMarker(zone, y) {
  const { before, split, last, up } = dropSpot(zone, y), el = split || before || last;
  if (!el) return;
  const box = el.getBoundingClientRect();
  const edge = split ? box.top + box.height / 2 : Boolean(before) === up ? box.bottom : box.top;
  Object.assign(marker.style, { display: 'block', left: box.left + 'px', width: box.width + 'px', top: edge - 2 + 'px' });
}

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
  showMarker(zone, ev.clientY);
});
document.addEventListener('drop', ev => {
  const zone = ev.target.closest('[data-day]');
  if (!zone || !dragged) return;
  ev.preventDefault();
  const day = +zone.dataset.day;
  const { before, split } = dropSpot(zone, ev.clientY);
  let entry;
  if (dragged.project !== undefined) {
    const count = entries.length;
    add(+dragged.project, day);
    if (entries.length > count) entry = entries.at(-1);
  } else {
    entry = entries.find(e => e.id === +dragged.entry);
    if (entry.day !== day && dayTotal(day) + entry.hours > 24) entry = null;
  }
  if (entry) {
    entry.day = day;
    entries = entries.filter(e => e !== entry);
    if (split) {
      const at = entries.findIndex(e => e.id === +split.dataset.entry), outer = entries[at];
      const [first, second] = halves(outer.hours);
      outer.hours = first;
      entries.splice(at + 1, 0, entry, { ...outer, id: nextId++, hours: second });
    } else entries.splice(before ? entries.findIndex(e => e.id === +before.dataset.entry) : entries.length, 0, entry);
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
