/*
 * Tarock (Königrufen): Lizitieren, Rufen, Talon, Ansagen, Stiche, Abrechnung, Hausregeln, KI, Lektionen.
 * Aufruf: node --test tests/tarock.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, defaultOptions, buildDeck, missingFaces, think, clone } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';

const folder = new URL('../packs/games/tarock/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = (await import(new URL('game.js', folder).href)).default(kit);
const brain = (await import(new URL('ai.js', folder).href)).default(kit);
const L = brain._lab;

/* ------------------------------------------------------------------ */
/* Helfer                                                               */
/* ------------------------------------------------------------------ */
const events = [];
const ctx = () => ({ rng: makeRng(1), emit: (e) => events.push(e) });
/** Geber ist Sitz 1. Gespielt wird gegen den Uhrzeigersinn, also ist Sitz 0 die Vorhand, danach kommen 3, 2 und 1. */
const setup = (options = {}, extra = {}) => { events.length = 0; return game.setup({ players: 4, options: { ...defaultOptions(manifest), ...options }, dealer: 1, round: 1, rounds: 8, carry: null, rng: makeRng(1), manifest, emit() {}, ...extra }); };
const cards = (text) => text.split(' ').filter(Boolean).map((f) => `${f}.0`);
const DECK = buildDeck(manifest.deck);
const act = (state, id, seat = state.turn) => { const ok = game.legal(state, seat).map((a) => a.id); assert.ok(ok.includes(id), `Sitz ${seat}: ${id} geht nicht, erlaubt: ${ok.join(' ')}`); game.apply(state, seat, id, ctx()); return state; };
const run = (state, ...ids) => { for (const id of ids) act(state, id); return state; };
const ids = (state, seat = state.turn) => game.legal(state, seat).map((a) => a.id);
const faces = (state, seat = state.turn) => game.legal(state, seat).filter((a) => a.card).map((a) => kit.face(a.card)).sort();

/** Laufendes Spiel mit vorgegebenen Händen. Sitz 0 spielt aus und ist, wenn nichts anderes dasteht, der Spieler. */
function playing(hands, type = 'dreier', options = {}, extra = {}) {
  const s = setup({ spiele: 'alle', ...options }); s.hands = hands.map(cards); const used = new Set(s.hands.flat()); s.talon = DECK.filter((c) => !used.has(c)).slice(0, 6); s.shown = !!game.KINDS[type].talon;
  s.phase = 'play'; s.game = { type, seat: type === 'trischaken' ? null : 0, king: null, half: s.shown ? 0 : null, ...extra }; s.calls = { spiel: { seat: 0, side: true, level: 0 } }; s.turn = 0; s.leader = 0; return s;
}
/** Spielt Blätter der Reihe nach aus und sammelt volle Stiche ein. */
function go(state, text) {
  for (const f of text.split(' ')) { act(state, `karte:${f}.0`); if (game.auto(state)) game.apply(state, null, game.auto(state).id, ctx()); }
  return state;
}
const winner = (trick, type, options) => { const list = trick.split(' '); const s = playing([list[0], list[3], list[2], list[1]], type, options); s.trick = [0, 3, 2, 1].map((seat, i) => ({ seat, card: `${list[i]}.0` })); return [0, 3, 2, 1].indexOf(game.winnerOf(s, s.trick)); };

/* ------------------------------------------------------------------ */
/* Karten und Stiche                                                    */
/* ------------------------------------------------------------------ */
test('Manifest: gültig, 54 Karten, 70 Punkte, das Tarockblatt hat jede davon', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.equal(DECK.length, 54); assert.equal(new Set(DECK).size, 54);
  assert.equal(DECK.reduce((a, c) => a + game.thirds(c), 0), 210, '210 Drittel sind 70 Punkte');
  assert.deepEqual(['HK', 'T0', 'T1', 'T21', 'SQ', 'DN', 'CJ', 'HA', 'S7', 'T20'].map((f) => game.thirds(`${f}.0`)), [13, 13, 13, 13, 10, 7, 4, 1, 1, 1]);
  const set = JSON.parse(await readFile(new URL('../packs/cards/tarockblatt/paket.json', import.meta.url), 'utf8')); assert.deepEqual(missingFaces(set, manifest.deck), []);
});

test('Blätter einzeln im Manifest: geprüft auf Schreibweise, Doppelte und Vermischung mit suits und ranks', () => {
  const bad = (deck) => validateManifest({ ...manifest, deck: { ...manifest.deck, ...deck } }).filter((t) => t.includes('faces')).length;
  assert.equal(bad({}), 0); assert.equal(bad({ faces: ['C7', 'C7'] }), 1); assert.equal(bad({ faces: ['C1'] }), 1); assert.equal(bad({ faces: [] }), 1); assert.equal(bad({ suits: ['C'] }), 1);
  assert.deepEqual(buildDeck({ faces: ['HA', 'CN'], copies: 2, jokers: 1 }), ['HA.0', 'CN.0', 'X1.0', 'HA.1', 'CN.1', 'X1.1']);
});

test('Geben: zwölf Karten für jeden, sechs in den Talon, die Vorhand sitzt rechts vom Geber', () => {
  const s = setup(); assert.deepEqual(s.hands.map((h) => h.length), [12, 12, 12, 12]); assert.equal(s.talon.length, 6); assert.equal(new Set([...s.hands.flat(), ...s.talon]).size, 54); assert.equal(s.first, 0); assert.equal(s.turn, 0);
  assert.equal(setup({ richtung: 'mit' }).first, 2, 'im Uhrzeigersinn sitzt sie links');
});

test('Rangfolge: Sküs, 21 bis 1, dann König, Dame, Reiter, Bube und die Zahlen, in Rot verkehrt herum', () => {
  const order = ['T0', ...Array.from({ length: 21 }, (_, i) => `T${21 - i}`)]; for (let i = 1; i < order.length; i++) assert.equal(winner(`${order[i]} ${order[i - 1]} H4 H3`), 1, `${order[i - 1]} schlägt ${order[i]}`);
  for (const list of ['CK CQ CN CJ CT C9 C8 C7', 'SK SQ SN SJ ST S9 S8 S7', 'HK HQ HN HJ HA H2 H3 H4', 'DK DQ DN DJ DA D2 D3 D4']) { const l = list.split(' '); for (let i = 1; i < 8; i++) assert.equal(winner(`${l[i]} ${l[i - 1]} T1 ${l[0][0] === 'C' ? 'S7' : 'C7'}`.replace('T1', l[0][0] === 'H' ? 'D4' : 'H4')), 1, `${l[i - 1]} schlägt ${l[i]}`); }
  assert.equal(winner('HK T1 HQ HN'), 1, 'der kleinste Tarock sticht einen König'); assert.equal(winner('H4 DK SK CK'), 0, 'fremde Farben stechen nicht');
});

test('Kaiserstich: Liegt die ganze Trull im Stich, gewinnt der Pagat, in jeder Reihenfolge', () => {
  assert.equal(winner('T0 T21 T1 T5'), 2); assert.equal(winner('T1 T21 T0 T5'), 0); assert.equal(winner('HK T21 T1 T0'), 2); assert.equal(winner('T1 T21 T5 T6'), 1);
  assert.equal(winner('T0 T21 T1 T5', 'dreier', { kaiserstich: 'aus' }), 0); assert.equal(winner('T0 T21 T1 T5', 'dreier', { kaiserstich: 'praemie' }), 2);
  assert.equal(winner('T0 T21 T1 T5', 'farbensolo'), 2, 'im Farbenspiel, wenn Tarock ausgespielt wurde'); assert.equal(winner('H4 T21 T1 T0', 'farbensolo'), 0);
});

test('Bedienen: Farbe, sonst Tarock, sonst beliebig', () => {
  const s = playing(['HK S7', 'T4 S8', 'S9 D4', 'HQ T9']); go(s, 'HK'); assert.deepEqual(faces(s), ['HQ']); go(s, 'HQ'); assert.deepEqual(faces(s), ['D4', 'S9']); go(s, 'S9'); assert.deepEqual(faces(s), ['T4']);
  const why = game.view(s, 1).why['S8.0']; assert.match(why.de, /Ohne Herz musst du Tarock spielen/); const t = playing(['T9 S7', 'T4 S8', 'T3 D4', 'HQ T10']); go(t, 'T9'); assert.deepEqual(faces(t), ['T10']);
});

