/* Regeln von Hearts: Geben, Weitergeben, Bedienen, Herz sperren, Durchmarsch, Hausregeln, Punktziel, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/hearts/game.js';
import makeBrain from '../packs/games/hearts/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/hearts/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
/** Lage mitten im Spiel. won: Strafkarten, die schon verteilt sind. */
function setup(hands, { options = {}, turn = 0, count = 3, broken = false, won } = {}) {
  const table = newTable(hands.length, options); const s = table.state;
  Object.assign(s, { hands: hands.map(ids), phase: 'spiel', turn, trick: [], count, broken, won: (won || hands.map(() => '')).map(ids), voids: hands.map(() => ({})), known: hands.map(() => ({})), gone: [], wahl: hands.map(() => []) });
  return table;
}
const cards = (table, seat) => table.legal(seat).map((a) => a.card.slice(0, 2)).join(' ');
const go = (table, text) => { for (const c of ids(text)) table.act(table.turns()[0], `play:${c}`); while (!table.roundOver && table.auto()) table.runAuto(); };
const pass = (table) => { for (let i = 0; i < table.players; i++) { for (const c of table.state.hands[i].slice(0, 3)) table.act(i, `wahl:${c}`); table.act(i, 'geben'); } };

test('Geben: alle gleich viele Karten, zu dritt ohne Karo-Zwei, zu fünft auch ohne Kreuz-Zwei', () => {
  for (const [n, each] of [[3, 17], [4, 13], [5, 10]]) {
    const { state } = newTable(n); assert.deepEqual(state.hands.map((h) => h.length), Array(n).fill(each)); assert.equal(new Set(state.hands.flat()).size, n * each);
    assert.equal(state.hands.flat().includes('D2.0'), n === 4); assert.equal(state.hands.flat().includes('C2.0'), n < 5);
  }
});

test('Weitergeben: alle gleichzeitig, reihum in wechselnde Richtungen, dann eine Runde nicht', () => {
  const wohin = (n, weitergeben = 'reihum') => { const t = newTable(n, { weitergeben, ziel: 100 }); const out = []; for (let r = 1; r <= n + 2; r++) { t.round = r - 1; t._startRound(); out.push(t.state.weit); } return out.join(''); };
  assert.equal(wohin(4), '132013'); assert.equal(wohin(3), '12012'); assert.equal(wohin(5), '1423014'); assert.equal(wohin(4, 'links'), '111111'); assert.equal(wohin(4, 'nie'), '000000');
  const t = newTable(4); assert.deepEqual(t.turns(), [0, 1, 2, 3]); const before = t.state.hands.map((h) => h.slice()); pass(t);
  assert.equal(t.state.phase, 'start'); for (let i = 0; i < 4; i++) for (const c of before[i].slice(0, 3)) assert.ok(t.state.hands[(i + 1) % 4].includes(c), 'die Karten liegen links');
  assert.deepEqual(t.state.hands.map((h) => h.length), [13, 13, 13, 13]); assert.equal(t.view(1).zones[1].cards.filter((c) => c.mark).length, 3, 'neue Karten sind markiert');
  t.runAuto(); assert.equal(t.state.trick[0].card, 'C2.0', 'die Kreuz-Zwei fällt von selbst');
});

test('Bedienen ist Pflicht, die höchste Karte der Farbe nimmt den Stich', () => {
  const t = setup(['D5 C9', 'D9 DK SA', 'H3 C4', 'DT D2 H7'], { broken: true }); go(t, 'D5'); assert.equal(cards(t, 1), 'D9 DK');
  assert.deepEqual(t.view(1).why['SA.0'], { de: 'Du musst Karo bedienen', en: 'You must follow diamonds' }); go(t, 'D9 H3 DT'); assert.equal(t.state.turn, 3); assert.deepEqual(t.state.won[3], ['H3.0']); assert.ok(t.state.voids[2].D);
});

test('Herz ist gesperrt, bis eines gefallen ist. Mit Hausregel öffnet auch die Pik-Dame', () => {
  const lage = ['H5 H9 C3 D4', 'C5 C6 C7 H2', 'S8 SQ D7 D8', 'C9 CT CJ CK']; const t = setup(lage); assert.equal(cards(t, 0), 'C3 D4'); assert.match(t.view(0).why['H5.0'].de, /Herz/);
  assert.equal(cards(setup(lage, { options: { offen: true } }), 0), 'H5 H9 C3 D4'); assert.equal(cards(setup(['H5 H9', 'C5 C6', 'S8 SQ', 'C9 CT']), 0), 'H5 H9', 'wer nur Herz hat, darf');
  for (const dame of [false, true]) { const x = setup(lage, { options: { dame } }); go(x, 'C3 C5 SQ C9'); assert.equal(x.state.broken, dame); }
});

