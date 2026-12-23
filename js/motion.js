'use strict';
// Animations. render() in app.js rebuilds the page; draw() compares before and after, and plays the difference.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const BOUNCE = 'cubic-bezier(.3,1.4,.5,1)', GLIDE = 'cubic-bezier(.2,.8,.2,1)';
const snapshot = (selector, key) => new Map([...document.querySelectorAll(selector)].map(el => [el.dataset[key], { el, box: el.getBoundingClientRect() }]));
const boxStyle = b => ({ left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
const slideFrom = (el, dy, duration, easing) => { if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration, easing }); };

// A copy that floats above the page and can't be touched
function floatingCopy(el) {
  const copy = el.cloneNode(true);
  copy.removeAttribute('data-entry');
  copy.removeAttribute('data-project');
  copy.classList.add('floating');
  copy.inert = true;
  document.body.append(copy);
  return copy;
}
function ghost(el, frames, options) {
  const copy = floatingCopy(el);
  copy.animate(frames, { fill: 'both', ...options }).onfinish = () => copy.remove();
}
function flyInto(el, from, to, duration) {
  ghost(el, [boxStyle(from), boxStyle(to)], { duration, easing: GLIDE });
  el.animate([{ opacity: 0 }, { opacity: 0 }], { duration });
}

// placed: { id, from, duration }, the block just added or dropped, and the box it comes from
// widen: another day becomes the big one
// slide: 1 when moving towards yesterday, -1 towards the past.  quick: while resizing
function draw({ placed, slide = 0, quick = false, widen = false } = {}) {
  const week = document.getElementById('week'), columnsBefore = getComputedStyle(week).gridTemplateColumns;
  const blocksBefore = snapshot('.day [data-entry]', 'entry');
  const tilesBefore = snapshot('#projects [data-project]', 'project');
  const hoursBefore = new Map([...document.querySelectorAll('.day')].map(el => [el.dataset.day, el.querySelector('.day-hours').textContent]));
  render();
  if (!hoursBefore.size || calm.matches) return;

  for (const [id, { el, box }] of snapshot('#projects [data-project]', 'project')) {
    const old = tilesBefore.get(id);
    if (old) slideFrom(el, old.box.top - box.top, 220, GLIDE);
    else el.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: GLIDE });
  }
  if (widen) {
    week.animate([{ gridTemplateColumns: columnsBefore }, { gridTemplateColumns: getComputedStyle(week).gridTemplateColumns }], { duration: 260, easing: GLIDE });
    return;
  }
  if (slide) {
    week.animate([{ opacity: 0, transform: `translateX(${slide * 80}px)` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: GLIDE });
    return;
  }
  const blocksAfter = snapshot('.day [data-entry]', 'entry');
  for (const [id, { el, box }] of blocksAfter) {
    const old = blocksBefore.get(id);
    if (placed?.id === id) flyInto(el, placed.from, box, placed.duration);
    else if (old && Math.abs(old.box.left - box.left) >= 1) flyInto(el, old.box, box, 300);
    // Piles stand on the floor, so follow the bottom edge
    else if (old) slideFrom(el, old.box.bottom - box.bottom, quick ? 90 : 360, quick ? GLIDE : BOUNCE);
    else {
      // The second half of a split block starts from where the whole block's top was
      const outer = placed && [...blocksBefore].find(([other, b]) => blocksAfter.has(other) && b.box.height > blocksAfter.get(other).box.height + 1);
      if (outer) slideFrom(el, outer[1].box.top - box.top, 360, BOUNCE);
      else el.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: BOUNCE });
    }
  }
  for (const [id, { el, box }] of blocksBefore) {
    if (!blocksAfter.has(id)) ghost(el, [{ ...boxStyle(box), opacity: 1, transform: 'none' }, { ...boxStyle(box), opacity: 0, transform: 'scale(.7)' }], { duration: 200, easing: 'ease-in' });
  }
  for (const el of document.querySelectorAll('.day')) {
    const hours = el.querySelector('.day-hours'), old = hoursBefore.get(el.dataset.day);
    if (old !== undefined && old !== hours.textContent) hours.animate([{ transform: 'scale(1.25)' }, { transform: 'none' }], { duration: 360, easing: BOUNCE });
  }
}
