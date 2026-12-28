/*
 * Schafkopf: Hausregeln. Farbwenz, Farbgeier, Bettel, Hochzeit, Kreuzrunde, Tarif, Stock, Bock,
 * Schieberamsch, Verdoppeln bis Hirsch, zu dritt und zu zweit, dazu die KI für all das.
 * Aufruf: node --test tests/schafkopf-hausregeln.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, defaultOptions } from '../core/runtime.js';

const folder = new URL('../packs/games/schafkopf/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = (await import(new URL('game.js', folder).href)).default(kit);
const brain = (await import(new URL('ai.js', folder).href)).default(kit);

/* ------------------------------------------------------------------ */
/* Helfer                                                               */
/* ------------------------------------------------------------------ */
const events = [];
const ctx = () => ({ rng: makeRng(1), emit: (e) => events.push(e) });
const setup = (options = {}, extra = {}) => { const players = extra.players || 4; return game.setup({ players, options: { ...defaultOptions(manifest), ...options }, dealer: players - 1, round: 1, rounds: 4, carry: null, rng: makeRng(1), manifest, emit() {}, ...extra }); };
const cards = (hand) => hand.split(' ').filter(Boolean).map((f) => `${f}.0`);
const act = (s, seat, id) => { assert.ok(ids(s, seat).includes(id), `${id} geht nicht für Sitz ${seat}: ${ids(s, seat)}`); game.apply(s, seat, id, ctx()); };
const auto = (s) => { while (game.auto(s)) game.apply(s, null, game.auto(s).id, ctx()); };
const ids = (s, seat) => game.legal(s, seat).map((a) => a.id);
const faces = (s, seat) => game.legal(s, seat).filter((a) => a.card).map((a) => kit.face(a.card)).sort();
const G = (type, suit = null, more = {}) => ({ type, suit, tout: false, seat: 0, ...more });
/** Laufendes Spiel mit vorgegebenen Händen, Sitz 0 spielt aus. */
function playing(hands, g, options = {}) {
  const s = setup(options, { players: hands.length });
  Object.assign(s, { hands: hands.map(cards), phase: 'play', game: { ...g }, bids: hands.map(() => 'weiter'), turn: 0 });
  events.length = 0;
  return s;
}
function go(s, list) {
  for (const f of list.split(' ')) { const seat = s.turn; assert.ok(faces(s, seat).includes(f), `Sitz ${seat} darf ${f} nicht spielen: ${faces(s, seat)}`); game.apply(s, seat, `karte:${f}.0`, ctx()); if (s.trick.length === s.hands.length) auto(s); }
  return s;
}
function winnerOf(trick, g) { const s = playing(trick.split(' '), g); s.size = 1; go(s, trick); return s.winners[0]; }
/** Endstand mit frei gesetzten Augen. runs: Besitzer der höchsten Trümpfe, der Rest liegt bei Sitz 1. */
function finished(g, eyes, { options = {}, tricks, runs = '', extra = {}, ...state } = {}) {
  const n = eyes.length;
  const s = setup(options, { players: n, ...extra });
  Object.assign(s, { game: g, phase: 'end', eyes, tricks: tricks || eyes.map((e) => (e ? 2 : 0)), winners: Array(8).fill(0), tisch: undefined }, state);
  const court = { fwenz: 'J', wenz: 'J', fgeier: 'Q', geier: 'Q' }[g.type];
  const top = court ? ['C', 'S', 'H', 'D'].map((x) => court && `${x}${court}`) : ['CQ', 'SQ', 'HQ', 'DQ', 'CJ', 'SJ', 'HJ', 'DJ'];
  const list = top.concat(['A', 'T', 'K', 'Q', 'J', '9', '8', '7'].map((r) => `${g.suit || 'H'}${r}`));
  s.log = kit.buildDeck({ suits: kit.SUITS, ranks: n === 3 ? ['9', 'T', 'J', 'Q', 'K', 'A'] : ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] }).map((card) => ({ card, seat: runs[list.indexOf(kit.face(card))] !== undefined ? Number(runs[list.indexOf(kit.face(card))]) : 1 }));
  s.hands = eyes.map(() => []);
  return game.result(s);
}
const value = (r) => { const x = game.settle({ type: 'ruf', tout: false, size: 8, runs: 0, tricks: 4, eyes: 61, ...r }); return (x.won ? 1 : -1) * x.value; };
const check = (name, r, points) => test(name, () => assert.equal(value(r), points));

/* ------------------------------------------------------------------ */
/* Tarif und Verdoppeln                                                 */
/* ------------------------------------------------------------------ */
const WIRT = { ruf: 20, solo: 50, extra: 10 };
check('Bettel: 3 Punkte, wenn kein Stich dabei ist', { type: 'bettel', tricks: 0, eyes: 0 }, 3);
check('Bettel mit einem Stich ist verloren, Augen zählen nicht', { type: 'bettel', tricks: 1, eyes: 0 }, -3);
check('Offener Bettel zählt doppelt', { type: 'obettel', tricks: 0, eyes: 0 }, 6);
check('Tarif 20, 50, 10: Rufspiel mit Schneider und drei Laufenden', { eyes: 95, runs: 3, tarif: WIRT }, 20 + 10 + 30);
check('Tarif 20, 50, 10: Solo mit zwei Zuschlägen und Stoß', { type: 'solo', eyes: 120, tricks: 8, stoss: true, tarif: WIRT }, 140);
check('Tarif 20, 50, 10: Bettel liegt in der Mitte', { type: 'bettel', tricks: 0, eyes: 0, tarif: WIRT }, 35);
check('Stoß, Re, Sub und Hirsch: 16-fach', { type: 'wenz', stoss: true, re: true, sub: true, hirsch: true }, 80);
check('Einmal gelegt und einmal blind gelegt: achtfach', { legt: 1, blind: 1 }, 8);
check('Bockrunde verdoppelt', { type: 'solo', bock: true }, 10);

test('Tarif selbst festlegen, Ramsch und Durchmarsch folgen ihm', () => {
  const eigen = { tarif: 'eigen', tarifruf: 5, tarifsolo: 30, tarifextra: 20 };
  assert.deepEqual(finished(G('solo', 'S'), [70, 20, 20, 10], { options: eigen, runs: '01' }).points, [90, -30, -30, -30]);
  assert.deepEqual(finished(G('kreuz', null, { mate: 2 }), [70, 10, 25, 15], { options: eigen, runs: '01' }).points, [25, -25, 25, -25], '5 und Schneider 20');
  const ramsch = (eyes, tricks, options) => finished({ type: 'ramsch', suit: null, tout: false, seat: null }, eyes, { options, tricks });
  assert.deepEqual(ramsch([50, 30, 40, 0], [3, 2, 3, 0], { tarif: 'klein' }).points, [-60, 20, 20, 20], 'eine Jungfrau');
  assert.deepEqual(ramsch([50, 30, 40, 0], [3, 2, 3, 0], { tarif: 'klein', jungfrau: false }).points, [-30, 10, 10, 10]);
  assert.deepEqual(ramsch([120, 0, 0, 0], [8, 0, 0, 0], { tarif: 'wirtshaus' }).points, [210, -70, -70, -70], '50 und zweimal 10');
});