test('Im ersten Stich fallen keine Strafpunkte, außer jemand hat nichts anderes', () => {
  const lage = ['C2 C3', 'SQ H4 S5', 'H7 SQ', 'C9 CT']; const t = setup(lage, { count: 0 }); go(t, 'C2'); assert.equal(cards(t, 1), 'S5'); go(t, 'S5'); assert.equal(cards(t, 2), 'H7 SQ');
  const x = setup(lage, { count: 0, options: { erster: true } }); go(x, 'C2'); assert.equal(cards(x, 1), 'SQ H4 S5');
});

test('Abrechnung: Strafpunkte als Minus, die Runde endet, sobald alle verteilt sind', () => {
  const t = setup(['H2 C3', 'H5 C4', 'HK C5', 'SQ C6'], { broken: true, won: ['H3 H4', 'H6', '', 'H7 H8 H9 HT HJ HQ HA'] }); go(t, 'H2 H5 HK SQ');
  assert.ok(t.roundOver); assert.deepEqual(t.result.points, [-2, -1, -16, -7]); assert.deepEqual(t.result.winners, [1]); assert.equal(t.result.heads[2].de, '16 Strafpunkte'); assert.match(t.result.notes[0].de, /früher/); assert.equal(t.result.title.de, 'Pik-Dame: {s2}');
});

const REST = 'H3 H4 H5 H6 H7 H8 H9 HT HJ HQ HA';
test('Durchmarsch: alle anderen bekommen 26, oder es wird abgezogen', () => {
  for (const [durchmarsch, points] of [['andere', [0, -26, -26, -26]], ['selbst', [26, 0, 0, 0]]]) {
    const t = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { broken: true, options: { durchmarsch }, won: [REST, '', '', ''] }); go(t, 'HK H2 C7 SQ');
    assert.deepEqual(t.result.points.map((x) => x + 0), points); assert.deepEqual(t.result.winners, [0]); assert.equal(t.result.heads[0].de, 'Durchmarsch!');
  }
});

test('Karo-Bube und Schwarze Maria', () => {
  const t = setup(['HK DA', 'H2 D3', 'C7 DJ', 'SQ D4'], { broken: true, options: { karobube: true }, won: ['', REST, '', ''] }); go(t, 'HK H2 C7 SQ'); assert.ok(!t.roundOver, 'der Karo-Bube ist noch im Spiel');
  go(t, 'DA D3 DJ D4'); assert.deepEqual(t.result.points.map((x) => x + 0), [-5, -11, 0, 0]);
  const m = setup(['SA HK', 'SK H2', 'SQ C7', 'S2 C8'], { broken: true, options: { maria: true }, won: [REST, '', '', ''] }); go(m, 'SA SK SQ S2'); assert.equal(game.taken(m.state, 0), 41); go(m, 'HK H2 C7 C8'); assert.deepEqual(m.result.points.map((x) => x + 0), [0, -43, -43, -43]);
});

test('Partie: endet, wenn jemand das Punktziel erreicht, der Kleinste gewinnt. Genau getroffen halbiert', () => {
  const lauf = (totals, options) => { const t = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { broken: true, options, won: ['H3', 'H4', REST.replace('H3 H4 ', ''), ''] }); t.totals = totals.slice(); t.state.sum = totals.map((x) => 0 - x); go(t, 'HK H2 C7 SQ'); return t; };
  let t = lauf([-60, -40, -70, -20], {}); assert.deepEqual(t.totals, [-76, -41, -79, -20]); assert.ok(!t.over); t = lauf([-90, -40, -70, -20], {}); assert.ok(t.over);
  t = lauf([-90, -20, -70, -21], {}); assert.ok(!t.over, 'vorn gleichauf: noch eine Runde'); t = lauf([-84, -40, -70, -20], { genau: true }); assert.equal(t.totals[0], -50); assert.ok(!t.over);
  assert.ok(lauf([-84, -40, -70, -20], {}).over);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(5);
  for (const n of [3, 4, 5]) for (let seed = 1; seed < 9; seed++) {
    const t = newTable(n, {}, seed); let steps = 0;
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } const seat = t.turns()[0];
      if (steps++ % 3 === 0) for (let s = 0; s < n; s++) { const x = game.determinize(t.state, s, rng); assert.deepEqual(game.view(x, s), game.view(t.state, s)); x.hands.forEach((h, i) => { assert.equal(h.length, t.state.hands[i].length); if (i !== s) for (const c of h) assert.ok(!t.state.voids[i][c[0]], 'Farbe, die er nicht hat'); }); assert.deepEqual(x.hands.flat().sort(), t.state.hands.flat().sort()); }
      const l = t.legal(seat); t.act(seat, (l.find((a) => a.id === 'geben') || rng.pick(l)).id);
    }
  }
});

