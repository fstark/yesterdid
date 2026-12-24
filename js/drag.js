'use strict';
// Dragging and resizing, with pointer events rather than the browser's own drag and drop, which needs a long
// press on an iPad. A press only becomes a drag once it has moved a little, so taps still work everywhere.
const root = document.documentElement;
let press = null, dragged = null, resizing = null;
const busy = () => Boolean(press || dragged || resizing);

const marker = document.body.appendChild(document.createElement('div'));
marker.id = 'marker';
const clearOver = () => {
  document.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
  marker.style.display = 'none';
};

// Where a drop at height y lands in a day: in the middle of a block of another project, before a block, or at
// the end. The day's order runs from the bottom up.
function dropSpot(zone, y) {
  const others = [...zone.querySelectorAll('[data-entry]')].filter(el => el.dataset.entry !== dragged.entry);
  const project = dragged.project ?? entryById(dragged.entry).project;
  const middle = el => { const box = el.getBoundingClientRect(); return box.top + box.height / 2; };
  const split = others.find(el => {
    const target = entryById(el.dataset.entry);
    return target.hours > STEP && target.project !== project && Math.abs(y - middle(el)) < el.offsetHeight / 6;
  });
  return { split, before: others.find(el => y > middle(el)), last: others.at(-1), middle };
}
function showMarker(zone, y) {
  const { split, before, last, middle } = dropSpot(zone, y), el = split ?? before ?? last;
  if (!el) return;
  const box = el.getBoundingClientRect(), edge = split ? middle(el) : before ? box.bottom : box.top;
  Object.assign(marker.style, { display: 'block', left: box.left + 'px', width: box.width + 'px', top: edge - 2 + 'px' });
}

function startDrag(ev) {
  const { el, x, y } = press;
  // Settle anything still moving, so positions are worked out from where things really are
  document.getAnimations().forEach(a => { if (a.effect.target?.closest('#week, #projects')) a.finish(); });
  const box = el.getBoundingClientRect(), copy = floatingCopy(el);
  copy.classList.add('carried');
  Object.assign(copy.style, boxStyle(box));
  el.classList.add('lifted');
  // Under a finger, carry a tile just above it, so the finger and the tile don't hide the landing line
  const lift = ev.pointerType === 'touch' && el.dataset.project !== undefined ? box.bottom - y + 24 : 0;
  dragged = { project: el.dataset.project, entry: el.dataset.entry, el, copy, x, y: y + lift };
  root.setPointerCapture(ev.pointerId); // stays put while the page is redrawn
}
const zoneAt = ev => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-day]');
// A favourite dragged over another one changes places in the list of 7
function starSpot(ev) {
  if (!dragged.project || dragged.project === 'new' || query || showsAll() || projectById(dragged.project).star === null) return null;
  const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#projects [data-project]');
  if (!el || el === dragged.el || projectById(el.dataset.project).star === null) return null;
  const box = el.getBoundingClientRect();
  return { target: el.dataset.project, box, after: ev.clientY > box.top + box.height / 2 };
}
function moveDrag(ev) {
  dragged.copy.style.transform = `translate(${ev.clientX - dragged.x}px,${ev.clientY - dragged.y}px) scale(1.04)`;
  clearOver();
  const zone = zoneAt(ev), star = starSpot(ev);
  if (star) Object.assign(marker.style, { display: 'block', left: star.box.left + 'px', width: star.box.width + 'px', top: (star.after ? star.box.bottom + 1 : star.box.top - 5) + 'px' });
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
// Letting go after a drag also counts as a click for the browser; ignore that one
function swallowClick() {
  // detail is 0 for clicks from the keyboard or from code, which must get through
  const stop = ev => { if (ev.detail) { ev.stopPropagation(); ev.preventDefault(); } };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, true));
}
function endResize() {
  resizing = null;
  commit();
  draw({ quick: true });
}

document.addEventListener('pointerdown', ev => {
  if (!ev.isPrimary || ev.button !== 0 || dragged || resizing) return;
  const el = ev.target.closest('[data-project],[data-entry]');
  if (!el) return;
  if (ev.target.matches('.grip')) {
    const entry = entryById(el.dataset.entry);
    begin();
    resizing = { entry, y: ev.clientY, hours: entry.hours };
    root.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  } else press = { el, x: ev.clientX, y: ev.clientY };
});
document.addEventListener('pointermove', ev => {
  if (!ev.isPrimary) return;
  if (resizing) {
    const { entry, y, hours } = resizing;
    const wanted = Math.round((hours + (y - ev.clientY) / HOUR) / STEP) * STEP;
    const next = Math.max(STEP, Math.min(wanted, DAY_HOURS - dayTotal(entry.day) + entry.hours));
    if (next !== entry.hours) { entry.hours = next; draw({ quick: true }); }
    return;
  }
  if (press && !dragged && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 5) {
    // In the list of all projects, a finger going up or down scrolls; going sideways, towards the days, it takes the project
    const scrolls = ev.pointerType === 'touch' && press.el.closest('.all #projects') && Math.abs(ev.clientY - press.y) > Math.abs(ev.clientX - press.x);
    if (scrolls) press = null;
    else startDrag(ev);
  }
  if (dragged) moveDrag(ev);
});
document.addEventListener('pointerup', ev => {
  if (!ev.isPrimary) return;
  if (dragged) {
    const zone = zoneAt(ev), { project, entry, copy } = dragged, star = starSpot(ev);
    const spot = zone && dropSpot(zone, ev.clientY), from = copy.getBoundingClientRect();
    endDrag();
    swallowClick();
    if (star) dropStar(project, star.target, star.after);
    if (zone) dropTime({ project, entry }, zone.dataset.day, { split: spot.split?.dataset.entry, before: spot.before?.dataset.entry }, from);
  } else if (resizing) {
    endResize();
    swallowClick();
  }
  press = null;
});
document.addEventListener('pointercancel', ev => {
  if (!ev.isPrimary) return;
  if (dragged) endDrag();
  if (resizing) endResize();
  press = null;
});
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape' || !dragged) return;
  ev.stopImmediatePropagation();
  endDrag();
});
