import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, clone, playerCounts } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/romme/game.js';
import makeBrain from '../packs/games/romme/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/romme/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);
const { solve, extend, swap, costs, EXACT, BEST, MOST, FULL } = game.tools;
const DECK = kit.buildDeck(manifest.deck);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
/** "S7 S8 X" wird zu echten Karten; doppelte Blätter bekommen das zweite Exemplar. */
function cards(text, used = new Set()) {
  return (text ? text.trim().split(/\s+/) : []).map((f) => {
    const id = DECK.find((c) => !used.has(c) && (f === 'X' ? c[0] === 'X' : kit.face(c) === f));
    assert.ok(id, `Karte ${f} gibt es nicht so oft`);
    used.add(id);
    return id;
  });
}
const faces = (list) => list.map((c) => (c[0] === 'X' ? 'X' : kit.face(c))).join(' ');
const points = (text) => solve(cards(text), EXACT)?.points ?? null;
const ids = (table, seat = table.state.turn) => table.legal(seat).map((a) => a.id);
const verbs = (table, seat) => [...new Set(ids(table, seat).map((x) => x.split(':')[0]))];

/**
 * Tisch mit vorgegebenen Karten. Sitz 0 ist dran. hands: Texte je Sitz (Rest wird aufgefüllt mit
 * nichts), pile: Ablage, stock: oberste Karten des Stapels, melds: fertige Auslagen als Texte.
 */
function setup({ hands, pile = 'C2', stock = '', melds = [], out = [], options = {}, phase = 'draw' }) {
  const table = new Table({ game, manifest, players: hands.length, rounds: 1, seed: 3, dealer: hands.length - 1, options });
  const used = new Set(); const s = table.state;
  s.hands = hands.map((h) => cards(h, used));
  s.pile = cards(pile, used);
  s.melds = melds.map((m, i) => ({ id: `m${i + 1}`, ...solve(cards(m, used), EXACT).melds[0] }));
  s.count = melds.length;
  const next = cards(stock, used);
  s.stock = [...DECK.filter((c) => !used.has(c)), ...next.reverse()];
  s.out = hands.map((_, i) => !!out[i]);
  s.phase = phase; s.turn = 0; s.fresher = !s.out[0];
  return table;
}
/** Wählt Karten der Hand von Sitz 0 nach Blatt. */
function pick(table, text) {
  for (const f of text.split(' ')) {
    const { hands, turn, pick: already } = table.state;
    const c = hands[turn].find((x) => !already.includes(x) && (f === 'X' ? x[0] === 'X' : kit.face(x) === f));
    table.act(turn, `wahl:${c}`);
  }
}
const picked = (table) => faces(table.state.pick);
/** Alle Karten sind genau einmal da. */
function complete(state) {
  const all = [...state.hands.flat(), ...state.stock, ...state.pile, ...state.melds.flatMap((m) => m.cards)];
  assert.equal(all.length, 110); assert.equal(new Set(all).size, 110);
}

/* ------------------------------------------------------------------ */
/* Paket                                                                */
/* ------------------------------------------------------------------ */
test('Paket: Beschreibung stimmt, 110 Karten', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.equal(DECK.length, 110);
  assert.equal(DECK.filter((c) => c[0] === 'X').length, 6);
  for (const lang of ['de', 'en']) {
    const text = await readFile(new URL(`../packs/games/romme/${manifest.rules[lang]}`, import.meta.url), 'utf8');
    const words = text.split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 250 && words <= 550, `${lang}: ${words} Wörter`);
    assert.ok(!/ [–—] /.test(text), 'keine Gedankenstriche');
  }
});

/* ------------------------------------------------------------------ */
/* Kombinationen                                                        */
/* ------------------------------------------------------------------ */
test('Sätze: gleiche Werte, verschiedene Farben', () => {
  assert.equal(points('S7 H7 D7'), 21);
  assert.equal(points('S7 H7 D7 C7'), 28);
  assert.equal(points('SA HA DA'), 33);
  assert.equal(points('SK HK DK CK'), 40);
  assert.equal(points('S7 H7'), null);
  assert.equal(points('S7 S7 H7'), null, 'zweimal Pik');
  assert.equal(points('S7 H7 D7 C7 S7'), null, 'fünf gleiche gibt es nicht');
  assert.equal(points('S7 H7 D8'), null);
});

test('Sätze mit Joker', () => {
  assert.equal(points('S7 H7 X'), 21);
  assert.equal(points('S7 H7 D7 X'), 28);
  assert.equal(points('SA X HA'), 33);
  assert.equal(points('S7 X X'), null, 'mehr Joker als echte Karten');
  assert.equal(points('S7 S7 X'), null);
  assert.equal(points('X X X'), null);
  assert.equal(points('S7 H7 X X'), null, 'gleich viele Joker wie echte Karten');
});

test('Reihen: ab drei Karten einer Farbe', () => {
  assert.equal(points('S7 S8 S9'), 24);
  assert.equal(points('S9 S7 S8'), 24, 'Reihenfolge ist egal');
  assert.equal(points('S7 S8'), null);
  assert.equal(points('S7 S8 H9'), null);
  assert.equal(points('S7 S8 ST'), null);
  assert.equal(points('S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SQ SK SA'), 95);
});

