/* Ein Buch wird aus dem Regal genommen: links der Überblick, rechts der Klappentext mit den Regeln. */
import { h, fill, markdown } from '../dom.js';
import { tr, tx, num, rulesText, openArea } from '../i18n.js';
import { settings, saves, stats } from '../store.js';
import { playerCounts, buildDeck } from '../../core/runtime.js';
import * as packs from '../packs.js';
import { play } from '../audio.js';
import { layer } from '../nav.js';
import { btn, pips, sheet, deckWords } from './common.js';
import { openSetup } from './setup.js';
import { openBoard } from './board.js';
import { openOnline } from './online.js';
import { openNearby } from './nearby.js';
import { bridge } from '../nearby/bridge.js';
import { openWorkshop } from './workshop.js';
import { openLessons, lessonsOf, doneLessons } from './lessons.js';
import { coverOf } from './shelf.js';
import { bookSeals } from './erfolge.js';

const span = (list) => { const a = Math.min(...list); const b = Math.max(...list); return a === b ? String(a) : list.length === 2 && b - a > 1 ? list.join(tr(' oder ', ' or ')) : tr(`${a} bis ${b}`, `${a} to ${b}`); };

async function rulesOf(book) {
  if (book.pack) { try { return await rulesText(book.pack.id, book.pack.manifest.rules, (file) => packs.fileText(book.pack, file)); } catch { return tr('Die Regeln lassen sich gerade nicht laden.', 'The rules cannot be loaded right now.'); } }
  return tx(book.blurb) || '';
}

export function openBook(app, book, from) {
  openArea(book.id);
  const live = !!book.pack; const m = book.pack?.manifest; const { cover } = coverOf(book); play('book');
  const cards = m ? new Set(buildDeck(m.deck)).size : book.cards; const people = m ? playerCounts(m) : book.players || [2];
  const save = live && saves.get(book.id); const s = stats.get(book.id);
  const blurb = h('div.blurb', { tabindex: '0', 'aria-label': tr('Regeln', 'Rules') });
  rulesOf(book).then((t) => fill(blurb, markdown(t)));
  const close = () => { off(); play('book'); root.classList.add('closing'); removeEventListener('keydown', key); setTimeout(() => { root.remove(); from?.focus?.({ preventScroll: true }); }, settings.motion ? 160 : 0); };
  const go = (fn) => () => { off(); removeEventListener('keydown', key); root.remove(); fn(); };
  const learn = m?.lessons && btn(tr('Tutorial', 'Tutorial'), () => openLessons(app, book, go), `${s.games || doneLessons(book.id).length ? 'paper' : 'green'} learn`); if (learn) lessonsOf(book.pack).then((l) => { const n = doneLessons(book.id).filter((id) => l.some((x) => x.id === id)).length; if (n) learn.append(h('span.tag.green', `${n}/${l.length}`)); }).catch(() => {});
  const actions = live ? h(`div.actions${save ? '.three' : ''}`,
    save ? btn((save.snapshot?.rounds || 1) > 1 ? tr(`Fortsetzen, Runde ${save.snapshot?.round || 1}`, `Continue, round ${save.snapshot?.round || 1}`) : tr('Fortsetzen', 'Continue'), go(() => app.resume(book.id)), 'gold big') : btn(tr('Spiel starten', 'Start game'), () => openSetup(app, book, go), 'gold big'),
    save && btn(tr('Neue Partie', 'New game'), () => openSetup(app, book, go), 'paper'), app.backend.state !== 'none' && Math.max(...people) > 1 && btn(tr('Online', 'Online'), go(() => openOnline(app, book.id)), save ? 'paper' : 'blue'), bridge.here && !book.pack.imported && Math.max(...people) > 1 && btn(tr('Am selben Ort', 'Same room'), go(() => openNearby(app, book.id)), save ? 'paper' : 'blue'), btn(tr('Bestenliste', 'High scores'), () => openBoard(app, book.id), 'paper'), m.lessons && learn)
    : h('div.actions', { style: { gridTemplateColumns: '1fr' } }, h('p', { style: { fontFamily: 'var(--book)', fontSize: 'calc(18px * var(--z))', lineHeight: '1.35' } }, tr('Dieses Spiel gibt es hier noch nicht. Wer mag, baut es als Paket und stellt es selbst ins Regal.', 'This game is not here yet. If you like, build it as a pack and put it on the shelf yourself.')), btn(tr('So baut man ein Spiel', 'How to build a game'), go(() => openWorkshop(app, 'help')), 'paper'));
  const facts = [[tr('Karten', 'Cards'), num(cards)], [tr('Spieler', 'Players'), span(people)], [tr('Dauer', 'Time'), tr(`${m?.minutes || book.minutes} Min.`, `${m?.minutes || book.minutes} min`)], [tr('Schwierigkeit', 'Difficulty'), pips(m?.difficulty || book.difficulty || 1)]];
  if (live && s.games) facts.push([tr('Gespielt', 'Played'), num(s.games)], [tr('Gewonnen', 'Won'), num(s.wins)]); if (live && !book.pack.imported) facts.push([tr('Siegel', 'Seals'), bookSeals(app, book.id)]);
  const tome = h('div.tome', { style: { '--cover': cover } }, h('div.cover'), h('div.pages', h('section.page.left', h('h2', tx(book.name)), h('p.lead', tx(m?.summary || book.summary)), h('dl.facts', facts.flatMap(([a, b]) => [h('dt', a), h('dd', b)])), actions), h('section.page.right', blurb)), h('button.icon.closer', { type: 'button', 'aria-label': tr('Buch zurückstellen', 'Put the book back'), onclick: close }, '✕'));
  const root = h('div.reader', { role: 'dialog', 'aria-modal': 'true', 'aria-label': tx(book.name), onpointerdown: (e) => { if (e.target === root) close(); } }, tome);
  if (from && settings.motion) { const r = from.getBoundingClientRect(); tome.style.setProperty('--fx', `${r.left + r.width / 2 - innerWidth / 2}px`); tome.style.setProperty('--fy', `${r.top + r.height / 2 - innerHeight / 2}px`); tome.style.setProperty('--fs', String(Math.max(0.16, r.height / Math.min(680, innerHeight)))); root.classList.add('opening'); }
  const key = (e) => { if (document.querySelector('.sheet-back')) return; if (e.key === 'Escape') close(); }; addEventListener('keydown', key);
  const off = layer(close);
  document.body.append(root); root.querySelector('.actions .btn').focus({ preventScroll: true });
}

/** Regeln als Fenster, z. B. mitten im Spiel. */
export async function openRules(pack) { const s = sheet(tr('Regeln', 'Rules'), { wide: true }); const box = h('div.blurb', { style: { overflow: 'visible', fontFamily: 'var(--book)', padding: '18px 20px', background: 'var(--paper)', color: '#33211c' } }); s.body.append(box); fill(box, markdown(pack.manifest.rules && (pack.path || pack.imported) ? deckWords(await rulesOf({ pack })) : tr('Die Regeln stehen im Buch dieses Spiels.', 'You can find the rules in this game’s book.'))); }