test('Farbenspiel: Tarock sticht nicht und darf erst zuletzt ausgespielt werden', () => {
  const s = playing(['T0 H4', 'T5 T6', 'H3 H2', 'S7 S8'], 'farbensolo'); assert.deepEqual(faces(s), ['H4']); assert.match(game.view(s, 0).why['T0.0'].de, /Farbenspiel/);
  go(s, 'H4 S7 H3 T5'); assert.equal(s.winners[0], 2, 'Herz 3 schlägt Herz 4, das Tarock zählt nicht'); const t = playing(['T3', 'S7', 'T9', 'HK'], 'farbensolo'); go(t, 'T3 HK T9 S7'); assert.equal(t.winners[0], 2, 'wird Tarock ausgespielt, gewinnt das höchste');
});

test('Stichzwang bei wenig Stichen: höher spielen, wenn es geht, aber Bedienen geht vor', () => {
  const hands = ['HJ S7', 'T4 T9 H4', 'T7 T2 S8', 'H3 HQ HK']; const s = playing(hands, 'bettler'); go(s, 'HJ'); assert.deepEqual(faces(s), ['HK', 'HQ']); assert.match(game.view(s, 3).why['H3.0'].de, /Stichzwang/); go(s, 'HQ'); assert.deepEqual(faces(s), ['T2', 'T7']);
  go(s, 'T7'); assert.deepEqual(faces(s), ['H4']); const t = playing(['HJ S7', 'T4 T9 S9', 'T7 T2 S8', 'H3 HQ HK'], 'bettler'); go(t, 'HJ HQ T7'); assert.deepEqual(faces(t), ['T9'], 'auch Tarock muss höher sein');
  const off = playing(hands, 'bettler', { stichzwang: false }); go(off, 'HJ'); assert.deepEqual(faces(off), ['H3', 'HK', 'HQ']); const plus = playing(hands, 'dreier'); go(plus, 'HJ'); assert.deepEqual(faces(plus), ['H3', 'HK', 'HQ'], 'in Punktspielen gibt es keinen Stichzwang');
});

test('Pagat bei wenig Stichen: erst als letztes Tarock, außer er macht den Kaiserstich', () => {
  const s = playing(['T1 T5', 'S7 S8', 'S9 ST', 'C7 C8'], 'trischaken'); assert.deepEqual(faces(s), ['T5']); assert.match(game.view(s, 0).why['T1.0'].de, /letztes Tarock/); assert.deepEqual(faces(playing(['T1 T5', 'S7 S8', 'S9 ST', 'C7 C8'], 'trischaken', { pagatletzt: false })), ['T1', 'T5']);
  const k = playing(['T21 S7', 'S8 S9', 'T1 T3 T4', 'T0 C7'], 'trischaken'); go(k, 'T21 T0'); assert.deepEqual(faces(k), ['T1'], 'mit Stichzwang sogar Pflicht'); go(k, 'T1 S8'); assert.equal(k.winners[0], 2); assert.equal(k.kaiser, 2);
});

/* ------------------------------------------------------------------ */
/* Lizitieren                                                           */
/* ------------------------------------------------------------------ */
const HANDS = ['T0 T21 T18 T12 T9 T1 HQ H4 S7 S8 CK C7', 'T5 T6 HJ HN DQ DN S9 SJ C8 CT CJ D4', 'T19 T17 T15 T14 T13 T2 HK DK D3 ST CN H3', 'T20 T16 T11 T10 T8 T3 DJ DA SQ SN C9 H2'];
const TALON = ['T7.0', 'T4.0', 'HA.0', 'D2.0', 'SK.0', 'CQ.0'];
const dealt = (options, extra) => { const s = setup(options, extra); s.hands = HANDS.map(cards); s.talon = TALON.slice(); return s; };
const names = (state) => game.offers(state, state.turn);

test('Lizitieren: Die Vorhand wartet ab, passen alle, sucht sie ein Spiel aus', () => {
  const s = dealt(); assert.deepEqual(ids(s), ['vorhand', 'art:mate', 'art:solo', 'art:low']); run(s, 'vorhand'); assert.equal(s.turn, 3); assert.equal(ids(s)[0], 'weiter'); run(s, 'weiter', 'weiter', 'weiter');
  assert.equal(s.phase, 'wahl'); assert.equal(s.turn, 0); assert.deepEqual(ids(s), ['spiel:rufer', 'spiel:trischaken', 'art:mate', 'art:solo', 'art:low']); run(s, 'spiel:rufer'); assert.equal(s.phase, 'ruf'); assert.equal(s.game.seat, 0);
});

test('Lizitieren: aufsteigend, gleich hoch nur von einem Platz näher an der Vorhand', () => {
  const s = run(dealt(), 'vorhand', 'art:solo', 'spiel:dreier'); assert.deepEqual(names(s), ['piccolo_offen', 'bettler_offen', 'solodreier'], 'Sitz 2 sitzt weiter weg und muss höher'); run(s, 'weiter', 'weiter');
  assert.equal(s.turn, 0); assert.ok(names(s).includes('dreier'), 'die Vorhand darf halten'); run(s, 'art:solo', 'spiel:dreier'); assert.equal(s.high.seat, 0); assert.ok(!names(s).includes('dreier')); run(s, 'weiter'); assert.equal(s.game.type, 'dreier'); assert.equal(s.game.seat, 0);
  const t = run(dealt({ halten: false }), 'vorhand', 'art:solo', 'spiel:dreier', 'weiter', 'weiter'); assert.ok(!names(t).includes('dreier'), 'ohne die Regel muss auch die Vorhand höher');
  const u = run(dealt(), 'vorhand', 'art:solo', 'spiel:solodreier'); assert.equal(u.turn, 0, 'wer nichts mehr bieten kann, passt von selbst'); assert.equal(u.bids[2], 'weiter');
});

test('Rufer, Trischaken und Sechserdreier gehören der Vorhand, Vogerlspiele dem, der den Vogel hat', () => {
  const s = run(dealt({ spiele: 'alle', marabu: true }), 'vorhand'); assert.deepEqual(names(s).filter((t) => ['rufer', 'trischaken', 'sechser'].includes(t)), []); assert.deepEqual(names(s).filter((t) => game.KINDS[t].bird), ['kakadurufer']);
  run(s, 'weiter'); assert.deepEqual(names(s).filter((t) => game.KINDS[t].bird), ['uhurufer']); run(s, 'weiter', 'weiter'); assert.ok(['rufer', 'trischaken', 'sechser', 'pagatrufer'].every((t) => names(s).includes(t)));
});

test('Welche Spiele: Grundspiele, üblich, alle oder selbst gewählt', () => {
  const menu = (o) => game.readOptions({ ...defaultOptions(manifest), ...o }).menu; assert.deepEqual(menu({ spiele: 'grund' }), ['rufer', 'trischaken', 'bettler', 'dreier', 'solodreier']);
  assert.deepEqual(menu({}), ['rufer', 'trischaken', 'piccolo', 'solorufer', 'pagatrufer', 'uhurufer', 'kakadurufer', 'bettler', 'dreier', 'piccolo_offen', 'bettler_offen', 'solodreier']);
  assert.equal(menu({ spiele: 'alle' }).length, 17); assert.equal(menu({ spiele: 'alle', marabu: true }).length, 18);
  const own = { spiele: 'eigene', solorufer: false, vogerl: false, solodreier: false, bettler: false, piccolo: false, zwiccolo: false, offen: false, sechser: false, farben: false }; assert.deepEqual(menu(own), ['rufer', 'trischaken', 'dreier']);
  const more = (id, list) => assert.deepEqual(menu({ ...own, [id]: true }).filter((t) => !['rufer', 'trischaken', 'dreier'].includes(t)), list, id);
  more('solorufer', ['solorufer']); more('vogerl', ['pagatrufer', 'uhurufer', 'kakadurufer']); more('solodreier', ['solodreier']); more('bettler', ['bettler']); more('piccolo', ['piccolo']); more('zwiccolo', ['zwiccolo']); more('sechser', ['sechser']); more('farben', ['farbendreier', 'farbensolo']);
  assert.deepEqual(menu({ ...own, bettler: true, offen: true }), ['rufer', 'trischaken', 'bettler', 'dreier', 'bettler_offen']);
});