test('Ass hoch oder tief, aber nicht herum', () => {
  assert.equal(points('SA S2 S3'), 6);
  assert.equal(points('SQ SK SA'), 31);
  assert.equal(points('SK SA S2'), null);
  assert.equal(points('SQ SK SA S2 S3'), null);
  assert.equal(points('SA S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SQ SK SA'), 96, 'beide Asse an beiden Enden');
  assert.deepEqual(solve(cards('SA S2 S3'), EXACT).melds[0].from, 1);
  assert.deepEqual(solve(cards('SQ SK SA'), EXACT).melds[0].from, 12);
});

test('Reihen mit Joker', () => {
  assert.equal(points('S7 X S9'), 24);
  assert.equal(points('S8 S9 X'), 27, 'der Joker zählt oben am meisten');
  assert.equal(points('SK SA X'), 31, 'über dem Ass geht nichts mehr');
  assert.equal(points('SA X S3'), 6);
  assert.equal(points('SA S2 X'), 6);
  assert.equal(points('S5 X S7 X S9'), 35);
  assert.equal(points('S2 X X S5 S6'), 20, 'zwei Joker nebeneinander');
  assert.equal(points('S2 X X S5'), null, 'gleich viele Joker wie echte Karten');
  assert.equal(points('S2 X X X S6 S7 S8'), 35);
  assert.equal(points('S7 X H9'), null);
  assert.equal(points('S7 S9 S9 X'), null);
});

test('Mehrere Kombinationen auf einmal, auch wenn Karten zweimal passen', () => {
  assert.equal(points('S7 S8 S9 HK DK CK'), 54);
  assert.equal(points('S7 S8 S9 S9 H9 D9'), 51);
  assert.equal(points('S7 S8 S9 H7 H8 H9 D7 D8 D9'), 72);
  assert.equal(points('S7 H7 X S8 S9 X'), 48);
  assert.equal(points('S5 S6 S7 S8 S9 ST H7 D7'), null);
  assert.equal(points('S5 S6 S7 S7 S8 S9 H7 D7 C7'), 5 + 6 + 7 + 8 + 9 + 28, 'eine Sieben in die Reihe, eine in den Satz');
  assert.equal(points('S7 S8 S9 HK'), null, 'eine Karte bleibt übrig');
});

test('Zerlegen: beste Aufteilung und Vergleich mit stumpfem Ausprobieren', () => {
  const p = solve(cards('S7 S8 S9 H9 D9 C2 HK'), BEST);
  assert.equal(faces(p.cards).split(' ').length, 3);
  assert.equal(p.points, 27, 'drei Neunen bringen mehr als 7, 8, 9');
  assert.equal(solve(cards('S2 S3 HK DK X'), MOST).points, 30);
  assert.equal(solve(cards('S2 S3 S4 X HK'), BEST).cards.length, 3, 'Joker sparen');
  assert.equal(solve(cards('S2 S3 S4 X HK'), FULL).cards.length, 4, 'zum Schluss muss er mit');

  // Alle Auslagen aus einer kleinen Hand bilden und die beste Summe suchen
  const valid = (list) => { const s = solve(list, EXACT); return s && s.melds.length === 1; };
  const brute = (hand) => {
    const melds = [];
    for (let m = 1; m < 1 << hand.length; m++) { const list = hand.filter((_, i) => m >> i & 1); if (list.length > 2 && valid(list)) melds.push([m, costs(list.filter((c) => c[0] !== 'X'))]); }
    const best = (free) => melds.reduce((n, [m, v]) => ((m & free) === m ? Math.max(n, v + best(free & ~m)) : n), 0);
    return best((1 << hand.length) - 1);
  };
  const rng = makeRng(11); const small = DECK.filter((c) => c[0] === 'X' || ('SH'.includes(c[0]) && '34567A'.includes(c[1])) || (c[0] === 'D' && '45'.includes(c[1])));
  for (let n = 0; n < 60; n++) {
    const hand = kit.shuffle(small, rng).slice(0, 8);
    const s = solve(hand, { natural: 100 });
    assert.equal(costs(s.cards.filter((c) => c[0] !== 'X')), brute(hand), faces(hand));
    assert.equal(new Set(s.cards).size, s.cards.length);
    assert.ok(s.cards.every((c) => hand.includes(c)));
  }
});

/* ------------------------------------------------------------------ */
/* Erste Auslage                                                        */
/* ------------------------------------------------------------------ */
test('Geben: 13 Karten, eine offene Karte, der Nächste nach dem Geber beginnt', () => {
  for (const players of playerCounts(manifest)) {
    const t = new Table({ game, manifest, players, rounds: 1, seed: 5, dealer: 0 });
    assert.deepEqual(t.state.hands.map((h) => h.length), new Array(players).fill(13));
    assert.equal(t.state.pile.length, 1);
    assert.deepEqual(t.turns(), [1]);
    complete(t.state);
  }
});

