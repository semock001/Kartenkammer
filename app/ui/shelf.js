/* Startseite: das Bücherregal. */
import { h, fill } from '../dom.js';
import { tr, tx, num } from '../i18n.js';
import { settings, setSetting, purse, saves, stats, read, textScale, events as storeEvents } from '../store.js';
import * as packs from '../packs.js';
import { btn, chips, suitIcon, coinRow } from './common.js';
import { openBook } from './book.js';
import { openSettings } from './settings.js';
import { openWorkshop } from './workshop.js';
import { openOnline } from './online.js';
import { chatButton } from './saal.js';
import { openNearby } from './nearby.js';
import { bridge } from '../nearby/bridge.js';
import { openProfile } from './settings.js';
import { languageButton } from './sprachwahl.js';
import { quickStart } from './setup.js';
import { todayBox } from './tag.js';
import { reminder } from './turniere.js';
import { greet, sealBar, tierSeal } from './erfolge.js';
import { easyBar } from './lesbar.js';
import { config } from '../config.js';
import { REWARDS, isOpen } from '../erfolge.js';
import { dayKey } from '../tag.js';

export const CATEGORIES = [
  ['stich', () => tr('Stichspiele', 'Trick-taking')], ['ablegen', () => tr('Ablegen und Loswerden', 'Shedding')], ['sammeln', () => tr('Sammeln und Auslegen', 'Collecting and melding')],
  ['casino', () => tr('Am Spieltisch', 'Casino and poker')], ['familie', () => tr('Für die ganze Familie', 'Family games')], ['patience', () => tr('Patiencen', 'Solitaire')],
];
const COVERS = ['#7a2430', '#245444', '#2b4c86', '#7a4a1e', '#4d3070', '#8a3556', '#2f6270', '#6a5a20', '#42425e', '#8c4a2c', '#3c5a2c', '#5e2a48'];
const PROPS = [['kerze', 20, 40], ['katze', 46, 26], ['pflanze', 32, 42], ['krug', 28, 34], ['wuerfel', 38, 24], ['sanduhr', 24, 38], ['globus', 32, 42]];
const hash = (s) => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };

/** Alle Bücher: Katalog plus importierte Spiele, die nicht im Katalog stehen. */
export function books() {
  const list = packs.catalog.map((c) => ({ ...c, pack: packs.game(c.id) }));
  for (const p of packs.all('game')) if (!packs.catalog.some((c) => c.id === p.id)) list.push({ id: p.id, name: p.manifest.name, category: p.manifest.category || 'stich', pack: p });
  return list;
}
export function coverOf(book) { const n = hash(book.id); const cover = { skat: '#8c2a30', doppelkopf: '#1f5a48', offiziersskat: '#2c5290' }[book.id] || COVERS[n % COVERS.length]; return { cover, n }; }

let ruler;
/** Größte Schrift, mit der ein Titel auf den Buchrücken passt. */
const headFont = () => getComputedStyle(document.documentElement).getPropertyValue('--head').trim() || '"Jersey 10"';
function fit(text, room, max) { ruler ||= document.createElement('canvas').getContext('2d'); ruler.font = `100px ${headFont()}`; return Math.max(13, Math.min(max, (room / (ruler.measureText(text).width * 1.02 + text.length * 2)) * 100)); }

function spine(book, H, phone) {
  const { cover, n } = coverOf(book); const live = !!book.pack; const name = tx(book.name);
  const w = Math.round(((live ? (phone ? 62 : 78) : (phone ? 36 : 44)) + (n % 4) * (phone ? 2 : 4)) * (1 + (textScale() - 1) * 0.6)); const bh = Math.round(H * (live ? 0.93 : 0.74 + ((n >> 3) % 6) * 0.035));
  const fs = fit(name, bh - (live ? 72 : 46), w * 0.6);
  const el = h(`button.book${live ? '.live' : '.off'}`, {
    type: 'button', 'data-id': book.id, 'aria-label': live ? tr(`${name}, spielbar`, `${name}, playable`) : tr(`${name}, noch nicht spielbar`, `${name}, not playable yet`), title: name,
    style: { '--w': `${w}px`, '--bh': `${bh}px`, '--cover': cover, '--foil': live ? '#ffd37a' : null, '--band': live ? 'rgba(255, 211, 122, .75)' : 'rgba(255, 255, 255, .13)', '--band2': 'transparent', '--fs': `${fs.toFixed(1)}px` },
    onclick: () => openBook(app_, book, el),
  }, h('span', name), live && (tierSeal(book.id) || suitIcon(['C', 'S', 'H', 'D'][n % 4])), saves.get(book.id) && h('i.ribbon', { title: tr('Angefangene Partie', 'Game in progress') }));
  return { el, w: w + 2 };
}
let app_;

