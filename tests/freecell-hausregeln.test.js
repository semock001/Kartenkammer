/* Hausregeln von FreeCell: Baker's Game, Eight Off, Seahaven, Pinguin, zwei Kartenspiele, Zellen, leere Reihen, Folgen, zurückholen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone } from '../core/runtime.js';
import makeGame from '../packs/games/freecell/game.js';
import makeBrain from '../packs/games/freecell/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/freecell/paket.json', import.meta.url)));
const game = makeGame(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options: { sicher: false, ...options }, seed });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => (c.includes('.') ? c : `${c}.0`));
const cards = (s) => [...s.cells.filter(Boolean), ...Object.values(s.found).flat(), ...s.cols.flat()];
const actions = (table) => table.legal(0).map((a) => a.id); const RANKS = 'A23456789TJQK';
function setup(table, { reihen = [], zellen = '', ablage = '' }) {
  const s = table.state; const cells = zellen.split(' ').filter(Boolean); s.cols = s.cols.map((_, k) => ids(reihen[k] || '')); s.cells = s.cells.map((_, k) => (cells[k] && cells[k] !== '-' ? ids(cells[k])[0] : null));
  for (const f of Object.keys(s.found)) s.found[f] = []; for (const f of ablage.split(' ').filter(Boolean)) { const [pile, rank] = f.includes(':') ? f.split(':') : [f[0], f[1]]; s.found[pile] = RANKS.slice(0, RANKS.indexOf(rank) + 1).split('').map((r) => `${pile[0]}${r}.${pile[1] ? 1 : 0}`); }
  s.log = []; return s;
}

test('Vorgabe: keine Hausregel im Zustand, ältere Spielstände laufen weiter', () => {
  const t = newTable(); assert.equal(t.state.rules, undefined); assert.equal(t.state.art, undefined); assert.deepEqual(t.state.cols, game.dealt(t.state.deal));
});

test('Baker’s Game: nur in derselben Farbe, dieselben Karten wie FreeCell mit dieser Nummer', () => {
  const t = newTable({ art: 'baker', nummer: 617 }); assert.deepEqual(t.state.cols, game.dealt(617));
  setup(t, { reihen: ['SK H7', 'C8', 'C2 H8', 'H9 S6 S5'] }); const a = actions(t); assert.ok(a.includes('t0.1>t2') && !a.includes('t0.1>t1')); t.act(0, 't0.1>t2'); assert.ok(actions(t).includes('t2.1>t4'), 'die Folge zieht zusammen um'); assert.match(t.view(0).board.why['H9.0'].de, /derselben Farbe/);
  const w = newTable({ art: 'baker', zellen: 3 }); setup(w, { reihen: ['DK'], ablage: 'HK SK CK DQ' }).moves = 99; w.act(0, 't0.0>f'); assert.equal(w.result.points[0], Math.round((520 + 300) * 1.25 * 1.25)); assert.equal(w.result.pay, 50);
});

test('Zellen: eine bis sechs, weniger zählt mehr', () => {
  for (const [zellen, factor, pay] of [[1, 2, 60], [2, 1.5, 50], [5, 0.9, 25], [6, 0.8, 20]]) { const t = newTable({ zellen, nummer: 617 }); assert.equal(t.state.cells.length, zellen); setup(t, { reihen: ['DK'], ablage: 'HK SK CK DQ' }).moves = 99; t.act(0, 't0.0>f'); assert.equal(t.result.points[0], Math.round((520 + 300) * factor)); assert.equal(t.result.pay, pay); }
});

test('Leere Reihe nur für Könige: Leere Reihen helfen auch beim Verschieben nicht', () => {
  const reihen = ['H9 S8 D7', 'ST', '', 'C2 HK CQ', 'C4', 'C5', 'C6', 'C7']; const zellen = 'HA DA CA'; const free = newTable({ nummer: 1 }); setup(free, { reihen, zellen }); const king = newTable({ nummer: 1, leer: 'koenig' }); setup(king, { reihen, zellen });
  assert.ok(actions(free).includes('t0.0>t1'), 'eine Zelle und eine leere Reihe: vier Karten'); assert.ok(!actions(king).includes('t0.0>t1')); assert.ok(actions(free).includes('t0.2>t2') && !actions(king).includes('t0.2>t2')); assert.ok(actions(king).includes('t3.1>t2'), 'der König mit der Dame'); assert.match(king.view(0).board.why['H9.0'].de, /3 Karten.*für 2/);
});

test('Folgen jeder Länge und zurückholen von der Ablage', () => {
  const reihen = ['H9 S8 D7', 'ST', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7 C8']; const zellen = 'HA DA CA SA'; const t = newTable({ nummer: 1, folgen: true }); setup(t, { reihen, zellen }); assert.ok(actions(t).includes('t0.0>t1'));
  const b = newTable({ nummer: 1, zurueck: true }); const s = setup(b, { reihen: ['C5', 'D9'], ablage: 'H4 S8' }); const back = b.legal(0).filter((a) => a.id.startsWith('f')); assert.deepEqual(back.filter((a) => /t[01]$/.test(a.id)).map((a) => [a.id, a.drag]), [['fH.0>t0', true], ['fS.0>t1', true]]);
  b.act(0, 'fH.0>t0'); assert.deepEqual([s.cols[0], s.found.H.length], [ids('C5 H4'), 3]); b.act(0, 'zurueck'); assert.deepEqual([s.cols[0], s.found.H.length], [ids('C5'), 4]);
});

test('Eight Off: acht Reihen zu sechs Karten, vier von acht Zellen sind schon belegt', () => {
  const s = newTable({ art: 'eightoff', nummer: 5 }).state; assert.deepEqual(s.cols.map((c) => c.length), Array(8).fill(6)); assert.equal(s.cells.length, 8); assert.equal(s.cells.filter(Boolean).length, 4); assert.equal(new Set(cards(s)).size, 52);
  const t = newTable({ art: 'eightoff', nummer: 5 }); setup(t, { reihen: ['H9 C8', 'C9', '', 'DK'] }); assert.ok(actions(t).includes('t0.1>t1') && !actions(t).includes('t0.1>t2')); assert.equal(t.view(0).zones.find((z) => z.id === 't2').empty.text, 'K');
});

test('Seahaven: zehn Reihen zu fünf Karten, zwei Karten in den mittleren Zellen', () => {
  const s = newTable({ art: 'seahaven', nummer: 5 }).state; assert.deepEqual(s.cols.map((c) => c.length), Array(10).fill(5)); assert.deepEqual(s.cells.map(Boolean), [false, true, true, false]); assert.equal(new Set(cards(s)).size, 52);
});

test('Pinguin: Schnabel, drei Karten auf den Ablagen, nach dem König kommt das Ass', () => {
  const t = newTable({ art: 'pinguin', nummer: 1160 }); const s = t.state; assert.equal(s.cols[0][0], 'H8.0'); assert.equal(s.rules.base, 8); assert.deepEqual([s.found.C, s.found.S, s.found.D, s.found.H], [['C8.0'], ['S8.0'], ['D8.0'], []]); assert.deepEqual(s.cols.map((c) => c.length), Array(7).fill(7)); assert.equal(new Set(cards(s)).size, 52);
  setup(t, { reihen: ['S7 SA', 'S2', 'SK', '', 'C3', 'D8', 'D9 H7'] }); s.found.S = ids('S8 S9 ST SJ SQ'); const a = actions(t); assert.ok(a.includes('t2.0>f') && a.includes('t0.1>t1'), 'das Ass passt auf die Zwei'); assert.ok(a.includes('t2.0>t0'), 'und der König auf das Ass');
  assert.ok(a.includes('t6.1>t3') && !a.includes('t0.1>t3'), 'in die leere Reihe darf nur die Sieben'); assert.equal(t.view(0).zones.find((z) => z.id === 't3').empty.text, '7'); t.act(0, 't2.0>f'); assert.ok(actions(t).includes('t0.1>f'), 'nach dem König kommt das Ass');
  assert.ok(!t.view(0).facts.some((f) => f.label.de === 'Am Stück'));
});

test('Zwei Kartenspiele: 104 Karten, zehn Reihen, sechs Zellen, acht Ablagen', () => {
  const t = newTable({ art: 'doppelt', nummer: 7 }); const s = t.state; assert.deepEqual(s.cols.map((c) => c.length), [11, 11, 11, 11, 10, 10, 10, 10, 10, 10]); assert.equal(s.cells.length, 6); assert.equal(new Set(cards(s)).size, 104); assert.equal(t.view(0).zones.filter((z) => z.home).length, 8);
  setup(t, { reihen: ['H2.0', 'H2.1'], ablage: 'HA H2:A' }); t.act(0, 't0.0>f'); t.act(0, 't1.0>f'); assert.deepEqual([s.found.H.length, s.found.H2.length], [2, 2]); t.act(0, 'zurueck'); t.act(0, 'zurueck'); assert.deepEqual([s.found.H, s.found.H2], [['HA.0'], ['HA.1']]);
  const w = newTable({ art: 'doppelt', nummer: 7 }); setup(w, { reihen: ['DK.1'], ablage: 'HK SK CK DK H2:K S2:K C2:K D2:Q' }).moves = 199; w.act(0, 't0.0>f'); assert.equal(w.result.points[0], 1040 + 300); assert.equal(w.result.pay, 50);
});

test('Lösbar gegeben heißt lösbar: Der Tipp gewinnt in jeder Spielweise, ohne je zurückzugehen', () => {
  const sets = [{ zellen: 1 }, { zellen: 2, leer: 'koenig' }, { art: 'baker' }, { art: 'baker', zellen: 3, folgen: true }, { art: 'eightoff' }, { art: 'seahaven', zurueck: true }, { art: 'pinguin' }, { art: 'doppelt' }, { art: 'doppelt', leer: 'koenig' }];
  for (const options of sets) for (const sicher of [true, false]) {
    const t = newTable({ ...options, sicher }, 3); assert.ok(t.state.sure, JSON.stringify(options)); const brain = makeBrain(kit); const rng = makeRng(1);
    for (let n = 0; n < 700 && !t.over; n++) { if (t.auto()) { t.runAuto(); continue; } const id = think(t, 0, brain, 3, rng); assert.ok(!['zurueck', 'neu', 'aufgeben'].includes(id), `${JSON.stringify(options)}: ${id}`); assert.ok(game.explain(t.state, 0, id)); t.act(0, id); } assert.ok(t.state.won, JSON.stringify(options));
  }
});

test('Zurück führt mit allen Hausregeln genau zum Anfang', () => {
  const rng = makeRng(9);
  for (let seed = 1; seed <= 40; seed++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : o.type === 'number' ? 1 + rng.int(9999) : rng.pick(o.choices).value])); const t = newTable(options, seed); const before = clone(t.state); const all = cards(before).length;
    for (let n = 0; n < 100 && !t.over; n++) { if (t.auto()) { t.runAuto(); continue; } const l = t.legal(0).filter((a) => a.card); if (!l.length) break; t.act(0, rng.pick(l).id); assert.equal(new Set(cards(t.state)).size, all); }
    while (t.auto()) t.runAuto(); if (t.over) continue; while (t.state.log.length) t.act(0, 'zurueck'); for (const k of ['cols', 'cells', 'found']) assert.deepEqual(t.state[k], before[k], `${k}, ${JSON.stringify(options)}`);
  }
});