test('Ohne Laufende', () => {
  assert.deepEqual(finished(G('solo', 'S'), [70, 20, 20, 10], { runs: '000001' }).points, [30, -10, -10, -10]);
  assert.deepEqual(finished(G('solo', 'S'), [70, 20, 20, 10], { runs: '000001', options: { laufende: false } }).points, [15, -5, -5, -5]);
});

test('Verdoppeln bis Hirsch: abwechselnd, jedes Mal eine Karte mehr Zeit', () => {
  const hands = ['CQ SQ HQ CJ SJ', 'S7 S8 S9 D7 C7', 'D8 D9 C8 C9 DT', 'CT CK DK SK HA'];
  const s = playing(hands, G('solo', 'H'), { stossbis: 'hirsch' }); s.size = 5;
  act(s, 2, 'stoss'); assert.deepEqual(ids(s, 1).filter((x) => x === 'stoss'), []);
  act(s, 0, 're'); assert.deepEqual(ids(s, 3), []); go(s, 'CQ S7 D8 HA');
  act(s, 2, 'sub'); go(s, 'SQ S8 D9 CT'); act(s, 0, 'hirsch'); assert.equal(game.view(s, 1).score.right, 16);
  assert.deepEqual(game.view(s, 1).seats.map((x) => x.badges.filter((b) => b.tone === 'red').map((b) => b.text.de)), [['Re', 'Hirsch'], [], ['Stoß', 'Sub'], []]);
  const t = playing(hands, G('solo', 'H'), { stossbis: 'sub' }); t.size = 5; act(t, 1, 'stoss'); act(t, 0, 're'); act(t, 1, 'sub'); assert.ok(!ids(t, 0).includes('hirsch'));
  const u = playing(hands, G('solo', 'H')); u.size = 5; act(u, 1, 'stoss'); act(u, 0, 're'); assert.deepEqual(ids(u, 1), [], 'Üblich ist mit Re Schluss');
});

test('Stoß übernimmt das Spiel: Dann genügen dem Spieler 60 Augen, nach Re wieder nicht', () => {
  const at = (o, re) => finished(G('solo', 'S'), [60, 20, 20, 20], { runs: '01', options: o, stoss: 1, re }).points[0];
  assert.equal(at({}, false), -30); assert.equal(at({ uebernahme: true }, false), 30); assert.equal(at({ uebernahme: true }, true), -60);
});

test('Blind legen: vor der ersten Karte, vierfach, die übrigen dürfen danach gewöhnlich legen', () => {
  const s = setup({ legen: true, blind: true });
  assert.equal(s.phase, 'blind'); assert.ok(game.view(s, 0).zones[0].cards.every((c) => c.face === null));
  act(s, 0, 'blind'); for (const x of [1, 2, 3]) act(s, x, 'ansehen');
  assert.equal(s.phase, 'legen'); assert.deepEqual(game.turn(s), [1, 2, 3]); assert.ok(game.view(s, 0).zones[0].cards.every((c) => c.face === null), 'Wer blind gelegt hat, wartet noch');
  assert.equal(game.view(s, 1).zones[1].cards.filter((c) => c.face).length, 4);
  act(s, 1, 'legen'); act(s, 2, 'nicht'); act(s, 3, 'nicht'); assert.equal(s.phase, 'ansage');
  assert.equal(finished(G('solo', 'S'), [70, 20, 20, 10], { runs: '01', legt: s.legt }).points[0], 15 * 8);
  const all = setup({ legen: true, blind: true }); for (const x of [0, 1, 2, 3]) act(all, x, 'blind'); assert.equal(all.phase, 'ansage');
});

/* ------------------------------------------------------------------ */
/* Spielarten                                                           */
/* ------------------------------------------------------------------ */
test('Farbwenz und Farbgeier: vier Köpfe, dann die Farbe', () => {
  const chain = (g, order) => { for (let i = 1; i < order.length; i++) { assert.equal(winnerOf(`${order[i]} ${order[i - 1]} H7 H8`, g), 1, `${order[i - 1]} schlägt ${order[i]}`); assert.equal(winnerOf(`${order[i - 1]} ${order[i]} H7 H8`, g), 0); } };
  chain(G('fwenz', 'S'), ['CJ', 'SJ', 'HJ', 'DJ', 'SA', 'ST', 'SK', 'SQ', 'S9', 'S8', 'S7']);
  chain(G('fgeier', 'D'), ['CQ', 'SQ', 'HQ', 'DQ', 'DA', 'DT', 'DK', 'DJ', 'D9', 'D8', 'D7']);
  assert.equal(winnerOf('HA S7 CQ HT', G('fwenz', 'S')), 1, 'Die Dame ist im Farbwenz kein Trumpf');
  assert.equal(winnerOf('H9 HQ HA CQ', G('fwenz', 'S')), 2);
});

test('Farbwenz: Laufende ab zwei, Wert wie ein Wenz', () => {
  assert.deepEqual(finished(G('fwenz', 'S'), [70, 20, 20, 10], { runs: '001' }).points, [21, -7, -7, -7]);
  assert.equal(finished(G('fwenz', 'S'), [70, 20, 20, 10], { runs: '01' }).title.de, 'Pik-Wenz gewonnen mit 70 zu 50');
  assert.deepEqual(finished(G('fgeier', 'D'), [50, 30, 20, 20], { runs: '0000001' }).points, [-33, 11, 11, 11], 'sechs Laufende');
});

const HANDS = ['CQ HA H9 C7 C8 S7 S8 D7', 'SQ HK H8 CA C9 CK S9 DA', 'HQ DQ H7 HT ST SK D8 D9', 'CJ SJ HJ DJ CT SA DT DK'];
const bidding = (options, hands = HANDS) => { const s = setup(options); s.hands = hands.map(cards); events.length = 0; return s; };

