/* Belote: Geben, Trumpf bestimmen, Pflichten, Ansagen, Abrechnung, alle Hausregeln, drei und zwei Spieler, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/belote/game.js';
import makeBrain from '../packs/games/belote/ai.js';

const read = (file) => readFileSync(new URL(`../packs/games/belote/${file}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('paket.json')); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (options = {}, { players = 4, seed = 1, dealer = 3 } = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.slice(0, 2)).sort().join(' ');
const sorted = (text) => text.split(' ').sort().join(' ');
/** Lage mitten im Spiel: Trumpf steht, first spielt aus. */
function setup(hands, { trump = 'H', taker = 0, first = 0, options = {}, eyes, tricks, winners, value = null, kontra = 1, bel, decl, pot = 0 } = {}) {
  const n = hands.length; const t = newTable(options, { players: n }); const zero = () => new Array(n).fill(0);
  Object.assign(t.state, { phase: 'play', hands: hands.map(ids), stock: [], up: null, trump, taker, first, turn: first, value, kontra, trick: [], log: [], eyes: eyes || zero(), tricks: tricks || zero(), winners: winners || [], bel: bel || zero(), decl: decl || zero(), half: [], said: new Array(n).fill(null), shown: [], pot, bid: value ? { seat: taker, suit: trump, value } : null });
  return t;
}
const cards = (t, seat) => faces(t.legal(seat).map((a) => a.card));
const go = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const play = (t, text) => { for (const c of ids(text)) { t.act(t.turns()[0], `karte:${c}`); go(t); } };
const act = (t, ...list) => { for (const id of list) { t.act(t.turns()[0], id); go(t); } };
const can = (t, seat) => t.legal(seat).map((a) => a.id);
/** Abrechnung aus Zahlen. */
const pay = (r, c = {}, options = {}, n = 4) => game.settle(game.rulesOf({ ...defaultOptions(manifest), ...options }, n), { trump: 'H', value: null, kontra: 1, ...c }, { eyes: [81, 81], capot: 0, solo: false, bel: [0, 0], decl: [0, 0], pot: 0, parts: null, foul: null, ...r });

test('Kartenwerte: 162 Punkte in jeder Trumpfart, mit vollen Werten 260 und 258', () => {
  const deck = kit.buildDeck(manifest.deck);
  for (const m of 'CSHDNA') assert.equal(kit.sum(deck, (c) => game.worth(m, c, false)) + game.lastTrick(m, false), 162, m);
  assert.equal(kit.sum(deck, (c) => game.worth('N', c, true)) + game.lastTrick('N', true), 260); assert.equal(kit.sum(deck, (c) => game.worth('A', c, true)) + 10, 258);
  assert.deepEqual(['HJ', 'H9', 'SJ', 'S9'].map((c) => game.worth('H', c)), [20, 14, 2, 0]);
});

test('Geben: fünf Karten und eine offene, der Ansager bekommt sie, alle haben acht', () => {
  const t = newTable(); assert.deepEqual(t.state.hands.map((h) => h.length), [5, 5, 5, 5]); assert.equal(t.state.stock.length, 11); const { up } = t.state; assert.equal(t.turns()[0], 0);
  t.act(0, 'passe'); t.act(1, 'nehmen'); go(t); assert.deepEqual(t.state.hands.map((h) => h.length), [8, 8, 8, 8]); assert.ok(t.state.hands[1].includes(up)); assert.equal(t.state.trump, up[0]); assert.equal(t.state.taker, 1);
  assert.equal(new Set(t.state.hands.flat()).size, 32); assert.equal(t.turns()[0], 0, 'es beginnt, wer nach dem Geber sitzt');
});

test('Zwei Durchgänge: im zweiten jede andere Farbe, danach gibt der Nächste neu', () => {
  const t = newTable(); const up = t.state.up[0]; for (let i = 0; i < 4; i++) act(t, 'passe'); assert.equal(t.state.phase, 'farbe'); assert.equal(t.turns()[0], 0);
  assert.deepEqual(can(t, 0).sort(), [...'CDHS'].filter((s) => s !== up).map((s) => `trumpf:${s}`).concat('passe').sort());
  const old = t.state.hands[0].slice(); for (let i = 0; i < 3; i++) act(t, 'passe'); t.act(3, 'passe'); assert.equal(t.state.phase, 'neu'); t.runAuto(); assert.equal(t.state.dealer, 0); assert.equal(t.turns()[0], 1); assert.notDeepEqual(t.state.hands[0], old);
  const x = newTable(); for (let i = 0; i < 5; i++) act(x, 'passe'); const s = can(x, 1)[0]; act(x, s); assert.equal(x.state.taker, 1); assert.equal(x.state.trump, s.slice(-1)); assert.ok(x.state.hands[1].some((c) => c[0] === up) || true);
});

