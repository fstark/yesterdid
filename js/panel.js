'use strict';
// The projects panel: every project, one of them open for editing
let editing = null;

const sameName = (name, except) => liveProjects().find(p => p.id !== except && plain(p.name) === plain(name));
// Another project of the 7 tiles with the same colour, if this one is a tile too
function colorTwin(id) {
  const tiles = tileIds();
  return tiles.includes(id) ? tiles.map(projectById).find(p => p.id !== id && p.color === projectById(id).color) : undefined;
}
function freeColor(id) {
  const used = tileIds().filter(other => other !== id).map(other => projectById(other).color);
  return PALETTE.find(color => !used.includes(color));
}

const themeButton = (name, on) => `<button data-theme="${esc(name)}" aria-pressed="${on}">${esc(name)}</button>`;
function projectRow(p) {
  const entries = liveEntries().filter(e => e.project === p.id), open = editing === p.id;
  const last = entries.reduce((day, e) => e.day > day ? e.day : day, '');
  const facts = entries.length ? t('lastUsed', { hours: showHours(sumHours(entries)), day: longDay(last) }) : t('neverUsed');
  const row = `<button class="row" data-edit="${p.id}" aria-expanded="${open}" style="--c:${p.color}"><span>${p.star === null ? '' : '★ '}${esc(p.name)}</span><small>${facts}</small></button>`;
  if (!open) return `<li>${row}</li>`;
  const act = (name, disabled) => `<button data-act="${name}"${disabled ? ' disabled' : ''}>${t(name)}</button>`;
  const stars = favourites(), at = stars.indexOf(p), twin = colorTwin(p.id);
  const inUse = new Map(tileIds().filter(id => id !== p.id).map(id => [projectById(id).color, projectById(id).name]));
  return `<li>${row}<div class="editor">
    <label class="field"><span>${t('name')}</span><input id="rename" maxlength="60" autocomplete="off" enterkeyhint="done" value="${esc(p.name)}"></label>
    <div class="swatches" role="group" aria-label="${t('color')}">${PALETTE.map((color, i) =>
      `<button data-color="${color}" style="--c:${color}" aria-pressed="${color === p.color}" aria-label="${esc(t('color') + ' ' + (i + 1) + (inUse.has(color) ? ', ' + inUse.get(color) : ''))}">${color === p.color ? '✓' : inUse.has(color) ? '•' : ''}</button>`).join('')}</div>
    <p>${twin ? esc(t('twin', { name: twin.name })) : t('dots')}</p>
    <div class="themes" role="group" aria-label="${t('themes')}">${themeNames().sort((a, b) => a.localeCompare(b, locale)).map(name =>
      themeButton(name, themesOf(p).includes(name))).join('')}<input id="new-theme" maxlength="30" autocomplete="off" enterkeyhint="done" placeholder="${t('newTheme')}" aria-label="${t('newTheme')}"></div>
    <div class="acts">${at < 0 ? '' : act('moveUp', at === 0) + act('moveDown', at === stars.length - 1)}${p.closed ? act('reopen') : act('closeProject')}${entries.length ? '' : act('deleteProject')}</div>
  </div></li>`;
}
function renderPanel() {
  const byName = (a, b) => a.name.localeCompare(b.name, locale), all = liveProjects();
  const groups = {
    favourites: favourites(),
    others: all.filter(p => p.star === null && !p.closed).sort(byName),
    closed: all.filter(p => p.closed).sort(byName),
  };
  $('list').innerHTML = !all.length ? `<p>${t('neverAny')}</p>` : Object.entries(groups).filter(([, list]) => list.length)
    .map(([title, list]) => `<h3>${t(title)}</h3><ul>${list.map(projectRow).join('')}</ul>`).join('');
}
// Both the panel and the days behind it
function changeProject(action, focus) {
  change(action);
  renderPanel();
  draw();
  document.querySelector(`#list ${focus}`)?.focus();
}

$('open-panel').addEventListener('click', () => {
  $('menu').close();
  editing = null;
  renderPanel();
  $('panel').showModal();
});
$('list').addEventListener('click', ev => {
  const el = ev.target.closest('[data-edit],[data-color],[data-theme],[data-act]');
  if (!el) return;
  const id = editing, row = `[data-edit="${id}"]`;
  if (el.dataset.edit) {
    editing = editing === el.dataset.edit ? null : el.dataset.edit;
    renderPanel();
    document.querySelector(`#list [data-edit="${el.dataset.edit}"]`).focus();
    document.querySelector('.editor')?.scrollIntoView({ block: 'nearest' });
  } else if (el.dataset.color) {
    changeProject(() => { projectById(id).color = el.dataset.color; }, `[data-color="${el.dataset.color}"]`);
  } else if (el.dataset.theme) {
    const { theme } = el.dataset;
    changeProject(() => setTheme(id, theme, !themesOf(projectById(id)).includes(theme)), `[data-theme="${CSS.escape(theme)}"]`);
  } else if (el.dataset.act === 'closeProject') {
    changeProject(() => Object.assign(projectById(id), { closed: true, star: null }), row);
  } else if (el.dataset.act === 'reopen') {
    changeProject(() => { projectById(id).closed = false; }, row);
  } else if (el.dataset.act === 'deleteProject') {
    editing = null;
    changeProject(() => Object.assign(projectById(id), { deleted: true, star: null }), '.row');
  } else {
    const stars = favourites().map(p => p.id), up = el.dataset.act === 'moveUp';
    changeProject(() => moveStar(id, stars[stars.indexOf(id) + (up ? -1 : 1)], !up), `[data-act="${el.dataset.act}"]:enabled`);
  }
});
// The panel isn't rebuilt after typing a name or a theme: that would lose the tap that ended the typing
$('list').addEventListener('change', ev => {
  if (ev.target.id === 'new-theme') {
    const typed = ev.target.value.trim(), name = themeNames().find(other => plain(other) === plain(typed)) ?? typed;
    ev.target.value = '';
    if (!name) return;
    change(() => setTheme(editing, name, true));
    document.querySelector(`#list [data-theme="${CSS.escape(name)}"]`)?.remove();
    ev.target.insertAdjacentHTML('beforebegin', themeButton(name, true));
    return draw();
  }
  if (ev.target.id !== 'rename') return;
  const project = projectById(editing), name = ev.target.value.trim();
  if (name && !sameName(name, editing)) {
    change(() => { project.name = name; });
    document.querySelector(`#list [data-edit="${editing}"] span`).textContent = (project.star === null ? '' : '★ ') + name;
    draw();
  } else if (name) say(t('nameTaken', { name }));
  ev.target.value = project.name;
});
$('list').addEventListener('keydown', ev => { if (ev.target.id === 'rename' && ev.key === 'Enter') ev.target.blur(); });
