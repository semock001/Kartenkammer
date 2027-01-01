/*
 * Tutorials: geführte Lernpartien aus dem Paket (manifest.lessons). Ablauf und Prüfung der Züge
 * macht Tutor in core/runtime.js, hier stehen Auswahl, Sprechtafel und Abschluss.
 */
import { h, fill } from '../dom.js';
import { tr, tx, loadGame } from '../i18n.js';
import { read, write } from '../store.js';
import * as packs from '../packs.js';
import { play } from '../audio.js';
import { playerCounts } from '../../core/runtime.js';
import { btn, sheet, toast } from './common.js';
import { defaultCrew } from './setup.js';

const cache = new Map();
/** Alle Lektionen eines Pakets, in der Reihenfolge der Datei. */
export async function lessonsOf(pack) {
  const file = pack?.manifest.lessons; if (!file) return [];
  if (!cache.has(pack)) cache.set(pack, packs.fileText(pack, file).then((t) => JSON.parse(t).lessons).catch((e) => { cache.delete(pack); throw e; }));
  await loadGame(pack.id); return cache.get(pack);
}
export const doneLessons = (game) => read(`lessons.${game}`, []);
export function finishLesson(game, id) { const list = doneLessons(game); if (!list.includes(id)) write(`lessons.${game}`, [...list, id]); }

/** Wo hat jemand eine Lektion verlassen? { id, at } */
export const openLesson = (game) => read(`lessons.at.${game}`, null);
export function leaveLesson(table) {
  const l = table.lesson; if (!l) return; const game = table.game.id;
  if (l.kind === 'free' || l.kind === 'end') finishLesson(game, l.id);   // alle geführten Schritte sind geschafft
  write(`lessons.at.${game}`, l.kind !== 'free' && l.kind !== 'end' && l.at > 2 ? { id: l.id, at: l.at } : null);
}

export async function playLesson(app, gameId, id, at = 0) {
  const lesson = (await lessonsOf(packs.game(gameId))).find((l) => l.id === id); if (!lesson) return null; const n = lesson.players || playerCounts(packs.game(gameId).manifest)[0];
  const seats = [{ kind: 'human' }, ...defaultCrew(gameId, n - 1).map((key) => { const c = packs.character(key); return { kind: 'ai', key, name: tx(c.name), level: 2, pack: c.pack }; })];
  return app.playLesson({ gameId, seats, options: lesson.options || {}, rounds: 1, lesson, at });
}

/** Liste der Lektionen zum Aussuchen. go räumt das aufgeschlagene Buch weg. */
export async function openLessons(app, book, go = (fn) => fn) {
  let list; try { list = await lessonsOf(book.pack); } catch { toast(tr('Das Tutorial lässt sich gerade nicht laden.', 'The tutorial cannot be loaded right now.'), true); return; }
  const done = doneLessons(book.id); const open = openLesson(book.id); const next = list.find((l) => l.id === open?.id) || list.find((l) => !done.includes(l.id)); const from = (l) => (l.id === open?.id && open.at < l.steps.length ? open.at : 0); const s = sheet(`Tutorial: ${tx(book.name)}`);
  s.body.append(h('p.note', tr('Du spielst mit festen Karten und bekommst jeden Schritt erklärt. Nichts davon zählt für die Bestenliste.', 'You play with a fixed deal and every step is explained. Nothing here counts for the high scores.')),
    h('ol.lessons', list.map((l, i) => h('li', h(`button.lesson${l === next ? '.next' : ''}${done.includes(l.id) ? '.done' : ''}`, { type: 'button', onclick: () => { play('tap'); s.close(); go(() => playLesson(app, book.id, l.id, from(l)))(); } },
      h('b.nr', String(i + 1)), h('span.what', h('span.name', tx(l.name)), h('span.about', tx(l.summary))), h('span.state', from(l) ? h('span.tag.gold', tr(`weiter bei ${from(l) + 1} von ${l.steps.length}`, `resume at ${from(l) + 1} of ${l.steps.length}`)) : done.includes(l.id) ? h('span.tag.green', tr('geschafft', 'done')) : tr(`${l.minutes || 5} Min.`, `${l.minutes || 5} min`)))))));
  s.el.querySelector('.lesson.next, .lesson')?.focus({ preventScroll: true });
}