test('Erste Auslage braucht 40 Punkte, mehrere Kombinationen zählen zusammen', () => {
  const t = setup({ hands: ['S7 S8 S9 HT HJ D2 D3', 'C3'], stock: 'HQ', phase: 'draw' });
  assert.ok(!verbs(t).includes('auslegen'), 'erst ziehen');
  t.act(0, 'stapel');
  pick(t, 'S7 S8 S9');
  assert.ok(!verbs(t).includes('auslegen'), '24 Punkte reichen nicht');
  assert.match(t.view(0).prompt.de, /24 von 40/);
  pick(t, 'HT HJ HQ');
  assert.equal(picked(t), 'S7 S8 S9 HT HJ HQ');
  assert.match(t.view(0).prompt.de, /54 Punkte/);
  t.act(0, 'auslegen');
  assert.equal(t.state.melds.length, 2);
  assert.deepEqual(t.state.out, [true, false]);
  assert.equal(faces(t.state.hands[0]), 'D2 D3');
  assert.equal(t.state.turn, 0, 'der Zug geht weiter bis zum Abwerfen');
});

test('Erste Auslage: Grenze 30 und ohne Grenze', () => {
  for (const [erst, ok] of [[0, true], [30, false], [40, false]]) {
    const t = setup({ hands: ['S7 S8 S9 D2 D3', 'C3'], options: { erst }, phase: 'play' });
    pick(t, 'S7 S8 S9');
    assert.equal(verbs(t).includes('auslegen'), ok, `Grenze ${erst}`);
  }
  const t = setup({ hands: ['ST SJ SQ D2 D3', 'C3'], options: { erst: 30 }, phase: 'play' });
  pick(t, 'ST SJ SQ');
  assert.ok(verbs(t).includes('auslegen'));
});

test('„Fertige wählen“ findet die Auslage, nach der ersten reicht jede Kombination', () => {
  let t = setup({ hands: ['S7 S8 S9 HK DK CK D2 D4 C6', 'C3'], phase: 'play' });
  t.act(0, 'fertige');
  assert.equal(t.state.pick.length, 6);
  t.act(0, 'auslegen');
  assert.ok(!verbs(t).includes('fertige'));
  t = setup({ hands: ['S2 S3 S4 HK D9', 'C3'], out: [true], phase: 'play' });
  t.act(0, 'fertige');
  assert.equal(picked(t), 'S2 S3 S4');
  t = setup({ hands: ['S2 S3 S4 HK D9', 'C3'], phase: 'play' });
  assert.ok(!verbs(t).includes('fertige'), '9 Punkte reichen für die erste Auslage nicht');
});

/* ------------------------------------------------------------------ */
/* Auswahl                                                              */
/* ------------------------------------------------------------------ */
test('Auswahl: Schalter, unpassende Karten ersetzen einander', () => {
  const t = setup({ hands: ['S7 S8 S9 HK D4 X', 'C3'], phase: 'play' });
  pick(t, 'HK'); assert.equal(picked(t), 'HK');
  pick(t, 'D4'); assert.equal(picked(t), 'D4', 'passt nicht zum König: neue Auswahl');
  t.act(0, ids(t).find((x) => x.startsWith('wahl:D4')));
  assert.equal(picked(t), '', 'noch einmal tippen wählt ab');
  pick(t, 'S7 S8 S9 HK'); assert.equal(picked(t), 'S7 S8 S9 HK', 'Fertiges bleibt gewählt');
  pick(t, 'D4'); assert.equal(picked(t), 'S7 S8 S9 D4');
  t.act(0, 'leeren'); assert.equal(picked(t), '');
  pick(t, 'X HK'); assert.equal(picked(t), 'X HK', 'Joker passt zu allem');
  const a = t.legal(0).find((x) => x.id.startsWith('wahl:X'));
  assert.equal(a.selected, true);
});

test('Abwerfen nur mit genau einer Karte, dann ist der Nächste dran', () => {
  const t = setup({ hands: ['S7 S8 HK D4', 'C3 C5'], phase: 'play' });
  assert.ok(!verbs(t).includes('abwerfen'));
  pick(t, 'S7 S8'); assert.ok(!verbs(t).includes('abwerfen'));
  pick(t, 'HK'); assert.ok(verbs(t).includes('abwerfen'));
  t.act(0, 'abwerfen');
  assert.equal(faces(t.state.pile.slice(-1)), 'HK');
  assert.deepEqual([t.state.turn, t.state.phase, t.state.pick.length], [1, 'draw', 0]);
  assert.deepEqual(ids(t, 0), ['sortieren'], 'außerhalb des Zugs nur sortieren');
});

test('Sortieren: Kombis, Farbe, Wert; bleibt für die nächste Runde', () => {
  const t = setup({ hands: ['HK S9 D4 S7 S8 X', 'C3 C5'], phase: 'play' });
  const hand = () => faces(t.view(0).zones.find((z) => z.id === 'hand0').cards.map((c) => c.id));
  assert.equal(hand(), 'S7 S8 S9 HK D4 X');
  t.act(0, 'sortieren'); assert.equal(hand(), 'HK S7 S8 S9 D4 X');
  t.act(0, 'sortieren'); assert.equal(hand(), 'D4 S7 S8 S9 HK X');
  t.state.phase = 'end'; t.state.winner = 1;
  const next = game.setup({ ...t._ctx([]), carry: game.result(t.state).carry });
  assert.deepEqual(next.sort, [2, 0]);
});