test('Ansagen mit allen Spielarten: Rangfolge und zweite Frage nach der Farbe', () => {
  const all = { geier: true, farbwenz: true, farbgeier: true, bettel: 'ohne', bettelopen: true };
  const s = bidding(all); act(s, 0, 'spielen');
  assert.deepEqual(ids(s, 0), ['ruf:C', 'ruf:S', 'ruf:D', 'solo:C', 'solo:S', 'solo:H', 'solo:D', 'bettel', 'obettel', 'art:fgeier', 'geier', 'art:fwenz', 'wenz', 'tout', 'zurueck']);
  act(s, 0, 'art:fwenz'); assert.deepEqual(ids(s, 0), ['fwenz:C', 'fwenz:S', 'fwenz:H', 'fwenz:D', 'zurueck']);
  act(s, 0, 'zurueck'); assert.ok(ids(s, 0).includes('art:fwenz')); act(s, 0, 'art:fgeier'); act(s, 0, 'fgeier:D');
  act(s, 1, 'spielen'); assert.ok(!ids(s, 1).some((x) => x.startsWith('ruf')) && ids(s, 1).includes('bettel'), 'Der Zweite braucht eine Stufe mehr als ein Rufspiel'); act(s, 1, 'bettel');
  act(s, 2, 'spielen'); assert.ok(!ids(s, 2).includes('bettel') && ids(s, 2).includes('art:fgeier')); act(s, 2, 'tout'); act(s, 2, 'art:fwenz'); act(s, 2, 'fwenz:H+'); act(s, 3, 'weiter');
  assert.deepEqual(s.game, { type: 'fwenz', suit: 'H', tout: true, seat: 2 });
  const rank = (a, b, o = all) => { const t = bidding(o); for (const [seat, b_] of [[0, a], [1, b]]) { act(t, seat, 'spielen'); if (b_.endsWith('+') !== t.tout) act(t, seat, 'tout'); const kind = b_.split(':')[0]; if (['fwenz', 'fgeier'].includes(kind)) act(t, seat, `art:${kind}`); act(t, seat, b_); } act(t, 2, 'weiter'); act(t, 3, 'weiter'); return t.game.seat; };
  assert.equal(rank('fwenz:C', 'wenz'), 1); assert.equal(rank('wenz', 'fwenz:C'), 0); assert.equal(rank('solo:C', 'obettel'), 1); assert.equal(rank('obettel', 'fgeier:C+'), 1); assert.equal(rank('bettel', 'geier'), 1);
});

test('Bettel: ohne oder mit Trumpf, vorbei mit dem ersten Stich des Spielers', () => {
  const s = playing(['C7 H7 S9 D7 D8', 'C9 HK S7 DA DT', 'C8 HT S8 DK D9', 'CK HA SA SK ST'], G('bettel')); s.size = 5;
  assert.equal(game.view(s, 0).facts.find((f) => f.label.de === 'Trumpf').value.de, 'keiner'); assert.deepEqual(game.view(s, 0).meters, []);
  go(s, 'C7 C9 C8 CK'); assert.equal(s.winners[0], 3); go(s, 'HA H7 HK HT SK S9 S7 S8'); assert.equal(s.phase, 'play');
  const lost = JSON.parse(JSON.stringify(s)); go(s, 'SA D8 DT D9'); go(s, 'ST D7 DA DK'); assert.equal(s.phase, 'end');
  const r = game.result(s); assert.deepEqual(r.points, [9, -3, -3, -3]); assert.equal(r.title.de, 'Bettel gewonnen, kein Stich');
  lost.hands = ['DA D8', 'DT H8', 'DK D9', 'D7 ST'].map(cards); go(lost, 'D7 DA DT DK');
  assert.equal(lost.phase, 'end'); assert.deepEqual(game.result(lost).points, [-9, 3, 3, 3]); assert.equal(game.result(lost).title.de, 'Bettel verloren im 4. Stich');
  assert.equal(winnerOf('SA H7 S7 CQ', G('bettel')), 0, 'Ohne Trumpf sticht nichts'); assert.equal(winnerOf('SA H7 S7 CQ', G('bettel', 'H')), 3, 'Mit Trumpf wie im Rufspiel');
  const m = bidding({ bettel: 'mit' }); act(m, 0, 'spielen'); act(m, 0, 'bettel'); for (const x of [1, 2, 3]) act(m, x, 'weiter'); assert.equal(m.game.suit, 'H');
});

test('Offener Bettel: Nach dem ersten Stich liegen die Karten des Spielers für alle da', () => {
  const s = playing(['C7 H7', 'C9 HK', 'C8 HT', 'CK HA'], G('obettel'), { bettel: 'ohne', bettelopen: true }); s.size = 2;
  assert.ok(game.view(s, 2).zones[0].cards.every((c) => c.face === null)); go(s, 'C7 C9 C8 CK');
  const z = game.view(s, 2).zones[0]; assert.equal(z.open, true); assert.deepEqual(z.cards.map((c) => c.face), ['H7']);
  assert.deepEqual(game.determinize(s, 2, makeRng(3)).hands[0], s.hands[0]);
  go(s, 'HA H7 HK HT'); assert.deepEqual(game.result(s).points, [18, -6, -6, -6]);
});

const WED = ['CQ C7 C8 S7 S8 D7 D8 D9', 'SQ HK H8 HA H9 CK S9 DA', 'HQ DQ H7 HT ST SK CA C9', 'CJ SJ HJ DJ CT SA DT DK'];
test('Hochzeit: anbieten, annehmen, eine Karte zurückgeben, zusammen spielen', () => {
  const s = bidding({ hochzeit: true }, WED);
  assert.deepEqual(ids(s, 0), ['weiter', 'hochzeit', 'spielen']); act(s, 0, 'hochzeit'); assert.ok(!ids(s, 1).includes('hochzeit'), 'nur mit genau einem Trumpf');
  for (const x of [1, 2, 3]) act(s, x, 'weiter');
  assert.equal(s.phase, 'hochzeit'); assert.equal(s.turn, 1); assert.equal(JSON.stringify(game.view(s, 1)).includes('CQ'), false, 'Der Trumpf wird verdeckt angeboten');
  act(s, 1, 'nein'); act(s, 2, 'nehmen'); assert.ok(s.hands[2].includes('CQ.0')); assert.deepEqual(faces(s, 2), ['C9', 'CA', 'SK', 'ST'], 'Trumpf darf man nicht zurückgeben');
  act(s, 2, 'tausch:SK.0'); assert.deepEqual(s.game, { type: 'hochzeit', suit: null, tout: false, seat: 2, mate: 0 }); assert.equal(s.turn, 0); assert.deepEqual(s.hands.map((h) => h.length), [8, 8, 8, 8]);
  assert.deepEqual(game.view(s, 3).seats.map((x) => x.badges.map((b) => b.text.de).join()), ['Mitspieler', '', 'Spieler', '']); assert.equal(game.view(s, 3).meters.length, 2);
  for (let k = 0; k < 20; k++) { const d = game.determinize(s, 2, makeRng(k)); assert.ok(d.hands[0].includes('SK.0')); assert.ok(game.determinize(s, 0, makeRng(k)).hands[2].includes('CQ.0')); const o = game.determinize(s, 1, makeRng(k)); assert.ok(!o.hands[0].some((c) => c[0] === 'H' || 'QJ'.includes(c[1])), 'Alle wissen: Der Anbieter hat keinen Trumpf mehr'); assert.equal(o.ehe.trumpf, null); }
  assert.deepEqual(finished(s.game, [40, 25, 30, 25], { runs: '2201' }).points, [4, -4, 4, -4], 'Rufspieltarif und drei Laufende');
});

