/* Regeln von Solitär (Klondike): Züge, Stapel, Zurücknehmen, Lösbarkeit, Punkte. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone } from '../core/runtime.js';
import makeGame from '../packs/games/solitaer/game.js';
import makeBrain from '../packs/games/solitaer/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/solitaer/paket.json', import.meta.url)));
const game = makeGame(kit);
const brain = makeBrain(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options, seed });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const cards = (s) => [...s.talon, ...Object.values(s.found).flat(), ...s.cols.flatMap((c) => [...c.down, ...c.up])];
const actions = (table) => table.legal(0).map((a) => a.id);
/** Legt eine Stellung: reihen = ['verdeckt|offen', …] */
function setup(table, { reihen = [], ablage = '', stapel = '', pos = 0, passes = 0 }) {
  const s = table.state;
  s.cols = Array.from({ length: 7 }, (_, k) => { const [down, up] = (reihen[k] || '|').split('|'); return { down: ids(down), up: ids(up) }; });
  s.found = { C: [], H: [], S: [], D: [] };
  for (const f of ablage.split(' ').filter(Boolean)) s.found[f[0]] = 'A23456789TJQK'.slice(0, 'A23456789TJQK'.indexOf(f[1]) + 1).split('').map((r) => `${f[0]}${r}.0`);
  Object.assign(s, { talon: ids(stapel), pos, passes, log: [], sure: false });
  return s;
}