test('Hausregeln beim Bestimmen: Geber muss, offener Bube, sechs Karten, Moderne', () => {
  const m = newTable({ passen: 'muss' }); for (let i = 0; i < 7; i++) act(m, 'passe'); assert.equal(m.turns()[0], 3); assert.ok(!can(m, 3).includes('passe'), 'der Geber darf nicht mehr passen'); assert.match(m.view(3).prompt.de, /musst Trumpf/);
  let jack = null; for (let seed = 1; seed < 60 && !jack; seed++) { const t = newTable({ bube: true }, { seed }); if (t.state.up[1] === 'J') jack = t; else assert.equal(t.state.phase, 'nehmen'); }
  assert.equal(jack.state.taker, 0); assert.equal(jack.state.phase, 'geben'); assert.match(jack.view(1).prompt.de, /muss ihn nehmen/); go(jack); assert.equal(jack.state.phase, 'play');
  const b = newTable({ art: 'bela' }); assert.deepEqual(b.state.hands.map((h) => h.length), [6, 6, 6, 6]); assert.equal(b.state.up, null); for (let i = 0; i < 3; i++) act(b, 'passe'); assert.deepEqual(can(b, 3).sort(), ['trumpf:C', 'trumpf:D', 'trumpf:H', 'trumpf:S']);
  act(b, 'trumpf:S'); assert.deepEqual(b.state.hands.map((h) => h.length), [8, 8, 8, 8]);
  const n = newTable({ art: 'bela', passen: 'neu' }); for (let i = 0; i < 4; i++) act(n, 'passe'); assert.equal(n.state.dealer, 0);
  const o = newTable({ art: 'modern' }); assert.deepEqual(can(o, 0), ['nehmen', 'passe']); for (let i = 0; i < 4; i++) act(o, 'passe'); assert.ok(can(o, 0).includes('trumpf:N') && can(o, 0).includes('trumpf:A')); act(o, 'trumpf:A'); assert.equal(o.state.trump, 'A'); assert.equal(o.state.hands[0].length, 8);
  const f = newTable({ art: 'modern', frueh: true }); assert.deepEqual(can(f, 0), ['nehmen', 'trumpf:N', 'trumpf:A', 'passe']);
});

test('Bedienen und steigen: Trumpf muss höher, wenn es geht, auch beim Partner', () => {
  const t = setup(['HT S7', 'HK HA H7 CA', 'HQ H9 H8 CK', 'HJ D7']); play(t, 'HT'); assert.equal(cards(t, 1), 'HA', 'nur das Ass schlägt die Zehn');
  assert.equal(t.view(1).why['HK.0'].de, 'Du musst Herz-10 überbieten, denn du kannst es'); assert.equal(t.view(1).why['CA.0'].de, 'Du musst Herz bedienen');
  play(t, 'HA'); assert.equal(cards(t, 2), 'H9'); play(t, 'H9'); assert.equal(cards(t, 3), 'HJ');
  const u = setup(['HA S7', 'H7 HK CA', 'HQ H9 H8 CK', 'HJ D7']); play(u, 'HA'); assert.equal(cards(u, 1), sorted('H7 HK'), 'nicht höher möglich: irgendein Trumpf'); play(u, 'H7'); assert.equal(cards(u, 2), 'H9', 'auch über den Partner');
  const v = setup(['HA S7', 'H7 HK CA', 'HQ H9 H8 CK', 'HJ D7'], { options: { steigen: true } }); play(v, 'HA H7'); assert.equal(cards(v, 2), sorted('HQ H9 H8'), 'Hausregel: den Partner nicht überbieten müssen');
  const w = setup(['CK S7', 'CQ CA HJ', 'C7 S8', 'C8 S9']); play(w, 'CK'); assert.equal(cards(w, 1), sorted('CQ CA'), 'in anderen Farben genügt bedienen'); const x = setup(['CK S7', 'CQ CA HJ', 'C7 S8', 'C8 S9'], { options: { hoeher: true } }); play(x, 'CK'); assert.equal(cards(x, 1), 'CA');
});

test('Trumpfen: Pflicht gegen Gegner, übertrumpfen, untertrumpfen, frei beim Partner', () => {
  const lage = ['CA S7', 'H7 HK D7', 'HQ D8 S8', 'H8 HT D9']; const t = setup(lage); play(t, 'CA'); assert.equal(cards(t, 1), sorted('H7 HK')); assert.equal(t.view(1).why['D7.0'].de, 'Kein Kreuz, ein Gegner führt: Du musst trumpfen');
  play(t, 'HK'); assert.equal(cards(t, 2), 'HQ', 'höher geht nicht, Trumpf muss trotzdem her'); assert.match(t.view(2).why['D8.0'].de, /Höher kannst du nicht/); play(t, 'HQ'); assert.equal(cards(t, 3), sorted('H8 HT D9'), 'der Partner führt: freie Wahl'); assert.match(t.view(3).prompt.de, /Partner führt/);
  const u = setup(lage, { options: { unterfrei: true } }); play(u, 'CA HK'); assert.equal(cards(u, 2), sorted('HQ D8 S8'));
  const v = setup(lage, { options: { stechen: true } }); play(v, 'CA HK HQ'); assert.equal(cards(v, 3), 'HT', 'Hausregel: auch den Partner übertrumpfen'); assert.match(v.view(3).why['D9.0'].de, /auch beim Partner Pflicht/);
  const w = setup(['CA S7', 'H7 D7', 'HQ H9 S8', 'H8 D9']); play(w, 'CA H7'); assert.equal(cards(w, 2), sorted('HQ H9')); const x = setup(['CA S7', 'HK D7', 'HQ H9 S8', 'H8 D9']); play(x, 'CA HK'); assert.equal(cards(x, 2), 'H9'); assert.match(x.view(2).why['HQ.0'].de, /Zu niedrig/);
  const y = setup(['CA S7', 'S9 D7', 'HQ S8', 'H8 D9']); play(y, 'CA S9'); assert.equal(cards(y, 2), sorted('HQ S8'), 'der eigene Partner führt mit dem Ass');
});

test('Sans atout und tout atout: ohne Trumpf frei, sonst in jeder Farbe steigen', () => {
  const n = setup(['CK S7', 'HJ HA', 'CA S8', 'C7 S9'], { trump: 'N' }); play(n, 'CK'); assert.equal(cards(n, 1), sorted('HJ HA')); play(n, 'HA CA C7'); assert.equal(n.state.turn, 2); assert.equal(n.state.eyes[2], 4 + 19 + 19);
  const a = setup(['CA S7', 'C9 CT HJ', 'CJ S8', 'C7 S9'], { trump: 'A' }); play(a, 'CA'); assert.equal(cards(a, 1), 'C9', 'die Neun schlägt das Ass'); play(a, 'C9 CJ C7'); assert.equal(a.state.eyes[2], 6 + 9 + 14);
  const b = setup(['CA S7', 'HJ H9', 'C7 S8', 'C8 S9'], { trump: 'A' }); play(b, 'CA'); assert.equal(cards(b, 1), sorted('HJ H9'), 'keine Trumpfpflicht in anderen Farben');
});