test('Wenn alle passen: Pflichtrufer, Pflichttrischaken, nie zweimal Trischaken', () => {
  const at = (o, extra) => ids(run(dealt(o, extra), 'vorhand', 'weiter', 'weiter', 'weiter')).filter((x) => x.startsWith('spiel')); assert.deepEqual(at({ vorhand: 'rufer' }), ['spiel:rufer']); assert.deepEqual(at({ vorhand: 'trischaken' }), ['spiel:trischaken']);
  assert.deepEqual(at({ zweimal: true }, { carry: { radl: 0, tri: true } }), ['spiel:rufer']); assert.deepEqual(at({ zweimal: true }), ['spiel:rufer', 'spiel:trischaken']); assert.deepEqual(at({}, { carry: { radl: 0, tri: true } }), ['spiel:rufer', 'spiel:trischaken']);
});

/* ------------------------------------------------------------------ */
/* Rufen, Talon, Ablegen                                                */
/* ------------------------------------------------------------------ */
const rufer = (options) => run(dealt(options), 'vorhand', 'weiter', 'weiter', 'weiter', 'spiel:rufer');

test('Rufen: nur fremde Könige, mit allen vier eine Dame, als Hausregel auch der eigene', () => {
  const s = rufer(); assert.deepEqual(ids(s), ['ruf:HK.0', 'ruf:DK.0', 'ruf:SK.0']); assert.equal(game.tempting(s, 0)[0].id, 'ruf:CK.0'); assert.deepEqual(ids(rufer({ selbstrufen: true })), ['ruf:HK.0', 'ruf:DK.0', 'ruf:SK.0', 'ruf:CK.0']);
  const four = rufer(); four.hands[0] = cards('T0 T21 T18 T12 HK DK SK CK HQ H4 S7 S8'); assert.deepEqual(ids(four), ['ruf:DQ.0', 'ruf:SQ.0', 'ruf:CQ.0']); assert.match(game.view(four, 0).prompt.de, /alle Könige/);
});

test('Talon: eine Hälfte nehmen, drei Karten ablegen, die andere Hälfte zählt für die Gegner', () => {
  const s = run(rufer(), 'ruf:HK.0'); assert.equal(s.phase, 'talon'); assert.deepEqual(ids(s), ['haelfte:0', 'haelfte:1']); assert.deepEqual(game.view(s, 2).zones.filter((z) => z.id.startsWith('talon')).map((z) => z.cards.map((c) => c.face).join(' ')), ['T7 T4 HA', 'D2 SK CQ'], 'alle sehen beide Hälften');
  run(s, 'haelfte:1'); assert.equal(s.hands[0].length, 15); assert.deepEqual(faces(s), ['C7', 'CQ', 'D2', 'H4', 'HQ', 'S7', 'S8'], 'keine Könige, keine Trull, kein Tarock'); assert.match(game.view(s, 0).why['SK.0'].de, /Könige/); assert.match(game.view(s, 0).why['T0.0'].de, /Sküs/); assert.match(game.view(s, 0).why['T9.0'].de, /Farbkarten/);
  run(s, 'leg:HQ.0', 'leg:H4.0'); assert.ok(!ids(s).includes('ablegen')); run(s, 'leg:D2.0'); assert.ok(!ids(s).includes('leg:C7.0'), 'mehr als drei gehen nicht'); run(s, 'leg:D2.0', 'leg:S7.0', 'ablegen'); assert.equal(s.hands[0].length, 12); assert.equal(s.phase, 'ansagen');
  const v = JSON.stringify(game.view(s, 2)); assert.ok(!v.includes('HQ.0'), 'die Ablage bleibt geheim');
});

