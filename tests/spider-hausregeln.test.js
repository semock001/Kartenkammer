/* Hausregeln von Spider: kleines Spider, Skorpion, gemischte Folgen, Geben trotz leerer Reihe, selbst abräumen, alles offen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/spider/game.js';
import makeBrain from '../packs/games/spider/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/spider/paket.json', import.meta.url)));
const game = makeGame(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options: { loesbar: false, ...options }, seed });
const actions = (table) => table.legal(0).map((a) => a.id);
const cards = (s) => [...s.stock, ...s.done.flat(), ...s.cols.flatMap((c) => [...c.down, ...c.up])];
const RUN = 'K Q J T 9 8 7 6 5 4 3 2 A'.split(' '); const run = (suit, from = 0, to = 13) => RUN.slice(from, to).map((r) => suit + r).join(' ');
let copy = 0; const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.${copy++}`); const faces = (list) => list.map(kit.face).join(' ');
function setup(table, reihen, stock = '', done = 0) {
  copy = 0; const s = table.state; s.cols = s.cols.map((_, k) => { const [down, up] = (reihen[k] || '|').split('|'); return { down: ids(down), up: ids(up) }; });
  Object.assign(s, { stock: ids(stock), log: [], sure: false, done: Array.from({ length: done }, (_, n) => RUN.map((r) => `S${r}.${50 + n}`)) }); return s;
}
const KS = Array(10).fill('|SK');

test('Vorgabe: keine Hausregel im Zustand, ältere Spielstände laufen weiter', () => {
  const t = newTable(); assert.equal(t.state.rules, undefined); assert.equal(t.state.art, undefined);
  const s = setup(t, KS); s.cols[0].up = ids('S5'); s.stock = []; s.log = [['g']]; s.cols.forEach((c) => c.up.push(...ids('S2'))); t.act(0, 'zurueck'); assert.equal(s.stock.length, 10, 'der alte Eintrag fürs Geben heißt zehn Karten');
  assert.equal(cleanOptions(manifest, { art: 'spider', jede: true, loesbar: false }).loesbar, true);
});

test('Gemischte Folgen: rot mit rot oder alles, fertig ist nur eine reine Folge', () => {
  const reihen = ['|H9 D8 S7', '|CT', '|D8', ...KS.slice(3)]; const can = (bewegen) => { const t = newTable({ farben: 4, bewegen }); setup(t, reihen); return actions(t).filter((x) => x.startsWith('0.')); };
  assert.deepEqual(can('zeichen'), ['0.2>2']); assert.deepEqual(can('farbe'), ['0.2>2']); assert.deepEqual(can('egal'), ['0.0>1', '0.2>2']);
  const t = newTable({ farben: 4, bewegen: 'farbe' }); setup(t, ['|H9 D8', '|CT', ...KS.slice(2)]); assert.ok(actions(t).includes('0.0>1'));
  const u = newTable({ farben: 4, bewegen: 'egal' }); setup(u, [`|${run('S', 0, 6)} ${run('C', 6, 12)}`, '|CA', ...KS.slice(2)]); u.act(0, '1.0>0'); assert.equal(u.auto(), null); assert.equal(u.state.done.length, 0);
});

test('Geben trotz leerer Reihe', () => {
  const stock = 'S2 S3 S4 S5 S6 S7 S8 S9 ST SJ'; const reihen = ['|S5 S4', ...KS.slice(1, 9), '|']; const no = newTable(); setup(no, reihen, stock); assert.ok(!actions(no).includes('geben'));
  const t = newTable({ luecken: true }); const before = clone(setup(t, reihen, stock).cols); t.act(0, 'geben'); assert.equal(faces(t.state.cols[9].up), 'S2'); assert.equal(faces(t.state.cols[0].up), 'S5 S4 SJ'); t.act(0, 'zurueck'); assert.deepEqual(t.state.cols, before); assert.equal(faces(t.state.stock), stock);
});

test('Fertige Folgen selbst abräumen: erst auf Wunsch, einzeln zurückzunehmen', () => {
  const t = newTable({ selbst: false, farben: 4 }); setup(t, [`D5|${run('S', 0, 12)}`, '|SA', '|H2', ...KS.slice(3)]); t.act(0, '1.0>0');
  assert.equal(t.auto(), null); assert.match(t.view(0).prompt.de, /Tipp den König an/); assert.equal(t.legal(0).find((a) => a.card === t.state.cols[0].up[0]).id, 'ab0', 'Antippen räumt ab'); assert.ok(actions(t).includes('0.12>2'), 'aufteilen geht noch');
  t.act(0, 'ab0'); assert.equal(t.state.done.length, 1); assert.equal(faces(t.state.cols[0].up), 'D5'); t.act(0, 'zurueck'); assert.deepEqual([t.state.done.length, t.state.cols[0].up.length, t.state.cols[0].down.length], [0, 13, 1]);
  const w = newTable({ selbst: false }); setup(w, [`|${run('S', 0, 12)}`, '|SA'], '', 7).moves = 98; w.act(0, '1.0>0'); assert.ok(!w.roundOver); w.act(0, 'ab0'); assert.ok(w.over); assert.equal(w.result.points[0], 800 + 400);
});

test('Kleines Spider: ein Kartenspiel, sieben Reihen, 24 Karten im Stapel', () => {
  const t = newTable({ art: 'klein', farben: 2 }, 3); const s = t.state; assert.deepEqual(s.cols.map((c) => c.down.length + c.up.length), [1, 2, 3, 4, 5, 6, 7]); assert.equal(s.stock.length, 24); assert.equal(new Set(cards(s)).size, 52); assert.deepEqual([...new Set(cards(s).map((c) => c[0]))].sort(), ['H', 'S']);
  const before = clone(s.cols); for (const left of [17, 10, 3, 0]) { t.act(0, 'geben'); while (t.auto()) t.runAuto(); assert.equal(s.stock.length, left); } assert.equal(s.cols[3].up.length + s.cols[3].down.length, 7, 'beim letzten Mal reicht es nur für drei Reihen'); while (s.log.length) t.act(0, 'zurueck'); assert.deepEqual(s.cols, before);
  const w = newTable({ art: 'klein', farben: 2 }); setup(w, [`|${run('S', 0, 12)}`, '|SA'], '', 3).moves = 59; w.act(0, '1.0>0'); w.runAuto(); assert.ok(w.over); assert.equal(w.result.points[0], (400 + 440) * 2); assert.equal(w.result.pay, 27); assert.deepEqual(w.result.feats, [['glatt']], 'die Siegel für Farben gibt es nur im großen Spider');
});

test('Skorpion: jede offene Karte wandert mit allem darauf, nur auf dieselbe Farbe, nur Könige ins Leere', () => {
  const t = newTable({ art: 'skorpion' }, 5); assert.deepEqual(t.state.cols.map((c) => c.down.length), [3, 3, 3, 3, 0, 0, 0]); assert.equal(t.state.stock.length, 3); assert.equal(new Set(cards(t.state)).size, 52);
  const reihen = ['D4|S9 H2 CK', '|HT ST', '|HT D9', '', '|C5 HK D3', '|H7', '|C2'];
  setup(t, reihen, 'SA SQ SJ'); assert.deepEqual(actions(t).filter((x) => x.includes('>')), ['0.0>1', '0.2>3', '4.1>3']); assert.match(t.view(0).board.why['HT.4'].de, /Herz-Bube/); assert.match(t.view(0).board.why['HT.4'].de, /passt nur/);
  t.act(0, '0.0>1'); assert.equal(faces(t.state.cols[1].up), 'HT ST S9 H2 CK'); assert.equal(faces(t.state.cols[0].up), 'D4'); assert.ok(actions(t).includes('4.2>0'));
  t.act(0, 'geben'); assert.deepEqual([faces(t.state.cols[0].up), faces(t.state.cols[1].up).slice(-2), faces(t.state.cols[2].up), t.state.stock.length], ['D4 SJ', 'SQ', 'HT D9 SA', 0]); t.act(0, 'zurueck'); assert.equal(faces(t.state.stock), 'SA SQ SJ');
  const wasp = newTable({ art: 'skorpion', jede: true }); setup(wasp, reihen); assert.ok(actions(wasp).includes('0.1>3') && actions(wasp).includes('4.2>3') && !actions(wasp).includes('5.0>3'));
});

test('Alles offen: Verdecktes ist lesbar, aber nicht beweglich', () => {
  const t = newTable({ offen: true }, 4); const z = t.view(0).zones.find((x) => x.id === 't0'); assert.equal(z.cards.length, 6); assert.ok(z.cards.every((c) => c.face) && z.cards[0].dim && !z.cards[5].dim);
  const deep = t.state.cols[0].down[0]; assert.ok(!t.legal(0).some((a) => a.card === deep)); assert.match(t.view(0).board.why[deep].de, /noch andere Karten/);
  const shut = JSON.stringify(newTable({ art: 'klein' }, 4).view(0)); for (const c of newTable({ art: 'klein' }, 4).state.cols.flatMap((x) => x.down)) assert.ok(!shut.includes(`"${c}"`));
});

test('Lösbar gegeben heißt lösbar: Der Tipp gewinnt, ohne je zurückzugehen', () => {
  for (const options of [{ art: 'skorpion' }, { art: 'skorpion', jede: true, selbst: false }, { art: 'klein' }, { art: 'klein', farben: 2, luecken: true }, { art: 'klein', farben: 4 }, { art: 'klein', farben: 4, bewegen: 'farbe', selbst: false }]) for (let seed = 1; seed <= (options.farben === 4 ? 1 : 3); seed++) {
    const t = newTable({ ...options, loesbar: true }, seed); assert.ok(t.state.sure, JSON.stringify(options)); const brain = makeBrain(kit);
    for (let n = 0; n < 400 && !t.roundOver; n++) { if (t.auto()) { t.runAuto(); continue; } const id = think(t, 0, brain, 3, makeRng(1)); assert.ok(!['zurueck', 'neu', 'aufgeben'].includes(id), `${JSON.stringify(options)} ${seed}: ${id}`); assert.ok(game.explain(t.state, 0, id)); t.act(0, id); }
    assert.ok(t.state.won, JSON.stringify(options));
  }
});

test('Verfahren: Der Tipp weiß, wie weit es zurückgeht, und findet von dort zum Gewinn', () => {
  const t = newTable({ art: 'skorpion', loesbar: true }, 2); const rng = makeRng(4); const brain = makeBrain(kit);
  for (let n = 0; n < 14; n++) { const l = t.legal(0).filter((a) => a.card || a.id === 'geben'); if (!l.length) break; t.act(0, rng.pick(l).id); while (t.auto()) t.runAuto(); }
  const k = game.wayBack(clone(t.state)); assert.ok(k > 0); if (k > 1) assert.match(game.explain(t.state, 0, 'zurueck').de, new RegExp(`nach ${k} Zügen`));
  for (let n = 0; n < 200 && !t.roundOver; n++) { if (t.auto()) t.runAuto(); else t.act(0, think(t, 0, brain, 3, rng)); } assert.ok(t.state.won);
});

test('Zurück führt mit allen Hausregeln genau zum Anfang', () => {
  const rng = makeRng(9);
  for (let seed = 1; seed <= 40; seed++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable({ ...options, loesbar: false }, seed); const before = clone(t.state); const all = cards(before).length;
    for (let n = 0; n < 120 && !t.roundOver; n++) { if (t.auto()) { t.runAuto(); continue; } const l = t.legal(0).filter((a) => !a.confirm && a.id !== 'zurueck'); if (!l.length) break; t.act(0, rng.pick(l).id); assert.equal(new Set(cards(t.state)).size, all); }
    while (t.auto()) t.runAuto(); if (t.roundOver) continue; while (t.state.log.length) t.act(0, 'zurueck'); for (const k of ['cols', 'stock', 'done']) assert.deepEqual(t.state[k], before[k], `${k}, ${JSON.stringify(options)}`);
  }
});