/* ------------------------------------------------------------------ */
/* Anlegen und Jokertausch                                              */
/* ------------------------------------------------------------------ */
test('Anlegen: an Reihen und Sätze, auch mehrere Karten und Joker', () => {
  const meld = (text) => solve(cards(text), EXACT).melds[0];
  const add = (m, text) => { const used = new Set(m.cards); const r = extend(m, cards(text, used)); return r && `${r.from ?? ''}:${faces(r.cards)}`; };
  const run = meld('S7 S8 S9');
  assert.equal(add(run, 'ST'), '7:S7 S8 S9 ST');
  assert.equal(add(run, 'S6'), '6:S6 S7 S8 S9');
  assert.equal(add(run, 'SJ ST S6'), '6:S6 S7 S8 S9 ST SJ');
  assert.equal(add(run, 'SJ'), null, 'Lücke');
  assert.equal(add(run, 'SJ X'), '7:S7 S8 S9 X SJ', 'der Joker füllt die Lücke');
  assert.equal(add(run, 'X'), '7:S7 S8 S9 X');
  assert.equal(add(run, 'X X'), '7:S7 S8 S9 X X');
  assert.equal(add(run, 'X X X'), null, 'so viele Joker wie echte Karten');
  assert.equal(add(run, 'S8'), null);
  assert.equal(add(run, 'HT'), null);
  assert.equal(add(meld('S2 S3 S4'), 'SA'), '1:SA S2 S3 S4');
  assert.equal(add(meld('SJ SQ SK'), 'SA'), '11:SJ SQ SK SA');
  assert.equal(add(meld('SQ SK SA'), 'S2'), null, 'nicht herum');
  assert.equal(add(meld('SQ SK SA'), 'X'), '11:X SQ SK SA', 'oben ist zu, also unten');
  assert.equal(add(meld('SA S2 S3'), 'SA'), null);
  const set = meld('S7 H7 D7');
  assert.equal(add(set, 'C7'), ':S7 H7 D7 C7');
  assert.equal(add(set, 'X'), ':S7 H7 D7 X');
  assert.equal(add(set, 'S7'), null);
  assert.equal(add(meld('S7 H7 X'), 'X'), null);
  assert.equal(add(meld('S7 H7 X'), 'C7'), ':S7 H7 X C7');
  assert.equal(add(meld('S7 H7 D7 X'), 'C7'), null, 'vier sind voll');
});

test('Anlegen geht erst nach der eigenen Auslage, dann auch bei anderen', () => {
  const start = { hands: ['ST HK D4', 'C3'], melds: ['S7 S8 S9', 'H4 S4 C4'], phase: 'play' };
  let t = setup(start);
  pick(t, 'ST'); assert.ok(!ids(t).includes('an:m1'));
  t = setup({ ...start, out: [true, true] });
  pick(t, 'ST');
  const a = t.legal(0).find((x) => x.id === 'an:m1');
  assert.equal(a.zone, 'm1');
  assert.equal(a.label.de, 'Anlegen');
  assert.ok(t.view(0).zones.some((z) => z.id === 'm1' && z.kind === 'row' && z.owner == null));
  t.act(0, 'an:m1');
  assert.equal(faces(t.state.melds[0].cards), 'S7 S8 S9 ST');
  pick(t, 'D4'); t.act(0, 'an:m2');
  assert.equal(t.state.phase, 'play');
  t = setup({ hands: ['ST X HK', 'C3'], melds: ['S7 S8 S9', 'H4 S4 C4', 'SJ SQ SK'], out: [true, true], phase: 'play' });
  pick(t, 'ST');
  assert.deepEqual(t.legal(0).filter((x) => x.id.startsWith('an:')).map((x) => x.label.de), ['An Pik 7 bis 9', 'An Pik Bube bis König']);
  t.act(0, ids(t).find((x) => x.startsWith('wahl:ST'))); pick(t, 'X');
  assert.deepEqual(t.legal(0).filter((x) => x.id.startsWith('an:')).map((x) => !!x.label), [true, true, false]);
  complete(t.state);
});

