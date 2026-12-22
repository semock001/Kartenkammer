/* Regeln von Pyramide: freie Karten, Paare, Könige, Durchgänge, Zurücknehmen, Löser, Punkte. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone } from '../core/runtime.js';
import makeGame from '../packs/games/pyramide/game.js';
import makeBrain from '../packs/games/pyramide/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/pyramide/paket.json', import.meta.url)));
const game = makeGame(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options, seed });
const cards = (s) => [...s.pyr.filter(Boolean), ...s.talon, ...s.gone];
const actions = (table) => table.legal(0).map((a) => a.id);
/** plaetze = { Platz: Karte }, alles andere ist schon weg. */
function setup(table, plaetze, stapel = '', pos = 0, pass = 1) {
  const s = table.state; s.pyr = Array.from({ length: 28 }, (_, k) => (plaetze[k] ? `${plaetze[k]}.0` : null));
  Object.assign(s, { talon: stapel.split(' ').filter(Boolean).map((c) => `${c}.0`), pos, pass, gone: [], log: [], sure: false }); return s;
}

test('Aufbau: 28 Karten in sieben Reihen, 24 im Stapel, nur die unterste Reihe ist frei', () => {
  const table = newTable(); const s = table.state;
  assert.equal(s.pyr.length, 28); assert.equal(s.talon.length, 24); assert.equal(new Set(cards(s)).size, 52);
  const { zones, board } = table.view(0); assert.equal(board.pair, true);
  assert.deepEqual(zones.filter((z) => /^p\d/.test(z.id) && !z.cards[0].dim).map((z) => z.id), ['p21', 'p22', 'p23', 'p24', 'p25', 'p26', 'p27']);
  assert.deepEqual([zones[0].at, zones[21].at, zones[27].at], [[3, 0], [0, 3], [6, 3]]);
});

test('Paare: zusammen 13, König allein, verdeckte Karten nicht', () => {
  const table = newTable();
  setup(table, { 10: 'DA', 15: 'C5', 16: 'H8', 17: 'SK', 18: 'HQ', 19: 'D2', 20: 'SJ' });
  const a = actions(table);
  for (const id of ['p15+p16', 'p16+p15', 'p17', 'p19+p20']) assert.ok(a.includes(id), id);
  assert.ok(!a.some((id) => id.includes('p10')), 'auf dem Ass liegen noch zwei Karten');
  table.act(0, 'p16+p15'); assert.deepEqual(table.state.gone, ['H8.0', 'C5.0']);
  assert.ok(actions(table).includes('p10+p18'), 'jetzt ist das Ass frei und passt zur Dame');
  table.act(0, 'p17'); table.act(0, 'p10+p18'); table.act(0, 'p20+p19');
  assert.ok(table.state.won); assert.deepEqual(table.result.winners, [0]);
});

test('Stapel: oberste offene Karte zählt mit, Durchgänge sind begrenzt', () => {
  const table = newTable({ runden: 2 }); setup(table, { 0: 'H7' }, 'C2 S6 CK');
  table.act(0, 'geben'); assert.ok(!actions(table).includes('p0+w'));
  table.act(0, 'geben'); assert.ok(actions(table).includes('p0+w') && actions(table).includes('w+p0'));
  table.act(0, 'geben'); assert.ok(!actions(table).includes('p0+w') && actions(table).includes('w'), 'der König liegt obenauf und geht allein');
  table.act(0, 'w'); assert.deepEqual(table.state.talon, ['C2.0', 'S6.0']); assert.ok(actions(table).includes('p0+w'), 'darunter kommt die Sechs wieder zum Vorschein');
  table.act(0, 'geben'); assert.deepEqual([table.state.pos, table.state.pass], [0, 2]);
  table.act(0, 'geben'); table.act(0, 'geben'); assert.ok(!actions(table).includes('geben'), 'zwei Durchgänge, dann ist Schluss');
});

test('Zurück führt nach beliebig vielen Zügen genau zum Anfang', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const table = newTable({ loesbar: false }, seed); const rng = makeRng(seed); const before = clone(table.state);
    for (let n = 0; n < 90; n++) { const l = table.legal(0).filter((a) => a.card || a.id === 'geben'); if (!l.length || table.over) break; table.act(0, rng.pick(l).id); assert.equal(new Set(cards(table.state)).size, 52); }
    if (table.over) continue;
    while (table.state.log.length) table.act(0, 'zurueck');
    for (const k of ['pyr', 'talon', 'pos', 'pass', 'gone']) assert.deepEqual(table.state[k], before[k], `${k}, Startwert ${seed}`);
  }
});