test('Ablegen: Tarock erst, wenn sonst nichts mehr da ist, und dann sehen es alle', () => {
  const s = run(dealt(), 'vorhand', 'weiter', 'weiter', 'weiter', 'art:solo', 'spiel:dreier'); s.hands[0] = cards('T0 T21 T18 T12 T9 T1 T5 T6 T8 CK SK HK'); run(s, 'haelfte:0'); assert.deepEqual(faces(s), ['HA'], 'erst die einzige Farbkarte');
  run(s, 'leg:HA.0'); assert.deepEqual(faces(s).filter((f) => f !== 'HA'), ['T12', 'T18', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9']); run(s, 'leg:T4.0', 'leg:T5.0'); assert.ok(ids(s).includes('ablegen')); run(s, 'ablegen'); assert.match(JSON.stringify(game.view(s, 2).facts), /Tarock 4, Tarock 5/); assert.ok(!JSON.stringify(game.view(s, 2)).includes('Herz-Ass'));
});

test('Gerufener König im Talon: allein gegen drei, aufgeben erlaubt', () => {
  const s = run(rufer(), 'ruf:SK.0'); assert.deepEqual(ids(s), ['haelfte:0', 'haelfte:1', 'aufgeben']); assert.deepEqual(game.knownSides(s, 2), [true, false, false, false], 'alle wissen es'); assert.match(game.view(s, 0).tip.de, /allein gegen drei/);
  const g = run(clone(s), 'aufgeben'); assert.deepEqual(game.result(g).points, [-3, 1, 1, 1]); assert.match(game.result(g).title.de, /aufgegeben/); assert.ok(!ids(run(rufer({ aufgeben: false }), 'ruf:SK.0')).includes('aufgeben'));
  const bird = run(dealt(), 'vorhand', 'weiter', 'weiter', 'weiter', 'art:mate', 'spiel:pagatrufer', 'ruf:SK.0', 'aufgeben'); assert.deepEqual(game.result(bird).points, [-9, 3, 3, 3], '1 für das Spiel, 2 für den angesagten Pagat');
});

test('Sechserdreier: der ganze Talon, sechs Karten ablegen', () => {
  const s = run(dealt({ spiele: 'alle' }), 'vorhand', 'weiter', 'weiter', 'weiter', 'spiel:sechser'); assert.equal(s.phase, 'ablegen'); assert.equal(s.hands[0].length, 18); assert.match(game.view(s, 0).prompt.de, /6 Karten/);
  run(s, 'leg:HQ.0', 'leg:H4.0', 'leg:S7.0', 'leg:S8.0', 'leg:C7.0'); assert.ok(!ids(s).includes('ablegen')); run(s, 'leg:CQ.0', 'ablegen'); assert.equal(s.hands[0].length, 12);
});

/* ------------------------------------------------------------------ */
/* Ansagen und Kontra                                                   */
/* ------------------------------------------------------------------ */
const calling = (options, king = 'HK') => run(rufer(options), `ruf:${king}.0`, 'haelfte:1', 'leg:HQ.0', 'leg:H4.0', 'leg:D2.0', 'ablegen');

test('Ansagen: Vögel nur mit der Karte, König ultimo nur mit dem gerufenen König, Schluss nach drei Mal Weiter', () => {
  const s = calling(); assert.equal(s.turn, 0); assert.deepEqual(ids(s), ['weiter', 'mehr']); run(s, 'mehr'); assert.deepEqual(ids(s), ['ansage:pagat', 'ansage:trull', 'ansage:koenige', 'ansage:valat', 'zurueck']); run(s, 'ansage:pagat', 'weiter');
  assert.equal(s.turn, 3); assert.deepEqual(ids(s), ['weiter', 'mehr', 'kontra:spiel', 'kontra:pagat']); run(s, 'mehr'); assert.deepEqual(ids(s), ['ansage:kakadu', 'ansage:trull', 'ansage:koenige', 'ansage:valat', 'zurueck']); run(s, 'zurueck', 'weiter');
  assert.equal(s.turn, 2); assert.deepEqual(ids(s), ['weiter', 'mehr'], 'der Partner gibt kein Kontra'); run(s, 'mehr'); assert.ok(ids(s).includes('ansage:ultimo') && ids(s).includes('ansage:uhu')); run(s, 'ansage:ultimo'); assert.deepEqual(game.knownSides(s, -1), [true, false, true, false], 'wer ansagt, zeigt seine Partei');
  run(s, 'weiter', 'weiter', 'weiter'); assert.equal(s.phase, 'ansagen'); run(s, 'weiter'); assert.equal(s.phase, 'play'); assert.equal(s.turn, 0, 'die Vorhand spielt aus');
  assert.equal(run(calling(), 'weiter', 'weiter', 'weiter', 'weiter').phase, 'play'); assert.ok(run(calling({ absolut: true, marabu: true }), 'mehr') && ids(run(calling({ absolut: true }), 'mehr')).includes('ansage:absolut'));
});

test('Kontra, Re, Subkontra, Mordkontra: abwechselnd und nur bis zur eingestellten Stufe', () => {
  for (const [kontra, max] of [['aus', 0], ['kontra', 1], ['re', 2], ['sub', 3], ['mord', 4]]) {
    const s = run(calling({ kontra }), 'weiter'); let n = 0; for (let i = 0; i < 24 && s.phase === 'ansagen'; i++) { if (ids(s).includes('kontra:spiel')) { const side = game.isDeclarer(s, s.turn); assert.equal(side, n % 2 === 1); run(s, 'kontra:spiel'); n++; } run(s, 'weiter'); } assert.equal(n, max, kontra); assert.equal(s.calls.spiel.level, max);
  }
  const s = run(calling(), 'weiter', 'kontra:spiel'); assert.deepEqual(game.knownSides(s, -1), [true, null, null, false]); assert.equal(events.at(-1).text.de, 'Kontra!');
});

test('Vogerlspiel: Der Vogel ist gleich angesagt und bleibt bis zu seinem Stich auf der Hand', () => {
  const s = run(dealt(), 'vorhand', 'weiter', 'weiter', 'weiter', 'art:mate', 'spiel:pagatrufer', 'ruf:HK.0', 'haelfte:1', 'leg:HQ.0', 'leg:H4.0', 'leg:D2.0', 'ablegen'); assert.deepEqual(s.calls.pagat, { seat: 0, side: true, level: 0 }); run(s, 'weiter'); assert.ok(ids(s).includes('kontra:pagat')); run(s, 'weiter', 'weiter', 'weiter');
  assert.ok(!faces(s).includes('T1')); assert.match(game.view(s, 0).why['T1.0'].de, /letzten Stich/); s.hands[0] = cards('T1 S7'); s.trick = [{ seat: 1, card: 'T5.0' }]; assert.deepEqual(faces(s), ['T1'], 'gezwungen fällt er doch'); s.trick = []; s.winners = new Array(11).fill(0); assert.ok(faces(s).includes('T1'));
});

test('Piccolo und Bettler: Nur die Gegner werden gefragt, ob sie Kontra geben, und nur, wenn es Kontra gibt', () => {
  const low = (o, bid = 'spiel:bettler') => run(dealt(o), 'vorhand', 'art:low', bid, 'weiter', 'weiter', 'weiter'); const s = low(); assert.equal(s.phase, 'ansagen'); assert.equal(s.turn, 2); assert.deepEqual(ids(s), ['weiter', 'kontra:spiel']); run(s, 'kontra:spiel', 'weiter'); assert.deepEqual([s.turn, ids(s)], [3, ['weiter', 'kontra:spiel']], 'der Spieler darf Re sagen');
  run(s, 'weiter'); assert.equal(s.phase, 'play'); assert.equal(low({ kontra: 'aus' }).phase, 'play'); assert.equal(s.turn, 0); assert.equal(low({ kontra: 'aus', ausspiel: 'solist' }).turn, 3, 'Hausregel: Wer allein spielt, spielt aus');
});

test('Offene Spiele: Das Blatt liegt nach dem ersten Stich auf dem Tisch, oder gleich', () => {
  const seen = (s) => game.view(s, 1).zones[0].cards.filter((c) => c.face).length; const hands = ['H4 S7', 'H3 S8', 'H2 S9', 'HA ST']; const s = playing(hands, 'bettler_offen'); assert.equal(seen(s), 0); go(s, 'H4 HA H2 H3'); assert.equal(seen(s), 1); assert.equal(seen(playing(hands, 'bettler_offen', { offenab: 'gleich' })), 2); assert.equal(seen(playing(hands, 'bettler')), 0);
});

/* ------------------------------------------------------------------ */
/* Abrechnung                                                           */
/* ------------------------------------------------------------------ */
/**
 * Fertiges Spiel. own: was die Spielerpartei (Sitz 0) in Stichen bekommt, laid: ihre Ablage, left: die andere Hälfte vom Talon, last: der letzte Stich [Sieger, Karten ab Sitz 0].
 * Die übrigen Karten bekommen die Gegner (Sitz 1). mate: Sitz mit dem gerufenen König.
 */
function ended({ type = 'dreier', own = '', laid = 'H4 H3 H2', left = 'D4 D3 D2', last = null, king = null, mate = 2, calls = {}, options = {}, extra = {} }) {
  const s = setup({ spiele: 'alle', ...options }, extra); const kind = game.KINDS[type]; const mine = cards(own); const end = last ? cards(last[1]) : []; s.laid = kind.talon ? cards(laid) : []; const away = kind.talon ? cards(left) : cards('D4 D3 D2 DA S7 S8'); const early = (c) => (/^T[1-4]\./.test(c) ? 0 : 1); const rest = DECK.filter((c) => !mine.includes(c) && !end.includes(c) && !s.laid.includes(c) && !away.includes(c)).sort((a, b) => early(a) - early(b));   // Vögel nicht zufällig in die letzten Stiche
  s.phase = 'end'; s.shown = !!kind.talon; s.game = { type, seat: 0, king: king && `${king}.0`, half: kind.talon ? 0 : null }; s.talon = kind.talon ? [...DECK.filter((c) => !away.includes(c)).slice(0, 3), ...away] : away; assert.equal(mine.length % 4, 0, `${mine.length} eigene Karten`);
  const trick = (list, w) => { list.forEach((card, i) => s.log.push({ seat: king && card === s.game.king ? mate : i, card })); s.winners.push(w); s.tricks[w] += 1; s.eyes[w] += list.reduce((a, c) => a + game.thirds(c), 0); };
  for (let i = 0; i < mine.length; i += 4) trick(mine.slice(i, i + 4), 0); for (let i = 0; i < rest.length; i += 4) trick(rest.slice(i, i + 4), 1); if (last) trick(end, last[0]); assert.equal(s.winners.length, 12); if (king) s.hands = [[], [], [], []];
  s.calls = { spiel: { seat: 0, side: true, level: 0 }, ...calls }; return s;
}
const value = (o) => game.settle(ended(o)).total; const check = (name, o, want) => test(name, () => assert.equal(value(o), want));
const EMPTY = 'T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13';       // zwölf leere Karten, 4 Punkte
/** 42 Punkte mit drei Königen und dem Sküs: gewonnen, ohne Trull und ohne vier Könige für irgendwen. LOSE sind 22 und 1 Blatt. */
const WIN = `T0 HK DK SK HQ DQ SQ HN ${EMPTY} DN SN HJ DJ`; const LOSE = `T0 HK DK SK ${EMPTY}`;

test('Genau 35 und 2 Blatt gewinnt, 35 und 1 Blatt nur mit der Hausregel', () => {
  const just = 'HK DK SK HQ DQ HN DN HJ DJ T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13 T14 T15 T16 T17 T18 T19 T20 HA DA S7 S8'; const s = ended({ own: just }); assert.equal(game.outcomes(s).thirds, 3 * 13 + 2 * 10 + 2 * 7 + 2 * 4 + 23 + 3); assert.equal(game.outcomes(s).thirds, 107); assert.equal(game.settle(s).won, true);
  assert.match(game.result(s).notes[0].de, /35 und 2 Blatt zu 34 und 1 Blatt/); assert.match(game.result(s).title.de, /gewonnen mit 36 zu 34/);
  const tight = 'HK DK SK HQ DQ HN DN HJ DJ SJ T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13 T14 T15 T16 T17 T18 T19'; assert.equal(game.outcomes(ended({ own: tight })).thirds, 106); assert.equal(game.settle(ended({ own: tight })).won, false); assert.equal(game.settle(ended({ own: tight, options: { knapp: '1' } })).won, true);
});
check('Dreier gewonnen: 3 Punkte', { own: WIN }, 3);
check('Dreier verloren: 3 Punkte für jeden Gegner', { own: LOSE }, -3);
check('Trull und vier Könige der Spielerpartei: je 1 dazu', { own: `T0 T21 T1 HK DK SK CK HQ ${EMPTY} DQ SQ CQ HN` }, 5);
check('Trull und vier Könige der Gegner: je 1 weniger', { own: `${EMPTY} HQ DQ SQ CQ` }, -5);
check('Angesagt zählt doppelt, Verfehltes auch', { own: `T0 T21 T1 HK DK SK HQ DQ ${EMPTY} SQ CQ HN DN`, calls: { trull: { seat: 0, side: true, level: 0 }, koenige: { seat: 0, side: true, level: 0 } } }, 3);
check('Kontra auf das Spiel verdoppelt nur das Spiel', { own: `T0 T21 T1 HK DK SK HQ DQ ${EMPTY} SQ CQ HN DN`, calls: { spiel: { seat: 0, side: true, level: 1 } } }, 7);
check('Kontra auf eine Ansage: die Trull zählt vierfach', { own: `T0 T21 T1 HK DK SK HQ DQ ${EMPTY} SQ CQ HN DN`, calls: { trull: { seat: 0, side: true, level: 1 } } }, 7);
check('Pagat ultimo ohne Ansage: 1', { own: WIN, last: [0, 'T1 S7 S8 S9'] }, 4);
check('Pagat im letzten Stich verloren: 1 weniger', { own: WIN, last: [1, 'T1 T20 S8 S9'] }, 2);
check('Pagat angesagt und geschafft: 2, mit Kontra 4', { own: WIN, last: [0, 'T1 S7 S8 S9'], calls: { pagat: { seat: 0, side: true, level: 1 } } }, 7);
check('Gegner verfehlen einen angesagten Pagat: 2 für die Spielerpartei', { own: WIN, calls: { pagat: { seat: 1, side: false, level: 0 } } }, 5);
check('Ohne Prämien ohne Ansage zählt nur das Spiel', { own: `T0 T21 T1 HK DK SK CK HQ ${EMPTY} DQ SQ CQ HN`, options: { still: false } }, 3);
check('Absolut: ab 45 Punkten 1 dazu, nur als Hausregel', { own: `T0 T21 T1 HK DK SK CK HQ ${EMPTY} DQ SQ CQ HN`, options: { absolut: true } }, 6);
check('Valat ohne Ansage: vierfacher Wert, sonst nichts', { own: DECK.filter((c) => !cards('H4 H3 H2 D4 D3 D2').includes(c)).map(kit.face).join(' ') }, 12);
check('Valat angesagt: achtfach', { own: DECK.filter((c) => !cards('H4 H3 H2 D4 D3 D2').includes(c)).map(kit.face).join(' '), calls: { valat: { seat: 0, side: true, level: 0 } } }, 24);
check('Valat angesagt und verfehlt: achtfach verloren', { own: WIN, calls: { valat: { seat: 0, side: true, level: 0 } } }, -24);
check('Mond gefangen, als Hausregel', { own: WIN.replace('T0', 'T1'), last: [1, 'T21 T0 S8 S9'], options: { mondfang: true } }, 2);
check('Farbenspiele kennen keine Vögel', { type: 'farbendreier', own: WIN, last: [0, 'T1 S7 S8 S9'] }, 4);

test('Uhu, Kakadu und Marabu: Tarock 2, 3 und 4 im vorletzten, drittletzten und viertletzten Stich', () => {
  for (const [bird, card, back, points] of [['uhu', 'T2', 1, 2], ['kakadu', 'T3', 2, 3], ['marabu', 'T4', 3, 4]]) {
    const s = ended({ own: 'HK DK SK HQ DQ SQ CQ HN DN SN HJ DJ T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13 T14 T15 T16 T0', options: { marabu: true } }); const at = Math.floor(s.log.findIndex((x) => x.card === `${card}.0`) / 4); const to = 11 - back; const t = s.log.splice(at * 4, 4); s.log.splice(to * 4, 0, ...t); s.winners.splice(to, 0, ...s.winners.splice(at, 1));
    const seat = t.find((x) => x.card === `${card}.0`); seat.seat = 0; assert.equal(game.settle(s).total, 3 + points, bird); s.winners[to] = 1; assert.equal(game.outcomes(s).out[bird], -1, `${bird} verloren`); if (bird === 'marabu') { s.opt.marabu = false; assert.equal(game.outcomes(s).out.marabu, undefined); }
  }
});

test('König ultimo und gefangener König', () => {
  const own = `T0 T21 HQ DQ ${EMPTY} DK SQ CQ HN DN SN HJ DJ`; const at = (last, options) => game.settle(ended({ type: 'rufer', king: 'HK', own, last, options })); const s = ended({ type: 'rufer', king: 'HK', own, last: [2, 'S7 S8 HK S9'] }); s.log.at(-2).seat = 2;
  assert.equal(game.settle(s).total, 2, 'der Partner gewinnt den letzten Stich mit dem König'); assert.equal(at([1, 'S7 S8 HK S9']).total, 0, 'die Gegner fangen ihn: Spiel 1, König ultimo -1');
  const caught = ended({ type: 'rufer', king: 'HK', own, options: { koenigsfang: true } }); assert.equal(game.outcomes(caught).out.koenigsfang, -1); assert.equal(game.outcomes(ended({ type: 'rufer', king: 'HK', own })).out.koenigsfang, undefined);
});

test('Rufer: Spieler und Partner gewinnen zusammen, allein zählt es dreifach', () => {
  const own = `HK T0 T21 HQ DQ ${EMPTY} DK SQ CQ HN DN SN HJ`; const r = game.result(ended({ type: 'rufer', king: 'HK', own })); assert.deepEqual(r.points, [1, -1, 1, -1]); assert.deepEqual(r.winners, [0, 2]); assert.match(r.notes[0].de, /\{s0\}, \{s2\}/); assert.match(r.notes[1].de, /35 und 2 Blatt/);
  const alone = game.result(ended({ type: 'rufer', king: 'HK', own, mate: 0 })); assert.deepEqual(alone.points, [3, -1, -1, -1]); const solo = game.result(ended({ own: WIN })); assert.deepEqual(solo.points, [9, -3, -3, -3]); assert.equal(solo.totalSeat, 0); assert.equal(solo.total, '+9'); assert.equal(solo.nextDealer, 0, 'gegeben wird auch gegen den Uhrzeigersinn');
});

test('Solorufer: Der verdeckte Talon gehört den Gegnern, mit dem gerufenen König darin dem Spieler', () => {
  const s = ended({ type: 'solorufer', king: 'CK', own: WIN }); assert.equal(game.settle(s).total, 2); const n = game.outcomes(s).thirds; const t = clone(s); const at = t.log.findIndex((x) => x.card === 'CK.0'); [t.log[at], t.talon[0]] = [{ seat: 1, card: t.talon[0] }, 'CK.0']; assert.equal(game.isAlone(t), true); assert.equal(game.outcomes(t).thirds, n + 13 + 5); assert.equal(game.result(t).points[0], 3 * 3, 'mit vier Königen, dreifach');
});

test('Tarife: klein, üblich, hoch, und jedes Spiel hat einen Wert', () => {
  for (const [tarif, want] of [['klein', [1, 1, 2, 3]], ['ueblich', [1, 2, 3, 6]], ['hoch', [1, 3, 4, 8]]]) { const s = setup({ tarif }); assert.deepEqual(['rufer', 'bettler', 'dreier', 'solodreier'].map((t) => game.rate(s, t)), want); for (const t of Object.keys(game.KINDS)) assert.ok(game.rate(s, t) > 0, `${tarif} ${t}`); }
  assert.equal(value({ type: 'solodreier', own: WIN, options: { tarif: 'hoch' } }), 8);
});

const LOWHANDS = ['H4 S7', 'H3 S8', 'H2 S9', 'HA ST'];
test('Piccolo, Zwiccolo, Bettler: genau so viele Stiche, vorbei, sobald es zu viele sind', () => {
  const s = playing(LOWHANDS, 'bettler'); go(s, 'H4 HA H2 H3'); assert.equal(s.phase, 'play'); const lose = playing(['HK S7', 'H3 S8', 'H2 S9', 'HA ST'], 'bettler'); go(lose, 'HK HA H2 H3'); assert.equal(lose.phase, 'end'); assert.deepEqual(game.result(lose).points, [-6, 2, 2, 2]); assert.match(game.result(lose).title.de, /verloren mit einem Stich/);
  for (const [type, tricks, won, v] of [['bettler', 0, true, 2], ['bettler_offen', 0, true, 4], ['piccolo', 1, true, 2], ['piccolo', 0, false, 2], ['piccolo', 2, false, 2], ['piccolo_offen', 1, true, 4], ['zwiccolo', 2, true, 2], ['zwiccolo', 1, false, 2], ['zwiccolo_offen', 2, true, 4]]) { const e = playing(LOWHANDS, type); e.phase = 'end'; e.tricks = [tricks, 12 - tricks, 0, 0]; e.winners = new Array(12).fill(1); const r = game.result(e); assert.deepEqual(r.points, won ? [3 * v, -v, -v, -v] : [-3 * v, v, v, v], `${type} mit ${tricks}`); assert.equal(r.winners.includes(0), won); }
  const k = playing(LOWHANDS, 'bettler'); k.phase = 'end'; k.calls.spiel.level = 1; assert.equal(game.result(k).points[0], 12, 'mit Kontra doppelt');
});

test('Zu mehreren wenig Stiche: Jeder wird für sich abgerechnet', () => {
  const s = run(dealt({ mitgehen: true }), 'vorhand', 'art:low', 'spiel:bettler', 'weiter', 'weiter', 'weiter'); assert.equal(s.phase, 'mit'); assert.equal(s.turn, 2); assert.deepEqual(ids(s), ['nein', 'mit:piccolo', 'mit:bettler']); run(s, 'mit:piccolo', 'nein', 'nein'); assert.deepEqual(s.also, [{ seat: 2, type: 'piccolo' }]); assert.equal(s.phase, 'ansagen'); assert.ok(ids(s).includes('kontra:mit2') || ids(s).includes('kontra:spiel'));
  s.phase = 'end'; s.calls = { spiel: { seat: 3, side: true, level: 0 }, mit2: { seat: 2, side: true, level: 1 } }; s.tricks = [6, 5, 1, 0]; const r = game.result(s); assert.deepEqual(r.points, [-6, -6, 10, 2], 'Bettler +6 und -2, Piccolo mit Kontra +12 und -4'); assert.equal(r.points.reduce((a, b) => a + b), 0); assert.equal(run(dealt(), 'vorhand', 'art:low', 'spiel:bettler', 'weiter', 'weiter', 'weiter').phase, 'ansagen');
});

test('Trischaken: Wer am meisten hat, zahlt an alle, die Vorhand doppelt', () => {
  const end = (eyes, tricks, options = {}, first = 0) => { const s = playing(LOWHANDS, 'trischaken', options); s.first = first; s.phase = 'end'; s.eyes = eyes; s.tricks = tricks; s.winners = new Array(12).fill(1); const r = game.result(s); assert.equal(r.points.reduce((a, b) => a + b), 0); return r.points; };
  assert.deepEqual(end([30, 100, 50, 30], [2, 5, 3, 2]), [1, -3, 1, 1]); assert.deepEqual(end([100, 30, 50, 30], [5, 2, 3, 2]), [-6, 2, 2, 2]); assert.deepEqual(end([100, 30, 50, 30], [5, 2, 3, 2], { vorhanddoppelt: false }), [-3, 1, 1, 1]); assert.deepEqual(end([20, 80, 80, 30], [2, 4, 4, 2]), [2, -2, -2, 2], 'bei Gleichstand zahlen beide');
  assert.deepEqual(end([0, 100, 60, 50], [0, 5, 4, 3], { jungfer: 'doppelt' }), [2, -6, 2, 2]); assert.deepEqual(end([0, 100, 60, 50], [0, 5, 4, 3], { jungfer: 'allein' }), [2, -2, 0, 0]); assert.deepEqual(end([0, 100, 60, 50], [0, 5, 4, 3]), [1, -3, 1, 1]);
  assert.deepEqual(end([20, 120, 40, 30], [2, 6, 2, 2], { buergermeister: true }), [2, -6, 2, 2]); assert.deepEqual(end([30, 100, 50, 30], [2, 5, 3, 2], { buergermeister: true }), [1, -3, 1, 1]);
});

test('Trischaken: Die ersten sechs Stiche bekommen je eine Karte vom Talon, oder der letzte alle', () => {
  const s = playing(LOWHANDS, 'trischaken'); s.talon = cards('HK DQ T5 T6 T7 T8'); s.shown = false; go(s, 'H4 HA H2 H3'); assert.equal(s.eyes[3], 4 + 13); assert.match(game.view(s, 0).lastTrick.label.de, /Herz-König/); assert.equal(game.view(s, 0).zones.find((z) => z.id === 'talon').count, 5);
  const t = playing(LOWHANDS, 'trischaken', { talonstich: 'letzter' }); t.talon = cards('HK DQ T5 T6 T7 T8'); t.shown = false; go(t, 'H4 HA H2 H3'); assert.equal(t.eyes[3], 4); t.winners = new Array(11).fill(0); go(t, 'ST S9 S8 S7'); assert.equal(t.eyes[3], 4 + 4 + 27); assert.equal(t.phase, 'end');
});

test('Radl: Nach Solodreier, Valat, Kaiserstich, Trischaken oder gewonnenem Kontra zählen vier Spiele doppelt', () => {
  const carry = (o) => game.result(ended(o)).carry; const all = DECK.filter((c) => !cards('H4 H3 H2 D4 D3 D2').includes(c)).map(kit.face).join(' '); const win = WIN; const radl = { radl: true };
  assert.equal(carry({ type: 'solodreier', own: win }), null, 'aus'); assert.deepEqual(carry({ type: 'solodreier', own: win, options: radl }), { radl: 4, tri: false }); assert.equal(carry({ type: 'solodreier', own: win, options: { radl: true, radlsolo: false } }), null); assert.equal(carry({ own: win, options: radl }), null);
  assert.equal(carry({ own: all, options: radl }).radl, 4); assert.equal(carry({ own: all, options: { radl: true, radlvalat: false } }), null); const lost = { own: LOSE, calls: { spiel: { seat: 0, side: true, level: 1 } } }; assert.equal(carry({ ...lost, options: radl }), null); assert.equal(carry({ ...lost, options: { radl: true, radlkontra: true } }).radl, 4);
  const k = ended({ own: win, options: radl }); k.kaiser = 0; assert.equal(game.result(k).carry.radl, 4); const off = ended({ own: win, options: { radl: true, radlkaiser: false } }); off.kaiser = 0; assert.equal(game.result(off).carry, null);
  const r = game.result(ended({ own: win, options: radl, extra: { carry: { radl: 3, tri: false } } })); assert.deepEqual(r.points, [18, -6, -6, -6]); assert.equal(r.carry.radl, 2); const tri = playing(LOWHANDS, 'trischaken', { radl: true, radltrischaken: true }); tri.phase = 'end'; tri.eyes = [9, 90, 60, 51]; tri.tricks = [2, 4, 3, 3]; assert.deepEqual(game.result(tri).carry, { radl: 4, tri: true });
});

test('Letztes Radl doppelt, ab acht Runden', () => {
  const at = (round, rounds) => game.result(ended({ own: WIN, options: { letztesradl: true }, extra: { round, rounds } })).points[0]; assert.equal(at(4, 8), 9); assert.equal(at(5, 8), 18); assert.equal(at(8, 8), 18); assert.equal(at(4, 4), 9);
});

test('Kaiserstich mit Prämie: ein Punkt für die Seite des Pagats', () => {
  const s = ended({ own: WIN, options: { kaiserstich: 'praemie' } }); s.kaiser = 0; assert.equal(game.settle(s).total, 4); s.kaiser = 1; assert.equal(game.settle(s).total, 2);
});

test('Foul: Die falsche Karte verliert das Spiel für die eigene Seite', () => {
  const s = playing(HANDS, 'dreier'); game.foul(s, 0); assert.deepEqual(game.result(s).points, [-9, 3, 3, 3]); const t = playing(HANDS, 'dreier'); game.foul(t, 2); assert.deepEqual(game.result(t).points, [9, -3, -3, -3]); const tri = playing(HANDS, 'trischaken'); game.foul(tri, 2); assert.deepEqual(game.result(tri).points, [1, 1, -3, 1]); const low = playing(HANDS, 'bettler'); game.foul(low, 1); assert.deepEqual(game.result(low).points, [6, -2, -2, -2]);
});

test('Erfolge: König gefunden, Pagat ultimo, ganz allein', () => {
  const r = game.result(ended({ type: 'rufer', king: 'HK', own: `HK T0 T21 HQ DQ ${EMPTY} DK SQ CQ HN DN SN HJ` })); assert.deepEqual(r.feats, [['rufer'], [], ['rufer'], []]);
  const p = game.result(ended({ own: WIN, last: [0, 'T1 S7 S8 S9'] })); assert.deepEqual(p.feats, [['pagat'], [], [], []]); const solo = game.result(ended({ type: 'solodreier', own: WIN })); assert.deepEqual(solo.feats, [['solo'], [], [], []]);
  assert.deepEqual(manifest.feats.map((f) => f.id), ['rufer', 'pagat', 'solo', 'trull', 'wenig']); assert.equal(game.result(ended({ own: LOSE })).feats, undefined);
  const t = game.result(ended({ own: `T0 T21 T1 HQ ${WIN.split(' ').filter((c) => !['T0', 'T21', 'T1', 'HQ'].includes(c)).slice(0, 4 * Math.floor((WIN.split(' ').length - 4) / 4)).join(' ')}` })); assert.ok(t.feats[0].includes('trull')); assert.ok(!t.feats[1].includes('trull'));
  const low = (n) => game.result(Object.assign(playing(HANDS, 'bettler'), { phase: 'end', tricks: [n, 5, 5, 2 - n] })).feats; assert.deepEqual(low(0), [['wenig'], [], [], []]); assert.equal(low(1), undefined);
});

/* ------------------------------------------------------------------ */
/* Verdecktes                                                           */
/* ------------------------------------------------------------------ */
const random = (rng) => Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value]));
/** Spielt zufällig. seen(table) wird vor jedem Zug aufgerufen. */
function wander(seed, options, rng, seen) {
  const t = new Table({ game, manifest, players: 4, options, rounds: 1, seed });
  while (!t.over) { if (t.auto()) { t.runAuto(); continue; } seen(t); const s = t.turns()[0]; const l = t.legal(s); const calm = l.filter((a) => ['weiter', 'vorhand'].includes(a.id)); t.act(s, (calm.length && rng() < 0.6 ? calm[0] : rng.pick(l)).id); }
  return t;
}

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß, und die echte ist immer darunter', () => {
  const rng = makeRng(12); let n = 0;
  for (let r = 0; r < 70; r++) wander(r, { ...random(rng), ...(r % 2 ? { spiele: 'alle' } : {}) }, rng, (t) => {
    if (n++ % 5) return; const s = t.state; const seat = n % 4; const { pool, may } = game.where(s, seat); const at = (st, c) => (st.laid.includes(c) ? 4 : !st.shown && st.talon.includes(c) ? 5 : st.hands.findIndex((h) => h.includes(c)));
    for (const c of pool) assert.ok(may.get(c).includes(at(s, c)), `Sitz ${seat} hält ${c} bei ${at(s, c)} für unmöglich (${s.phase}, ${s.game?.type})`);
    const d = game.determinize(s, seat, rng); assert.ok(!d.loose); assert.deepEqual(game.view(d, seat), game.view(s, seat)); for (const c of pool) assert.ok(may.get(c).includes(at(d, c)));
  });
  assert.ok(n > 2000);
});