test('Hochzeit geht einem Rufspiel vor, aber keinem Einzelspiel. Will sie niemand, gilt das Rufspiel', () => {
  const start = (b) => { const s = bidding({ hochzeit: true }, WED); act(s, 0, 'hochzeit'); act(s, 1, 'spielen'); act(s, 1, b); act(s, 2, 'weiter'); act(s, 3, 'weiter'); return s; };
  assert.equal(start('wenz').game.type, 'wenz'); const s = start('ruf:C'); assert.equal(s.phase, 'hochzeit');
  for (const x of [1, 2, 3]) act(s, x, 'nein'); assert.deepEqual(s.game, { type: 'ruf', suit: 'C', tout: false, seat: 1 }); assert.equal(s.ehe, null);
  const t = start('ruf:C'); act(t, 1, 'nein'); act(t, 2, 'nein'); act(t, 3, 'nehmen'); act(t, 3, 'tausch:CT.0'); assert.equal(t.game.type, 'hochzeit'); assert.equal(t.bids[1], 'spielt', 'Das Rufspiel bleibt geheim');
  const u = bidding({ hochzeit: true }, WED); act(u, 0, 'hochzeit'); for (const x of [1, 2, 3]) act(u, x, 'weiter'); for (const x of [1, 2, 3]) act(u, x, 'nein'); assert.equal(u.phase, 'neu');
});

test('Kreuzrunde: Die ersten beiden offenen Asse bestimmen die Partner', () => {
  const s = setup({ kreuz: 'immer' }); assert.equal(s.phase, 'kreuz'); const [a, b] = s.asse; assert.notEqual(a.seat, b.seat);
  const seen = []; for (let i = 0; i < 8; i++) for (const x of [0, 1, 2, 3]) if (s.hands[x][i][1] === 'A') seen.push(x); assert.equal(a.seat, seen[0]); assert.equal(b.seat, seen.find((x) => x !== seen[0]));
  const other = [0, 1, 2, 3].find((x) => x !== a.seat && x !== b.seat); assert.equal(game.view(s, other).zones[a.seat].cards.filter((c) => c.face).length, 1);
  auto(s); assert.deepEqual(s.game, { type: 'kreuz', suit: null, tout: false, seat: a.seat, mate: b.seat }); assert.equal(s.phase, 'play');
  assert.ok(game.determinize(s, other, makeRng(2)).hands[a.seat].includes(a.card));
  assert.deepEqual(finished(G('kreuz', null, { mate: 1 }), [30, 31, 29, 30], { runs: '02' }).points, [1, 1, -1, -1]);
  assert.equal(setup({ kreuz: 'erste' }, { round: 4 }).phase, 'kreuz'); assert.equal(setup({ kreuz: 'erste' }, { round: 5 }).phase, 'ansage');
  const lost = finished(G('wenz'), [50, 30, 20, 20], { options: { kreuz: 'verloren' }, runs: '01' }); assert.deepEqual(lost.carry, { kreuz: 4 });
  assert.equal(setup({ kreuz: 'verloren' }, { carry: lost.carry }).phase, 'kreuz'); assert.equal(setup({ kreuz: 'verloren' }).phase, 'ansage');
  assert.deepEqual(finished(G('kreuz', null, { mate: 1 }), [30, 31, 29, 30], { options: { kreuz: 'verloren' }, kreuz: 4 }).carry, { kreuz: 3 });
});

test('Davonlaufen verboten: In der Ruffarbe geht nur das Ass', () => {
  const run = (o) => faces(playing(['CA CT CK C9 H7', 'H8 H9 S7 S8 D7', 'C7 D8 DT DK DA', 'C8 HT D9 S9 ST'], { ...G('ruf', 'C'), seat: 2 }, o), 0);
  assert.deepEqual(run({}), ['C9', 'CA', 'CK', 'CT', 'H7']); assert.deepEqual(run({ davonlaufen: false }), ['CA', 'H7']);
});

test('Schieberamsch: Jeder gibt zwei Karten nach links', () => {
  const s = bidding({ weiter: 'ramsch', schieben: true }); for (const x of [0, 1, 2, 3]) act(s, x, 'weiter');
  assert.equal(s.phase, 'schieben'); assert.deepEqual(game.turn(s), [0, 1, 2, 3]);
  act(s, 0, 'waehl:CQ.0'); act(s, 0, 'waehl:HA.0'); assert.equal(ids(s, 0).length, 3, 'zwei gewählte zum Abwählen und der Knopf'); act(s, 0, 'waehl:HA.0'); act(s, 0, 'waehl:H9.0'); act(s, 0, 'geben');
  assert.deepEqual(ids(s, 0), []); for (const x of [1, 2, 3]) { const [a, b] = s.hands[x]; act(s, x, `waehl:${a}`); act(s, x, `waehl:${b}`); act(s, x, 'geben'); }
  assert.equal(s.game.type, 'ramsch'); assert.ok(s.hands[1].includes('CQ.0') && s.hands[1].includes('H9.0') && s.hands[0].includes('CJ.0')); assert.ok(s.hands.every((h) => h.length === 8));
  const d = game.determinize(s, 0, makeRng(4)); assert.ok(d.hands[1].includes('CQ.0')); assert.equal(d.geschoben[1], null);
});