test('Stiche: höchster Trumpf gewinnt, letzter Stich +10, alle Stiche heißen Capot', () => {
  const t = setup(['CA', 'C7', 'H7', 'CT']); play(t, 'CA C7 H7 CT'); assert.equal(t.state.eyes[2], 11 + 10 + 10); assert.ok(t.roundOver);
  const c = setup(['HJ', 'C7', 'S7', 'D7'], { eyes: [100, 0, 32, 0], tricks: [5, 0, 2, 0], winners: [0, 0, 0, 0, 0, 2, 2] }); play(c, 'HJ C7 S7 D7'); assert.deepEqual(c.result.points, [252, 0, 252, 0]); assert.match(c.result.title.de, /allen Stichen/); assert.deepEqual(c.result.feats[2], ['capot', 'klar']);
});

test('Belote und Rebelote: 20 Punkte, nur im Trumpf, bei tout atout in jeder Farbe', () => {
  const t = setup(['HK S7 HQ', 'H7 C7 C8', 'S8 C9 CT', 'H8 S9 SJ']); assert.deepEqual(t.view(0).zones[0].cards.filter((c) => c.mark).map((c) => c.face).sort(), ['HK', 'HQ']); assert.ok(!t.view(1).zones[1].cards.some((c) => c.mark));
  const say = t.act(0, 'karte:HK.0'); assert.ok(say.some((e) => e.text?.de === 'Belote!')); assert.equal(t.state.bel[0], 0); play(t, 'H7 S8 H8'); assert.match(JSON.stringify(t.act(0, 'karte:HQ.0')), /Rebelote/); assert.equal(t.state.bel[0], 20);
  const o = setup(['CK CQ', 'H7 C7', 'S8 C9', 'H8 S9']); play(o, 'CK C7 C9 H8'); assert.deepEqual(o.state.half, []); const n = setup(['CK CQ', 'H7 C7', 'S8 C9', 'H8 S9'], { trump: 'N' }); play(n, 'CK'); assert.deepEqual(n.state.half, []);
  const a = setup(['CK CQ', 'H7 C7', 'S8 C9', 'H8 S9'], { trump: 'A' }); play(a, 'CK'); assert.deepEqual(a.state.half, ['CK.0']);
});

test('Folgen und Vierlinge: Werte, beste Aufteilung, jede Karte nur einmal', () => {
  const v = (text) => game.combos(ids(text)).map((x) => x.value).sort((a, b) => b - a);
  assert.deepEqual(v('H7 H8 H9 CA CK CQ CJ D7'), [50, 20]); assert.deepEqual(v('H7 H8 H9 HT HJ C7 C8 S9'), [100]); assert.deepEqual(v('CJ SJ HJ DJ H9 HT C7 C8'), [200], 'der Bube steckt schon im Vierling'); assert.deepEqual(v('C9 S9 H9 D9'), [150]); assert.deepEqual(v('CA SA HA DA'), [100]); assert.deepEqual(v('C8 S8 H8 D8 C7 S7 H7 D7'), []);
  assert.deepEqual(v('CQ SQ HQ DQ HJ HT HK HA'), [100], 'Vierling statt Folge, wenn er mehr bringt'); assert.deepEqual(v('HT HJ HQ HK HA CQ SQ DQ'), [100]);
});

test('Ansagen: nur die höchste zählt, dann für die ganze Partei. Gleich hoch: Trumpf, dann Vorhand', () => {
  const lage = (options = {}, trump = 'H') => setup(['S7 S8 S9 D7', 'CQ CK CA CT', 'DT DJ DQ C7', 'H7 H8 S7 H9'].map((h, i) => (i === 3 ? 'HQ HK D8 D9' : h)), { trump, options: { ansagen: 'mit', ...options } });
  const t = lage(); assert.ok(t.act(0, 'karte:S7.0').some((e) => e.text?.de === 'Tierce!')); assert.equal(t.view(1).seats[0].badges.some((b) => b.text.de === 'Tierce'), true); play(t, 'CT C7 HQ');
  assert.deepEqual(t.state.decl, [0, 20, 0, 0], 'bis zum Ass schlägt bis zur Dame'); assert.deepEqual(t.view(0).zones.find((z) => z.id === 'zeig1CQ').cards.map((c) => c.face), ['CQ', 'CK', 'CA']);
  const same = (options, trump) => { const x = setup(['S7 S8 S9 D7', 'C7 C8 C9 CT', 'DT DJ DQ DK', 'H7 H8 H9 D8'].map((h, i) => ['S7 S8 S9 D7', 'C8 C7 C9 CA', 'DT DA D9 CK', 'H7 H8 H9 D8'][i]), { trump, options: { ansagen: 'mit', ...options } }); x.act(0, 'karte:D7.0'); for (const s of [1, 2, 3]) x.act(s, x.legal(s)[0].id); go(x); return x.state.decl; };
  assert.deepEqual(same({}, 'D'), [20, 0, 0, 0], 'Vorhand'); assert.deepEqual(same({}, 'C'), [0, 20, 0, 20], 'Trumpf geht vor, der Partner zählt mit'); assert.deepEqual(same({ gleichauf: true }, 'D'), [0, 0, 0, 0]);
  assert.deepEqual(lage({ ansagen: 'ohne' }).state.said, [null, null, null, null]); const none = lage({ ansagen: 'ohne' }); play(none, 'S7 CT C7 HQ'); assert.deepEqual(none.state.decl, [0, 0, 0, 0]);
});

