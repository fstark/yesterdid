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
  `<button class="project p${i}" data-project="${i}" style="--c:${p.color}">${p.name}<small>${sum(e => e.project === i)}h</small></button>`).join('');
const blocks = (day, px) => entries.filter(e => e.day === day).map(e =>
  `<div class="block p${e.project}" data-entry="${e.id}" data-px="${px}" style="--c:${PROJECTS[e.project].color};height:${e.hours * Math.abs(px)}px">
    <span>${esc(PROJECTS[e.project].name)}</span><b>${e.hours}h</b>
    <button class="del" data-del="${e.id}" aria-label="Delete ${esc(PROJECTS[e.project].name)}, ${e.hours}h">×</button><div class="grip"></div></div>`).join('');

let dragged = null, resizing = null, press = null;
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

// Dragging uses pointer events rather than the browser's own drag and drop, which needs a long press on an iPad.
// A press only becomes a drag once it has moved a little, so taps still work everywhere.
const root = document.documentElement;
function startDrag(ev) {
  const { el, x, y } = press;
  // Settle anything still moving, so positions are worked out from where things really are
  document.getAnimations().forEach(a => { if (a.effect.target?.closest('.day, .projects')) a.finish(); });
  const box = el.getBoundingClientRect(), copy = el.cloneNode(true);
  copy.classList.add('floating');
  copy.inert = true;
  Object.assign(copy.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
  for (const name of ['data-entry', 'data-project']) copy.removeAttribute(name);
  document.body.append(copy);
  el.classList.add('lifted');
  // Under a finger, carry a tile just above it, so the finger and the tile don't hide the landing line
  const lift = ev.pointerType === 'touch' && el.dataset.project !== undefined ? box.bottom - y + 24 : 0;
  dragged = { project: el.dataset.project, entry: el.dataset.entry, el, copy, x, y: y + lift };
  root.setPointerCapture(ev.pointerId); // stays put while the page is redrawn
}
const zoneAt = ev => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-day]');
function moveDrag(ev) {
  dragged.copy.style.transform = `translate(${ev.clientX - dragged.x}px,${ev.clientY - dragged.y}px) scale(1.04)`;
  clearOver();
  const zone = zoneAt(ev);
  if (!zone) return;
  zone.classList.add('over');
  showMarker(zone, ev.clientY);
}
function endDrag() {
  dragged.copy.remove();
  dragged.el.classList.remove('lifted');
  dragged = press = null;
  clearOver();
}
function drop(zone, y) {
  const day = +zone.dataset.day;
  const { before, split } = dropSpot(zone, y);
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
}
// Letting go after a drag also counts as a click for the browser; ignore that one
function swallowClick() {
  // detail is 0 for clicks from the keyboard or from code, which must get through
  const stop = ev => { if (ev.detail) { ev.stopPropagation(); ev.preventDefault(); } };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, true));
}

document.addEventListener('pointerdown', ev => {
  if (!ev.isPrimary || ev.button !== 0 || dragged || resizing) return;
  const el = ev.target.closest('[data-project],[data-entry]');
  if (!el) return;
  if (ev.target.matches('.grip')) {
    const entry = entries.find(e => e.id === +el.dataset.entry);
    resizing = { entry, y: ev.clientY, hours: entry.hours, px: +el.dataset.px };
    root.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  } else press = { el, x: ev.clientX, y: ev.clientY };
});
document.addEventListener('pointermove', ev => {
  if (!ev.isPrimary) return;
  if (resizing) {
    const { entry, y, hours, px } = resizing;
    const wanted = Math.round((hours + (ev.clientY - y) / px) / STEP) * STEP;
    const room = 24 - dayTotal(entry.day) + entry.hours;
    const next = Math.max(STEP, Math.min(wanted, room));
    if (next !== entry.hours) { entry.hours = next; draw(); }
    return;
  }
  if (press && !dragged && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 5) startDrag(ev);
  if (dragged) moveDrag(ev);
});
document.addEventListener('pointerup', ev => {
  if (!ev.isPrimary) return;
  if (dragged) {
    const zone = zoneAt(ev);
    if (zone) drop(zone, ev.clientY);
    endDrag();
    swallowClick();
  } else if (resizing) swallowClick();
  press = resizing = null;
});
document.addEventListener('pointercancel', ev => {
  if (!ev.isPrimary) return;
  if (dragged) endDrag();
  press = resizing = null;
});
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || !dragged) return;
  ev.stopImmediatePropagation();
  endDrag();
});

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