/* ------------------------------------------------------------------ */
/* Stock und Bock                                                       */
/* ------------------------------------------------------------------ */
test('Stock: Alle zahlen beim Neugeben, der Rufspieler gewinnt oder verdoppelt ihn', () => {
  const s = bidding({ stock: true }); for (const x of [0, 1, 2, 3]) act(s, x, 'weiter'); auto(s); assert.equal(s.stock, 4); assert.equal(s.gezahlt, 1);
  assert.equal(game.view(s, 0).facts.find((f) => f.label.de === 'Im Stock').value, '4');
  const at = (eyes, more = {}) => finished(G('ruf', 'S'), eyes, { options: { stock: true, laufende: false }, stock: 4, gezahlt: 1, ...more });
  // Das Pik-Ass liegt bei Sitz 1: Er ist der Mitspieler
  const won = at([40, 30, 25, 25]); assert.deepEqual(won.points, [1 - 1 + 4, 1 - 1, -1 - 1, -1 - 1]); assert.equal(won.carry, null); assert.equal(kit.sum(won.points), 0);
  const lost = at([30, 20, 35, 35]); assert.deepEqual(lost.points, [-1 - 1 - 4, -1 - 1, 1 - 1, 1 - 1]); assert.deepEqual(lost.carry, { stock: 8 }); assert.equal(kit.sum(lost.points), -8);
  const solo = finished(G('solo', 'S'), [70, 20, 20, 10], { options: { stock: true }, runs: '01', stock: 8 }); assert.deepEqual(solo.points, [15, -5, -5, -5]); assert.deepEqual(solo.carry, { stock: 8 }, 'Ein Solo rührt ihn zu viert nicht an');
  const last = finished(G('solo', 'S'), [70, 20, 20, 10], { options: { stock: true }, runs: '01', stock: 8, letzte: true }); assert.deepEqual(last.points, [17, -3, -3, -3]); assert.equal(last.carry, null);
  assert.equal(setup({ stock: true }, { carry: { stock: 8 } }).stock, 8);
  assert.deepEqual(finished(G('wenz'), [70, 30, 20], { options: { stock: true }, runs: '01', stock: 3 }).points, [13, -5, -5], 'Zu dritt geht es immer um ihn');
});

test('Stock über eine ganze Partie: Am Ende geht die Rechnung auf', () => {
  const rng = makeRng(6);
  for (let i = 0; i < 30; i++) {
    const table = new Table({ game, manifest, players: 3 + (i % 2), options: { stock: true, tarif: i % 3 ? 'klein' : 'turnier', bock: true, bockweiter: true }, rounds: 4, seed: i });
    while (!table.over) { if (table.auto()) { table.runAuto(); continue; } if (table.roundOver) { table.nextRound(); continue; } const s = table.turns()[0]; const l = table.legal(s); table.act(s, l.some((a) => a.id === 'weiter') && rng() < 0.8 ? 'weiter' : rng.pick(l).id); }
    assert.equal(kit.sum(table.totals), 0, `Partie ${i}`);
  }
});

test('Bockrunden: Auslöser, Dauer und Verdopplung', () => {
  const at = (g, eyes, options, more = {}) => finished(g, eyes, { options: { bock: true, ...options }, runs: '01', ...more }).carry;
  assert.deepEqual(at(G('solo', 'S'), [50, 30, 20, 20], {}), { bock: 4 }); assert.equal(at(G('solo', 'S'), [70, 20, 20, 10], {}), null);
  assert.equal(at(G('solo', 'S'), [50, 30, 20, 20], { bocksolo: 'aus' }), null); assert.equal(at(G('solo', 'S'), [50, 30, 20, 20], { bocksolo: 'tout' }), null);
  assert.deepEqual(at({ ...G('solo', 'S'), tout: true }, [50, 30, 20, 20], { bocksolo: 'tout' }), { bock: 4 });
  assert.deepEqual(at(G('solo', 'H'), [70, 20, 20, 10], { bockherz: true }), { bock: 4 }); assert.equal(at(G('ruf', 'S'), [30, 20, 35, 35], {}), null);
  assert.deepEqual(at(G('ruf', 'S'), [30, 30, 30, 30], { bock60: true, bockdauer: 'spiel' }), { bock: 1 }, 'Doppler'); assert.equal(at(G('ruf', 'S'), [30, 30, 30, 30], {}), null);
  assert.deepEqual(at(G('solo', 'S'), [50, 30, 20, 20], {}, { bock: 3 }), { bock: 6 }, 'Eine laufende Runde verlängert sich');
  assert.deepEqual(finished(G('solo', 'S'), [70, 20, 20, 10], { options: { bock: true }, runs: '01', bock: 1 }).points, [30, -10, -10, -10]);
  const s = bidding({ bock: true, bockweiter: true }); for (const x of [0, 1, 2, 3]) act(s, x, 'weiter'); auto(s); assert.equal(s.bock, 4);
  assert.equal(at(G('solo', 'S'), [30, 90], {}), null, 'Zu zweit löst ein verlorenes Spiel nichts aus');
});

test('Ohne die Zusatzregeln trägt das Ergebnis nichts weiter', () => assert.equal('carry' in finished(G('solo', 'S'), [70, 20, 20, 10], { runs: '01' }), false));

/* ------------------------------------------------------------------ */
/* Zu dritt und zu zweit                                                */
/* ------------------------------------------------------------------ */
test('Zu dritt: 24 Karten, acht für jeden, nur Einzelspiele, zwei Gegner zahlen', () => {
  const s = setup({ hochzeit: true, kreuz: 'immer', kurz: true }, { players: 3 }); assert.deepEqual(s.hands.map((h) => h.length), [8, 8, 8]); assert.ok(s.hands.flat().every((c) => !'78'.includes(c[1])));
  assert.equal(s.phase, 'ansage'); act(s, 0, 'spielen'); assert.deepEqual(ids(s, 0), ['solo:C', 'solo:S', 'solo:H', 'solo:D', 'wenz', 'tout', 'zurueck']); act(s, 0, 'wenz'); act(s, 1, 'weiter'); act(s, 2, 'weiter'); assert.equal(s.game.type, 'wenz');
  const p = playing(['CJ SA', 'DJ S9', 'HJ ST'], G('wenz')); p.size = 2; go(p, 'CJ DJ HJ SA S9 ST'); assert.equal(p.phase, 'end'); assert.deepEqual(p.eyes, [27, 0, 0]);
  assert.deepEqual(finished(G('solo', 'S'), [70, 30, 20], { runs: '01' }).points, [10, -5, -5]);
});

test('Zu dritt: Ramsch mit einer Jungfrau, Muss-Spiel allein', () => {
  const r = finished({ type: 'ramsch', suit: null, tout: false, seat: null }, [70, 50, 0], { tricks: [5, 3, 0] }); assert.deepEqual(r.points, [-4, 2, 2]);
  const s = setup({ weiter: 'muss' }, { players: 3 }); for (const x of [0, 1, 2]) act(s, x, 'weiter'); assert.ok(s.hands[s.muss].includes('CQ.0')); assert.ok(ids(s, s.turn).every((x) => /^(solo|wenz)/.test(x)));
});