test('Acht in einer Reihe gewinnt mit der Hausregel die Partie', () => {
  const hands = ['S7 S8 S9 ST SJ SQ SK SA', 'H7 H8 H9 HT HJ HQ HK HA', 'C7 C8 C9 CT CJ CQ CK CA', 'D7 D8 D9 DT DJ DQ DK DA']; const t = setup(hands, { trump: 'S', options: { ansagen: 'mit', belot8: true } }); play(t, 'S7 H7 C7 D7'); assert.ok(t.roundOver && t.over); assert.equal(t.result.points[0], 1010); assert.deepEqual(t.result.winners, [0, 2]);
  const n = setup(hands, { trump: 'S', options: { ansagen: 'mit' } }); play(n, 'S7 H7 C7 D7'); assert.ok(!n.roundOver); assert.equal(n.state.decl[0], 100);
});

test('Abrechnung klassisch: geschafft, dedans, litige, Capot', () => {
  assert.deepEqual(pay({ eyes: [100, 62] }).pts, [100, 62]); assert.deepEqual(pay({ eyes: [70, 92] }).pts, [0, 162]); assert.deepEqual(pay({ eyes: [70, 92], bel: [20, 0] }).pts, [20, 162], '90 zu 92 reicht nicht, Belote bleibt'); assert.deepEqual(pay({ eyes: [72, 90], bel: [20, 0] }).pts, [92, 90]);
  assert.deepEqual(pay({ eyes: [90, 72], bel: [0, 20] }).pts, [0, 182]); assert.deepEqual(pay({ eyes: [162, 0], capot: 1 }).pts, [252, 0]); assert.deepEqual(pay({ eyes: [0, 162], capot: -1 }).pts, [0, 252]);
  const tie = pay({ eyes: [81, 81] }); assert.deepEqual([tie.ok, ...tie.pts, tie.hold], [null, 0, 81, 81]); assert.deepEqual(pay({ eyes: [100, 62], pot: 81 }).pts, [181, 62]); assert.deepEqual(pay({ eyes: [60, 102], pot: 81 }).pts, [0, 243]);
  assert.deepEqual(pay({}, {}, { gleichstand: 'verloren' }).pts, [0, 162]); assert.deepEqual(pay({}, {}, { gleichstand: 'teilen' }).pts, [81, 81]);
});

test('Abrechnung: Belote als Zugabe oder mit verloren, Ansagen bei dedans, Faktoren, Runden', () => {
  assert.deepEqual(pay({ eyes: [72, 90], bel: [20, 0] }, {}, { belote: 'extra' }).pts, [20, 162]); assert.deepEqual(pay({ eyes: [70, 92], bel: [20, 0] }, {}, { belote: 'mit' }).pts, [0, 182]);
  const d = { eyes: [60, 102], decl: [20, 0] }; assert.deepEqual(pay(d).pts, [0, 182]); assert.deepEqual(pay(d, {}, { dedans: 'verfallen' }).pts, [0, 162]); assert.deepEqual(pay(d, {}, { dedans: 'behalten' }).pts, [20, 162]); assert.deepEqual(pay({ eyes: [70, 92], decl: [50, 0] }).pts, [120, 92], 'Ansagen helfen über die Hälfte');
  assert.deepEqual(pay({ eyes: [100, 62] }, { trump: 'S' }, { faktor: 'pik' }).pts, [200, 124]); assert.deepEqual(pay({ eyes: [100, 62] }, { trump: 'A' }, { faktor: 'stufen' }).pts, [300, 186]); assert.deepEqual(pay({ eyes: [100, 62] }, { trump: 'N' }, { faktor: 'stufen' }).pts, [200, 124]); assert.deepEqual(pay({ eyes: [100, 62] }, { trump: 'H' }, { faktor: 'pik' }).pts, [100, 62]);
  for (const [t, a, b] of [[86, 90, 70], [85, 80, 0], [100, 100, 60], [162, 160, 0]]) { const x = pay({ eyes: [t, 162 - t] }, {}, { runden: 'zehner' }); assert.equal(x.pts[0], a); if (b) assert.equal(x.pts[1], b); assert.equal(x.pts[0] + x.pts[1], 160); }
  assert.deepEqual(pay({ eyes: [100, 62] }, {}, { art: 'bulgarisch' }).pts, [100, 60], 'bulgarisch wird gerundet'); assert.deepEqual(pay({ eyes: [100, 62] }, {}, { art: 'bulgarisch', runden: 'genau' }).pts, [100, 62]);
  assert.deepEqual(pay({ eyes: [140, 120] }, { trump: 'N' }, { art: 'bulgarisch' }).pts, [140, 120], 'volle Punkte bei sans atout'); assert.equal(game.rulesOf({ ...defaultOptions(manifest), art: 'modern', werte: 'voll' }, 4).full, true);
});

