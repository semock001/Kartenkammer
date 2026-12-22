/* Regeln von Spider: Züge, Geben, fertige Folgen, Zurücknehmen, Punkte. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone } from '../core/runtime.js';
import makeGame from '../packs/games/spider/game.js';
import makeBrain from '../packs/games/spider/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/spider/paket.json', import.meta.url)));
const game = makeGame(kit);
const brain = makeBrain(kit);
const newTable = (farben = 1, seed = 1) => new Table({ game, manifest, players: 1, options: { farben }, seed });
const cards = (s) => [...s.stock, ...s.done.flat(), ...s.cols.flatMap((c) => [...c.down, ...c.up])];
const actions = (table) => table.legal(0).map((a) => a.id);
let copy = 0;
/** 'S9 S8' → Karten mit eindeutigen Exemplaren */
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.${copy++}`);
const RUN = 'K Q J T 9 8 7 6 5 4 3 2 A'.split(' ');
function setup(table, reihen, stock = '') {
  copy = 0;
  table.state.cols = Array.from({ length: 10 }, (_, k) => { const [down, up] = (reihen[k] || '|').split('|'); return { down: ids(down), up: ids(up) }; });
  Object.assign(table.state, { stock: ids(stock), log: [], done: [] });
  return table.state;
}
const faces = (list) => list.map(kit.face).join(' ');

test('Aufbau: 54 Karten in zehn Reihen, 50 im Stapel, mit einer, zwei oder vier Farben', () => {
  for (const farben of [1, 2, 4]) {
    const s = newTable(farben).state;
    assert.deepEqual(s.cols.map((c) => c.down.length + c.up.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
    assert.equal(s.stock.length, 50);
    assert.equal(new Set(cards(s)).size, 104);
    assert.equal(new Set(cards(s).map((c) => c[0])).size, farben);
    const each = {}; for (const c of cards(s)) each[kit.face(c)] = (each[kit.face(c)] || 0) + 1;
    assert.ok(Object.values(each).every((n) => n === 8 / farben));
  }
});

test('Anlegen in jeder Farbe, zusammen bewegen nur in einer Farbe', () => {
  const table = newTable(4);
  setup(table, ['|S9 S8 H7', '|H9 H8 H7', '|D8', '|CT', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK']);
  const a = actions(table);
  assert.ok(a.includes('0.2>2'), 'Herz 7 auf Karo 8');
  assert.ok(!a.includes('0.0>3') && !a.includes('0.1>2'), 'gemischte Folge bleibt liegen');
  assert.ok(a.includes('1.0>3') && a.includes('1.2>2'));
  table.act(0, '1.0>3');
  assert.equal(faces(table.state.cols[3].up), 'CT H9 H8 H7');
});

test('Beim Antippen kommt dieselbe Farbe zuerst', () => {
  const table = newTable(4);
  setup(table, ['|D8', '|S8', '|S7', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|']);
  assert.deepEqual(table.legal(0).filter((x) => x.zone?.startsWith('t') && x.id.startsWith('2.')).map((x) => x.zone), ['t1', 't0'], 'eine einzelne Karte wandert nicht von leer nach leer');
});

test('Geben: eine Karte je Reihe, aber nur ohne leere Reihe', () => {
  const table = newTable(1, 5); const before = table.state.cols.map((c) => c.up.length);
  table.act(0, 'geben');
  assert.deepEqual(table.state.cols.map((c, k) => c.up.length - before[k]), new Array(10).fill(1));
  assert.equal(table.state.stock.length, 40);
  setup(table, ['|S5 S4', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|'], 'S2 S3 S4 S5 S6 S7 S8 S9 ST SJ');
  assert.ok(!actions(table).includes('geben'));
  assert.match(table.view(0).prompt.de, /keine Reihe leer/);
  table.act(0, '0.1>9');
  assert.ok(actions(table).includes('geben'));
  setup(table, ['|S5', '|S3'], 'S2 S3 S4 S5 S6 S7 S8 S9 ST SJ');
  assert.ok(actions(table).includes('geben'), 'mit weniger als zehn Karten darf man trotzdem geben');
});

test('Fertige Folge verschwindet, die Karte darunter dreht sich um, Zurück holt alles wieder', () => {
  const table = newTable(4);
  const s = setup(table, [`HA|D5 ${RUN.slice(0, 12).map((r) => `S${r}`).join(' ')}`.replace('HA|D5', 'HA|'), '|SA', '|H9', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK']);
  const before = clone({ cols: s.cols, done: s.done });
  table.act(0, '1.0>0');
  assert.deepEqual(actions(table), [], 'während die Folge abgeräumt wird, geht nichts anderes');
  assert.equal(table.auto().id, 'folge'); table.runAuto();
  assert.equal(table.state.done.length, 1); assert.equal(table.state.done[0].length, 13);
  assert.deepEqual([table.state.cols[0].down.length, faces(table.state.cols[0].up)], [0, 'HA']);
  table.act(0, 'zurueck');
  assert.deepEqual({ cols: table.state.cols, done: table.state.done }, before);
});

test('Eine Folge in gemischten Farben zählt nicht', () => {
  const table = newTable(2);
  setup(table, [`|${RUN.slice(0, 12).map((r, i) => `${i === 3 ? 'H' : 'S'}${r}`).join(' ')}`, '|SA', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK', '|SK']);
  table.act(0, '1.0>0');
  assert.equal(table.auto(), null); assert.equal(table.state.done.length, 0);
});

test('Zurück führt nach beliebig vielen Zügen genau zum Anfang', () => {
  for (const farben of [1, 2, 4]) for (let seed = 1; seed <= 8; seed++) {
    const table = newTable(farben, seed); const rng = makeRng(seed); const before = clone(table.state);
    for (let n = 0; n < 160; n++) { if (table.auto()) { table.runAuto(); continue; } const l = table.legal(0).filter((a) => !a.confirm && a.id !== 'zurueck'); if (!l.length) break; table.act(0, rng.pick(l).id); assert.equal(new Set(cards(table.state)).size, 104); }
    while (table.auto()) table.runAuto();
    while (table.state.log.length) table.act(0, 'zurueck');
    for (const k of ['cols', 'stock', 'done']) assert.deepEqual(table.state[k], before[k], `${k}, Startwert ${seed}`);
  }
});

test('Punkte: 100 je Folge, wenige Züge, mal Schwierigkeit', () => {
  for (const [farben, times, pay] of [[1, 1, 20], [2, 2, 45], [4, 3, 90]]) {
    const table = newTable(farben);
    const s = setup(table, [`|${RUN.slice(0, 12).map((r) => `S${r}`).join(' ')}`, '|SA']);
    s.done = Array.from({ length: 7 }, (_, n) => RUN.map((r) => `S${r}.${50 + n}`)); s.moves = 149;
    table.act(0, '1.0>0'); table.runAuto();
    assert.ok(table.over); assert.deepEqual(table.result.winners, [0]);
    assert.equal(table.result.points[0], (800 + 350) * times); assert.equal(table.result.pay, pay);
  }
});

test('Der Tippgeber gewinnt mit einer Farbe fast immer', () => {
  let won = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const table = newTable(1, seed); const rng = makeRng(1);
    for (let n = 0; n < 500 && !table.over; n++) { if (table.auto()) { table.runAuto(); continue; } const id = think(table, 0, brain, 2, rng); if (id === 'zurueck' || id === 'aufgeben') break; table.act(0, id); }
    won += table.state.won ? 1 : 0;
  }
  assert.ok(won >= 4, `${won} von 6`);
});