test('Zu zweit: sechzehn Karten auf dem Tisch, Wahl nach vier offenen Karten', () => {
  const s = setup({ geier: true, bettel: 'ohne' }, { players: 2 }); const seen = (viewer, who) => game.view(s, viewer).zones[who].cards.filter((c) => c.face).length;
  assert.equal(s.turn, 0); assert.deepEqual([seen(0, 0), seen(0, 1), seen(1, 0)], [4, 0, 4], 'Beide sehen nur die ersten vier des Ansagers');
  assert.deepEqual(ids(s, 0), ['solo:C', 'solo:S', 'solo:H', 'solo:D', 'geier', 'wenz'], 'Kein Bettel, kein Tout, kein Weiter'); act(s, 0, 'solo:S'); auto(s);
  assert.deepEqual([seen(0, 0), seen(0, 1)], [8, 8]); assert.equal(s.phase, 'play'); assert.ok(ids(s, 1).includes('stoss'));
  const first = game.legal(s, 0).find((a) => a.card).card; const spot = s.tisch[0].findIndex((x) => x.o === first); const below = s.tisch[0][spot].u; act(s, 0, `karte:${first}`);
  assert.equal(seen(0, 0), 7, 'Erst nach dem Stich wird umgedreht'); assert.ok(!ids(s, 1).includes(`karte:${s.tisch[1][0].u}`)); act(s, 1, game.legal(s, 1).find((a) => a.card).id); auto(s); assert.equal(s.tisch[0][spot].o, below); assert.equal(seen(0, 0), 8);
  while (s.phase !== 'end') { act(s, s.turn, game.legal(s, s.turn).find((a) => a.card).id); auto(s); }
  assert.equal(kit.sum(s.eyes), 120); assert.equal(s.winners.length, 16); const r = game.result(s); assert.equal(r.points[0] + r.points[1], 0); assert.equal(r.feats, undefined);
  assert.deepEqual(finished(G('solo', 'S'), [75, 45], { size: 16, tricks: [9, 7], runs: '01' }).points, [5, -5]);
});

/* ------------------------------------------------------------------ */
/* Allgemeines: Spielstände, Wissen, Texte                              */
/* ------------------------------------------------------------------ */
const anyOptions = (rng) => Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value]));

test('Ein Spielstand von vor den Hausregeln läuft weiter', () => {
  const rng = makeRng(8);
  for (let i = 0; i < 40; i++) {
    const options = { weiter: ['neu', 'ramsch', 'muss'][i % 3], legen: i % 2 > 0, stoss: true, geier: i % 4 > 1, kurz: i % 5 === 0 };
    const table = new Table({ game, manifest, players: 4, options, rounds: 2, seed: i }); const { state } = table;
    state.opt = { weiter: options.weiter, geier: options.geier, legen: options.legen, stoss: true };
    for (const k of ['farbe', 'sub', 'hirsch', 'stock', 'gezahlt', 'bock', 'kreuz', 'erste', 'letzte']) delete state[k];
    const loaded = Table.restore(JSON.parse(JSON.stringify(table.snapshot())), { game, manifest });
    while (!loaded.roundOver) { for (const s of [-1, 0, 1, 2, 3]) loaded.view(s); if (loaded.auto()) { loaded.runAuto(); continue; } const s = loaded.turns()[0]; const l = loaded.legal(s); loaded.sample(s, rng); loaded.act(s, l.some((a) => a.id === 'weiter') && rng() < 0.6 ? 'weiter' : rng.pick(l).id); }
    assert.equal(kit.sum(loaded.result.points), 0); assert.ok(loaded.result.points.every(Number.isFinite));
  }
});

test('determinize mit allen Hausregeln: passt zum Wissen des Sitzes und verrät nichts', () => {
  const rng = makeRng(12); const phases = {};
  for (let i = 0; i < 240; i++) {
    const options = anyOptions(rng); if (i % 2) options.hochzeit = true; const players = [4, 4, 3, 2][i % 4]; const table = new Table({ game, manifest, players, options, rounds: 1, seed: 500 + i });
    if (i % 8 === 1 && table.state.phase === 'ansage') { const all = kit.shuffle(table.state.hands.flat(), rng); const t = (c) => c[0] === 'H' || 'QJ'.includes(c[1]); if (all.length === 32) { const one = all.find(t); const rest = all.filter((c) => !t(c)).slice(0, 7); const more = all.filter((c) => c !== one && !rest.includes(c)); table.state.hands = [[one, ...rest], more.slice(0, 8), more.slice(8, 16), more.slice(16)]; } }
    while (!table.over) {
      if (table.auto()) { table.runAuto(); continue; }
      const { state } = table; const seat = rng.int(players); const d = game.determinize(state, seat, rng); phases[state.phase] = (phases[state.phase] || 0) + 1;
      assert.equal(d.loose, undefined, `passende Verteilung (${i}, ${state.phase})`); assert.deepEqual(game.view(d, seat), game.view(state, seat)); assert.deepEqual(game.legal(d, seat), game.legal(state, seat));
      assert.deepEqual(d.hands.map((h) => h.length), state.hands.map((h) => h.length)); assert.deepEqual(d.hands.flat().sort(), state.hands.flat().sort());
      if (state.phase === 'hochzeit' && seat !== state.ehe.von) { const t = d.hands[state.ehe.von].filter((c) => c[0] === 'H' || 'QJ'.includes(c[1])); assert.deepEqual(t, [d.ehe.trumpf], 'genau ein Trumpf'); }
      const who = rng.pick(table.turns()); const legal = table.legal(who); const pick = legal.some((a) => a.id === 'hochzeit') ? 'hochzeit' : legal.some((a) => a.id === 'weiter') && rng() < 0.6 ? 'weiter' : rng.pick(legal).id; table.act(who, pick);
    }
  }
  for (const p of ['blind', 'legen', 'ansage', 'hochzeit', 'tausch', 'schieben', 'play']) assert.ok(phases[p] > 0, `${p} kam vor`);
});