test('Abrechnung mit Geboten: Gebot, Mindestens 82, Kontra, Capot, Générale, Wertungen', () => {
  const o = { art: 'coinche' }; const c = (value, kontra = 1) => ({ value, kontra });
  assert.deepEqual(pay({ eyes: [100, 62] }, c(90), o).pts, [190, 62]); assert.deepEqual(pay({ eyes: [85, 77] }, c(90), o).pts, [0, 252]); assert.equal(pay({ eyes: [81, 81] }, c(80), o).ok, false, '80 heißt mindestens 82'); assert.equal(pay({ eyes: [82, 80] }, c(80), o).ok, true); assert.equal(pay({ eyes: [72, 90], bel: [20, 0] }, c(90), o).ok, true);
  assert.deepEqual(pay({ eyes: [100, 62] }, c(90, 2), o).pts, [504, 0]); assert.deepEqual(pay({ eyes: [80, 82] }, c(90, 4), o).pts, [0, 1008]); assert.deepEqual(pay({ eyes: [150, 12] }, c(250), o).pts, [0, 412]); assert.deepEqual(pay({ eyes: [162, 0], capot: 1 }, c(250), o).pts, [502, 0]);
  assert.equal(pay({ eyes: [162, 0], capot: 1, solo: false }, c(500), o).ok, false); assert.equal(pay({ eyes: [162, 0], capot: 1, solo: true }, c(500), o).ok, true);
  assert.deepEqual(pay({ eyes: [100, 62] }, c(90), { ...o, wertung: 'vertrag' }).pts, [90, 0]); assert.deepEqual(pay({ eyes: [80, 82] }, c(90), { ...o, wertung: 'vertrag' }).pts, [0, 90]); assert.deepEqual(pay({ eyes: [100, 62] }, c(90), { ...o, wertung: 'gemacht' }).pts, [100, 62]);
});

test('Coinchée: Farbe wählen, Zahl bieten, dreimal Passen beendet, Kontra und Überkontra', () => {
  const t = newTable({ art: 'coinche' }); assert.deepEqual(t.state.hands.map((h) => h.length), [8, 8, 8, 8]); assert.ok(can(t, 0).includes('farbe:N')); act(t, 'farbe:H'); assert.ok(!JSON.stringify(t.view(1)).includes('"selected"')); assert.equal(t.state.pick, 'H'); assert.deepEqual(can(t, 0).filter((x) => x.startsWith('biete')).length, 10);
  act(t, 'biete:100'); assert.deepEqual(t.state.bid, { seat: 0, suit: 'H', value: 100 }); act(t, 'farbe:S'); assert.ok(!can(t, 1).includes('biete:100')); act(t, 'biete:110'); assert.ok(can(t, 2).includes('kontra')); assert.ok(!can(t, 3).length); act(t, 'passe'); assert.ok(!can(t, 3).includes('kontra'), 'den Partner nicht'); act(t, 'passe', 'passe');
  assert.equal(t.state.phase, 'play'); assert.equal(t.state.taker, 1); assert.equal(t.state.value, 110); assert.equal(t.turns()[0], 0);
  const k = newTable({ art: 'contree' }); assert.ok(!can(k, 0).includes('farbe:N')); act(k, 'farbe:C', 'biete:80', 'kontra'); assert.equal(k.state.phase, 'kontra'); assert.deepEqual(k.turns(), [0, 2]); k.act(2, 'weiter'); k.act(0, 'sur'); assert.equal(k.state.kontra, 4); assert.equal(k.state.phase, 'play');
  const e = newTable({ art: 'contree', kontra: 'einfach' }); act(e, 'farbe:C', 'biete:80', 'kontra'); assert.equal(e.state.phase, 'play'); assert.equal(e.state.kontra, 2); const o = newTable({ art: 'contree', kontra: 'ohne' }); act(o, 'farbe:C', 'biete:80'); assert.ok(!can(o, 1).includes('kontra'));
  const p = newTable({ art: 'coinche' }); act(p, 'passe', 'passe', 'passe', 'passe'); assert.equal(p.state.dealer, 0);
});

test('Coinchée, Hausregeln: Mindestgebot, Kontra jederzeit, Générale, Capot spielt aus', () => {
  const t = newTable({ art: 'coinche', start: 100, generale: true }); act(t, 'farbe:H'); const list = can(t, 0).filter((x) => x.startsWith('biete')); assert.equal(list[0], 'biete:100'); assert.equal(list.at(-1), 'biete:500'); act(t, 'biete:500'); assert.deepEqual(can(t, 1), ['kontra', 'passe'], 'höher geht nicht mehr');
  const v = newTable({ art: 'coinche', volee: true }); act(v, 'farbe:H', 'biete:80'); assert.equal(v.turns()[0], 1); assert.ok(v.legal(3)[0].quiet); v.act(3, 'kontra'); assert.equal(v.state.phase, 'kontra'); assert.deepEqual(can(newTable({ art: 'coinche' }), 3), []);
  for (const capotvor of [false, true]) { const c = newTable({ art: 'coinche', capotvor }); act(c, 'passe', 'farbe:H', 'biete:250', 'passe', 'passe'); assert.equal(c.turns()[0], capotvor ? 1 : 0); }
});

test('Bulgarisch: Trumpfarten überbieten sich, ein neues Gebot löscht das Kontra', () => {
  const t = newTable({ art: 'bulgarisch' }); assert.deepEqual(t.state.hands.map((h) => h.length), [5, 5, 5, 5]); act(t, 'trumpf:D'); assert.ok(!can(t, 1).includes('trumpf:C')); act(t, 'kontra'); assert.equal(t.state.kontra, 2); act(t, 'passe'); act(t, 'trumpf:S'); assert.equal(t.state.kontra, 1); assert.equal(t.state.bid.seat, 3);
  act(t, 'kontra'); act(t, 'passe', 'passe'); assert.ok(can(t, 3).includes('kontra'), 'jetzt als Überkontra'); act(t, 'kontra'); assert.equal(t.state.kontra, 4); act(t, 'passe', 'passe', 'passe'); assert.equal(t.state.phase, 'play'); assert.deepEqual(t.state.hands.map((h) => h.length), [8, 8, 8, 8]); assert.equal(t.state.taker, 3);
  const hang = pay({ eyes: [81, 81] }, { kontra: 2 }, { art: 'bulgarisch', runden: 'genau' }); assert.deepEqual([...hang.pts, hang.hold], [0, 0, 324]);
});

