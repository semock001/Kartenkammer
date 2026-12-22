/* Regeln von FreeCell: Geben nach Nummer, Zellen, Folgen, Zurücknehmen, Löser, Punkte. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, cleanOptions, withoutOnce } from '../core/runtime.js';
import makeGame from '../packs/games/freecell/game.js';
import makeBrain from '../packs/games/freecell/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/freecell/paket.json', import.meta.url)));
const game = makeGame(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options: { sicher: false, ...options }, seed });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const cards = (s) => [...s.cells.filter(Boolean), ...Object.values(s.found).flat(), ...s.cols.flat()];
const actions = (table) => table.legal(0).map((a) => a.id);
function setup(table, { reihen = [], zellen = '', ablage = '' }) {
  const s = table.state; const cells = zellen.split(' ').filter(Boolean);
  s.cols = Array.from({ length: 8 }, (_, k) => ids(reihen[k] || ''));
  s.cells = Array.from({ length: s.size }, (_, k) => (cells[k] && cells[k] !== '-' ? `${cells[k]}.0` : null));
  s.found = { C: [], H: [], S: [], D: [] };
  for (const f of ablage.split(' ').filter(Boolean)) s.found[f[0]] = 'A23456789TJQK'.slice(0, 'A23456789TJQK'.indexOf(f[1]) + 1).split('').map((r) => `${f[0]}${r}.0`);
  s.log = []; return s;
}

test('Geben: Die Nummern 1 und 617 ergeben die bekannten Karten', () => {
  const rows = (n) => { const cols = game.dealt(n); return Array.from({ length: 7 }, (_, r) => cols.map((c) => c[r]).filter(Boolean).map((c) => c[1] + c[0]).join(' ')); };
  assert.deepEqual(rows(1), ['JD 2D 9H JC 5D 7H 7C 5H', 'KD KC 9S 5S AD QC KH 3H', '2S KS 9D QD JS AS AH 3C', '4C 5C TS QH 4H AC 4D 7S', '3S TD 4S TH 8H 2C JH 7D', '6D 8S 8D QS 6C 3D 8C TC', '6S 9C 2H 6H']);
  assert.equal(rows(617)[0], '7D AD 5C 3S 5S 8C 2D AH');
  const s = newTable().state;
  assert.deepEqual(s.cols.map((c) => c.length), [7, 7, 7, 7, 6, 6, 6, 6]);
  assert.equal(new Set(cards(s)).size, 52);
});

test('Reihen und Zellen: abwechselnd absteigend, jede Karte in die leere Reihe', () => {
  const table = newTable(); setup(table, { reihen: ['SK H7', 'C8', 'D8', 'S6', ''], zellen: 'D7' });
  const a = actions(table);
  assert.ok(a.includes('t0.1>t1') && !a.includes('t0.1>t2'), 'rote 7 nur auf die schwarze 8');
  assert.ok(a.includes('t3.0>t0'));
  assert.ok(a.includes('z0.0>t1') && a.includes('z0.0>t4'));
  assert.ok(a.includes('t0.1>t4') && !a.includes('t1.0>t4'), 'eine einzelne Karte wandert nicht von leer nach leer');
  const first = table.legal(0).find((x) => x.card === 'H7.0');
  assert.equal(first.id, 't0.1>t1', 'Antippen legt zuerst an');
  const d8 = table.legal(0).filter((x) => x.card === 'D8.0');
  assert.deepEqual(d8.filter((x) => !x.drag).map((x) => x.id), ['t2.0>z1'], 'sonst in die erste freie Zelle');
  assert.deepEqual(d8.filter((x) => x.drag).map((x) => x.zone), ['z2', 'z3'], 'ziehen darf man in jede');
  table.act(0, 't2.0>z1');
  assert.deepEqual(table.state.cells, ['D7.0', 'D8.0', null, null]);
});

test('Folgen am Stück: Zellen zählen eins dazu, leere Reihen verdoppeln', () => {
  const run = 'H9 S8 D7 C6 H5'; const goal = 'ST';
  const can = (reihen, zellen, size = 4) => { const t = newTable({ zellen: size }); setup(t, { reihen, zellen }); return actions(t); };
  const full = ['CQ', 'CK', 'SQ', 'SK', 'HK', 'DK'];
  assert.ok(can([run, goal, ...full], '').includes('t0.0>t1'), 'vier freie Zellen: fünf Karten');
  assert.ok(!can([run, goal, ...full], 'HA').includes('t0.0>t1'), 'drei freie Zellen: nur vier');
  assert.ok(can([run, goal, ...full.slice(1)], 'HA DA').includes('t0.0>t1'), 'zwei Zellen und eine leere Reihe: sechs');
  const into = can([`S2 ${run}`, 'C2', ...full.slice(1)], 'HA DA S3');
  assert.ok(into.includes('t0.4>t7') && !into.includes('t0.3>t7'), 'in die leere Reihe selbst nur die Hälfte');
  assert.ok(!can(['H9 S8 D7 C6 C5', goal, ...full], '').includes('t0.0>t1'), 'keine Folge, kein Umzug');
});

test('Ablage: vom Ass aufwärts, aus Reihe und Zelle', () => {
  const table = newTable(); setup(table, { reihen: ['HK H3', 'S2'], zellen: 'DA', ablage: 'H2' });
  assert.ok(['t0.1>f', 'z0.0>f'].every((x) => actions(table).includes(x)) && !actions(table).includes('t1.0>f'));
  table.act(0, 't0.1>f'); table.act(0, 'z0.0>f');
  assert.deepEqual([table.state.found.H.length, table.state.found.D.length], [3, 1]);
  assert.ok(!table.legal(0).some((a) => a.card === 'H3.0'), 'von der Ablage geht es nur mit Zurück');
});

test('Zurück führt nach beliebig vielen Zügen genau zum Anfang, Von vorn auch', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const table = newTable({ zellen: 2 + (seed % 3) }, seed); const rng = makeRng(seed); const before = clone(table.state);
    for (let n = 0; n < 120; n++) { const l = table.legal(0).filter((a) => a.card); if (!l.length) break; table.act(0, rng.pick(l).id); assert.equal(new Set(cards(table.state)).size, 52); }
    const { moves } = table.state; const undo = clone(table.state.log.length);
    for (let n = 0; n < undo; n++) table.act(0, 'zurueck');
    for (const k of ['cols', 'cells', 'found', 'log']) assert.deepEqual(table.state[k], before[k], `${k}, Startwert ${seed}`);
    assert.equal(table.state.moves, moves + undo);
    table.act(0, table.legal(0)[0].id); table.act(0, 'neu'); assert.deepEqual(table.state.cols, before.cols);
  }
});

test('Der Tippgeber führt sicher zum Gewinn, auch mit drei und zwei Zellen', () => {
  for (const zellen of [4, 3, 2]) for (let seed = 1; seed <= 8; seed++) {
    const table = newTable({ zellen }, seed); const rng = makeRng(1); const brain = makeBrain(kit);
    for (let n = 0; n < 400 && !table.over; n++) { if (table.auto()) { table.runAuto(); continue; } const id = think(table, 0, brain, 3, rng); assert.ok(id !== 'zurueck' && id !== 'aufgeben', `${zellen} Zellen, Startwert ${seed}`); assert.ok(game.explain(table.state, 0, id)); table.act(0, id); }
    assert.ok(table.state.won); assert.deepEqual(table.result.winners, [0]);
  }
});

test('Mit sicherem Ablegen: keine Extrazüge, der Tipp bleibt auf seinem Weg, Zurück nimmt alles auf einmal', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const table = newTable({ sicher: true }, seed); const rng = makeRng(1); const brain = makeBrain(kit); let flows = 0; let taps = 0;
    while (!table.over && taps < 400) {
      if (table.auto()) { flows += table.auto().id === 'sicher'; table.runAuto(); continue; }
      const before = clone(table.state); const id = think(table, 0, brain, 3, rng); assert.ok(id !== 'zurueck' && id !== 'neu' && id !== 'aufgeben'); table.act(0, id); if (id === 'fertig') continue; taps += 1;
      while (table.auto()?.id === 'sicher') { flows += 1; table.runAuto(); } assert.equal(table.state.moves, taps);
      if (table.over || table.auto()) continue;
      table.act(0, 'zurueck'); taps += 1; for (const k of ['cols', 'cells', 'found', 'log']) assert.deepEqual(table.state[k], before[k]); assert.ok(!table.auto(), 'nach Zurück bleibt alles liegen');
      table.act(0, id); taps += 1; while (table.auto()?.id === 'sicher') table.runAuto();
    }
    assert.ok(table.state.won, `Startwert ${seed}`); assert.ok(flows > 0);
  }
  const t = newTable({ sicher: true }); setup(t, { reihen: ['H3 CK', 'C2 CA S2 DK', 'CQ'], ablage: 'H2 D2 SA' }); t.act(0, 't0.1>t3');
  assert.equal(t.auto(), null); assert.equal(t.state.found.H.length, 2, 'auf die Herz-3 muss vielleicht noch die Kreuz-2'); t.act(0, 't1.3>t4');
  while (t.auto()) t.runAuto(); assert.deepEqual([t.state.found.S.length, t.state.found.C.length], [2, 2], 'Zweien und Asse gehen immer');
  assert.equal(t.state.found.H.length, 3, 'jetzt ist auch die Herz-3 frei');
});

test('Nummer wählen: genau dieses Spiel, unlösbare werden nicht als lösbar ausgegeben', () => {
  const t = newTable({ nummer: 617 }); assert.equal(t.state.deal, 617); assert.deepEqual(t.state.cols, game.dealt(617)); assert.equal(t.state.sure, true);
  const no = newTable({ nummer: 11982 }); assert.equal(no.state.sure, false); no.act(0, 'aufgeben'); assert.deepEqual(no.result.notes, []);
  for (const bad of [0, -5, 1.5, '617', 1e7]) { assert.equal(cleanOptions(manifest, { nummer: bad }).nummer, 0, String(bad)); }
  assert.deepEqual(withoutOnce(manifest, { zellen: 3, nummer: 617, sicher: false }), { zellen: 3, nummer: 0, sicher: false });
});

test('Verfahren: der Tipp nennt, wie weit es zurückgeht, und warum eine Karte nicht geht', () => {
  const t = newTable({ zellen: 2 }, 3); const rng = makeRng(5);
  for (let n = 0; n < 60; n++) { const l = t.legal(0).filter((a) => a.card && a.zone !== 'f'); if (!l.length) break; t.act(0, rng.pick(l).id); }
  const k = game.wayBack(clone(t.state)); assert.ok(k > 0 && k <= t.state.log.length);
  if (k > 1) assert.match(game.explain(t.state, 0, 'zurueck').de, new RegExp(`nach ${k} Zügen`));
  const w = newTable(); setup(w, { reihen: ['H9 S8 D7', 'CT', 'C2', 'S2', 'S3', 'S4', 'S5', 'H4 CK'], zellen: 'HA DA CA' });
  const { why } = w.view(0).board; assert.match(why['H9.0'].de, /3 Karten.*für 2/); assert.match(why['H4.0'].de, /Folge/); assert.equal(why['D7.0'], undefined);
});

test('Alles ablegen erscheint, sobald der Rest von selbst aufgeht', () => {
  const table = newTable(); setup(table, { reihen: ['SK HQ', 'HK SQ', 'DK', 'CK DQ'], zellen: 'CQ', ablage: 'HJ SJ DJ CJ' });
  assert.ok(actions(table).includes('fertig')); table.act(0, 'fertig');
  assert.deepEqual(table.turns(), []); while (!table.over) table.runAuto();
  assert.ok(table.state.won);
  setup(table, { reihen: ['HQ SK'], ablage: 'HJ SQ' }); table.state.over = false; table.state.auto = false; table.state.won = false;
  assert.ok(!actions(table).includes('fertig'), 'es fehlen noch Karten');
});

test('Punkte, Abrechnung und Sackgasse', () => {
  const table = newTable({ zellen: 3 }); const s = setup(table, { reihen: ['DK'], ablage: 'HK SK CK DQ' }); s.moves = 99;
  table.act(0, 't0.0>f');
  assert.equal(table.result.points[0], Math.round((520 + 300) * 1.25)); assert.equal(table.result.pay, 40);
  const stuck = newTable(); setup(stuck, { reihen: ['CK', 'CQ', 'CJ', 'CT', 'C9', 'C8', 'C7', 'C6'], zellen: 'S9 S8 S7 S6' });
  assert.deepEqual(actions(stuck), ['aufgeben']); assert.match(stuck.view(0).prompt.de, /Kein Zug mehr/);
  stuck.act(0, 'aufgeben'); assert.deepEqual(stuck.result.winners, []);
});