test('Jokertausch', () => {
  const meld = (text) => solve(cards(text), EXACT).melds[0];
  const trade = (m, text) => { const r = swap(m, cards(text, new Set(m.cards))[0]); return r && faces(r.meld.cards); };
  assert.equal(trade(meld('S7 X S9'), 'S8'), 'S7 S8 S9');
  assert.equal(trade(meld('S7 X S9'), 'H8'), null);
  assert.equal(trade(meld('S7 X S9'), 'S7'), null);
  assert.equal(trade(meld('X SQ SK SA'), 'SJ'), 'SJ SQ SK SA');
  assert.equal(trade(meld('SQ SK X'), 'SA'), 'SQ SK SA');
  assert.equal(trade(meld('S2 S3 S4 X'), 'S5'), 'S2 S3 S4 S5');
  assert.equal(trade({ kind: 'run', suit: 'S', from: 1, cards: cards('X S2 S3') }, 'SA'), 'SA S2 S3');
  assert.equal(trade(meld('S7 H7 X'), 'D7'), 'S7 H7 D7');
  assert.equal(trade(meld('S7 H7 X'), 'S7'), null);
  assert.equal(trade(meld('S7 H7 D7 X'), 'C7'), 'S7 H7 D7 C7');

  const start = { hands: ['S8 HK D4', 'C3'], melds: ['S7 X S9'], out: [true, true], phase: 'play' };
  let t = setup(start);
  pick(t, 'S8'); t.act(0, 'tausch:m1');
  assert.equal(faces(t.state.hands[0]), 'HK D4 X');
  assert.equal(t.state.known[0].length, 1, 'den Joker haben alle gesehen');
  complete(t.state);
  t = setup({ ...start, options: { tausch: false } });
  pick(t, 'S8'); assert.ok(!verbs(t).includes('tausch'));
  t = setup({ ...start, out: [false, true] });
  pick(t, 'S8'); assert.ok(!verbs(t).includes('tausch'), 'erst selbst auslegen');
});

/* ------------------------------------------------------------------ */
/* Ablage und Stapel                                                    */
/* ------------------------------------------------------------------ */
test('Offene Karte: vor der ersten Auslage nur, wenn sie sofort hilft', () => {
  let t = setup({ hands: ['ST SJ HK DK D2', 'C3'], pile: 'C5' });
  assert.ok(!ids(t).includes('ablage'));
  t = setup({ hands: ['ST SJ HK DK CK D2', 'C3'], pile: 'SQ' });
  assert.ok(ids(t).includes('ablage'), '30 und 30 Punkte');
  t.act(0, 'ablage');
  assert.equal(kit.face(t.state.must), 'SQ');
  assert.ok(!verbs(t).includes('abwerfen'));
  pick(t, 'D2'); assert.ok(!verbs(t).includes('abwerfen'), 'erst auslegen oder zurücklegen');
  t.act(0, 'zurueck');
  assert.equal(t.state.phase, 'draw'); assert.equal(faces(t.state.pile), 'SQ'); assert.equal(t.state.known[0].length, 0);
  t.act(0, 'ablage'); t.act(0, 'fertige');
  assert.ok(t.state.pick.includes(t.state.must));
  t.act(0, 'auslegen');
  assert.equal(t.state.must, null);
  pick(t, 'D2'); t.act(0, 'abwerfen');
  assert.equal(t.state.winner, 0);
});

test('Offene Karte: Auslage ohne sie reicht nicht', () => {
  const t = setup({ hands: ['HK DK CK SQ HQ D2 D3 D4 S9', 'C3'], pile: 'DQ' });
  t.act(0, 'ablage');
  pick(t, 'HK DK CK D2 D3 D4'); // 39 Punkte und ohne die Dame
  assert.ok(!verbs(t).includes('auslegen'));
  assert.match(t.view(0).prompt.de, /Karo.Dame/);
  pick(t, 'SQ HQ DQ');
  assert.ok(verbs(t).includes('auslegen'));
});

test('Offene Karte: frei nach der Auslage oder mit der Hausregel, aber nicht gleich zurück', () => {
  let t = setup({ hands: ['HK D4', 'C3'], pile: 'C5', out: [true] });
  t.act(0, 'ablage');
  pick(t, 'C5'); assert.ok(!verbs(t).includes('abwerfen'));
  pick(t, 'HK'); assert.ok(verbs(t).includes('abwerfen'));
  t = setup({ hands: ['HK D4', 'C3'], pile: 'C5', options: { ablage: true } });
  t.act(0, 'ablage');
  assert.equal(t.state.must, null);
  // Als letzte Karte darf sie weg, sonst käme man nicht weiter.
  t = setup({ hands: ['ST', 'C3'], pile: 'C5', melds: ['S7 S8 S9'], out: [true] });
  t.act(0, 'ablage'); pick(t, 'ST'); t.act(0, 'an:m1'); pick(t, 'C5'); t.act(0, 'abwerfen');
  assert.equal(t.state.winner, 0);
});