test('Was man weiß: Fehlfarben, der gerufene König, angesagte Vögel und genommene Talonkarten', () => {
  const s = run(calling(), 'mehr', 'ansage:pagat', 'weiter', 'kontra:spiel', 'weiter', 'weiter', 'weiter', 'weiter'); const w = game.where(s, 1); assert.deepEqual(w.may.get('HK.0'), [2], 'Sitz 3 gab Kontra, ich habe ihn nicht: bleibt Sitz 2'); assert.deepEqual(w.may.get('T1.0'), [0]); assert.deepEqual(w.may.get('SK.0'), [0], 'offen genommen, Könige bleiben auf der Hand'); assert.deepEqual(w.may.get('CQ.0'), [0, 4], 'auf der Hand oder abgelegt'); assert.ok(!w.may.has('T7.0'), 'die andere Hälfte ist weg');
  const t = playing(['HK S7 S8', 'HQ T5 T6', 'S9 ST C7', 'D4 D3 C8']); go(t, 'HK D4 S9 HQ'); const m = game.where(t, 1).may; for (const c of ['H4.0', 'T20.0']) assert.ok(!m.get(c) || !m.get(c).some((p) => p === 2 || p === 3), `${c} kann nicht bei 2 oder 3 sein`);
  const low = playing(['HJ S7', 'S9 T9', 'S8 T2', 'H3 T3'], 'bettler'); go(low, 'HJ H3'); assert.ok(!game.where(low, 0).may.get('HK.0').includes(3), 'mit Stichzwang hätte er ihn legen müssen'); assert.ok(game.where(low, 0).may.get('H2.0').includes(3));
});

