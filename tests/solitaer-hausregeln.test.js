/* Hausregeln von Solitär: Durchgänge, Vegas, Uhr, Anlegen, leere Reihe, ganze Folgen, neun Reihen, zwei Kartenspiele, offene Karten. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, Runner, kit, think, makeRng, clone, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/solitaer/game.js';
import makeBrain from '../packs/games/solitaer/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/solitaer/paket.json', import.meta.url)));
const game = makeGame(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options: { loesbar: false, ...options }, seed });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => (c.includes('.') ? c : `${c}.0`));
const actions = (table) => table.legal(0).map((a) => a.id);
const cards = (s) => [...s.talon, ...Object.values(s.found).flat(), ...s.cols.flatMap((c) => [...c.down, ...c.up])];
const RANKS = 'A23456789TJQK';
/** reihen = ['verdeckt|offen', …], ablage = 'H5 C2' (mit 'H2:7' für die zweite Herz-Ablage) */
function setup(table, { reihen = [], ablage = '', stapel = '', pos = 0, passes = 0 }) {
  const s = table.state;
  s.cols = s.cols.map((_, k) => { const [down, up] = (reihen[k] || '|').split('|'); return { down: ids(down), up: ids(up) }; });
  for (const f of Object.keys(s.found)) s.found[f] = [];
  for (const f of ablage.split(' ').filter(Boolean)) { const [pile, rank] = f.includes(':') ? f.split(':') : [f[0], f[1]]; s.found[pile] = RANKS.slice(0, RANKS.indexOf(rank) + 1).split('').map((r) => `${pile[0]}${r}.${pile[1] ? 1 : 0}`); }
  Object.assign(s, { talon: ids(stapel), pos, passes, log: [], sure: false, unseen: 0 }); return s;
}
function solveAll(table, max = 1200) { const brain = makeBrain(kit); const rng = makeRng(1); for (let n = 0; n < max && !table.roundOver; n++) { if (table.auto()) { table.runAuto(); continue; } const id = think(table, 0, brain, 3, rng); assert.ok(!['zurueck', 'neu', 'aufgeben'].includes(id), `Schritt ${n}: ${id}`); table.act(0, id); } }

test('Vorgabe: keine Hausregel im Zustand, ältere Spielstände laufen weiter', () => {
  const t = newTable({ loesbar: true }); assert.equal(t.state.rules, undefined); assert.equal(t.rounds, 1);
  const old = t.snapshot(); delete old.state.hidden; delete old.time; const back = Table.restore(old, { game, manifest });
  assert.deepEqual(back.view(0), t.view(0)); back.act(0, 'geben'); assert.equal(back.time, 0); back.act(0, 'aufgeben'); assert.equal(back.result.points[0], 0);
});

test('Durchgänge: nach dem letzten lässt sich der Stapel nicht mehr umdrehen', () => {
  for (const [durchgaenge, turns] of [[1, 0], [2, 1], [3, 2]]) {
    const t = newTable({ durchgaenge }); setup(t, { reihen: ['|HK'], stapel: 'C5 C7 S9' });
    for (let k = 0; k < turns; k++) { for (let n = 0; n < 3; n++) t.act(0, 'geben'); assert.ok(actions(t).includes('geben')); t.act(0, 'geben'); assert.deepEqual([t.state.pos, t.state.passes], [0, k + 1]); }
    for (let n = 0; n < 3; n++) t.act(0, 'geben'); assert.ok(!actions(t).includes('geben'), `${durchgaenge} Durchgänge`);
    assert.deepEqual(t.view(0).facts.find((f) => f.label.de === 'Durchgang').value.de, `${durchgaenge} von ${durchgaenge}`);
  }
});