test('Klopfen: nur mit der Hausregel, nur wenn der Nächste nicht will, mit Strafkarte', () => {
  const lage = { hands: ['C3 D9 HK', 'S7 S8 DK', 'H9 C9 D2 SK', 'S5 S4 CQ'], pile: 'S6', stock: 'C5 C8' };   // Sitz 3 hat abgelegt
  const ohne = setup(lage); ohne.act(0, 'stapel');
  assert.equal(ohne.state.phase, 'play');

  const t = setup({ ...lage, options: { klopfen: true } }); t.state.from = 3;
  t.act(0, 'stapel');
  assert.equal(t.state.phase, 'klopfen');
  assert.deepEqual(t.turns(), [1], 'Sitz 2 kann nichts damit anfangen, Sitz 3 hat die Karte selbst abgelegt');
  assert.deepEqual(verbs(t, 1), ['klopfen', 'lassen', 'sortieren']);
  assert.deepEqual(verbs(t, 0), ['sortieren']);
  assert.match(t.view(1).prompt.de, /Pik-6.*klopfen/); assert.match(t.view(0).prompt.de, /Klopft/);
  t.act(1, 'klopfen');
  assert.equal(faces(t.state.hands[1]), 'S7 S8 DK S6 C5', 'offene Karte und Strafkarte');
  assert.equal(faces(t.state.hands[0]), 'C3 D9 HK C8', 'danach zieht, wer dran ist');
  assert.deepEqual([t.state.phase, t.state.turn, t.state.pile.length], ['play', 0, 0]);
  assert.equal(faces(t.state.known[1]), 'S6', 'die Strafkarte bleibt geheim');
  const marks = (seat) => t.view(seat).zones.flatMap((z) => z.cards).filter((c) => c.mark).map((c) => `${c.face} ${c.mark.de}`).sort();
  assert.deepEqual(marks(1), ['C5 Strafe', 'S6 neu']); assert.deepEqual(marks(0), []); assert.ok(!JSON.stringify(t.view(2)).includes('C5'));
  complete(t.state);

  const nein = setup({ ...lage, options: { klopfen: true } }); nein.state.from = 3; nein.act(0, 'stapel'); nein.act(1, 'lassen');
  assert.equal(faces(nein.state.hands[0]), 'C3 D9 HK C5'); assert.equal(faces(nein.state.pile), 'S6');
});

test('Klopfen mehrere, bekommt die Karte der Erste in Spielrichtung; Vorrang hat, wer dran ist', () => {
  const lage = { hands: ['C3 D9 HK', 'H6 C6 DK', 'S7 S8 D2', 'S5 S4 CQ'], pile: 'S6', stock: 'C5 C8', options: { klopfen: true, ablage: true } };
  const t = setup(lage); t.act(0, 'stapel');
  assert.deepEqual(t.turns(), [1, 2, 3]);
  t.act(3, 'klopfen'); assert.equal(t.view(0).seats[3].badges[0].text.de, 'klopft'); t.act(2, 'klopfen'); assert.equal(t.state.phase, 'klopfen'); t.act(1, 'lassen');
  assert.ok(faces(t.state.hands[2]).includes('S6')); assert.equal(t.state.hands[3].length, 3);
  const w = setup(lage); w.act(0, 'stapel'); w.act(2, 'klopfen'); assert.deepEqual(w.turns(), [1], 'wer weiter weg sitzt, wird nicht mehr gefragt'); w.act(1, 'klopfen');
  assert.ok(faces(w.state.hands[1]).includes('S6')); assert.equal(w.state.phase, 'play');
  const v = setup(lage); v.act(0, 'ablage');
  assert.equal(v.state.phase, 'play', 'nimmt er sie selbst, wird niemand gefragt');
  const zwei = setup({ hands: ['C3 D9', 'S7 S8'], pile: 'S6', options: { klopfen: true } }); zwei.state.from = 1; zwei.act(0, 'stapel');
  assert.equal(zwei.state.phase, 'play', 'zu zweit gibt es niemanden zum Klopfen');
});

test('Stapel leer: Ablage mischen, beim dritten Mal ist die Runde vorbei', () => {
  const t = setup({ hands: ['HK D4', 'C3 C5'], pile: 'C6 C7 C8 C9' });
  const s = t.state;
  s.melds = [{ id: 'm1', kind: 'run', suit: 'S', from: 2, cards: s.stock.splice(0, s.stock.length - 1) }];   // nur noch eine Karte im Stapel
  t.act(0, 'stapel'); assert.equal(s.stock.length, 0);
  pick(t, 'HK'); t.act(0, 'abwerfen');
  assert.equal(faces(s.pile), 'HK', 'die oberste bleibt liegen'); assert.equal(s.stock.length, 4); assert.equal(s.mixes, 1);
  assert.deepEqual(faces(s.stock).split(' ').sort(), ['C6', 'C7', 'C8', 'C9']);
  s.mixes = 2; s.melds[0].cards.push(...s.stock.splice(1));
  t.act(1, 'stapel'); pick(t, 'C3'); t.act(1, 'abwerfen');
  assert.ok(t.roundOver);
  const r = t.result;
  assert.deepEqual(r.winners, []);
  assert.deepEqual(r.points, s.hands.map((h) => -costs(h)), 'jeder zahlt seine Hand');
});

/* ------------------------------------------------------------------ */
/* Schluss und Wertung                                                  */
/* ------------------------------------------------------------------ */
test('Wertung: Gewinner bekommt die Handkarten der anderen', () => {
  const t = setup({ hands: ['D4', 'SK HA X C7', 'D2 SJ'], out: [true, true, false], phase: 'play' });
  pick(t, 'D4'); t.act(0, 'abwerfen');
  assert.deepEqual(t.result.points, [60, -48, -12]);
  assert.deepEqual(t.result.winners, [0]);
  assert.equal(t.result.total, '60');
  assert.equal(kit.sum(t.result.points), 0);
  assert.equal(costs(cards('S2 ST SJ SQ SK SA X')), 2 + 10 + 10 + 10 + 10 + 11 + 20);
});

