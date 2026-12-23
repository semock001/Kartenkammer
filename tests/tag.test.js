/* Tagesaufgabe: für alle dieselben Karten, Serie, Stempel, Nachholen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FIRST, KINDS, task, crewOf, dayKey, shiftDay, dayNumber, isDay, begin, finish, entry, streak, bestStreak, stamp, tally } from '../app/tag.js';
import { VARIANTS } from '../app/tage.js';
import { write } from '../app/store.js';
import { Table, cleanOptions, playerCounts } from '../core/runtime.js';
import { loadPack } from '../tools/pruefen.mjs';

const pack = (id) => loadPack(fileURLToPath(new URL(`../packs/games/${id}`, import.meta.url)));
const deal = async (t) => { const p = await pack(t.game); return new Table({ game: p.game, manifest: p.manifest, players: t.players, options: t.options, rounds: t.rounds, seed: t.seed, single: true }); };

test('Tage: Schlüssel, Rechnen über Monate und die Zeitumstellung', () => {
  assert.equal(dayKey(new Date(2026, 11, 23, 0, 5)), '2026-12-23'); assert.equal(dayKey(new Date(2026, 11, 23, 23, 55)), '2026-12-23');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01'); assert.equal(shiftDay('2027-03-28', 1), '2027-03-29'); assert.equal(shiftDay('2027-10-31', -1), '2027-10-30'); assert.equal(dayNumber('2027-01-01') - dayNumber('2026-12-31'), 1);
  assert.ok(isDay('2028-02-29')); for (const bad of ['2027-02-29', '2027-13-01', 'gestern', '', undefined]) assert.ok(!isDay(bad), String(bad));
});

test('Jede Aufgabe passt zu ihrem Spiel, und in 18 Tagen kommt jede Partie dran', async () => {
  const seen = new Set();
  for (let i = 0; i < 126; i++) for (const kind of KINDS) {
    const t = task(shiftDay(FIRST, i), kind); const { manifest: m } = await pack(t.game);
    assert.ok(playerCounts(m).includes(t.players), `${t.game}: ${t.players} Spieler`); const clean = cleanOptions(m, t.options); for (const [k, v] of Object.entries(t.options)) assert.equal(clean[k], v, `${t.game}: Option ${k}`);
    if (kind === 'tisch' && i < 18) seen.add(`${t.game}${t.options.art || ''}`);
  }
  assert.equal(seen.size, 18);
});

test('Dieselben Karten für alle, jeden Tag andere, ohne Punktziel', async () => {
  for (const [key, kind] of [['2026-12-23', 'tisch'], ['2026-12-23', 'solo'], ['2026-12-10', 'tisch'], ['2027-02-02', 'solo']]) {
    const a = await deal(task(key, kind)); const b = await deal(task(key, kind)); assert.deepEqual(a.snapshot(), b.snapshot(), `${key} ${kind}`); assert.equal(a.goal, null); assert.equal(a.rounds, task(key, kind).rounds);
  }
  const x = await deal(task('2026-12-07', 'solo')); const y = await deal(task('2026-12-14', 'solo')); assert.notDeepEqual(x.snapshot().state, y.snapshot().state);
  const crew = crewOf('2026-12-23', 4, ['a', 'b', 'c']); assert.deepEqual(crew, crewOf('2026-12-23', 4, ['a', 'b', 'c'])); assert.equal(new Set(crew).size, 3);
});

test('Die Patiencen der nächsten Monate sind lösbar, und die Liste der geprüften Tage reicht weit genug', async () => {
  for (const kind of KINDS) { assert.match(VARIANTS[kind], /^[0-9a-z]+$/); assert.ok(VARIANTS[kind].length >= 365, `${kind}: nur ${VARIANTS[kind].length} Tage geprüft`); }
  for (let i = 0; i < 140; i++) { const t = task(shiftDay(FIRST, i), 'solo'); if (t.game !== 'spider') assert.ok((await deal(t)).state.sure, `${t.key} ${t.game}`); }   // Spider spielt tools/tage.mjs mit der KI durch
});

test('Versuche, Serie, Stempel und Nachholen', () => {
  write('tag', {}); const today = '2027-01-10';
  const a = begin('2027-01-08', 'solo', '2027-01-08'); assert.deepEqual(a, { key: '2027-01-08', kind: 'solo', late: false, nr: 1 });
  assert.equal(finish(a, { won: false, points: 10, text: null }).done, false); assert.equal(streak('2027-01-08'), 0);
  const b = begin('2027-01-08', 'solo', '2027-01-08'); assert.equal(b.nr, 2); const e = finish(b, { won: true, points: 500, text: 'gut' }); assert.ok(e.first && e.done); assert.equal(e.tries, 2);
  begin('2027-01-08', 'solo', '2027-01-08'); assert.equal(entry('2027-01-08', 'solo').tries, 2, 'nach dem Erfolg zählen Versuche nicht mehr');
  assert.equal(finish(b, { won: true, points: 600, text: 'besser' }).text, 'besser'); assert.equal(finish(b, { won: true, points: 100, text: 'schlechter' }).text, 'besser');
  finish(begin('2027-01-09', 'tisch', '2027-01-09'), { won: true, points: 1 }); assert.equal(streak('2027-01-09'), 2); assert.equal(streak(today), 2, 'heute darf noch offen sein'); assert.equal(streak('2027-01-11'), 0);
  assert.equal(stamp('2027-01-09'), 'rot'); finish(begin('2027-01-09', 'solo', '2027-01-09'), { won: true, points: 1 }); assert.equal(stamp('2027-01-09'), 'stern');
  finish(begin('2027-01-07', 'solo', today), { won: true, points: 1 }); assert.equal(stamp('2027-01-07'), 'blau'); assert.equal(streak(today), 2, 'nachgeholt zählt nicht für die Serie'); assert.equal(stamp('2027-01-06'), null);
  const over = begin('2027-01-10', 'solo', '2027-01-10'); finish(over, { won: true, points: 1 }); assert.equal(streak('2027-01-11'), 3, 'vor Mitternacht begonnen zählt für den Tag'); assert.equal(bestStreak(), 3);
  assert.deepEqual(tally(), { done: 5, first: 4, both: 1, best: 3 }); write('tag', {});
});