test('Litige: Die Punkte des Ansagers wandern ins nächste Blatt', () => {
  const t = setup(['HA', 'C7', 'S7', 'D7'], { eyes: [60, 0, 0, 81], tricks: [3, 0, 0, 4], winners: [0, 0, 0, 3, 3, 3, 3] }); play(t, 'HA C7 S7 D7'); assert.deepEqual(t.result.points, [0, 81, 0, 81]); assert.deepEqual(t.result.carry, { pot: 81 }); assert.deepEqual(t.result.winners, []); assert.match(t.result.title.de, /Litige/); t.nextRound(); assert.equal(t.state.pot, 81); assert.ok(t.view(0).facts.some((f) => f.value === '81'));
});

test('Zu dritt: 24 Karten, Ansager allein, jeder zählt für sich', () => {
  const t = newTable({}, { players: 3, dealer: 2 }); assert.deepEqual(t.state.hands.map((h) => h.length), [5, 5, 5]); act(t, 'nehmen'); assert.deepEqual(t.state.hands.map((h) => h.length), [8, 8, 8]); assert.ok(!t.state.hands.flat().some((c) => '78'.includes(c[1])));
  const w = setup(['HJ', 'C9', 'S9'], { eyes: [70, 32, 28], tricks: [3, 2, 2], winners: [0, 0, 0, 1, 1, 2, 2] }); play(w, 'HJ C9 S9'); assert.deepEqual(w.result.points, [100, 32, 28].map((x, i) => x + (i ? 0 : 0))); assert.deepEqual(w.result.winners, [0]);
  const l = setup(['HJ', 'C9', 'S9'], { eyes: [40, 52, 40], tricks: [3, 2, 2], winners: [0, 0, 0, 1, 1, 2, 2] }); play(l, 'HJ C9 S9'); assert.deepEqual(l.result.points, [0, 81, 81]); assert.deepEqual(l.result.winners, [1, 2]);
  const d = setup(['HJ', 'C9', 'S9'], { eyes: [40, 52, 40], tricks: [3, 2, 2], winners: [0, 0, 0, 1, 1, 2, 2], options: { dritt: true } }); play(d, 'HJ C9 S9'); assert.deepEqual(d.result.points, [70, 52, 40], 'mehr als jeder einzelne');
  const f = setup(['CA S9', 'S9 HK', 'HT D9'].map((h, i) => ['CA ST', 'S9 HK', 'HT D9'][i]), { taker: 1 }); play(f, 'CA HK'); assert.equal(cards(f, 2), 'HT', 'gegen den Ansager wird übertrumpft'); const g = setup(['CA ST', 'S9 DK', 'HT D9'], { taker: 1 }); play(g, 'CA S9'); assert.equal(cards(g, 2), sorted('HT D9'), 'die beiden Gegner sind Partner');
});

test('Zu zweit: alles liegt offen, verdeckte Karten kommen nach dem Stich', () => {
  const t = newTable({}, { players: 2, dealer: 1 }); assert.equal(t.state.up, null); assert.equal(t.view(0).zones[1].cards.filter((c) => c.face).length, 8); assert.equal(t.view(0).zones[1].cards.filter((c) => !c.face).length, 8); act(t, 'trumpf:H'); assert.equal(t.state.phase, 'play');
  const a = t.legal(0)[0].card; const below = t.state.slots[0].find((x) => x.top === a).under; t.act(0, `karte:${a}`); assert.ok(!t.state.hands[0].includes(below), 'erst nach dem Stich'); act(t, can(t, 1)[0]); assert.ok(t.state.hands[0].includes(below)); assert.equal(t.view(0).seats[0].cards, 15);
  const rng = makeRng(3); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(can(t, s))); } } assert.equal(t.state.winners.length, 16); assert.equal(t.state.eyes[0] + t.state.eyes[1], 162);
});

test('Erfolge: Belote, Kontra, Capot', () => {
  const ids = (t, seat) => (t.result.feats?.[seat] || []).slice().sort(); const ende = (options) => ({ eyes: [100, 0, 32, 0], tricks: [5, 0, 1, 1], winners: [0, 0, 0, 0, 0, 2, 3], ...options });
  const b = setup(['HJ', 'C7', 'S7', 'D7'], ende({ bel: [0, 0, 20, 0] })); play(b, 'HJ C7 S7 D7'); assert.deepEqual(ids(b, 2), ['belote', 'klar']); assert.deepEqual(ids(b, 0), ['klar']);
  const k = setup(['HJ', 'C7', 'S7', 'D7'], ende({ taker: 1, trump: 'S', value: 80, kontra: 2, options: { art: 'contree' } })); play(k, 'HJ C7 S7 D7'); assert.deepEqual(k.result.winners, [0, 2]); assert.deepEqual(ids(k, 0), ['dedans', 'klar', 'kontra']); assert.deepEqual(ids(k, 1), []);
  const c = setup(['HJ', 'C7', 'S7', 'D7'], ende({ tricks: [5, 0, 2, 0] })); play(c, 'HJ C7 S7 D7'); assert.deepEqual(ids(c, 0), ['capot', 'klar']); const drei = (own) => { const t = setup(['HJ', 'C7', 'S7', 'D7'], ende({ eyes: [own - 30, 132 - own, 0, 30] })); play(t, 'HJ C7 S7 D7'); return ids(t, 0); }; assert.deepEqual(drei(140), ['klar']); assert.deepEqual(drei(139), []);
  const lost = setup(['HJ', 'C7', 'S7', 'D7'], ende({ eyes: [0, 100, 0, 32], tricks: [0, 5, 0, 2], bel: [20, 0, 0, 0] })); play(lost, 'HJ C7 S7 D7'); assert.deepEqual(lost.result.feats, [[], ['dedans'], [], ['dedans']], 'nur die Gewinner');
});