test('Texte: überall Deutsch und Englisch, ohne Gedankenstriche', () => {
  const rng = makeRng(3);
  const walk = (x) => { if (!x || typeof x !== 'object') return; if ('de' in x || 'en' in x) { for (const l of ['de', 'en']) assert.ok(typeof x[l] === 'string' && x[l].trim() && !/undefined|null|NaN|–|—|\[object/.test(x[l]), JSON.stringify(x)); assert.ok(!/\{s(?![0-3]\})/.test(x.de + x.en), x.de); return; } Object.values(x).forEach(walk); };
  walk(manifest.options);
  for (let i = 0; i < 90; i++) {
    const options = { ...anyOptions(rng), hochzeit: true }; const players = 2 + (i % 3); const table = new Table({ game, manifest, players, options, rounds: 1, seed: 300 + i });
    while (!table.over) {
      for (let s = -1; s < players; s++) { walk(table.view(s)); if (s >= 0) for (const a of table.legal(s)) { walk(a); walk(game.explain(table.state, s, a.id)); } }
      if (table.auto()) { table.runAuto(); continue; } const who = table.turns()[0]; const legal = table.legal(who); table.act(who, legal.some((a) => a.id === 'hochzeit') ? 'hochzeit' : legal.some((a) => a.id === 'weiter') && rng() < 0.6 ? 'weiter' : rng.pick(legal).id);
    }
    walk(table.result);
  }
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI-Rechenkern spielt und zählt alle Spielarten wie die Regeln, zu viert und zu dritt', () => {
  const lab = brain._lab; const rng = makeRng(15); const seen = {};
  for (let i = 0; i < 700; i++) {
    const players = 3 + (i % 3 > 0); const options = { weiter: rng.pick(['neu', 'ramsch']), stoss: false, geier: true, farbwenz: true, farbgeier: true, bettel: rng.pick(['ohne', 'mit']), bettelopen: true, hochzeit: true, kreuz: i % 8 ? 'aus' : 'immer', kurz: i % 7 === 0, laufende: rng() < 0.7, jungfrau: rng() < 0.7, davonlaufen: rng() < 0.7 };
    const table = new Table({ game, manifest, players, options, rounds: 1, seed: i });
    if (i % 6 === 1 && !options.kurz && table.state.phase === 'ansage') { const all = kit.shuffle(table.state.hands.flat(), rng); const t = (c) => c[0] === 'H' || 'QJ'.includes(c[1]); const one = all.find(t); const rest = all.filter((c) => !t(c)).slice(0, 7); const more = all.filter((c) => c !== one && !rest.includes(c)); if (players === 4) table.state.hands = [[one, ...rest], more.slice(0, 8), more.slice(8, 16), more.slice(16)]; }
    const pass = options.weiter === 'ramsch' && rng() < 0.6;
    while (table.state.phase !== 'play') { if (table.auto()) { table.runAuto(); continue; } const s = table.turns()[0]; const l = table.legal(s); table.act(s, l.some((a) => a.id === 'hochzeit') ? 'hochzeit' : l.some((a) => a.id === 'weiter') && (pass || rng() < 0.3) ? 'weiter' : rng.pick(l).id); }
    const { state } = table; seen[state.game.type] = (seen[state.game.type] || 0) + 1;
    lab.contract(state.game, options.kurz, false, players, { rate: { ruf: 1, solo: 5, extra: 1, bettel: 3, runs: options.laufende, maids: options.jungfrau }, stay: !options.davonlaufen });
    lab.begin([0, 1, 2, 3].map((s) => lab.maskOf(state.hands[s] || [])), state.first, -1); lab.countRuns();
    while (!table.over) { if (table.auto()) { table.runAuto(); continue; } const s = table.turns()[0]; assert.equal(lab.next(), s); const legal = table.legal(s); let mask = 0; for (const a of legal) mask |= 1 << lab.bit(a.card); assert.equal(lab.legalOf(s), mask, `Runde ${i}, ${state.game.type}`); const { card, id } = rng.pick(legal); table.act(s, id); lab.play(s, lab.bit(card)); }
    const tie = state.game.type === 'ramsch' && new Set(state.eyes.map((e, s) => `${e}/${state.tricks[s]}`)).size < players;
    if (!tie) for (let s = 0; s < players; s++) assert.equal(lab.payoff(s), table.result.points[s], `Runde ${i}, ${state.game.type}`);
  }
  for (const k of ['ruf', 'hochzeit', 'kreuz', 'ramsch', 'wenz', 'geier', 'fwenz', 'fgeier', 'solo', 'bettel', 'obettel']) assert.ok(seen[k] > 2, `${k}: ${seen[k]}`);
});

test('KI: Die genaue Rechnung im Bettel stimmt mit einer vollständigen Suche überein', () => {
  const lab = brain._lab; const rng = makeRng(9); const deck = kit.buildDeck(manifest.deck); const c0 = { rng, emit() {} };
  const plain = (s) => { while (game.auto(s)) game.apply(s, null, game.auto(s).id, c0); if (s.phase === 'end') return s.tricks[0] === 0; const p = s.turn; for (const a of game.legal(s, p)) { if (!a.card) continue; const t = JSON.parse(JSON.stringify(s)); game.apply(t, p, a.id, c0); if (plain(t) === (p === 0)) return p === 0; } return p !== 0; };
  let won = 0;
  for (let i = 0; i < 90; i++) {
    const suit = i % 2 ? 'H' : null; const n = 3 + (i % 3 > 0); const c = kit.shuffle(n === 3 ? deck.filter((x) => !'78'.includes(x[1])) : deck, rng); const first = rng.int(n);
    const s = setup({ bettel: suit ? 'mit' : 'ohne', stoss: false }, { players: n, dealer: (first + n - 1) % n }); Object.assign(s, { hands: s.hands.map((_, j) => c.slice(j * 3, j * 3 + 3)), size: 3, phase: 'play', game: G('bettel', suit), turn: first });
    lab.contract(s.game, false, false, n); lab.setSize(3); lab.begin([0, 1, 2, 3].map((j) => lab.maskOf(s.hands[j] || [])), first, -1); const fast = lab.staysClean(1e8); assert.equal(fast, plain(s), `Endspiel ${i}`); if (fast) won++;
  }
  assert.ok(won > 10 && won < 80);
});

const ask = (state, seat, level, rng) => { const legal = game.legal(state, seat); const id = brain.choose({ view: game.view(state, seat), legal, seat, level, rng, game, options: {}, sample: () => game.determinize(state, seat, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist erlaubt`); return id; };

test('KI spielt vollständige Partien mit allen Hausregeln und jeder Spielerzahl', () => {
  const rng = makeRng(5);
  for (let i = 0; i < 24; i++) {
    const players = 2 + (i % 3); const options = { ...anyOptions(rng), hochzeit: true, stock: i % 2 > 0, weiter: ['neu', 'ramsch', 'muss'][(i >> 1) % 3] }; const table = new Table({ game, manifest, players, options, rounds: 1, seed: 70 + i }); let guard = 0;
    while (!table.over) { assert.ok(++guard < 3000); if (table.auto()) { table.runAuto(); continue; } const s = table.turns()[0]; table.act(s, ask(table.state, s, i % 8 ? 1 + ((s + i) % 2) : 3, rng)); }
  }
});

/** Spielt die Ansage eines Sitzes bis zum fertigen Gebot. */
function bidOf(state, level, rng) { for (let k = 0; k < 6; k++) { const id = ask(state, 0, level, rng); game.apply(state, 0, id, ctx()); if (state.turn !== 0 || state.phase !== 'ansage') return state.bids[0]; } return assert.fail('findet kein Gebot'); }
const dealt = (hand, options, rng) => { const deck = kit.buildDeck(manifest.deck); const mine = cards(hand); const rest = kit.shuffle(deck.filter((c) => !mine.includes(c)), rng); const s = setup(options); s.hands = [mine, rest.slice(0, 8), rest.slice(8, 16), rest.slice(16)]; return s; };

test('KI sagt die neuen Spiele an, wenn das Blatt passt', () => {
  const rng = makeRng(21); const all = { farbwenz: true, farbgeier: true, bettel: 'ohne', hochzeit: true };
  for (const level of [2, 3]) {
    assert.match(bidOf(dealt('CJ SJ HJ SA ST SK S9 CA', all, rng), level, rng), /^(fwenz:S|wenz)\+?$/, `Farbwenz, Stufe ${level}`);
    assert.match(bidOf(dealt('CQ SQ HQ DA DT DK D9 CA', all, rng), level, rng), /^(fgeier:D|solo:D)\+?$/, `Farbgeier, Stufe ${level}`);
    assert.equal(bidOf(dealt('C7 C8 C9 S7 S8 H7 H8 D7', all, rng), level, rng), 'bettel', `Bettel, Stufe ${level}`);
    assert.equal(bidOf(dealt('CK CT C9 SK ST DT DK H9', all, rng), level, rng), 'hochzeit', `Hochzeit, Stufe ${level}`);
  }
});

test('KI nimmt eine Hochzeit mit gutem Blatt an, mit schwachem nicht, und gibt etwas Vernünftiges zurück', () => {
  const rng = makeRng(22);
  const offered = (hand) => { const deck = kit.buildDeck(manifest.deck); const mine = cards(hand); const t = (c) => c[0] === 'H' || 'QJ'.includes(c[1]); const free = kit.shuffle(deck.filter((c) => !mine.includes(c)), rng); const wed = [free.find(t), ...free.filter((c) => !t(c)).slice(0, 7)]; const rest = free.filter((c) => !wed.includes(c)); const s = setup({ hochzeit: true }); s.hands = [mine, rest.slice(0, 8), rest.slice(8), wed]; for (const x of [0, 1, 2]) game.apply(s, x, 'weiter', ctx()); game.apply(s, 3, 'hochzeit', ctx()); assert.equal(s.turn, 0); return s; };
  for (const level of [2, 3]) {
    const s = offered('CQ SQ HQ CJ HA H9 S7 DA'); assert.equal(ask(s, 0, level, rng), 'nehmen', `Stufe ${level}`); game.apply(s, 0, 'nehmen', ctx()); assert.equal(ask(s, 0, level, rng), 'tausch:S7.0', `Stufe ${level}`);
    assert.equal(ask(offered('H7 H8 S7 S8 S9 D8 D9 C9'), 0, level, rng), 'nein', `Stufe ${level}`);
  }
});

test('KI im Bettel: Der Spieler bleibt drunter, die anderen lassen ihn nicht entkommen', () => {
  const rng = makeRng(23); const deck = kit.buildDeck(manifest.deck);
  const at = (led, hand, seat, g = G('bettel')) => { const fixed = [...led.split(' ').filter(Boolean).map((f) => [`${f}.0`])]; const mine = cards(hand); const rest = kit.shuffle(deck.filter((c) => !mine.includes(c) && !fixed.flat().includes(c)), rng); const s = setup({ bettel: 'ohne', stoss: false }, { dealer: (seat - fixed.length + 7) % 4 }); const first = s.first; Object.assign(s, { phase: 'play', game: g, bids: ['bettel', 'weiter', 'weiter', 'weiter'], turn: first, hands: [[], [], [], []] }); fixed.forEach((c, i) => { s.hands[(first + i) % 4] = c; }); s.hands[seat] = mine; s.hands = s.hands.map((h) => h.concat(rest.splice(0, 8 - h.length))); fixed.forEach((c) => game.apply(s, s.turn, `karte:${c[0]}`, ctx())); return s; };
  for (const level of [2, 3]) for (let i = 0; i < 3; i++) {
    assert.equal(ask(at('CK', 'C7 CQ CA S7 S8 H7 H8 D7', 0), 0, level, rng), 'karte:CQ.0', `Stufe ${level}: so hoch wie möglich drunter`);
    assert.equal(ask(at('CK', 'S7 S8 SA H7 H8 D7 D8 D9', 0), 0, level, rng), 'karte:SA.0', `Stufe ${level}: Gefährliches abwerfen`);
    // Sitz 0 hat die Zehn ausgespielt und liegt vorn: Sitz 3 ist Letzter und darf nicht überbieten
    assert.equal(ask(at('CT C8 C7', 'C9 CA S9 ST H9 HT D9 DT', 3), 3, level, rng), 'karte:C9.0', `Stufe ${level}: den Stich beim Spieler lassen`);
  }
});

test('KI zu zweit: nimmt den fetten Stich billig und schenkt nichts', () => {
  const rng = makeRng(24);
  const table = (led, top) => { const s = setup({ stoss: false }, { players: 2 }); const deck = kit.buildDeck(manifest.deck); const fixed = [`${led}.0`, ...cards(top)]; const rest = kit.shuffle(deck.filter((c) => !fixed.includes(c)), rng); const mine = cards(top); s.tisch = [[`${led}.0`, ...rest.splice(0, 7)], mine.concat(rest.splice(0, 8 - mine.length))].map((l) => l.map((o) => ({ o, u: rest.pop(), auf: true }))); s.hands = s.tisch.map((l) => l.flatMap((x) => [x.o, x.u])); s.phase = 'play'; s.flip = []; s.game = G('solo', 'S'); s.turn = 0; game.apply(s, 0, `karte:${led}.0`, ctx()); return s; };
  for (const level of [2, 3]) for (let i = 0; i < 3; i++) {
    assert.match(ask(table('HA', 'S7 S8 D7 D8 D9 C7 C8 C9'), 1, level, rng), /^karte:S[78]/, `Stufe ${level}`);
    assert.ok(!/T|A/.test(ask(table('CQ', 'SK ST SA S9 S8 DT DA HT'), 1, level, rng).slice(7, 8)), `Stufe ${level}`);
  }
});