test('Sackgasse: Wer keinen Partner mehr hat, wird erkannt', () => {
  const table = newTable();
  setup(table, { 0: 'H8', 1: 'S5', 2: 'D3' }, 'CT C2'); table.state.start = null;
  assert.equal(game.hopeless(table.state), true, 'die 5 liegt auf der 8 und keine andere ist übrig');
  assert.match(table.view(0).prompt.de, /geht nicht mehr auf/);
  setup(table, { 0: 'H8', 1: 'S5', 2: 'D3' }, 'CT C5 C8'); assert.equal(game.hopeless(table.state), false);
});

test('Lösbare Pyramiden: Der Tippgeber führt sicher zum Gewinn', () => {
  for (const runden of [3, 2, 1]) for (let seed = 1; seed <= (runden === 1 ? 3 : 10); seed++) {
    const table = newTable({ runden }, seed); const rng = makeRng(1); const brain = makeBrain(kit);
    assert.equal(table.state.sure, true, `${runden} Durchgänge, Startwert ${seed}`);
    for (let n = 0; n < 200 && !table.over; n++) { const id = think(table, 0, brain, 3, rng); assert.ok(!['zurueck', 'aufgeben'].includes(id)); assert.ok(game.explain(table.state, 0, id)); table.act(0, id); }
    assert.ok(table.state.won, `${runden} Durchgänge, Startwert ${seed}`);
  }
});

test('Punkte: 10 je Karte, wenige Züge, weniger Durchgänge zählen mehr', () => {
  const table = newTable({ runden: 1 }); setup(table, { 0: 'HK' }); table.state.moves = 49;
  table.act(0, 'p0'); assert.equal(table.result.points[0], Math.round((280 + 300) * 1.5)); assert.equal(table.result.pay, 45);
  const lost = newTable(); lost.act(0, 'aufgeben'); assert.deepEqual([lost.result.points[0], lost.result.winners.length, lost.result.pay], [0, 0, 0]);
});

test('Der Stapel bleibt verdeckt, bis man ihn gesehen hat', () => {
  const table = newTable({ loesbar: false }, 3); table.act(0, 'geben');
  const json = JSON.stringify(table.view(0)); for (const id of table.state.talon.slice(1)) assert.ok(!json.includes(id));
  const s = game.determinize(table.state, 0, makeRng(5)); assert.equal(s.talon[0], table.state.talon[0]); assert.notDeepEqual(s.talon, table.state.talon);
});

test('Der Tipp dreht sich nicht im Kreis, auch wenn Pyramiden nicht aufgehen', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const table = newTable({ loesbar: false, runden: 1 + (seed % 3) }, seed); const rng = makeRng(seed); const brain = makeBrain(kit); let n = 0;
    while (!table.over && n < 260) { const id = think(table, 0, brain, 3, rng); const why = game.explain(table.state, 0, id); assert.ok(why.de && why.en); table.act(0, id); n += 1; }
    assert.ok(table.over, `Startwert ${seed}: nach ${n} Tipps kein Ende`);
  }
});

test('Einmal gesehen bleibt bekannt, auch nach Zurück; Gründe für Karten, die nicht gehen', () => {
  const table = newTable({ loesbar: false }, 3); const all = table.state.talon.length;
  while (table.state.pos < all) table.act(0, 'geben'); assert.equal(table.state.unseen, 0);
  for (let n = 0; n < 10; n++) table.act(0, 'zurueck'); assert.ok(game.knowsStock(table.state)); assert.deepEqual(game.determinize(table.state, 0, makeRng(5)).talon, table.state.talon);
  const { why } = table.view(0).board; assert.match(why[table.state.pyr[0]].de, /liegen noch Karten/);
  setup(table, { 0: 'H8', 1: 'S5', 2: 'D3' }, 'CT C5 C8'); assert.match(table.view(0).board.why['S5.0'].de, /5 \+ 8 = 13/);
});