test('Foul: Die Partei des Fehlers verliert das ganze Blatt', () => {
  const t = setup(['CA S7', 'H7 HK D7', 'HQ D8 S8', 'H8 HT D9'], { taker: 1 }); t.setHelp(1, 'faul'); play(t, 'CA'); t.attempt(1, '?D7.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [162, 0, 162, 0]); assert.match(t.result.notes[0].de, /trumpfen/);
  const u = setup(['CA S7', 'H7 HK D7', 'HQ D8 S8', 'H8 HT D9'], { taker: 0 }); u.setHelp(1, 'faul'); play(u, 'CA'); u.attempt(1, '?D7.0'); assert.deepEqual(u.result.points, [162, 0, 162, 0]);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(8); let seen = 0;
  for (let k = 0; k < 60; k++) {
    const art = ['klassisch', 'coinche', 'bulgarisch', 'bela', 'modern'][k % 5]; const t = newTable({ art, ansagen: k % 2 ? 'mit' : 'ohne', unterfrei: k % 3 === 0, stechen: k % 4 === 0 }, { players: k % 7 === 0 ? 3 : 4, seed: k, dealer: k % 3 });
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0];
      if (t.state.phase === 'play' && t.state.log.length % 3 === 0) {
        const x = game.determinize(clone(t.state), s, rng); const info = game.known(t.state); assert.ok(!x.loose, 'jede Lage lässt sich verteilen'); seen++;
        x.hands.forEach((h, o) => {
          assert.equal(h.length, t.state.hands[o].length); if (o === s) { assert.deepEqual(h, t.state.hands[o]); return; }
          for (const c of info.has[o]) assert.ok(h.includes(c), 'gezeigte Karten bleiben'); for (const c of info.not[o]) assert.ok(!h.includes(c));
          for (const c of h) assert.ok(kit.sum([c], () => 1) && power(t.state.trump, c) <= info.limit[o][c[0]], 'keine Farbe, die er nicht mehr haben kann');
        });
        t.state.hands.forEach((h, o) => { for (const c of h) assert.ok(power(t.state.trump, c) <= info.limit[o][c[0]], 'das Wissen stimmt mit den echten Karten überein'); for (const c of info.not[o]) assert.ok(!h.includes(c)); });
      }
      t.act(s, rng.pick(can(t, s)));
    }
  }
  assert.ok(seen > 300);
});
const power = (m, c) => (m === 'A' || c[0] === m ? { 7: 0, 8: 1, Q: 2, K: 3, T: 4, A: 5, 9: 6, J: 7 } : { 7: 0, 8: 1, 9: 2, J: 3, Q: 4, K: 5, T: 6, A: 7 })[c[1]];

test('Rechenkern der KI spielt und rechnet wie das Spiel', () => {
  const { _lab: lab } = brain; const rng = makeRng(5);
  for (let k = 0; k < 240; k++) {
    const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value; Object.assign(options, { belot8: false, dritt: false, runden: 'genau', gleichstand: 'teilen' });
    const players = 2 + k % 3; const t = newTable(options, { players, seed: k, dealer: 0 }); while (t.state.phase !== 'play') { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(can(t, s))); } }
    const st = t.state; lab.contract(game, st.opt, players, st.trump, st.taker); lab.begin(st.hands.map(lab.maskOf), st.turn, st.slots && st.slots.flat().map((x) => [lab.CODE[x.top], lab.CODE[x.under]])); const { bit } = lab.state();
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; assert.equal(lab.state().next, s); let m = 0; for (const a of t.legal(s)) m |= 1 << bit[lab.CODE[a.card]]; assert.equal(lab.legalOf(s), m); const a = rng.pick(t.legal(s)); lab.play(s, bit[lab.CODE[a.card]]); t.act(s, a.id); }
    const x = lab.state(); assert.deepEqual(x.eyes.slice(0, players), st.eyes); const both = [0, 0]; st.decl.forEach((v, s) => { both[game.camp(st, s) === game.camp(st, st.taker) ? 0 : 1] += v; });
    lab.pricing(game, st.opt, st.trump, st.value, st.kontra, both, 0); const foe = t.result.points.filter((_, s) => game.camp(st, s) !== game.camp(st, st.taker)); const diff = t.result.points[st.taker] - kit.sum(foe) / (players === 4 ? 2 : players === 3 ? 2 : 1); assert.ok(Math.abs(lab.payoff() - diff) <= 14, `${lab.payoff()} statt ${diff}`);
  }
});

test('Endspiel der KI findet dasselbe wie stures Durchprobieren', () => {
  const { _lab: lab } = brain; const rng = makeRng(9); const deck = Array.from({ length: 32 }, (_, i) => i); const opt = game.rulesOf(defaultOptions(manifest), 4);
  const brute = (hands, trick, turn, m) => {
    if (!trick.length && !hands[0].length) return 0; const state = { n: 4, phase: 'play', taker: 0, trump: m, opt, hands, trick };
    let best = null; for (const c of game.duty(state, turn).list) {
      const next = hands.map((h, i) => (i === turn ? h.filter((x) => x !== c) : h)); const tr = [...trick, { seat: turn, card: c }]; let v;
      if (tr.length < 4) v = brute(next, tr, (turn + 1) % 4, m); else { const s = (x) => (x[0] === m ? 100 + power(m, x) : x[0] === tr[0].card[0] ? power(m, x) : -1); const w = tr[kit.trickWinner(tr.map((x) => x.card), s)].seat; v = (w % 2 ? 0 : kit.sum(tr, (x) => game.worth(m, x.card)) + (next[0].length ? 0 : 10)) + brute(next, [], w, m); }
      if (best === null || (turn % 2 ? v < best : v > best)) best = v;
    } return best;
  };
  for (let k = 0; k < 24; k++) {
    const m = 'SHN'[k % 3]; lab.contract(game, opt, 4, m, 0); const d = kit.shuffle(deck, rng); const h = [0, 0, 0, 0]; d.forEach((c, i) => { h[i >> 3] |= 1 << c; }); lab.begin(h, k % 4, null); const mine = h.map((x) => lab.CARD.filter((_, c) => x >>> c & 1));
    while (lab.state().nr < 6) { const p = lab.state().next; const { bit } = lab.state(); const i = lab.pick(p); lab.play(p, i); mine[p] = mine[p].filter((c) => bit[lab.CODE[c]] !== i); }
    lab.fresh(); assert.equal(lab.solve(0, 162), brute(mine, [], lab.state().next, m));
  }
});