test('Erst drei, dann zwei, dann eine Karte', () => {
  const t = newTable({ ziehen: 321 }); setup(t, { reihen: ['|HK'], stapel: 'C5 C7 S9 C8 S6 S3 C2' }); const seen = [];
  for (let n = 0; n < 14; n++) { t.act(0, 'geben'); seen.push(t.state.pos); }
  assert.deepEqual(seen, [3, 6, 7, 0, 2, 4, 6, 7, 0, 1, 2, 3, 4, 5]);
  const s = setup(newTable({ ziehen: 321 }), { reihen: ['|HK'], stapel: 'C5 C7 S9 C8' }); assert.deepEqual([...game.reachable(s)], [[2, 0], [3, 0], [1, 1], [0, 2]], 'Karte 2 geht im zweiten, Karte 1 erst im dritten Durchgang');
});

test('Vegas: 52 Münzen Einsatz, fünf je Karte, der Stand läuft über die Spiele weiter', () => {
  const t = newTable({ wertung: 'vegas', spiele: 3 }); assert.equal(t.rounds, 3);
  setup(t, { reihen: ['|C4', '|H2'], ablage: 'CA C3 HA' }); assert.equal(t.view(0).facts[0].value, '−32');   // vier Karten: 20 − 52
  t.act(0, '0.0>f'); assert.equal(t.view(0).facts[0].value, '−27'); t.act(0, 'zurueck'); assert.equal(t.view(0).facts[0].value, '−32', 'Zurück nimmt auch die Münzen zurück'); t.act(0, '0.0>f'); t.act(0, 'aufgeben');
  assert.equal(t.result.points[0], 5 * 5 - 52); assert.deepEqual(t.result.winners, []); assert.equal(t.over, false); assert.deepEqual(t.result.unit, { de: 'Münzen', en: 'coins' });
  t.nextRound(); assert.equal(t.state.bank, -27); assert.equal(t.view(0).facts[1].value, '−79', 'der neue Einsatz ist gleich bezahlt');
  setup(t, { reihen: ['|DK'], ablage: 'HK SK CK DQ' }); t.act(0, '0.0>f'); assert.equal(t.result.points[0], 260 - 52); assert.deepEqual(t.totals, [181]); assert.deepEqual(t.result.winners, [0]); assert.equal(t.result.pay, 36);
  t.nextRound(); t.act(0, 'aufgeben'); assert.deepEqual(t.totals, [181 - 52]); assert.ok(t.over); assert.equal(t.result.pay, 26);
  assert.equal(cleanOptions(manifest, { wertung: 'vegas', zeit: true }).zeit, false); assert.equal(newTable({ wertung: 'punkte', spiele: 10 }).rounds, 1);
  const two = newTable({ wertung: 'vegas', art: 'doppelt' }); two.act(0, 'aufgeben'); assert.equal(two.result.points[0], -104);
});

test('Auf Zeit: Jede Sekunde unter zehn Minuten zählt, die Uhr läuft nur beim Spielen', async () => {
  const win = (ms) => { const t = newTable({ zeit: true }); const s = setup(t, { reihen: ['|DK'], ablage: 'HK SK CK DQ' }); s.moves = 99; t.time = ms; t.act(0, '0.0>f'); return t; };
  assert.equal(win(95400).result.points[0], 520 + 105 + 300 + (600 - 95)); assert.equal(win(95400).result.lines.at(-1).label.de, 'Zeit 1:35'); assert.equal(win(700000).result.points[0], 520 + 105 + 300);
  assert.ok(win(1000).view(0).facts.some((f) => f.clock));
  const t = newTable({ zeit: true }); const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }); const runner = new Runner({ table: t, seats: [{ kind: 'human' }] }); runner.start();
  await wait(60); runner.act(0, 'geben'); const a = t.time; assert.ok(a >= 50 && t.state.time === a); runner.halt(true); const b = t.time; await wait(120); runner.halt(false); assert.ok(t.time - b < 40, 'im Menü steht die Uhr'); await wait(30); runner.act(0, 'geben'); assert.ok(t.time >= b + 20 && t.time < b + 110); runner.stop();
  assert.equal(Table.restore(t.snapshot(), { game, manifest }).time, t.time);
});