/** „romme“ findet auch „Rommé“. */
const plain = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const full = () => books().every((b) => b.pack);   // kein graues Buch mehr
function cases(root, query) {
  const phone = innerWidth < 720; const H = Math.round((phone ? 176 : 214) * (1 + (textScale() - 1) * 0.5)); const W = Math.min(1240, document.documentElement.clientWidth) - 32 - 28 - 12 - 8; const q = plain(query.trim());
  const list = books().filter((b) => !q || [...(typeof b.name === 'string' ? [b.name] : Object.values(b.name)), ...(b.aka || []), ...(b.search || [])].some((t) => plain(t).includes(q)));
  const rows = []; const pushRows = (title, items, first) => {
    let row = []; let used = 0; let label = title;
    const flush = () => { if (row.length) { rows.push({ label, items: row, left: W - used, first }); label = null; } row = []; used = 0; };
    for (const b of items) { const s = spine(b, H, phone); if (used + s.w > W) flush(); row.push(s.el); used += s.w; } flush();
  };
  const live = list.filter((b) => b.pack); const kinds = settings.shelf === 'kinds';   // zwei Ansichten: Spielbares zuerst oder alles nach Kategorien
  if (live.length && !kinds) pushRows(full() ? tr('Beliebte Spiele', 'Popular games') : tr('Jetzt spielbar', 'Ready to play'), live, true);
  for (const [key, title] of CATEGORIES) { const items = list.filter((b) => b.category === key && (kinds || !b.pack)).sort((a, b) => !!b.pack - !!a.pack); if (items.length) pushRows(title(), items); }
  // Freigeschaltete Dinge stehen oben auf dem Regal, die neuesten zuerst. Was dort keinen Platz mehr hat, zieht in Lücken neben den Büchern und zuletzt auf ein eigenes Brett.
  const mine = !rows.length || q ? [] : REWARDS.filter((r) => r.kind === 'prop' && isOpen('prop', r.id)); const wide = mine.reduce((a, r) => a + r.w + 6, 0); const big = phone ? (wide * 1.5 > W ? 1 : 1.5) : 2; const below = mine.slice(); let room = W + 28; while (below.length && below.at(-1).w * big + 6 <= room) room -= below.pop().w * big + 6; const mineBelow = below.length;
  let prop = 0; let top = null; const box = h('div.case', { style: { '--h': `${H}px` } });
  for (const r of rows) {
    const shelf = h('div.books', r.items); let left = r.left; const zoom = phone ? 2 : 2.6; const want = r.first ? 3 : 1; let placed = 0;
    const put = (id, w, ph) => { placed++; left -= w * zoom + 14; shelf.append(h('img.prop', { src: `assets/props/${id}.png`, alt: '', width: Math.round(w * zoom), height: Math.round(ph * zoom) })); }; const own = below.findIndex((x) => x.w * zoom + 14 <= left); if (own >= 0) { const [x] = below.splice(own, 1); put(x.id, x.w, x.h); }
    for (let i = 0; i < PROPS.length && placed < want; i++) { const [name, w, ph] = PROPS[prop % PROPS.length]; if (w * zoom + 14 > left) { if (r.first) prop++; else break; continue; } prop++; put(name, w, ph); }
    box.append(h('section.shelf', { 'aria-label': r.label || null }, shelf, h('div.board', r.label && h('span.plate', r.label))));
  }
  while (below.length) {
    const shelf = h('div.books'); let left = W; while (below.length && below[0].w * 2 + 6 <= left) { const x = below.shift(); left -= x.w * 2 + 6; shelf.append(h('img.prop', { src: `assets/props/${x.id}.png`, alt: '', width: x.w * 2, height: x.h * 2 })); }
    box.append(h('section.shelf', { 'aria-hidden': 'true' }, shelf, h('div.board')));
  }
  if (mine.length) top = h('div.mantel', { 'aria-hidden': 'true' }, mine.slice(mineBelow).map((r) => h('img.pix', { src: `assets/props/${r.id}.png`, alt: '', title: tx(r.name), width: r.w * big, height: r.h * big })));
  if (!rows.length) box.append(h('div.empty', h('p', tr(`Kein Buch heißt „${query}“.`, `No book is called “${query}”.`)), btn(tr('Alle Bücher zeigen', 'Show all books'), () => { const f = root.querySelector('.search'); f.value = ''; f.dispatchEvent(new Event('input')); }, 'small')));
  return h('div', top, box);
}

