/* Sprachwahl: ein Knopf mit der Fahne der eingestellten Sprache, im Regal und in der Begrüßung. Jede Sprache steht in ihrer eigenen Schreibweise da. */
import { h } from '../dom.js';
import { tr, languages, changeLanguage } from '../i18n.js';
import { LANGS } from '../sprache.js';
import { settings, setSetting } from '../store.js';
import * as packs from '../packs.js';
import { layer } from '../nav.js';
import { btn, beside } from './common.js';

/** Stellt die Sprache um und nimmt das passende Kartenset gleich mit. */
async function choose(code) { await changeLanguage(code); if (settings.cards) setSetting('cards', packs.inLanguage(settings.cards)); }

/** Fahne des Heimatlands. Selbst angefangene Sprachen haben keine, dort steht das Kürzel. */
const flag = (code) => (LANGS[code] ? h('img.flag.pix', { src: `assets/flags/${code}.png`, alt: '', width: '48', height: '32' }) : h('span.flag.own', { 'aria-hidden': 'true' }, code.slice(0, 3).toUpperCase()));

/** Knopf mit der Fahne der eingestellten Sprache. Antippen klappt die Liste aller Sprachen auf.
 *  after: was nach dem Wechsel kommt, sonst wird das Regal neu gezeichnet. named: Der Name steht neben der Fahne. */
export function languageButton(app, { after, named } = {}) {
  const name = languages().find((l) => l.code === settings.lang)?.name || ''; const label = `${tr('Sprache', 'Language')}: ${name}`;
  const b = btn([flag(settings.lang), named && h('span', { lang: settings.lang }, name)], () => openList(app, b, after), 'tongue', { 'aria-label': label, title: label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }); return b;
}

function openList(app, anchor, after) {
  const item = (l) => h('button.lang-item', { type: 'button', role: 'menuitemradio', 'aria-checked': String(l.code === settings.lang), tabindex: '-1', onclick: async () => {
    if (l.code === settings.lang) { close(); return; }
    back.inert = true; await choose(l.code); close(); if (after) await after(); else { await app.home(); document.querySelector('.tongue')?.focus({ preventScroll: true }); }
  } }, flag(l.code), h('span', { lang: l.code }, l.name));
  const more = !after && h('button.lang-item.more', { type: 'button', role: 'menuitem', tabindex: '-1', onclick: async () => { const { openTranslations } = await import('./uebersetzen.js'); close(); openTranslations(app); } }, tr('Übersetzungen verbessern oder neue Sprache anfangen', 'Improve translations or start a new language'));
  const list = h('div.lang-list.pop', { role: 'menu', 'aria-label': tr('Sprache', 'Language') }, languages().map(item), more);
  const back = h('div.drop-back', beside(() => close()), list);
  const items = [...list.children];
  const close = () => { if (!back.isConnected) return; off(); back.remove(); removeEventListener('keydown', keys, true); removeEventListener('resize', move); removeEventListener('scroll', move); anchor.setAttribute('aria-expanded', 'false'); if (anchor.isConnected) anchor.focus({ preventScroll: true }); };
  const move = () => { const at = anchor.getBoundingClientRect(); if (!anchor.isConnected || at.bottom < 0 || at.top > innerHeight) close(); else place(list, at); };   // Seite rollt oder Handy gedreht: Die Liste bleibt am Knopf
  const keys = (e) => {
    const i = items.indexOf(document.activeElement); const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i <= 0 ? items.length : i) - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to != null) items[to].focus(); else if (e.key === 'Escape' || e.key === 'Tab') close(); else return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  const off = layer(close); document.body.append(back); anchor.setAttribute('aria-expanded', 'true');
  move();
  addEventListener('keydown', keys, true); addEventListener('resize', move); addEventListener('scroll', move);
  const now = list.querySelector('[aria-checked="true"]') || items[0]; now.focus({ preventScroll: true }); list.scrollTop = now.offsetTop - (list.clientHeight - now.offsetHeight) / 2;
}

/** Unter den Knopf, bei wenig Platz darüber. Immer ganz im Bild, lange Listen lassen sich rollen. */
function place(list, at, gap = 6, edge = 10) {
  const below = innerHeight - at.bottom - gap - edge; const above = at.top - gap - edge; const up = below < Math.min(320, list.scrollHeight) && above > below;
  Object.assign(list.style, { maxHeight: `${Math.max(120, up ? above : below)}px`, top: up ? 'auto' : `${at.bottom + gap}px`, bottom: up ? `${innerHeight - at.top + gap}px` : 'auto' });
  const width = list.offsetWidth; const full = document.documentElement.clientWidth; const start = document.documentElement.dir === 'rtl' ? at.right - width : at.left;
  list.style.left = `${Math.max(edge, Math.min(start, full - edge - width))}px`;
}
