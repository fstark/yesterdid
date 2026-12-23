'use strict';
// Files going out and coming in: the Excel export, backups, and restoring one

// On a tablet, through the share sheet; elsewhere, a download. Returns whether the file went out.
let sending = false; // the share sheet is open
async function sendFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(any-pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    sending = true;
    try { await navigator.share({ files: [file] }); return true; } catch (error) {
      if (error.name === 'AbortError') return false; // closed the share sheet
    } finally { sending = false; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return true;
}

// ---- Excel
function periods() {
  const now = today(), date = dateOf(now), year = date.getFullYear(), month = date.getMonth();
  const monday = addDays(now, -((date.getDay() + 6) % 7));
  return {
    lastWeek: [addDays(monday, -7), addDays(monday, -1)],
    thisMonth: [isoDay(new Date(year, month, 1)), now],
    lastMonth: [isoDay(new Date(year, month - 1, 1)), isoDay(new Date(year, month, 0))],
    thisYear: [isoDay(new Date(year, 0, 1)), now],
  };
}
// One row per project per day, even if the time is in several blocks
function exportRows() {
  const from = $('from').value, to = $('to').value, rows = new Map();
  if (!from || !to) return [];
  for (const { day, project, hours } of liveEntries()) {
    if (day < from || day > to) continue;
    const key = day + project, row = rows.get(key) ?? { day, name: projectById(project).name, project, hours: 0 };
    row.hours += hours;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name, locale));
}
function showExport() {
  const from = $('from').value, to = $('to').value, rows = exportRows(), count = new Set(rows.map(r => r.project)).size;
  $('presets').innerHTML = Object.entries(periods()).map(([name, [a, b]]) =>
    `<button data-period="${name}" aria-pressed="${a === from && b === to}">${t(name)}</button>`).join('');
  $('summary').textContent = from > to ? t('wrongOrder') : !rows.length ? t('noTime')
    : t(count === 1 ? 'summaryOne' : 'summary', { hours: showHours(sumHours(rows)), count });
  $('download').disabled = !rows.length;
}
function setPeriod(name) {
  [$('from').value, $('to').value] = periods()[name];
  showExport();
}
$('open-export').addEventListener('click', () => { $('menu').close(); setPeriod('lastWeek'); $('export').showModal(); });
$('presets').addEventListener('click', ev => {
  const name = ev.target.dataset.period;
  if (!name) return;
  setPeriod(name);
  document.querySelector(`[data-period="${name}"]`).focus();
});
for (const id of ['from', 'to']) $(id).addEventListener('input', showExport);
$('download').addEventListener('click', async () => {
  const rows = exportRows(), totals = new Map();
  for (const { project, name, hours } of rows) totals.set(project, { name, hours: (totals.get(project)?.hours ?? 0) + hours });
  const sorted = [...totals.values()].sort((a, b) => b.hours - a.hours);
  const blob = makeXlsx([
    { name: t('sheetTime'), widths: [14, 32, 10], rows: [[t('date'), t('project'), t('hoursHeading')],
      ...rows.map(r => [{ date: daysBetween('1899-12-30', r.day) }, r.name, r.hours])] }, // how Excel counts days
    { name: t('sheetTotals'), widths: [32, 10], rows: [[t('project'), t('hoursHeading')], ...sorted.map(r => [r.name, r.hours]),
      [t('total'), { formula: `SUM(B2:B${sorted.length + 1})`, value: sumHours(sorted) }]] },
  ]);
  if (await sendFile(blob, `yesterdid ${$('from').value} ${$('to').value}.xlsx`)) $('export').close();
});

// ---- Backups
async function backUp() {
  if (!await sendFile(new Blob([backupText()], { type: 'application/json' }), `yesterdid backup ${today()}.json`)) return;
  data.settings.lastBackup = today();
  save();
  if ($('menu').open) $('menu').close();
  showBanner();
}
$('backup').addEventListener('click', backUp);
$('restore').addEventListener('click', () => { $('restore-file').value = ''; $('restore-file').click(); });
let waiting = null;
$('restore-file').addEventListener('change', async ev => {
  const file = ev.target.files[0];
  if (!file) return;
  waiting = readBackup(await file.text());
  $('menu').close();
  if (!waiting) return say(t('badFile'));
  const entries = waiting.entries.filter(e => !e.deleted), saved = new Date(waiting.savedAt);
  $('confirm-text').textContent = t('restoreText', {
    day: isNaN(saved) ? '?' : longDay(isoDay(saved)), hours: showHours(sumHours(entries)),
    count: waiting.projects.filter(p => !p.deleted).length, hoursHere: showHours(sumHours(liveEntries())),
  });
  $('confirm').showModal();
});
$('confirm-replace').addEventListener('click', () => {
  restoreBackup(waiting);
  $('confirm').close();
  draw();
  say(t('restored'));
});