test('Aufbau: sieben Reihen, 24 Karten im Stapel, 21 verdeckt', () => {
  const s = newTable().state;
  assert.deepEqual(s.cols.map((c) => c.down.length), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(s.cols.every((c) => c.up.length === 1));
  assert.equal(s.talon.length, 24);
  assert.equal(new Set(cards(s)).size, 52);
});

test('Reihen: absteigend und abwechselnd rot und schwarz, ganze oder halbe Folgen', () => {
  const table = newTable();
  setup(table, { reihen: ['|SK HQ CJ', '|DK', 'C2|DT', '|HT', '|SJ', '|C9', '|D8'] });
  const a = actions(table);
  assert.ok(a.includes('2.0>0') && a.includes('2.0>4'), 'rote Zehn auf schwarze Buben');
  assert.ok(!a.includes('0.1>1'), 'Dame nicht auf gleichfarbigen König');
  assert.ok(a.includes('5.0>2') && a.includes('5.0>3') && a.includes('6.0>5'));
  assert.ok(!a.some((x) => x.startsWith('0.0>')), 'der König am Reihenanfang bleibt liegen');
  table.act(0, '6.0>5'); table.act(0, '5.0>3');
  assert.deepEqual(table.state.cols[3].up, ids('HT C9 D8'));
  table.act(0, '3.0>4');
  assert.deepEqual(table.state.cols[4].up, ids('SJ HT C9 D8'));
});

test('Nur ein König darf in eine leere Reihe, und nicht von leer nach leer', () => {
  const table = newTable();
  setup(table, { reihen: ['|', '|', 'C2|HK SQ', '|CK', '|S5', 'D4|D9', '|'], stapel: 'SK', pos: 1 });
  const a = actions(table);
  assert.ok(a.includes('2.0>0') && a.includes('2.0>6') && a.includes('w.0>1'));
  assert.ok(!a.some((x) => /^3\.0>|^4\.0>|^5\.0>/.test(x)));
  table.act(0, '2.0>0');
  assert.deepEqual(table.state.cols[2], { down: [], up: ids('C2') }, 'verdeckte Karte dreht sich um');
});

test('Ablagen: vom Ass aufwärts, zurück in die Reihen nur durch Ziehen', () => {
  const table = newTable();
  setup(table, { reihen: ['|H3', '|S2', '|C4', '|HK'], ablage: 'H2 SA', stapel: 'DA', pos: 1 });
  let a = table.legal(0);
  assert.ok(['0.0>f', '1.0>f', 'w.0>f'].every((x) => a.some((y) => y.id === x)));
  assert.ok(!a.some((x) => x.id === '2.0>f'));
  assert.equal(a.find((x) => x.id === '1.0>f').zone, 'fS');
  assert.equal(a.filter((x) => x.card === 'H3.0')[0].id, '0.0>f', 'die Ablage steht beim Antippen vorn');
  table.act(0, '0.0>f');
  a = table.legal(0);
  const back = a.find((x) => x.id === 'fH.0>2');
  assert.ok(back?.drag, 'Herz 3 zurück auf Kreuz 4');
  table.act(0, 'fH.0>2');
  assert.deepEqual(table.state.cols[2].up, ids('C4 H3'));
});

test('Stapel: eine oder drei Karten, danach von vorn', () => {
  const one = newTable({ ziehen: 1, loesbar: false });
  setup(one, { reihen: ['|HK'], stapel: 'C5 C7 C9 S5', pos: 0 });
  for (let n = 1; n <= 4; n++) { one.act(0, 'geben'); assert.equal(one.state.pos, n); }
  one.act(0, 'geben');
  assert.deepEqual([one.state.pos, one.state.passes], [0, 1]);
  const three = newTable({ ziehen: 3, loesbar: false });
  setup(three, { reihen: ['|HK', '|H6'], stapel: 'C5 C7 C9 S5', pos: 0 });
  three.act(0, 'geben');
  assert.equal(three.state.pos, 3);
  assert.ok(!actions(three).includes('w.0>1'), 'nur die oberste Karte ist spielbar');
  three.act(0, 'geben'); assert.equal(three.state.pos, 4);
  three.act(0, 'w.0>1');
  assert.deepEqual([three.state.pos, three.state.talon.length], [3, 3]);
  assert.deepEqual(three.view(0).zones.find((z) => z.id === 'offen').cards.map((c) => c.id), ids('C5 C7 C9'));
});

test('Zurück führt nach beliebig vielen Zügen genau zum Anfang', () => {
  for (const ziehen of [1, 3]) for (let seed = 1; seed <= 15; seed++) {
    const table = newTable({ ziehen, loesbar: false }, seed); const rng = makeRng(seed); const before = clone(table.state);
    for (let n = 0; n < 150; n++) { const l = table.legal(0).filter((a) => !a.confirm && !['zurueck', 'fertig'].includes(a.id)); if (!l.length) break; table.act(0, rng.pick(l).id); assert.equal(new Set(cards(table.state)).size, 52); if (table.over) break; }
    if (table.over) continue;
    while (table.state.log.length) table.act(0, 'zurueck');
    for (const k of ['cols', 'talon', 'found', 'pos', 'passes']) assert.deepEqual(table.state[k], before[k], `${k}, Startwert ${seed}`);
  }
});

test('Von vorn gibt dasselbe Spiel, Züge zählen weiter', () => {
  const table = newTable({}, 7); const before = clone(table.state);
  table.act(0, 'geben'); table.act(0, 'geben'); table.act(0, 'neu');
  assert.deepEqual(table.state.cols, before.cols); assert.deepEqual(table.state.talon, before.talon);
  assert.equal(table.state.moves, 3);
});

test('Lösbare Spiele: Der Tippgeber führt sicher zum Gewinn', () => {
  for (const ziehen of [1, 3]) for (let seed = 1; seed <= 12; seed++) {
    const table = newTable({ ziehen }, seed); const rng = makeRng(1);
    assert.equal(table.state.sure, true);
    for (let n = 0; n < 1200 && !table.over; n++) { if (table.auto()) { table.runAuto(); continue; } table.act(0, think(table, 0, brain, 3, rng)); }
    assert.ok(table.state.won, `Startwert ${seed}, ${ziehen} Karten`);
    assert.deepEqual(table.result.winners, [0]);
  }
});

test('Alles ablegen: nur wenn alles offen liegt, läuft dann von selbst', () => {
  const table = newTable();
  setup(table, { reihen: ['|HK SQ', '|SK HQ', '|DK CQ', 'C2|CK DQ'], ablage: 'HJ SJ DJ CJ' });
  table.state.found.C = []; table.state.talon = ids('CA C3 C4 C5 C6 C7 C8 C9 CT CJ');
  assert.ok(!actions(table).includes('fertig'));
  setup(table, { reihen: ['|HK SQ', '|SK HQ', '|DK CQ', '|CK DQ'], ablage: 'HJ SJ DJ', stapel: 'CJ CT C9 C8 C7 C6 C5 C4 C3 C2 CA' });
  assert.ok(actions(table).includes('fertig'));
  table.act(0, 'fertig');
  let steps = 0; while (!table.over && steps++ < 400) table.runAuto();
  assert.ok(table.state.won);
});

test('Punkte: 10 je Ablage, 5 je aufgedeckter Karte, wenige Züge, drei Karten zählen mehr', () => {
  const table = newTable();
  const s = setup(table, { reihen: ['|DK'], ablage: 'HK SK CK DQ' });
  s.moves = 99;
  table.act(0, '0.0>f');
  assert.equal(table.result.points[0], 520 + 105 + (500 - 200));
  assert.equal(table.result.pay, 25);
  const three = newTable({ ziehen: 3 });
  const t = setup(three, { reihen: ['|DK'], ablage: 'HK SK CK DQ' }); t.moves = 299;
  three.act(0, '0.0>f');
  assert.equal(three.result.points[0], Math.round((520 + 105) * 1.5), 'der Bonus wird nicht negativ');
});

test('Aufgeben beendet die Partie als verloren, mit den Punkten bis dahin', () => {
  const table = newTable();
  table.act(0, 'aufgeben');
  assert.ok(table.over); assert.deepEqual(table.result.winners, []); assert.equal(table.result.pay, 0);
  assert.equal(table.result.points[0], 0);
});

test('Verdecktes bleibt verdeckt', () => {
  const table = newTable({ loesbar: false }, 3); const rng = makeRng(4);
  for (let n = 0; n < 60; n++) {
    const json = JSON.stringify(table.view(0));
    for (const id of [...table.state.cols.flatMap((c) => c.down), ...(table.state.passes ? [] : table.state.talon.slice(table.state.pos))]) assert.ok(!json.includes(id), id);
    const l = table.legal(0).filter((a) => !a.confirm); table.act(0, rng.pick(l).id); if (table.over || table.auto()) break;
  }
});