test('Geheim bleibt, wer Partner ist: Die Ansicht eines Gegners hängt nicht vom Sitz des Königs ab', () => {
  const s = run(calling(), 'weiter', 'weiter', 'weiter', 'weiter'); const t = clone(s); [t.hands[2][t.hands[2].indexOf('HK.0')], t.hands[3][0]] = [t.hands[3][0], 'HK.0']; assert.deepEqual(game.view(s, 1), game.view(t, 1)); assert.deepEqual(game.view(s, 0).seats[2].badges, []); assert.deepEqual(game.view(s, 2).seats[2].badges.map((b) => b.text.de), ['Du bist Partner']);
  go(s, 'T0 T3 T2 T5'); s.turn = 2; events.length = 0; act(s, 'karte:HK.0'); assert.ok(events.some((e) => e.type === 'bonus' && e.text.de === 'Partner!')); assert.deepEqual(game.knownSides(s, 1), [true, false, true, false]);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('Der Rechenkern der KI spielt und rechnet genau wie das Spiel', () => {
  const rng = makeRng(9); const kinds = new Set();
  for (let r = 0; r < 260; r++) {
    const options = { ...random(rng), radl: false, letztesradl: false, ...(r % 2 ? { spiele: 'alle' } : {}) }; let on = false; let last = null;
    const t = new Table({ game, manifest, players: 4, options, rounds: 1, seed: r }); const place = (list) => list.map(L.codeOf);
    while (!t.over) {
      if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const st = t.state;
      if (st.phase === 'play' && !on) {
        on = true; const g = st.game; L.rules(st); L.contract(g.type, g.seat, g.king, game.KINDS, (x) => game.rate(st, x), st.calls, st.also); const h = new Int32Array(20); st.hands.forEach((x, p) => place(x).forEach((c) => { h[p * 5 + (c >> 5)] |= 1 << (c & 31); }));
        const left = g.half === 0 || g.half === 1 ? st.talon.slice(3 - g.half * 3, 6 - g.half * 3) : []; L.begin(h, st.leader, place(st.laid), place(left), st.shown ? [] : place(st.talon), st.sides.map((x) => (x === null ? 0 : x ? 1 : -1)), st.shown && st.talon.includes(g.king));
      }
      const l = t.legal(s); if (on) { L.look(s); const n = L.legal(s, false); assert.deepEqual(Array.from(L.opts.slice(0, n), L.idOf).sort(), l.map((a) => a.card).sort(), `Runde ${r}: ${st.game.type}`); }
      const calm = l.find((a) => ['weiter', 'vorhand'].includes(a.id)); const id = calm && st.phase === 'lizit' && rng() < 0.6 ? calm.id : rng.pick(l).id; if (on) L.play(s, L.codeOf(id.slice(6))); t.act(s, id); last = st.game?.type;
    }
    if (on) { kinds.add(last); assert.deepEqual([0, 1, 2, 3].map((p) => L.payoff(p) + 0), t.result.points.map((p) => p + 0), `Runde ${r}: ${last}`); }
  }
  assert.ok(kinds.size > 12, [...kinds].join(' '));
});

const ask = (state, seat, level = 3, seed = 4) => { const t = new Table({ game, manifest, players: 4, seed: 1, rounds: 1 }); t.state = state; return think(t, seat, brain, level, makeRng(seed)); };
test('KI: bietet mit einem Riesenblatt allein, passt mit einem Durchschnittsblatt', () => {
  const s = dealt(); const big = 'T0 T21 T20 T19 T18 T17 T16 T14 T12 T1 HK SK'; const rest = DECK.filter((c) => !cards(big).includes(c)); s.hands = [rest.slice(0, 12), rest.slice(12, 24), rest.slice(24, 36), cards(big)]; s.talon = rest.slice(36); run(s, 'vorhand'); assert.equal(ask(s, 3), 'art:solo'); run(s, 'art:solo'); assert.match(ask(s, 3), /^spiel:(solo)?dreier$/);
  const plain = 'T17 T12 T9 T5 HK HN D3 DJ SQ S8 CJ C7'; const others = DECK.filter((c) => !cards(plain).includes(c)); s.hands = [others.slice(0, 12), others.slice(12, 24), others.slice(24, 36), cards(plain)]; s.talon = others.slice(36); s.choosing = false; assert.equal(ask(s, 3), 'weiter', 'vier Tarock und ein König');
});

test('KI: wählt als Vorhand den Rufer mit guten Tarock und Trischaken mit nichts', () => {
  const s = run(dealt(), 'vorhand', 'weiter', 'weiter', 'weiter'); assert.doesNotMatch(ask(s, 0), /trischaken|low/); const weak = 'T5 T8 T13 HJ HA H4 DQ D3 SN S9 C9 C8'; const rest = DECK.filter((c) => !cards(weak).includes(c)); const t = run(dealt(), 'vorhand', 'weiter', 'weiter', 'weiter'); t.hands = [cards(weak), rest.slice(0, 12), rest.slice(12, 24), rest.slice(24, 36)]; t.talon = rest.slice(36); assert.equal(ask(t, 0), 'spiel:trischaken');
});

test('KI: klare Lagen beim Ausspielen', () => {
  // Letzter im Stich, ein König liegt darin: mit dem Tarock nehmen heißt, möglichst billig
  const s = playing(['HK S7', 'T4 T20', 'S9 D4', 'HQ T9'], 'dreier'); s.winners = new Array(10).fill(0); s.log = []; s.hands = ['C7 S7', 'T4 T20', 'S9 D4', 'HQ T9'].map(cards); s.trick = [{ seat: 0, card: 'HK.0' }, { seat: 3, card: 'HQ.0' }, { seat: 2, card: 'H4.0' }]; s.log = s.trick.slice(); s.winners = []; s.turn = 1; s.hands = ['S7', 'T4 T20', 'D4', 'T9'].map(cards); for (const level of [2, 3]) assert.match(ask(s, 1, level), /karte:T(4|20)/);
  const low = playing(['H4 HK S7', 'HQ S8 S9', 'HN CK CQ', 'HJ DK DQ'], 'bettler'); go(low, 'H4 HJ'); assert.equal(ask(low, 2), 'karte:HN.0');
});

test('KI: jede Stärke macht nur Erlaubtes, auch mit Hausregeln, und spricht nie die echte Verteilung an', () => {
  const rng = makeRng(31);
  for (let r = 0; r < 6; r++) {
    const t = new Table({ game, manifest, players: 4, options: r < 2 ? {} : random(rng), rounds: 1, seed: 400 + r }); let steps = 0;
    while (!t.over) { assert.ok(steps++ < 400, 'findet kein Ende'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const legal = t.legal(s); const id = brain.choose({ seat: s, level: [3, 1, 2, 2, 1, 3][r], rng, legal, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} nicht unter ${legal.map((a) => a.id)}`); assert.ok(game.explain(t.state, s, id)?.de, `Begründung für ${id}`); t.act(s, id); }
  }
});

test('KI: öffnet die Ansagen nur, wenn sie etwas ansagt, und jeder Knopf hat eine Begründung', () => {
  const rng = makeRng(77); let open = 0;
  for (let r = 0; r < 18; r++) {
    const t = new Table({ game, manifest, players: 4, options: r % 3 ? {} : { spiele: 'alle', marabu: true, absolut: true }, rounds: 1, seed: 5000 + r, dealer: r % 4 });
    while (!t.over && t.state.phase !== 'play') { const s = t.turns()[0]; const id = think(t, s, brain, 2, rng); if (t.state.phase === 'ansagen' && t.state.choosing) { open++; assert.match(id, /^ansage:/); } assert.ok(game.explain(t.state, s, id).de, id); t.act(s, id); }
  }
  assert.ok(open > 0); const s = run(calling(), 'mehr'); assert.match(game.explain(s, 0, 'zurueck').de, /sicher/); assert.match(game.explain(run(dealt(), 'art:low'), 0, 'zurueck').de, /Blatt/);
});

test('Lektionen laufen durch, vier Stück, höchstens 170 Zeichen je Schritt', async () => {
  const file = JSON.parse(await readFile(new URL('lektionen.json', folder), 'utf8')); assert.equal(file.lessons.length, 4);
  for (const l of file.lessons) { assert.deepEqual(runLesson({ game, manifest, brain }, l), []); for (const s of l.steps) for (const t of [s.say, s.ask, s.free, s.end, ...Object.values(s.no || {})].filter(Boolean)) for (const x of [t.de, t.en]) { assert.ok(x.length <= 170, `${l.id}: ${x.length} Zeichen: ${x}`); assert.doesNotMatch(x, /[–—]/); } }
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const makeBrain = (await import(new URL('ai.js', folder).href)).default; const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 120, most: 40 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[4, {}], [4, { spiele: 'grund' }], [4, { spiele: 'alle' }]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 4, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 80) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: klare Lagen beim Bieten und Ausspielen', () => {
  const top = (state, seat) => { const t = new Table({ game, manifest, players: 4, seed: 1, rounds: 1 }); t.state = state; return pro(t, seat); };
  const s = dealt(); const big = 'T0 T21 T20 T19 T18 T17 T16 T14 T12 T1 HK SK'; const rest = DECK.filter((c) => !cards(big).includes(c)); s.hands = [rest.slice(0, 12), rest.slice(12, 24), rest.slice(24, 36), cards(big)]; s.talon = rest.slice(36); run(s, 'vorhand'); assert.equal(top(s, 3), 'art:solo');
  const plain = 'T17 T12 T9 T5 HK HN D3 DJ SQ S8 CJ C7'; const others = DECK.filter((c) => !cards(plain).includes(c)); const w = run(dealt(), 'vorhand'); w.hands = [others.slice(0, 12), others.slice(12, 24), others.slice(24, 36), cards(plain)]; w.talon = others.slice(36); assert.equal(top(w, 3), 'weiter', 'vier Tarock und ein König');
  const low = playing(['H4 HK S7', 'HQ S8 S9', 'HN CK CQ', 'HJ DK DQ'], 'bettler'); go(low, 'H4 HJ'); assert.equal(top(low, 2), 'karte:HN.0');
});