/** Die Sprechtafel: Frau Eule erklärt, darunter Zurück, Fortschritt und Weiter. table ist der Spieltisch. */
export function teacher(table, note) {
  const l = table.lesson; const go = (what) => () => { if (table.pending) return; table.pending = true; table.later(() => { table.pending = false; }, 400); table.session.step(what); };
  const says = l.answered?.say || null; const right = l.answered?.right; const asking = l.kind === 'ask' && !right;
  const more = l.note ? h('p.off', table.text(l.note)) : says ? h(`p.${right ? 'yes' : 'off'}`, table.text(says)) : note ? h('p.now', note) : null;
  return h(`div.teacher${l.kind === 'do' ? '.do' : ''}${l.old ? '.old' : ''}`, { role: 'group', 'aria-label': tr('Tutorial', 'Tutorial') },
    h('img.portrait', { src: packs.avatarUrl('eule'), alt: '' }),
    h('div.says', { 'aria-live': 'polite' }, h('p', table.text(l.text || '')), more, asking && h('div.answers', l.answers.map((a, i) => btn(table.text(a), go(i), l.answered?.i === i ? 'red small' : 'paper small')))),
    h('div.steps', btn('‹', go('back'), 'muted small', { disabled: !l.back, 'aria-label': tr('Einen Schritt zurück', 'One step back'), title: tr('Einen Schritt zurück', 'One step back') }), h('div.track', { role: 'img', 'aria-label': tr(`Schritt ${l.at + 1} von ${l.count}`, `Step ${l.at + 1} of ${l.count}`) }, h('i', { style: { width: `${Math.round((l.at + 1) / l.count * 100)}%` } })),
      l.kind === 'do' || (l.kind === 'free' && table.myTurn) ? h('span.tag.gold', tr('Du bist dran', 'Your turn')) : l.kind === 'watch' || l.kind === 'free' ? h('span.tag.muted', tr('Schau zu', 'Watch')) : l.kind === 'end' ? null : asking ? h('span.tag.gold', tr('Deine Wahl', 'Your pick')) : btn(tr('Weiter', 'Next'), go('next'), 'gold small onward')));
}

/** Abschluss: Lob, die Abrechnung des Spiels und wie es weitergeht. */
export async function lessonEnd(table) {
  const game = table.game.id; const { id } = table.lesson; const r = table.view.result; finishLesson(game, id); write(`lessons.at.${game}`, null); const words = table.session.lesson.steps.findLast((s) => s.end)?.end || table.lesson.text; const list = await lessonsOf(table.game); const next = list[list.findIndex((l) => l.id === id) + 1];
  const lines = (r?.lines || []).map((l) => h('div.v-line', h('span', table.text(l.label)), h('b', table.text(l.value)))); if (r?.total != null) lines.push(h('div.v-line.total', h('span', r.totalSeat == null || r.totalSeat === table.me ? tr('Ergebnis', 'Result') : tr(`Ergebnis für ${table.seat(r.totalSeat).name}`, `Result for ${table.seat(r.totalSeat).name}`)), h('b', String(r.total).replace(/^-/, '−'))));
  if (r && r.total == null && r.points?.length > 1 && lines.length > 3) lines.push(h('div.v-line.total', h('span', tr('Ergebnis', 'Result')), h('b', String(r.points[table.me]).replace(/^-/, '−'))));
  const self = btn(tr('Selbst spielen', 'Play for real'), async () => { const { app } = table; await table.exit(); app.setup(game); }, next ? 'paper' : 'gold big');
  const box = h('div.verdict', { role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('Lektion geschafft', 'Lesson finished') }, h('div.sheet.pop', h('span'), h('div.body', h('h2.v-title', tr('Geschafft!', 'Well done!')), h('div.farewell', h('img.portrait', { src: packs.avatarUrl('eule'), alt: '' }), h('p', table.text(words || ''))), r?.title && h('p.v-sub', table.text(r.title)), lines.length ? h('div.v-lines', lines) : null),
    h('footer.after', next ? btn(tr(`Weiter: ${tx(next.name)}`, `Next: ${tx(next.name)}`), () => playLesson(table.app, game, next.id), 'gold big') : self, h('div.more', next && self, btn(tr('Noch einmal', 'Once more'), () => { box.remove(); table.verdict = null; table.session.step('restart'); }, 'paper'), btn(tr('Zum Regal', 'To the shelf'), () => table.exit(), 'muted')))));
  table.verdict?.remove(); table.verdict = box; table.el.append(box); play('win'); box.querySelector('.btn').focus({ preventScroll: true }); fill(table.dock, []);
}
