/* Hausregeln von Pyramide: Deckel, Zelle, zwei offene Karten, alles muss weg, drei Karten, Reihen, Durchgänge, Giza. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone } from '../core/runtime.js';
import makeGame from '../packs/games/pyramide/game.js';
import makeBrain from '../packs/games/pyramide/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/pyramide/paket.json', import.meta.url)));
const game = makeGame(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 1, options: { loesbar: false, ...options }, seed });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const cards = (s) => [...s.pyr.filter(Boolean), ...s.talon, ...(s.side || []).flat(), ...(s.cell ? [s.cell] : []), ...s.gone];
const actions = (table) => table.legal(0).map((a) => a.id);
function setup(table, plaetze, stapel = '', pos = 0, pass = 1) {
  const s = table.state; s.pyr = s.pyr.map((_, k) => (plaetze[k] ? `${plaetze[k]}.0` : null)); if (s.side) s.side = s.side.map((_, k) => ids(stapel.split('|')[k] || '')); else s.talon = ids(stapel);
  Object.assign(s, { pos, pass, gone: [], log: [], sure: false, unseen: 0 }); if ('cell' in s) s.cell = null; return s;
}

test('Vorgabe: keine Hausregel im Zustand, ältere Spielstände laufen weiter', () => {
  const t = newTable(); for (const k of ['rules', 'side', 'cell', 'rows', 'giza']) assert.equal(t.state[k], undefined, k); assert.equal(t.state.unseen, 24); assert.equal(t.view(0).zones.length, 31);
});

test('Karte und Deckel: Liegt nur noch der Partner darauf, gehen beide zusammen', () => {
  const place = { 0: 'H8', 1: 'S5' }; const no = newTable(); setup(no, place); assert.ok(!actions(no).some((x) => x.includes('+'))); assert.ok(game.hopeless(no.state));
  const t = newTable({ deckel: true }); setup(t, place); assert.ok(actions(t).includes('p1+p0') && actions(t).includes('p0+p1')); assert.ok(!game.hopeless(t.state)); assert.deepEqual(game.solve(t.state, 100), [['p1', 'p0']]);
  setup(t, { 0: 'H8', 1: 'S5', 2: 'D3' }); assert.ok(!actions(t).some((x) => x.includes('p0')), 'zwei Karten darauf sind zu viel'); setup(t, place); t.act(0, 'p0+p1'); assert.ok(t.state.won); assert.equal(t.result.points[0], 280 + 496);
});

test('Freie Zelle: Eine Karte darf warten, am Ende muss die Zelle leer sein', () => {
  const t = newTable({ zelle: true }); setup(t, { 0: 'H8', 1: 'S5' }); const a = t.legal(0); assert.equal(a.find((x) => x.id === 'p1>z').zone, 'zelle'); assert.ok(!game.hopeless(t.state));
  t.act(0, 'p1>z'); assert.equal(t.state.cell, 'S5.0'); assert.ok(!actions(t).some((x) => x.endsWith('>z')), 'die Zelle ist voll'); assert.ok(actions(t).includes('p0+z') && actions(t).includes('z+p0')); t.act(0, 'zurueck'); assert.deepEqual([t.state.cell, t.state.pyr[1]], [null, 'S5.0']);
  t.act(0, 'p1>z'); t.act(0, 'p0+z'); assert.ok(t.state.won);
  const w = newTable({ zelle: true }); setup(w, { 0: 'H5', 1: 'CK' }, 'C5 D8 S8', 3); assert.ok(!actions(w).includes('p1>z'), 'ein König braucht keine Zelle'); w.act(0, 'w>z'); w.act(0, 'p1'); w.act(0, 'p0+w'); assert.ok(!w.state.won, 'in der Zelle wartet noch die Acht'); assert.match(w.view(0).prompt.de, /Karte aus der Zelle/); w.act(0, 'w+z'); assert.ok(w.state.won);
});

test('Zwei offene Karten am Stapel: Die nächste Karte ist spielbar, auch mit der offenen zusammen', () => {
  const t = newTable({ zwei: true }); const s = setup(t, { 0: 'H8' }, 'C5 S2 HJ D5'); assert.equal(t.view(0).zones.find((z) => z.id === 'naechste').cards[0].face, 'C5'); assert.equal(t.view(0).zones.find((z) => z.id === 'stapel').count, 3); assert.ok(actions(t).includes('p0+s'));
  t.act(0, 'geben'); t.act(0, 'geben'); assert.ok(actions(t).includes('w+s')); t.act(0, 'w+s'); assert.deepEqual([s.talon, s.pos], [ids('C5 D5'), 1]); assert.ok(actions(t).includes('p0+w') && actions(t).includes('p0+s')); t.act(0, 'zurueck'); assert.deepEqual([s.talon, s.pos], [ids('C5 S2 HJ D5'), 2]);
  const fresh = newTable({ zwei: true }, 4); assert.equal(fresh.state.unseen, 23); const shown = JSON.stringify(fresh.view(0)); assert.ok(shown.includes(fresh.state.talon[0])); for (const id of fresh.state.talon.slice(1)) assert.ok(!shown.includes(id));
});

test('Alles muss weg: Gewonnen ist erst, wenn auch der Stapel leer ist, alle Karten zählen', () => {
  const t = newTable({ alles: true }); setup(t, { 0: 'H8' }, 'C5 CK', 2); t.act(0, 'w'); t.act(0, 'p0+w'); assert.ok(t.state.won); assert.equal(t.result.points[0], Math.round((30 + 492) * 1.5)); assert.equal(t.result.pay, 35);
  const no = newTable({ alles: true }); setup(no, { 0: 'H8' }, 'C5 S2', 1); no.act(0, 'p0+w'); assert.ok(!no.roundOver); assert.match(no.view(0).prompt.de, /Noch eine Karte übrig/);
});

test('Drei Karten auf einmal, beliebig viele Durchgänge', () => {
  const t = newTable({ ziehen: 3, runden: 0 }); setup(t, { 0: 'H8' }, 'C5 S2 HJ D4 C3'); const at = []; for (let n = 0; n < 9; n++) { t.act(0, 'geben'); at.push([t.state.pos, t.state.pass]); } assert.deepEqual(at.slice(0, 4), [[3, 1], [5, 1], [0, 2], [3, 2]]); assert.equal(t.state.pass, 4); assert.ok(actions(t).includes('geben'));
  const w = newTable({ runden: 0 }); setup(w, { 0: 'HK' }).pass = 9; w.state.moves = 49; w.act(0, 'p0'); assert.equal(w.result.points[0], Math.round((280 + 300) * 0.75)); assert.equal(w.result.pay, 12);
});

test('Fünf, sechs oder acht Reihen', () => {
  for (const [reihen, size] of [[5, 15], [6, 21], [8, 36]]) { const t = newTable({ reihen }); assert.equal(t.state.pyr.length, size); assert.equal(t.state.talon.length, 52 - size); assert.equal(new Set(cards(t.state)).size, 52); const free = t.view(0).zones.filter((z) => /^p\d/.test(z.id) && !z.cards[0].dim).length; assert.equal(free, reihen, 'nur die unterste Reihe ist frei'); }
  const t = newTable({ reihen: 5 }); setup(t, { 0: 'HK' }).moves = 49; t.act(0, 'p0'); assert.equal(t.result.points[0], 150 + 300);
});

test('Giza: acht offene Dreierreihen statt eines Stapels', () => {
  const t = newTable({ art: 'giza' }); const s = t.state; assert.deepEqual(s.side.map((c) => c.length), Array(8).fill(3)); assert.equal(s.talon.length, 0); assert.ok(!actions(t).includes('geben')); assert.equal(new Set(cards(s)).size, 52); assert.ok(t.view(0).zones.filter((z) => z.id[0] === 'g').every((z) => z.cards.every((c) => c.face)));
  setup(t, { 0: 'H8' }, 'C5 S2|HJ|CK'); const a = actions(t); assert.ok(a.includes('g0+g1') && a.includes('g2') && !a.includes('p0+g0')); t.act(0, 'g0+g1'); assert.ok(actions(t).includes('p0+g0')); t.act(0, 'zurueck'); assert.deepEqual(s.side.slice(0, 2), [ids('C5 S2'), ids('HJ')]); t.act(0, 'g0+g1'); t.act(0, 'p0+g0'); assert.ok(t.state.won, 'der König in der Reihe darf liegen bleiben'); assert.equal(t.result.pay, 30); assert.deepEqual(t.result.feats, [['giza']]);
});

test('Lösbar gegeben heißt lösbar: Der Tipp gewinnt mit jeder Hausregel, ohne je zurückzugehen', () => {
  const sets = [{ art: 'giza' }, { art: 'giza', zelle: true, alles: true }, { deckel: true, runden: 2 }, { zelle: true, runden: 1 }, { zwei: true, alles: true }, { alles: true }, { ziehen: 3 }, { reihen: 5, runden: 1 }, { reihen: 6, runden: 0 }, { reihen: 8, deckel: true }];
  for (const options of sets) for (let seed = 1; seed <= 4; seed++) {
    const t = newTable({ ...options, loesbar: true }, seed); assert.ok(t.state.sure, JSON.stringify(options)); const brain = makeBrain(kit);
    for (let n = 0; n < 250 && !t.over; n++) { const id = think(t, 0, brain, 3, makeRng(1)); assert.ok(!['zurueck', 'neu', 'aufgeben'].includes(id), `${JSON.stringify(options)}: ${id}`); const why = game.explain(t.state, 0, id); assert.ok(why.de && why.en); t.act(0, id); } assert.ok(t.state.won, `${JSON.stringify(options)} ${seed}`);
  }
});

test('Der neue Löser findet mit den üblichen Regeln dasselbe wie der alte', () => {
  for (let seed = 1; seed <= 25; seed++) { const s = newTable({}, seed).state; const old = !!game.solve(s, 20000); const same = !!game.solve({ ...clone(s), rules: {} }, 20000); assert.equal(same, old, `Startwert ${seed}`); }
});

test('Zurück führt mit allen Hausregeln genau zum Anfang', () => {
  const rng = makeRng(9);
  for (let seed = 1; seed <= 60; seed++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable({ ...options, loesbar: false }, seed); const before = clone(t.state);
    for (let n = 0; n < 90 && !t.over; n++) { const l = t.legal(0).filter((a) => a.card || a.id === 'geben'); if (!l.length) break; t.act(0, rng.pick(l).id); assert.equal(new Set(cards(t.state)).size, 52); }
    if (t.over) continue; while (t.state.log.length) t.act(0, 'zurueck'); for (const k of ['pyr', 'talon', 'side', 'cell', 'pos', 'pass', 'gone']) assert.deepEqual(t.state[k], before[k], `${k}, ${JSON.stringify(options)}`);
  }
});