export function shelfView(app, focusGame) {
  app_ = app; const holder = h('div'); let query = '';
  const draw = () => fill(holder, cases(root, query));
  const me = h('button.me', { type: 'button', onclick: () => openProfile(app), 'aria-label': tr('Dein Profil', 'Your profile') });
  const drawMe = () => fill(me, h('span', h('b', settings.name || tr('Gast', 'Guest')), coinRow(purse.get(), num(purse.get()))), h('img.portrait', { src: packs.avatarUrl(settings.avatar), alt: '' }));
  const search = h('input.input.search', { type: 'search', placeholder: tr('Spiel suchen', 'Find a game'), 'aria-label': tr('Spiel suchen', 'Find a game'), oninput: (e) => { query = e.target.value; draw(); } });
  greet(); const known = books().some((b) => b.pack && stats.get(b.id).games); const last = read('last', 'offiziersskat'); const free = books().filter((b) => b.pack).length;
  const root = h('main.home', h('header.masthead', h('h1', 'Kartenkammer'), me, !known && h('p', tr('Zieh ein Buch aus dem Regal und spiel los.', 'Pull a book from the shelf and play.'))),
    h(`div.nook${known ? '' : '.fresh'}`, todayBox(app), known ? sealBar(app) : easyBar()), reminder(app),
    h('nav.bar', btn(saves.get(last) ? tr('Weiterspielen', 'Continue playing') : tr('Sofort spielen', 'Play now'), () => quickStart(app), 'gold'), bridge.here && btn(tr('Am selben Ort', 'Same room'), () => openNearby(app), 'blue'), (!bridge.here || settings.server || config.home) && btn(tr('Online', 'Online'), () => openOnline(app), 'blue'), chatButton(app), btn(tr('Werkstatt', 'Workshop'), () => openWorkshop(app)), h('div.pair', btn(tr('Einstellungen', 'Settings'), () => openSettings(app)), languageButton(app)), search), h('div.sorting', chips([{ value: 'live', label: full() ? tr('Beliebte zuerst', 'Popular first') : tr('Spielbare zuerst', 'Playable first') }, { value: 'kinds', label: tr('Nach Kategorien', 'By category') }], settings.shelf, (v) => { setSetting('shelf', v); draw(); }, tr('Regal ordnen', 'Arrange the shelf'))), holder,
    h('footer.legend', h('span', full() ? tr(`${free} Bücher, und jedes lässt sich spielen.`, `${free} books, and every one of them is playable.`) : tr(`${free} von ${books().length} Büchern sind spielbar. Die grauen warten noch auf ihre Regeln.`, `${free} of ${books().length} books are playable. The grey ones are still waiting for their rules.`)), h('button', { type: 'button', onclick: () => import('./settings.js').then((m) => m.openAbout()) }, tr('Über, Impressum, Datenschutz', 'About, legal, privacy'))));
  draw(); drawMe(); document.fonts?.load?.(`20px ${headFont()}`, `aş${books().map((b) => tx(b.name)).join('')}`).then(() => { if (root.isConnected || !holder.isConnected) draw(); });
  let width = innerWidth; const onResize = () => { if (!root.isConnected) { off(); return; } if (Math.abs(innerWidth - width) > 8) { width = innerWidth; draw(); } };
  const day = dayKey(); const onShow = () => { if (!root.isConnected) off(); else if (!document.hidden && dayKey() !== day && !document.querySelector('.sheet-back, .reader, .drop-back')) app.home(); };   // über Nacht offen geblieben: neues Kalenderblatt
  const offs = [storeEvents.on('settings', (k) => { if (!root.isConnected) return off(); if (k !== 'lang') { drawMe(); if (['cards', 'text'].includes(k)) draw(); } return null; }), storeEvents.on('purse', drawMe), packs.events.on('change', () => { if (root.isConnected) draw(); })];
  const off = () => { removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onShow); offs.forEach((f) => f()); }; addEventListener('resize', onResize); document.addEventListener('visibilitychange', onShow);
  if (focusGame) requestAnimationFrame(() => root.querySelector(`.book[data-id="${CSS.escape(focusGame)}"]`)?.focus({ preventScroll: true }));
  return root;
}