test('KI: gibt drei Karten weiter und spielt auf allen Stufen erlaubte Züge bis zum Ende', () => {
  for (const [n, options] of [[3, {}], [4, { karobube: true, maria: true }], [5, { erster: true, offen: true }]]) {
    const t = newTable(n, options, 7); const rng = makeRng(3); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, (s % 3) + 1, rng)); }
    assert.ok(t.result.points.length === n);
  }
});

const lab = brain._lab; Object.assign(lab.PROFI, { ms: 1e9, most: 60, rounds: 40 });   // Profi rechnet hier mit fester Zahl von Verteilungen, nicht nach der Uhr
test('Profi: spielt jede Spielart mit Erlaubtem zu Ende und bewertet nur, was der Sitz sieht', () => {
  for (const [n, options] of [[4, {}], [3, { art: 'wert' }], [4, { partner: 'gemeinsam', karobube: true, melden: true, weitergeben: 'mitte' }], [6, { kreuzzehn: true, zahl: 2 }], [5, { uebrig: 'stich', dameweg: true, durchmarsch: 'wahl' }]]) {
    const t = newTable(n, options, 9); const rng = makeRng(3); let steps = 0; let k = 0;
    while (!t.roundOver) {
      assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; }
    const s = t.turns()[0]; if (t.state.phase === 'spiel' && t.legal(s).length > 1 && k++ % 3 === 0) { const [a, b] = [1, 2].map((n) => { const w = lab.world(game.determinize(t.state, s, makeRng(n)), s, game); const g = lab.fresh(w); lab.deal(w, makeRng(n), g); const m = lab.rate(g); return JSON.stringify([...lab.CC.slice(0, m), ...lab.CV.slice(0, m)]); }); assert.equal(a, b, 'die Bewertung einer Karte hängt nur an dem, was der Sitz sieht'); }
      t.act(s, think(t, s, brain, 4, rng));
    } assert.equal(t.result.points.length, n);
  }
});
test('Profi: hält einen Durchmarsch auf, gibt die blanke Pik-Dame weiter und hält die Zeit ein', () => {
  const rng = makeRng(1); const t = setup(['HA H4', 'HK S3', 'H3 D4', 'H5 D6'], { turn: 1, count: 11, broken: true, won: ['', 'SQ H2 H6 H7 H8 H9 HT HJ HQ', '', ''] }); go(t, 'HK H3 H5'); assert.equal(think(t, 0, brain, 4, rng), 'play:HA.0', 'vier Punkte statt 26');
  const p = newTable(4, {}, 5); const want = ids('SQ S3 H2 H4 H6 D3 D5 D7 D9 C4 C5 C7 C8'); const rest = p.state.hands.flat().filter((c) => !want.includes(c)); p.state.hands = [want, rest.slice(0, 13), rest.slice(13, 26), rest.slice(26)]; while (!p.state.fertig[0]) p.act(0, think(p, 0, brain, 4, rng)); assert.ok(!p.state.hands[0].includes('SQ.0') || p.state.wahl[0].includes('SQ.0'));
  const old = { ...lab.PROFI }; Object.assign(lab.PROFI, { ms: 0, most: 1e9, rounds: 1e9 }); try { const x = newTable(4, { weitergeben: 'nie' }, 3); x.runAuto(); const at = performance.now(); think(x, x.turns()[0], brain, 4, rng, { ms: 60 }); assert.ok(performance.now() - at < 1500, 'die Uhr begrenzt die Suche'); } finally { Object.assign(lab.PROFI, old); }
});

test('KI: wirft die Pik-Dame ab und bleibt unter der höchsten Karte', () => {
  const rng = makeRng(1);
  let t = setup(['D5 D6 S3', 'SQ H3 S4', 'D9 DT S5', 'DK S6 S7']); go(t, 'D5'); for (const level of [2, 3, 4]) assert.equal(think(t, 1, brain, level, rng), 'play:SQ.0');
  t = setup(['SK S3 C2', 'SQ S2 C4', 'S9 ST C5', 'S5 DA C6']); go(t, 'SK'); for (const level of [2, 3, 4]) assert.equal(think(t, 1, brain, level, rng), 'play:SQ.0');
});