test('Hand-Rommé: alles auf einmal zählt doppelt', () => {
  const hand = 'S7 S8 S9 HK DK CK D2 D3 D4 C9 CT CJ H2';
  const go = (options, change = {}) => {
    const t = setup({ hands: [hand, 'SK C3'], stock: 'CQ', options, ...change });
    t.act(0, 'stapel'); t.act(0, 'fertige'); t.act(0, 'auslegen');
    if (!t.roundOver) { pick(t, 'H2'); t.act(0, 'abwerfen'); }
    return t.result;
  };
  assert.deepEqual(go({}).points, [26, -26]);
  assert.match(go({}).title.de, /Hand-Rommé/);
  assert.deepEqual(go({ hand: false }).points, [13, -13]);
  assert.deepEqual(go({}, { out: [true, false] }).points, [13, -13], 'vorher schon ausgelegt');
});

test('Hand-Rommé gilt nicht, wenn man anlegt; Schluss geht auch ohne Abwerfen', () => {
  const t = setup({ hands: ['S7 S8 S9 HK DK CK ST', 'SK C3'], melds: ['S4 S5 S6'], out: [false, true], phase: 'play' });
  pick(t, 'S7 S8 S9 HK DK CK'); t.act(0, 'auslegen');
  pick(t, 'ST'); t.act(0, ids(t).find((x) => x.startsWith('an:')));
  assert.ok(t.roundOver);
  assert.deepEqual(t.result.points, [13, -13]);
});

/* ------------------------------------------------------------------ */
/* Geheimnisse                                                          */
/* ------------------------------------------------------------------ */
test('Ansicht: Auswahl, neue Karte und Sortierung der anderen bleiben geheim', () => {
  const t = setup({ hands: ['S7 S8 S9 HK D4', 'C3 C5', 'H2 H3'], out: [true] });
  t.act(0, 'stapel');
  const before = JSON.stringify([game.view(t.state, 1), game.view(t.state, -1), game.legal(t.state, 1)]);
  pick(t, 'S7 S8'); t.act(0, 'sortieren');
  assert.equal(JSON.stringify([game.view(t.state, 1), game.view(t.state, -1), game.legal(t.state, 1)]), before);
  const own = new Set([...t.state.hands[0], ...t.state.stock]);
  for (const z of game.view(t.state, 1).zones) for (const c of z.cards) assert.ok(!own.has(c.id));
});

test('determinize: Ansicht bleibt gleich, Bekanntes bleibt liegen, Geheimes wechselt', () => {
  const rng = makeRng(4);
  for (const players of [2, 4, 6]) {
    const t = new Table({ game, manifest, players, rounds: 1, seed: players, options: { ablage: true, klopfen: players > 2 } });
    let moved = 0;
    for (let n = 0; n < 160 && !t.roundOver; n++) {
      t.act(t.turns()[0], think(t, t.turns()[0], brain, 2, rng));
      if (t.roundOver) break;
      for (let s = 0; s < players; s++) {
        const other = game.determinize(clone(t.state), s, rng);
        assert.deepEqual(game.view(other, s), game.view(t.state, s));
        assert.deepEqual(game.legal(other, s), game.legal(t.state, s));
        complete(other);
        t.state.known.forEach((k, i) => assert.ok(k.every((c) => other.hands[i].includes(c) && t.state.hands[i].includes(c))));
        if (s !== other.turn) assert.equal(other.pick.length, 0);
        if (other.hands.some((h, i) => i !== s && h.join() !== t.state.hands[i].join())) moved += 1;
      }
    }
    assert.ok(moved > 0);
  }
});

/* ------------------------------------------------------------------ */
/* Ganze Partien                                                        */
/* ------------------------------------------------------------------ */
test('Zufällige Runden mit allen Hausregeln', () => {
  assert.deepEqual(checkGame({ game, manifest }, { rounds: 5, seed: 21 }).errors, []);
});