test('Anlegen: gleiche Farbe, andere Farbzeichen, dasselbe Farbzeichen', () => {
  const reihen = ['|H7', '|H8', '|D8', '|S8']; const goals = (anlegen) => { const t = newTable({ anlegen }); setup(t, { reihen }); return actions(t).filter((x) => x.startsWith('0.0>')); };
  assert.deepEqual(goals('wechsel'), ['0.0>3']); assert.deepEqual(goals('farbe'), ['0.0>1', '0.0>2']); assert.deepEqual(goals('andere'), ['0.0>2', '0.0>3']); assert.deepEqual(goals('zeichen'), ['0.0>1']);
});

test('Leere Reihe für jede Karte, nichts zurückholen, nur ganze Folgen', () => {
  const s = { reihen: ['|', '|SK HQ CJ', 'D4|S5', '|C4'], ablage: 'H3' };
  const plain = newTable(); setup(plain, s); const any = newTable({ leer: true }); setup(any, s);
  assert.ok(!actions(plain).includes('2.0>0') && actions(any).includes('2.0>0') && actions(any).includes('1.2>0')); assert.ok(!actions(any).includes('3.0>0'), 'nicht von leer nach leer');
  assert.ok(actions(plain).includes('fH.0>3')); const fixed = newTable({ fest: true }); setup(fixed, s); assert.ok(!actions(fixed).some((x) => x.startsWith('f')));
  const run = { reihen: ['|SK HQ CJ', '|DQ', '|SK', '|HT'] }; const free = newTable(); setup(free, run); const whole = newTable({ ganz: true }); setup(whole, run);
  assert.ok(actions(free).includes('0.2>1') && actions(free).includes('0.1>2')); assert.ok(!actions(whole).some((x) => x.startsWith('0.'))); assert.ok(actions(whole).includes('3.0>0') && actions(whole).includes('1.0>2')); assert.match(whole.view(0).board.why['CJ.0'].de, /ganze Folge/);
});

test('Neun Reihen und zwei Kartenspiele', () => {
  const nine = newTable({ art: 'neun' }).state; assert.equal(nine.cols.length, 9); assert.equal(nine.talon.length, 7); assert.equal(new Set(cards(nine)).size, 52); assert.equal(nine.hidden, 36);
  const t = newTable({ art: 'doppelt' }); assert.equal(t.state.talon.length, 59); assert.equal(new Set(cards(t.state)).size, 104); assert.equal(t.view(0).zones.filter((z) => z.home).length, 8);
  setup(t, { reihen: ['|H2.0', '|H2.1', '|H3.1'], ablage: 'HA H2:A' });
  t.act(0, '0.0>f'); assert.equal(t.state.found.H.length, 2); t.act(0, '1.0>f'); assert.equal(t.state.found.H2.length, 2, 'die zweite Zwei geht auf die zweite Ablage'); t.act(0, '2.0>f'); assert.equal(t.state.found.H.length, 3);
  t.act(0, 'zurueck'); t.act(0, 'zurueck'); assert.deepEqual([t.state.found.H.length, t.state.found.H2.length], [2, 1]);
});

test('Offene Karten: Was passend liegt, zieht zusammen um, Zurück legt alles wieder hin', () => {
  const t = newTable({ offen: 'reihen' }); const s = setup(t, { reihen: ['C2 D9 S8|H4', '|S5', '|HT'], stapel: 'SA', pos: 1 }); s.unseen = 0; const before = clone(s.cols);
  assert.ok(t.view(0).zones.find((z) => z.id === 't0').cards.every((c) => c.face)); t.act(0, '0.0>1');
  assert.deepEqual([t.state.cols[0].down, t.state.cols[0].up], [ids('C2'), ids('D9 S8')], 'die Neun mit der Acht ist schon eine Folge'); t.act(0, 'zurueck'); assert.deepEqual(t.state.cols, before);
  const all = newTable({ offen: 'alles' }, 4); const shown = all.view(0).zones.filter((z) => z.id.startsWith('vor')).flatMap((z) => z.cards.map((c) => c.id)); assert.deepEqual(shown, all.state.talon); assert.equal(all.state.unseen, 0); assert.deepEqual(game.determinize(all.state, 0, makeRng(3)), all.state);
  const some = newTable({ offen: 'reihen' }, 4); const guess = game.determinize(some.state, 0, makeRng(3)); assert.deepEqual(guess.cols, some.state.cols); assert.notDeepEqual(guess.talon, some.state.talon);
});