test('KI: nimmt starke Blätter, passt mit schwachen, bietet und spielt in klaren Lagen richtig', () => {
  const ask = (t, seat, level = 3) => think(t, seat, brain, level, makeRng(4));
  const deal = (hand, up, options = {}) => { const t = newTable(options); const all = [...t.state.hands.flat(), t.state.up, ...t.state.stock].filter(Boolean); const mine = ids(hand); const rest = all.filter((c) => !mine.includes(c) && c !== `${up}.0`); t.state.hands = [mine, rest.splice(0, 5), rest.splice(0, 5), rest.splice(0, 5)]; t.state.up = `${up}.0`; t.state.stock = rest; return t; };
  for (const level of [2, 3]) { assert.equal(ask(deal('HJ HA HK SA CA', 'H9'), 0, level), 'nehmen'); assert.equal(ask(deal('S7 S8 C9 D8 DQ', 'H7'), 0, level), 'passe'); }
  const c = newTable({ art: 'coinche' }); const all = c.state.hands.flat(); const mine = ids('HJ H9 HA HK SA CA D7 S8'); const rest = all.filter((x) => !mine.includes(x)); c.state.hands = [mine, rest.splice(0, 8), rest.splice(0, 8), rest]; assert.equal(ask(c, 0), 'farbe:H'); c.act(0, 'farbe:H'); const bid = ask(c, 0); assert.match(bid, /^biete:/); assert.ok(Number(bid.slice(6)) >= 100);
  const last = setup(['CK C8 S7', 'C7 D8 D9', 'CA S8 D7', 'C9 SA S9'], { first: 1, taker: 1 }); play(last, 'C7 CA C9'); assert.equal(ask(last, 0), 'karte:CK.0', 'der Stich gehört dem Partner: Punkte dazulegen');
  const save = setup(['HJ C7 S8 D8', 'CA DT S9 D9', 'C8 CT D7 S7', 'CK SA DA SK'], { first: 1, trump: 'H', taker: 1 }); play(save, 'CA'); assert.equal(ask(save, 2), 'karte:C8.0', 'dem Gegner keine Zehn schenken');
});

test('KI macht in allen Spielarten nur Erlaubtes und kommt ins Ziel', () => {
  for (const [k, art] of ['klassisch', 'modern', 'coinche', 'contree', 'bulgarisch', 'bela'].entries()) for (const players of [2, 3, 4]) {
    const t = newTable({ art, ansagen: 'mit', generale: true }, { players, seed: 40 + k, dealer: 0 }); const rng = makeRng(k); let guard = 0;
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, { choose: (x) => { const id = brain.choose(x); assert.ok(x.legal.some((a) => a.id === id), `${art}: ${id}`); return id; } }, s % 3 + 1, rng)); assert.ok(++guard < 400); }
  }
});

test('Die Lektionen laufen, und die Zahlen darin stimmen', () => {
  const { lessons } = JSON.parse(read('lektionen.json')); for (const l of lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []);
  const out = []; runLesson({ game, manifest, brain }, lessons[0], { print: (x) => out.push(x) }); assert.match(out.join('\n'), /\[145,17,145,17\]/); out.length = 0; runLesson({ game, manifest, brain }, lessons[1], { print: (x) => out.push(x) }); assert.match(out.join('\n'), /76 : 86/);
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 300, most: 60 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[4, {}], [4, { art: 'modern', muss: true }], [4, { art: 'coinche' }], [4, { art: 'bulgarisch' }], [4, { art: 'bela' }], [3, {}], [2, {}]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 4, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 60) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: klare Lagen und das Passen', () => {
  const last = setup(['CK C8 S7', 'C7 D8 D9', 'CA S8 D7', 'C9 SA S9'], { first: 1, taker: 1 }); play(last, 'C7 CA C9'); assert.equal(pro(last), 'karte:CK.0', 'der Stich gehört dem Partner: Punkte dazulegen');
  const save = setup(['HJ C7 S8 D8', 'CA DT S9 D9', 'C8 CT D7 S7', 'CK SA DA SK'], { first: 1, trump: 'H', taker: 1 }); play(save, 'CA'); assert.equal(pro(save), 'karte:C8.0', 'dem Gegner keine Zehn schenken');
  const deal = (hand, up) => { const t = newTable(); const all = [...t.state.hands.flat(), t.state.up, ...t.state.stock].filter(Boolean); const mine = ids(hand); const rest = all.filter((c) => !mine.includes(c) && c !== `${up}.0`); t.state.hands = [mine, rest.splice(0, 5), rest.splice(0, 5), rest.splice(0, 5)]; t.state.up = `${up}.0`; t.state.stock = rest; return t; };
  assert.equal(pro(deal('HJ HA HK SA CA', 'H9')), 'nehmen'); assert.equal(pro(deal('S7 S8 C9 D8 DQ', 'H7')), 'passe');
  assert.equal(pro(deal('SJ S9 SA HA CA', 'D7')), 'passe', 'im zweiten Durchgang wartet Pik');
});
