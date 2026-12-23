'use strict';
// Languages: the texts themselves are in lang/
const $ = id => document.getElementById(id);
const LANGUAGES = { en: LANG_EN, fr: LANG_FR };
let lang = 'en', locale = 'en-GB';
function setLanguage(choice) {
  const wanted = choice ? [choice] : navigator.languages;
  const match = wanted.find(l => LANGUAGES[l.slice(0, 2)]);
  lang = match ? match.slice(0, 2) : 'en';
  // Keep the device's own variant (en-US, fr-CA) for dates and numbers
  locale = navigator.languages.find(l => l.slice(0, 2) === lang) ?? { en: 'en-GB', fr: 'fr-FR' }[lang];
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', t(el.dataset.tLabel));
  for (const el of document.querySelectorAll('[data-t-hint]')) el.placeholder = t(el.dataset.tHint);
}
const t = (key, values = {}) => LANGUAGES[lang][key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
const esc = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const showHours = n => t('hours', { n: n.toLocaleString(locale) });
const longDay = day => dateOf(day).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
// 'Tue 15', with the month on the 1st
function shortDay(day) {
  const date = dateOf(day), part = options => date.toLocaleDateString(locale, options);
  return `${part({ weekday: 'short' })} ${date.getDate()}${date.getDate() === 1 ? ' ' + part({ month: 'short' }) : ''}`;
}
function dayTitle(day) {
  if (day === today()) return t('today');
  if (day === yesterday()) return t('yesterday');
  const text = shortDay(day);
  return text[0].toUpperCase() + text.slice(1);
}
const showRange = (from, to) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(dateOf(from), dateOf(to));