test('KI: Partien auf allen Stufen, mit allen Hausregeln und Spielerzahlen', () => {
  const rng = makeRng(9); let n = 0;
  for (const erst of [0, 30, 40]) for (const ablage of [false, true]) for (const tausch of [false, true]) {
    const players = 2 + n % 5; const options = { erst, ablage, tausch, klopfen: n % 3 !== 0, hand: n % 2 === 0 };
    const t = new Table({ game, manifest, players, options, rounds: 2, seed: 100 + n });
    let turns = 0;
    while (!t.over) {
      if (t.roundOver) { assert.equal(t.result.points.length, players); turns = 0; t.nextRound(); continue; }
      const seat = t.turns()[0]; const before = t.state.steps;
      const legal = t.legal(seat);
      const id = brain.choose({ legal, seat, level: 1 + (seat + n) % 3, rng, view: t.view(seat), game, options: t.options, sample: () => t.sample(seat, rng) });
      assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`);
      t.act(seat, id);
      assert.ok(t.state.steps === before + 1, 'jeder Schritt der KI bringt etwas');
      turns += 1; assert.ok(turns < 1000, 'die Runde endet');
      complete(t.state);
      const why = t.roundOver ? null : t.legal(t.turns()[0]).map((a) => game.explain(t.state, t.turns()[0], a.id));
      if (why) assert.ok(why.every((w) => w === null || (w.de && w.en)));
    }
    n += 1;
  }
});

test('KI: ein Zug braucht wenige Schritte, höhere Stufen gewinnen öfter', () => {
  const duel = (a, b, rounds) => {
    let score = 0; let steps = 0; let turns = 0;
    for (let r = 0; r < rounds; r++) {
      const t = new Table({ game, manifest, players: 2, rounds: 1, seed: 4000 + (r >> 1), dealer: (r >> 1) % 2 });
      while (!t.over) { const s = t.turns()[0]; t.act(s, think(t, s, brain, s === r % 2 ? a : b, makeRng(1))); }
      score += t.totals[r % 2]; steps += t.state.steps; turns += t.state.turns;
    }
    return { mean: score / rounds, steps: steps / turns };
  };
  const low = duel(2, 1, 120); const high = duel(3, 1, 80);
  assert.ok(low.mean > 0, `Stufe 2 gegen 1: ${low.mean}`);
  assert.ok(high.mean > 0, `Stufe 3 gegen 1: ${high.mean}`);
  assert.ok(low.steps < 6 && high.steps < 6);
});

/* ------------------------------------------------------------------ */
/* Profi (Stufe 4)                                                      */
/* ------------------------------------------------------------------ */
/** Feste Zahl gedachter Verteilungen statt Uhr: So hängt kein Test am Rechner. */
const fixed = (most) => makeBrain(kit, { most, least: most });
/** Fragt Profi direkt. Fehler im Gehirn fallen auf, think() würde sie auffangen. */
const ask = (t, mind, seed = 1, ms = 20) => { const seat = t.turns()[0]; const legal = t.legal(seat); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat, level: 4, rng, ms, view: t.view(seat), game, options: t.options, sample: () => t.sample(seat, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
/** Spielt den Zug von Profi bis zum Abwurf und nennt die abgeworfene Karte. */
const thrown = (t, seed) => { const mind = fixed(200); const seat = t.state.turn; for (let i = 0; i < 40; i++) { const id = ask(t, mind, seed); const card = t.state.pick[0]; t.act(seat, id); if (id === 'abwerfen') return kit.face(card); } return null; };

test('Profi: spielt mit allen Hausregeln nur Erlaubtes und kommt zu Ende', () => {
  const mind = fixed(6); let n = 0;
  for (const more of [{}, { anlegen: 'naechste' }, { anlegen: 'eigene', schlussabwurf: true }, { anlegen: 'nie' }, { ecke: true, zweien: true }, { raeuber: true, tief: true }, { klopfen: true, ablage: true }, { joker: 2, decks: 3, asswert: 'eins' }, { runde2: true, vierzehn: true, jokerabwurf: 'verboten' }, { tausch: false, erst: 0, karten: 10, minus: true }]) {
    const t = new Table({ game, manifest, players: 2 + n % 4, options: more, rounds: 1, seed: 300 + n }); n += 1; let steps = 0;
    while (!t.roundOver) { t.act(t.turns()[0], ask(t, mind, steps)); steps += 1; assert.ok(steps < 2500, JSON.stringify(more)); } if (!more.decks) complete(t.state);
  }
});

test('Profi: macht Schluss, wenn es geht, und gibt dem Nächsten nicht die Karte, auf die er wartet', () => {
  const win = setup({ hands: ['D9 HK', 'C4 C5 S2', 'H2 H3 H9'], melds: ['D6 D7 D8', 'CQ SQ HQ'], out: [1, 1, 1], phase: 'play' }); assert.equal(thrown(win), 'HK'); assert.equal(win.state.winner, 0);
  for (const seed of [1, 2, 3]) { const t = setup({ hands: ['S9 D3 H4 HJ', 'S7 S8', 'C2 C3 H9'], melds: ['CQ SQ HQ'], out: [1, 1, 1], phase: 'play' }); t.state.known[1] = t.state.hands[1].slice(); assert.notEqual(thrown(t, seed), 'S9', 'Pik 7 und 8 hat der Nächste offen aufgenommen'); }
  for (const seed of [1, 2, 3]) { const t = setup({ hands: ['D3 H5 CK', 'S8', 'S3'], melds: ['CQ SQ HQ'], out: [1, 1, 1], phase: 'play' }); assert.equal(thrown(t, seed), 'CK', 'gleich ist jemand fertig: das Teuerste zuerst'); }
});

test('Profi: hält sich an die Uhr', () => { const t = new Table({ game, manifest, players: 3, rounds: 1, seed: 8, dealer: 2 }); t.act(0, 'stapel'); const start = performance.now(); ask(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