test('Lösbar gegeben heißt lösbar: Der Tipp gewinnt auch mit Hausregeln, ohne je zurückzugehen', () => {
  const sets = [{ ziehen: 321 }, { durchgaenge: 3, ziehen: 3 }, { durchgaenge: 1 }, { anlegen: 'farbe', ganz: true }, { anlegen: 'zeichen' }, { anlegen: 'andere', durchgaenge: 2 }, { leer: true, ziehen: 3 }, { art: 'neun', offen: 'alles' }, { art: 'doppelt' }, { art: 'doppelt', durchgaenge: 3, offen: 'reihen' }];
  for (const options of sets) for (let seed = 1; seed <= 2; seed++) { const t = newTable({ ...options, loesbar: true }, seed); assert.ok(t.state.sure, JSON.stringify(options)); solveAll(t); assert.ok(t.state.won, `${JSON.stringify(options)} ${seed}`); }
});

test('Vegas ohne sicheren Weg: Der Tipp legt erst alles ab und rechnet dann ab', () => {
  const t = newTable({ wertung: 'vegas', durchgaenge: 1 }); setup(t, { reihen: ['S9 D4|H3', '|S3', '|C9'], ablage: 'H2 S2' }); const brain = makeBrain(kit); const rng = makeRng(2); let n = 0;
  while (!t.roundOver && n++ < 40) t.act(0, think(t, 0, brain, 3, rng)); assert.ok(t.roundOver); assert.equal(t.state.found.H.length + t.state.found.S.length, 6); assert.equal(t.result.points[0], 30 - 52);
});

test('Zurück führt mit allen Hausregeln genau zum Anfang', () => {
  const rng = makeRng(9);
  for (let seed = 1; seed <= 40; seed++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable({ ...options, loesbar: false }, seed); const before = clone(t.state);
    for (let n = 0; n < 90 && !t.roundOver; n++) { const l = t.legal(0).filter((a) => !a.confirm && !['zurueck', 'fertig'].includes(a.id)); if (!l.length) break; t.act(0, rng.pick(l).id); assert.equal(new Set(cards(t.state)).size, options.art === 'doppelt' ? 104 : 52); }
    if (t.roundOver) continue; while (t.state.log.length) t.act(0, 'zurueck'); for (const k of ['cols', 'talon', 'found', 'pos', 'passes']) assert.deepEqual(t.state[k], before[k], `${k}, ${JSON.stringify(options)}`);
  }
});

test('Auf Zeit gegen den Server: Die Uhr läuft beim Partieteil mit und ruht, solange niemand verbunden ist', async () => {
  const { Match } = await import('../server/match.js'); let now = 1e6; const clock = { now: () => now, setTimeout: () => ({}), clearTimeout() {} }; let last = null;
  const m = new Match({ pack: { game, manifest }, options: { zeit: true, loesbar: false }, rounds: 1, seats: [{ playerId: 'a' }], spare: { level: 1 }, clock, pace: 1, times: {}, think: async () => null, on: { send: (seat, msg) => { last = JSON.parse(JSON.stringify(msg)); }, seats() {}, done() {}, crash: (e) => { throw e; } } });
  m.start(); now += 7000; m.act(0, m.seq, 'geben'); assert.equal(m.table.time, 7000); assert.equal(m.table.state.time, 7000); assert.equal(last.view.table.time, 7000);
  m._pause(); now += 60000; m._resume(0); now += 3000; m.act(0, m.seq, 'geben'); assert.equal(m.table.time, 10000); m.stop();
});
