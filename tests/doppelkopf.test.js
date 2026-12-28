/*
 * Doppelkopf: Regeln, Abrechnung nach DDV, Ansagen, Hochzeit, KI.
 * Aufruf: node --test tests/doppelkopf.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, defaultOptions, think } from '../core/runtime.js';

const folder = new URL('../packs/games/doppelkopf/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = (await import(new URL('game.js', folder).href)).default(kit);
const brain = (await import(new URL('ai.js', folder).href)).default(kit);

/* ------------------------------------------------------------------ */
/* Helfer                                                               */
/* ------------------------------------------------------------------ */
const events = [];
const ctx = () => ({ rng: makeRng(1), emit: (e) => events.push(e) });
const setup = (options = {}, extra = {}) => game.setup({
  players: 4, options: { ...defaultOptions(manifest), ...options }, dealer: 3, round: 1, rounds: 4, carry: null, rng: makeRng(1), manifest, emit() {}, ...extra,
});

/** Laufendes Spiel mit vorgegebenen Händen. Sitz 0 spielt aus. */
function playing(hands, { options, type = { type: 'normal' }, size } = {}) {
  const state = setup(options);
  events.length = 0;
  const used = {};
  state.hands = hands.map((h) => h.split(' ').filter(Boolean).map((f) => { used[f] = (used[f] ?? -1) + 1; return `${f}.${used[f]}`; }));
  state.phase = 'play';
  state.game = type;
  state.bids = ['gesund', 'gesund', 'gesund', 'gesund'];
  state.size = size ?? state.hands[0].length;
  state.turn = 0;
  return state;
}
/** Spielt Blätter der Reihe nach aus und sammelt volle Stiche ein. */
function go(state, faces) {
  for (const f of faces.split(' ')) {
    const seat = state.turn;
    const action = game.legal(state, seat).find((a) => a.card && kit.face(a.card) === f);
    assert.ok(action, `Sitz ${seat} darf ${f} spielen`);
    game.apply(state, seat, action.id, ctx());
    if (game.auto(state)) game.apply(state, null, game.auto(state).id, ctx());
  }
  return state;
}
const faces = (state, seat) => [...new Set(game.legal(state, seat).filter((a) => a.card).map((a) => kit.face(a.card)))].sort();
const calls = (state, seat) => game.legal(state, seat).filter((a) => a.id.startsWith('sagen:')).map((a) => a.id.slice(6));

/** Abrechnung aus Augen und Ansagen. re/kontra: -1 nichts, 0 Re/Kontra, 1 bis 4 Absagen. */
function settle(eyesRe, { re = -1, kontra = -1, bonus = [], solo = null, tricksRe, tricksKontra } = {}) {
  const call = (l) => (l < 0 ? null : { level: l, late: false });
  return game.settle({
    eyes: { re: eyesRe, kontra: 240 - eyesRe },
    tricks: { re: tricksRe ?? (eyesRe === 0 ? 0 : 6), kontra: tricksKontra ?? (eyesRe === 240 ? 0 : 6) },
    calls: { re: call(re), kontra: call(kontra) }, bonus, solo, bock: false,
  });
}
const check = (name, r, winner, value) => test(name, () => {
  assert.equal(r.winner, winner);
  assert.equal(r.value, value, r.items.map((i) => `${i.label.de} ${i.party} ${i.value}`).join(', '));
});

/* ------------------------------------------------------------------ */
/* Abrechnung (DDV 7.1 und 7.2)                                         */
/* ------------------------------------------------------------------ */
check('Re gewinnt ohne Ansage mit 121: 1 Punkt', settle(121), 're', 1);
check('120 zu 120 ohne Ansage: Kontra gewinnt, dazu gegen die Alten', settle(120), 'kontra', 2);
check('120 zu 120, nur Kontra angesagt: Re gewinnt', settle(120, { kontra: 0 }), 're', 3);
check('120 zu 120, nur Re angesagt: Kontra gewinnt', settle(120, { re: 0 }), 'kontra', 4);
check('120 zu 120, Re und Kontra angesagt: Kontra gewinnt', settle(120, { re: 0, kontra: 0 }), 'kontra', 6);
check('Nur Kontra angesagt: Kontra braucht 121', settle(119, { kontra: 0 }), 'kontra', 4);
check('Re angesagt, Kontra bleibt unter 90', settle(158, { re: 0 }), 're', 4);
check('Kontra gewinnt, Re unter 60', settle(55, { kontra: 0 }), 'kontra', 1 + 1 + 2 + 2);
check('Re, keine 90, keine 60 gehalten: 1 + 2 + 2 + 2', settle(185, { re: 2 }), 're', 7);
check('150 Augen genügen nicht für „keine 90“', settle(150, { re: 1 }), 'kontra', 1 + 1 + 2 + 1);
check('151 Augen genügen für „keine 90“', settle(151, { re: 1 }), 're', 1 + 1 + 2 + 1);
check('„Keine 90“ verfehlt, Kontra hat 125: dazu 120 gegen „keine 90“', settle(115, { re: 1 }), 'kontra', 1 + 1 + 2 + 1 + 1);
check('„Keine 60“ verfehlt, Kontra hat 68: Der Punkt für unter 90 zählt für den Sieger', settle(172, { re: 2 }), 'kontra', 1 + 1 + 1 + 2 + 2);
check('„Keine 60“ verfehlt, Kontra hat 95: dazu 90 gegen „keine 60“', settle(145, { re: 2 }), 'kontra', 1 + 1 + 2 + 2 + 1);
check('Kontra sagt keine 90 ab, Re kommt auf 90 und gewinnt', settle(90, { kontra: 1 }), 're', 1 + 2 + 1);
check('Beide sagen keine 90 ab, 120 zu 120: Niemand gewinnt, es gleicht sich aus', settle(120, { re: 1, kontra: 1 }), null, 0);
check('Beide verfehlen, Re hat 160: unter 90 und 120 gegen „keine 90“ für Re', settle(160, { re: 2, kontra: 1 }), null, 2);
check('Schwarz abgesagt und gespielt: 1 + 4 + 2 + 4', settle(240, { re: 4 }), 're', 11);
check('Schwarz abgesagt, ein Stich ohne Augen genügt der Gegenseite', settle(240, { re: 4, tricksKontra: 1 }), 'kontra', 1 + 1 + 3 + 2 + 4);
check('Sonderpunkte werden verrechnet: Fuchs und Doppelkopf für Re, Karlchen für Kontra',
  settle(130, { bonus: [{ type: 'fuchs', party: 're' }, { type: 'doppelkopf', party: 're' }, { type: 'karlchen', party: 'kontra' }] }), 're', 2);
check('Sonderpunkte können den Sieg aufwiegen', settle(125, { bonus: [{ type: 'fuchs', party: 'kontra' }, { type: 'fuchs', party: 'kontra' }] }), 're', -1);
check('Solo: keine Sonderpunkte, kein „gegen die Alten“', settle(100, { solo: 0, bonus: [{ type: 'doppelkopf', party: 're' }] }), 'kontra', 1);

test('Solo zählt für den Alleinspieler dreifach, Summe null', () => {
  const s = go(playing(['CQ SQ', 'S9 SK', 'H9 HK', 'D9 DK'], { type: { type: 'solo', solo: 'Q', seat: 0 } }), 'CQ S9 H9 D9 SQ SK HK DK');
  s.eyes[0] += 222; // fehlende Augen bis 240: alles beim Alleinspieler
  // Gewonnen, unter 90, unter 60, unter 30, schwarz: 5 Punkte
  assert.deepEqual(game.result(s).points, [15, -5, -5, -5]);
});

/** Spiel mit vorgegebenem Endstand über result(). */
function finished({ queens = [0, 2], eyes, type = { type: 'normal' }, bonus = [], re = null, kontra = null, bock = 0, options }) {
  const s = playing(['', '', '', ''], { type, options, size: 12 });
  s.log = queens.map((seat, i) => ({ seat, card: `CQ.${i}` }));
  s.phase = 'end'; s.eyes = eyes; s.tricks = [3, 3, 3, 3]; s.bonus = bonus; s.bock = bock;
  s.calls = { re, kontra };
  return game.result(s);
}

test('result(): Normalspiel, Titel und Rechenweg', () => {
  const r = finished({ eyes: [100, 50, 34, 56], re: { level: 0 } });
  assert.deepEqual(r.points, [3, -3, 3, -3]);
  assert.deepEqual(r.winners, [0, 2]);
  assert.equal(r.title.de, 'Re gewinnt mit 134 zu 106');
  assert.deepEqual(r.lines.map((l) => l.value), ['+1', '+2']);
  assert.equal(r.total, '3');
});

test('result(): Damensolo gewonnen mit Re, +3 je Gegner', () => {
  const r = finished({ eyes: [40, 130, 40, 30], type: { type: 'solo', solo: 'Q', seat: 1 }, re: { level: 0 } });
  assert.deepEqual(r.points, [-3, 9, -3, -3]);
  assert.equal(r.title.de, 'Damensolo gewonnen mit 130 zu 110');
});

test('result(): stilles Solo wird wie ein Solo abgerechnet', () => {
  const bonus = [{ type: 'doppelkopf', seat: 1 }, { type: 'fuchs', seat: 1, from: 3 }];
  const r = finished({ queens: [3, 3], eyes: [40, 50, 40, 110], bonus });
  assert.deepEqual(r.points, [1, 1, 1, -3]);
  assert.equal(r.title.de, 'Stilles Solo verloren mit 110 zu 130');
});

test('result(): Fuchs beim eigenen Partner zählt nicht', () => {
  const caught = finished({ eyes: [100, 50, 34, 56], bonus: [{ type: 'fuchs', seat: 1, from: 0 }] });
  const home = finished({ eyes: [100, 50, 34, 56], bonus: [{ type: 'fuchs', seat: 2, from: 0 }] });
  assert.deepEqual(caught.points, [0, 0, 0, 0]);
  assert.deepEqual(home.points, [1, -1, 1, -1]);
});

test('result(): Bockrunde verdoppelt, null Punkte lösen vier neue aus', () => {
  const options = { bock: true };
  const normal = finished({ eyes: [100, 50, 34, 56], options, bock: 2 });
  assert.deepEqual(normal.points, [2, -2, 2, -2]);
  assert.deepEqual(normal.carry, { bock: 1 });
  const zero = finished({ eyes: [100, 50, 34, 56], options, bonus: [{ type: 'fuchs', seat: 1, from: 0 }] });
  assert.deepEqual(zero.carry, { bock: 4 });
  assert.equal('carry' in finished({ eyes: [100, 50, 34, 56] }), false);
});

/* ------------------------------------------------------------------ */
/* Stiche                                                               */
/* ------------------------------------------------------------------ */
/** Wer gewinnt den Stich aus vier Blättern? Sitz 0 spielt aus. */
function winnerOf(trick, options, type) {
  const s = playing(trick.split(' ').map((f) => `${f} S9`.replace('S9 S9', 'S9 SK')), { options, type });
  for (const f of trick.split(' ')) {
    const seat = s.turn;
    const card = s.hands[seat].find((c) => kit.face(c) === f);
    game.apply(s, seat, `karte:${card}`, ctx());
  }
  game.apply(s, null, 'einsammeln', ctx());
  return s.winners[0];
}

test('Trumpfreihenfolge im Normalspiel', () => {
  const order = ['HT', 'CQ', 'SQ', 'HQ', 'DQ', 'CJ', 'SJ', 'HJ', 'DJ', 'DA', 'DT', 'DK', 'D9'];
  for (let i = 1; i < order.length; i++) {
    assert.equal(winnerOf(`${order[i]} ${order[i - 1]} C9 C9`), 1, `${order[i - 1]} schlägt ${order[i]}`);
    assert.equal(winnerOf(`${order[i - 1]} ${order[i]} C9 C9`), 0);
  }
  assert.equal(winnerOf('CA D9 CA CT'), 1, 'Karo 9 sticht Fehl');
});

test('Fehlfarben: Ass, 10, König, 9; fremde Farbe sticht nicht; die erste gleiche Karte gewinnt', () => {
  assert.equal(winnerOf('C9 CK CT CA'), 3);
  assert.equal(winnerOf('CK CT CK C9'), 1);
  assert.equal(winnerOf('C9 SA HA ST'), 0);
  assert.equal(winnerOf('CA CA CT CK'), 0);
  assert.equal(winnerOf('CQ CQ D9 D9'), 0);
});

test('Dulle: Die erste gewinnt, mit Option die zweite, ohne Dullen ist sie Herz', () => {
  assert.equal(winnerOf('CQ HT HT D9'), 1);
  assert.equal(winnerOf('CQ HT HT D9', { zweiteDulle: true }), 2);
  assert.equal(winnerOf('HK HT HA D9', { dullen: false }), 3);
  assert.equal(winnerOf('HK HT HA H9', { dullen: false }), 2);
});

test('Soli: Trumpf und Reihenfolge', () => {
  const solo = (x) => ({ type: 'solo', solo: x, seat: 0 });
  assert.equal(winnerOf('CA DQ HT CJ', {}, solo('Q')), 1);
  assert.equal(winnerOf('HK HT HA HJ', {}, solo('Q')), 2, 'Herz 10 ist im Damensolo gewöhnliches Herz');
  assert.equal(winnerOf('CA DJ HT CQ', {}, solo('J')), 1);
  assert.equal(winnerOf('S9 HA DJ CQ', {}, solo('H')), 3);
  assert.equal(winnerOf('S9 HA DA C9', {}, solo('H')), 1, 'Im Herzsolo sticht Herz, Karo nicht');
  assert.equal(winnerOf('D9 CQ HT DJ', {}, solo('N')), 3, 'Fleischlos kennt keinen Trumpf');
});

test('Schweinchen: beide Karo-Asse auf einer Hand schlagen die Dulle', () => {
  const s = playing(['HT D9', 'DA DA', 'S9 S9', 'C9 C9'], { options: { schweinchen: true } });
  go(s, 'HT DA S9 C9');
  assert.equal(s.winners[0], 1);
  assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Schweinchen!'));
  const plain = playing(['HT D9', 'DA DA', 'S9 S9', 'C9 C9']);
  go(plain, 'HT DA S9 C9');
  assert.equal(plain.winners[0], 0);
  const split = playing(['HT D9', 'DA DK', 'DA S9', 'C9 C9'], { options: { schweinchen: true } });
  go(split, 'HT DA DA C9');
  assert.equal(split.winners[0], 0);
});

test('Bedienen: Trumpf, Farbe, freie Wahl', () => {
  const s = playing(['DQ CA', 'CJ HT HA CK', 'CK CA SA', 'H9 SK SA'], { size: 4 });
  go(s, 'DQ');
  assert.deepEqual(faces(s, 1), ['CJ', 'HT'], 'Dulle und Bube sind Trumpf');
  go(s, 'CJ');
  assert.deepEqual(faces(s, 2), ['CA', 'CK', 'SA'], 'Ohne Trumpf ist alles erlaubt');
  const t = playing(['HA', 'HT H9 SA', 'CA', 'CA'], { size: 3 });
  go(t, 'HA');
  assert.deepEqual(faces(t, 1), ['H9'], 'Die Dulle bedient kein Herz');
});

test('Fuchs, Doppelkopf und Karlchen im Spiel', () => {
  // Stich 1: Sitz 1 (Kontra) fängt den Fuchs von Sitz 0 (Re) mit 42 Augen. Stich 2: Kreuz-Bube gewinnt den letzten Stich.
  const s = playing(['DA CQ D9', 'HT CJ CJ', 'CQ DT D9', 'CA CK C9'], { size: 3 });
  s.turn = 0;
  go(s, 'DA HT DT CA');
  assert.equal(s.winners[0], 1);
  assert.deepEqual(s.bonus.map((b) => b.type), ['doppelkopf', 'fuchs']);
  go(s, 'CJ CQ CK D9 D9 C9 CQ CJ');
  assert.equal(s.phase, 'end');
  assert.deepEqual(s.winners, [1, 2, 0]);
  s.eyes[0] += 100; s.eyes[1] += 84; // fehlende Augen bis 240
  const r = game.result(s);
  assert.equal(r.title.de, 'Kontra gewinnt mit 126 zu 114');
  assert.deepEqual(r.lines.map((l) => l.label.de), ['Gewonnen', 'Gegen die Alten', 'Doppelkopf (Kontra)', 'Fuchs gefangen (Kontra)']);
  assert.deepEqual(r.points, [-4, 4, -4, 4]);
});

test('Karlchen: nur wenn der Kreuz-Bube den letzten Stich gewinnt', () => {
  const win = go(playing(['CJ', 'D9', 'S9', 'S9']), 'CJ D9 S9 S9');
  assert.deepEqual(win.bonus.map((b) => b.type), ['karlchen']);
  const lost = go(playing(['CJ', 'DQ', 'S9', 'S9']), 'CJ DQ S9 S9');
  assert.deepEqual(lost.bonus, []);
  const off = go(playing(['CJ', 'D9', 'S9', 'S9'], { options: { karlchen: false } }), 'CJ D9 S9 S9');
  assert.deepEqual(off.bonus, []);
  const early = go(playing(['CJ D9', 'D9 S9', 'S9 SK', 'SK SA']), 'CJ D9 S9 SK');
  assert.deepEqual(early.bonus, []);
});

/* ------------------------------------------------------------------ */
/* An- und Absagen                                                      */
/* ------------------------------------------------------------------ */
const RE12 = 'CQ SQ HQ DQ CJ SJ HJ DJ D9 DK DT C9';
const OTHER = 'SA ST SK S9 CA CT CK C9 HA HK H9 SK';
/** Zustand mit n Handkarten je Sitz. Sitz 0 und 2 sind Re. */
function withCards(n, extra = {}) {
  const cut = (h) => h.split(' ').slice(0, n).join(' ');
  return playing([cut(RE12), cut(OTHER), cut(RE12), cut(OTHER)], { size: 12, ...extra });
}

test('Re und Kontra bis 11 Karten, auch ohne am Zug zu sein', () => {
  assert.deepEqual(calls(withCards(12), 0), ['re']);
  assert.deepEqual(calls(withCards(12), 3), ['kontra']);
  assert.deepEqual(calls(withCards(11), 2), ['re']);
  assert.deepEqual(calls(withCards(10), 2), []);
  const s = withCards(12);
  assert.equal(game.turn(s), 0);
  game.apply(s, 3, 'sagen:kontra', ctx());
  assert.equal(game.turn(s), 0);
  assert.equal(events.at(-1).text.de, 'Kontra!');
});

test('Absagen: keine 90 bis 10, keine 60 bis 9, keine 30 bis 8, schwarz bis 7 Karten', () => {
  ['90', '60', '30', '0'].forEach((id, i) => {
    for (const [n, ok] of [[10 - i, true], [9 - i, false]]) {
      const s = withCards(n);
      s.calls.re = { level: i, late: false };
      assert.deepEqual(calls(s, 2), ok ? [id] : [], `${id} mit ${n} Karten`);
    }
  });
  assert.deepEqual(calls(withCards(10), 0), [], 'Ohne Re keine Absage');
});

test('Partner darf die Ansage fortsetzen, die Reihenfolge bleibt', () => {
  const s = withCards(12);
  game.apply(s, 0, 'sagen:re', ctx());
  assert.deepEqual(calls(s, 2), ['90']);
  game.apply(s, 2, 'sagen:90', ctx());
  assert.deepEqual(calls(s, 0), ['60']);
  assert.deepEqual(calls(s, 1), ['kontra']);
});

test('Erwiderung mit einer Karte weniger, danach keine eigenen Absagen', () => {
  const s = withCards(10);
  s.calls.re = { level: 0, late: false };
  assert.deepEqual(calls(s, 1), ['kontra']);
  game.apply(s, 1, 'sagen:kontra', ctx());
  assert.deepEqual(calls(s, 1), []);
  assert.deepEqual(calls(s, 3), []);
  const late = withCards(9);
  late.calls.re = { level: 0, late: false };
  assert.deepEqual(calls(late, 1), []);
  late.calls.re = { level: 1, late: false };
  assert.deepEqual(calls(late, 1), ['kontra'], 'Auf keine 90 noch mit 9 Karten');
  const black = withCards(6);
  black.calls.re = { level: 4, late: false };
  assert.deepEqual(calls(black, 1), ['kontra'], 'Auf schwarz noch mit 6 Karten');
  const intime = withCards(11);
  intime.calls.re = { level: 0, late: false };
  game.apply(intime, 1, 'sagen:kontra', ctx());
  assert.equal(calls(withCards(10), 1).length, 0);
  assert.deepEqual(calls(intime, 3), ['90'], 'Rechtzeitige Antwort erlaubt weitere Absagen');
});

test('Ohne Neunen rücken alle Fristen um zwei Karten', () => {
  const s = setup({ neunen: false });
  assert.ok(s.hands.every((h) => h.length === 10));
  assert.ok(s.hands.flat().every((c) => kit.rank(c) !== '9'));
  const at = (n, level) => { const x = withCards(n); x.size = 10; if (level >= 0) x.calls.re = { level, late: false }; return calls(x, 0); };
  assert.deepEqual(at(9, -1), ['re']);
  assert.deepEqual(at(8, -1), []);
  assert.deepEqual(at(5, 3), ['0']);
  assert.deepEqual(at(4, 3), []);
});

/* ------------------------------------------------------------------ */
/* Vorbehalte und Hochzeit                                              */
/* ------------------------------------------------------------------ */
function bids(list, hands) {
  const s = setup();
  events.length = 0;
  if (hands) s.hands = hands;
  for (const b of list) {
    const seat = s.turn;
    if (b.startsWith('solo:')) game.apply(s, seat, 'solo', ctx());
    assert.ok(game.legal(s, seat).some((a) => a.id === b), `${b} erlaubt für Sitz ${seat}`);
    game.apply(s, seat, b, ctx());
  }
  return s;
}
function bridal(seat) {
  const s = setup();
  const all = kit.shuffle(kit.buildDeck(manifest.deck).filter((c) => !c.startsWith('CQ')), makeRng(3));
  return s.hands.map((_, i) => (i === seat ? ['CQ.0', 'CQ.1'] : []).concat(all.splice(0, i === seat ? 10 : 12)));
}

test('Vorbehalte: Solo vor Hochzeit, das vordere Solo zuerst, Übergangenes bleibt geheim', () => {
  assert.equal(bids(['gesund', 'gesund', 'gesund', 'gesund']).game.type, 'normal');
  const a = bids(['gesund', 'solo:H', 'gesund', 'solo:Q']);
  assert.deepEqual(a.game, { type: 'solo', solo: 'H', seat: 1 });
  const b = bids(['hochzeit', 'gesund', 'solo:J', 'gesund'], bridal(0));
  assert.deepEqual(b.game, { type: 'solo', solo: 'J', seat: 2 });
  assert.equal(b.bids[0], 'vorbehalt');
  assert.equal(b.turn, 0, 'Auch im Solo spielt der Sitz links vom Geber aus');
  assert.equal(JSON.stringify(game.view(b, 1)).includes('Hochzeit'), false);
  const c = bids(['gesund', 'hochzeit', 'gesund', 'gesund'], bridal(1));
  assert.equal(c.game.type, 'hochzeit');
  assert.ok(!game.legal(setupWith(bridal(1)), 0).some((x) => x.id === 'hochzeit'), 'Hochzeit nur mit beiden Kreuz-Damen');
});
const setupWith = (hands) => { const s = setup(); s.hands = hands; return s; };

const WED = { type: 'hochzeit', seat: 0, partner: null, clarified: 0 };
test('Hochzeit: Wer den ersten fremden Stich macht, wird Partner; Fristen verschieben sich', () => {
  const s = playing(['CQ CQ D9 S9', 'HT CA CK C9', 'SA ST SK S9', 'HA HK HK H9'], { type: { ...WED }, size: 12 });
  assert.deepEqual(calls(s, 0), [], 'Keine Ansage vor der Klärung');
  go(s, 'CQ HT S9 H9');
  assert.equal(s.game.partner, 1);
  assert.equal(s.game.clarified, 1);
  const seats = game.view(s, 3).seats.map((x) => x.badges.map((b) => b.text.de).join(' '));
  assert.deepEqual(seats, ['Hochzeit Re', 'Re', 'Kontra', 'Kontra']);
  const shifted = withCards(10, { type: { type: 'hochzeit', seat: 0, partner: 2, clarified: 2 } });
  assert.deepEqual(calls(shifted, 1), ['kontra'], 'Klärung im zweiten Stich: 10 statt 11 Karten');
  const third = withCards(9, { type: { type: 'hochzeit', seat: 0, partner: 2, clarified: 3 } });
  assert.deepEqual(calls(third, 1), ['kontra'], 'Klärung im dritten Stich: 9 Karten');
  assert.deepEqual(calls(withCards(8, { type: { type: 'hochzeit', seat: 0, partner: 2, clarified: 3 } }), 1), []);
});

test('Hochzeit ohne Partner nach drei Stichen: Alleinspiel, dreifach, ohne Sonderpunkte', () => {
  const s = playing(['HT HT CQ CQ', 'DA D9 S9 C9', 'S9 SK SK C9', 'H9 HK HK H9'], { type: { ...WED } });
  go(s, 'HT DA S9 H9 HT D9 SK HK CQ S9 SK HK');
  assert.equal(s.game.partner, null);
  assert.equal(s.game.clarified, 3);
  go(s, 'CQ C9 C9 H9');
  s.eyes[1] += 187; // fehlende Augen bis 240
  const r = game.result(s);
  assert.equal(r.title.de, 'Hochzeit ohne Partner verloren mit 53 zu 187');
  assert.ok(!r.lines.some((l) => l.label.de.includes('Fuchs')));
  assert.equal(Math.abs(r.points[0]), 3 * Math.abs(r.points[1]));
});

test('Fuchs vor der Klärung zählt nach den späteren Parteien', () => {
  const s = playing(['HT D9 CQ CQ', 'DA D9 S9 C9', 'S9 SK SK C9', 'HT HK HK H9'], { type: { ...WED } });
  go(s, 'HT DA S9 HT D9 D9 SK HK');
  assert.deepEqual(s.bonus.map((b) => [b.type, b.seat, b.from ?? null]), [['fuchs', 0, 1]]);
});

/* ------------------------------------------------------------------ */
/* Ansicht: Was darf man wissen?                                        */
/* ------------------------------------------------------------------ */
test('Parteien werden erst gezeigt, wenn sie öffentlich sind', () => {
  const s = withCards(12);
  const badges = (seat, who) => game.view(s, seat).seats[who].badges.map((b) => b.text.de);
  assert.deepEqual(badges(0, 0), ['Du bist Re']);
  assert.deepEqual(badges(1, 0), []);
  assert.deepEqual(badges(-1, 0), []);
  assert.deepEqual(game.view(s, 1).meters, []);
  go(s, 'CQ');
  assert.deepEqual(badges(1, 0), ['Re']);
  assert.deepEqual(badges(1, 2), []);
  game.apply(s, 2, 'sagen:re', ctx());
  assert.deepEqual(badges(1, 3), ['Kontra'], 'Zwei Re bekannt: Die anderen sind Kontra');
  assert.equal(game.view(s, 1).meters.length, 2);
});

test('Stilles Solo verrät sich nicht vor der zweiten Kreuz-Dame', () => {
  const s = playing(['CQ CQ D9', 'DA DK DT', 'DK DT D9', 'SQ SQ DA'], { size: 12 });
  assert.equal(game.view(s, 0).facts.find((f) => f.label.de === 'Deine Partei').value.de, 'Re, allein');
  assert.equal(game.view(s, 0).score.right, 3);
  go(s, 'CQ DA D9 DA');
  assert.equal(game.view(s, 1).score.right, 1);
  assert.equal(events.some((e) => e.type === 'bonus'), false);
  go(s, 'CQ');
  assert.ok(game.view(s, 1).seats[0].badges.some((b) => b.text.de === 'Stilles Solo'));
});

test('Handsortierung: Trumpf nach Stärke, dann Fehl schwarz und rot im Wechsel', () => {
  const s = playing(['S9 HA CA D9 CQ HT CJ DA SA HK CT DQ', OTHER, OTHER, OTHER]);
  const order = game.view(s, 0).zones[0].cards.map((c) => c.face);
  assert.deepEqual(order, ['HT', 'CQ', 'DQ', 'CJ', 'DA', 'D9', 'CA', 'CT', 'HA', 'HK', 'SA', 'S9']);
});

test('determinize: passt zu Fehlfarben, Ansagen und Hochzeit und verrät nichts', () => {
  const rng = makeRng(11);
  let n = 0;
  for (let i = 0; i < 40; i++) {
    const options = {};
    for (const o of manifest.options) options[o.id] = i % 2 ? rng() < 0.5 : o.default;
    const table = new Table({ game, manifest, players: 4, options, rounds: 1, seed: i });
    while (!table.over) {
      if (table.auto()) { table.runAuto(); continue; }
      const { state } = table;
      const seat = rng.int(4);
      const d = game.determinize(state, seat, rng);
      n++;
      assert.equal(d.loose, undefined, 'passende Verteilung gefunden');
      assert.deepEqual(game.view(d, seat), game.view(state, seat));
      assert.deepEqual(d.hands.map((h) => h.length), state.hands.map((h) => h.length));
      assert.deepEqual(d.hands.flat().sort(), state.hands.flat().sort());
      if (state.phase === 'play') {
        for (const s of [0, 1, 2, 3]) if (s !== seat && state.said[s] === 'kontra' && state.game.type === 'normal') assert.ok(!d.hands[s].some((c) => c.startsWith('CQ')));
      }
      const who = table.turns()[0];
      table.act(who, rng.pick(table.legal(who)).id);
    }
  }
  assert.ok(n > 1000);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig', () => assert.deepEqual(validateManifest(manifest), []));

test('KI-Rechenkern rechnet wie die Regeln', () => {
  const lab = brain._lab;
  const rng = makeRng(21);
  for (let i = 0; i < 120; i++) {
    const options = {};
    for (const o of manifest.options) options[o.id] = i % 2 ? rng() < 0.5 : o.default;
    const table = new Table({ game, manifest, players: 4, options, rounds: 1, seed: 300 + i });
    while (!table.over) {
      if (table.auto()) { table.runAuto(); continue; }
      const seat = table.turns()[0];
      let legal = table.legal(seat);
      if (table.state.phase === 'vorbehalt' && !table.state.choosing && rng() < 0.7) legal = legal.filter((a) => a.id !== 'solo');
      table.act(seat, rng.pick(legal).id);
    }
    const { state, result } = table;
    lab.build(state, 0, false, null, 0);
    const level = (c) => (c ? c.level : -1);
    for (let s = 0; s < 4; s++) {
      assert.equal(lab.mine(s, level(state.calls.re), level(state.calls.kontra)) * (state.bock ? 2 : 1) + 0, result.points[s], `Runde ${300 + i}`);
    }
  }
});

test('KI spielt vollständige Partien auf allen Stufen und mit allen Optionen', () => {
  const rng = makeRng(5);
  const variants = [{}, { neunen: false, zweiteDulle: true }, { schweinchen: true, bock: true }, { dullen: false, karlchen: false }];
  variants.forEach((options, i) => {
    const table = new Table({ game, manifest, players: 4, options, rounds: 2, seed: 40 + i });
    let guard = 0;
    while (!table.over) {
      assert.ok(++guard < 1000);
      if (table.auto()) { table.runAuto(); continue; }
      if (table.roundOver) { table.nextRound(); continue; }
      const seat = table.turns()[0];
      const legal = table.legal(seat);
      const level = 1 + ((seat + i) % 3);
      const id = legal.length === 1 ? legal[0].id : brain.choose({ view: table.view(seat), legal, seat, level, rng, options: table.options, game, sample: () => table.sample(seat, rng) });
      assert.ok(legal.some((a) => a.id === id), `${id} ist erlaubt`);
      table.act(seat, id);
    }
    assert.equal(kit.sum(table.totals), 0);
  });
});

test('KI meldet mit beiden Kreuz-Damen Hochzeit an und spielt ein starkes Damensolo', () => {
  const rng = makeRng(2);
  const table = new Table({ game, manifest, players: 4, rounds: 1, seed: 1, dealer: 3 });
  table.state.hands = bridal(0);
  assert.equal(think(table, 0, brain, 3, rng), 'hochzeit');
  const deck = kit.buildDeck(manifest.deck);
  const strong = ['CQ.0', 'SQ.0', 'SQ.1', 'HQ.0', 'DQ.0', 'CA.0', 'CA.1', 'CT.0', 'SA.0', 'SA.1', 'HA.0', 'DA.0'];
  const rest = kit.shuffle(deck.filter((c) => !strong.includes(c)), rng);
  table.state.hands = [strong, rest.slice(0, 12), rest.slice(12, 24), rest.slice(24, 36)];
  assert.equal(think(table, 0, brain, 3, rng), 'solo');
  table.act(0, 'solo');
  assert.equal(think(table, 0, brain, 3, rng), 'solo:Q');
});

test('KI: Fuchs zum Partner, kleine Karte zum Gegner', () => {
  const rng = makeRng(4);
  // Sitz 3 (Kontra) spielt die letzte Karte im ersten Stich. Alle Parteien sind bekannt: 0 und 2 Re, 1 und 3 Kontra.
  const fixed = [['CQ', 'HT', 'D9'], ['HT', 'CJ'], ['CQ', 'DJ', 'DK'], ['DA', 'D9', 'SQ', 'CA', 'SA', 'S9', 'HK', 'CK', 'C9', 'SK', 'HJ', 'DT']];
  const deal = () => {
    const deck = kit.buildDeck(manifest.deck);
    const take = (f) => deck.splice(deck.findIndex((c) => kit.face(c) === f), 1)[0];
    const hands = fixed.map((list) => list.map(take));
    const rest = kit.shuffle(deck, rng);
    const s = playing(['', '', '', ''], { size: 12 });
    s.hands = hands.map((h) => h.concat(rest.splice(0, 12 - h.length)));
    s.said = ['re', 'kontra', 're', 'kontra'];
    s.saidAt = [0, 0, 0, 0];
    s.calls = { re: { level: 0, late: false }, kontra: { level: 0, late: false } };
    return s;
  };
  const answer = (s, level) => {
    const legal = game.legal(s, 3).filter((a) => a.card);
    return kit.face(brain.choose({ view: game.view(s, 3), legal, seat: 3, level, rng, game, sample: () => game.determinize(s, 3, rng) }).slice(6));
  };
  for (const level of [2, 3]) {
    assert.equal(answer(go(deal(), 'HT CJ DJ'), level), 'D9', `Stufe ${level}: kein Fuchs in den Stich der Gegner`);
    assert.equal(answer(go(deal(), 'D9 HT DK'), level), 'DA', `Stufe ${level}: Der Fuchs geht zum Partner`);
  }
});

/* Lagen aus einer Testpartie, in denen Stufe 3 einmal grob danebenlag */

/** Spielt eine Partie aus Mitschrift nach. script: Blätter der Reihe nach, „!re“ = Ansage dessen, der dran ist, „!2:re“ = Ansage von Sitz 2. */
function replay(dealer, hands, script) {
  const table = new Table({ game, manifest, players: 4, rounds: 1, seed: 1, dealer });
  const used = {};
  table.state.hands = hands.map((h) => h.split(' ').map((f) => { used[f] = (used[f] ?? -1) + 1; return `${f}.${used[f]}`; }));
  for (let i = 0; i < 4; i++) table.act(table.turns()[0], 'gesund');
  for (const step of script.split(' ')) {
    while (table.auto()) table.runAuto();
    if (step[0] === '!') { const [seat, what] = step.slice(1).split(':'); table.act(+seat, `sagen:${what}`); continue; }
    const seat = table.turns()[0];
    table.act(seat, table.legal(seat).find((a) => a.card && kit.face(a.card) === step).id);
  }
  while (table.auto()) table.runAuto();
  return table;
}
/** Antworten der KI auf einer Stufe mit mehreren Startwerten. */
const answers = (table, seat, level, n) => Array.from({ length: n }, (_, i) => think(table, seat, brain, level, makeRng(100 + i)));

test('KI: Als Letzter den fetten Stich mit dem Fuchs des Partners nehmen, und zwar billig', () => {
  const table = replay(1, [
    'HT DQ DQ HJ DK D9 CT HK H9 SA SK S9', 'SQ CJ CJ DT DK D9 CA C9 ST ST SK S9',
    'HT CQ HQ SJ DJ DJ DT CA CK HA HA SA', 'CQ SQ HQ SJ HJ DA DA CT CK C9 HK H9',
  ], '!2:re SA CT S9 S9 CA CK CT C9 !2:90 HA HK H9 DT !0:kontra SQ CQ HJ D9 CK C9 SA CA ST DJ H9 SK DJ SJ DQ DK HJ D9 DT CQ DA DQ CJ');
  assert.equal(table.turns()[0], 2);
  assert.deepEqual(table.state.trick.map((x) => kit.face(x.card)), ['DA', 'DQ', 'CJ']);
  for (const level of [2, 3]) for (const id of answers(table, 2, level, 4)) assert.equal(kit.face(id.slice(6)), 'HQ', `Stufe ${level}`);
});

test('KI: Kein Kontra gegen „keine 60“ ohne einen Stich, keine Volle in den Stich des Gegners', () => {
  const hands = [
    'HT HT CQ SQ SQ HQ CJ SJ DA D9 CK S9', 'CQ HQ HJ DK CA CK C9 HK H9 SA ST S9',
    'CJ HJ DJ DT CA CT CT C9 HA HA H9 ST', 'DQ DQ SJ DJ DA DT DK D9 HK SA SK SK',
  ];
  const start = '!0:re CQ DJ D9 DA HQ DT SJ D9 !0:90 SA ST SK S9 !0:60 DK CJ DQ SQ';
  const before = replay(0, hands, `${start} CQ HJ HJ`);
  assert.equal(before.turns()[0], 3);
  assert.ok(before.legal(3).some((a) => a.id === 'sagen:kontra'), 'Kontra wäre erlaubt');
  for (const level of [2, 3]) for (const id of answers(before, 3, level, 4)) assert.notEqual(id, 'sagen:kontra', `Stufe ${level}`);

  const after = replay(0, hands, `${start} CQ HJ HJ !3:kontra DJ HT ST H9`);
  assert.equal(after.turns()[0], 3);
  assert.deepEqual([...new Set(after.legal(3).map((a) => kit.face(a.card)))].sort(), ['DA', 'DK', 'DQ', 'DT']);
  for (const level of [2, 3]) for (const id of answers(after, 3, level, 4)) assert.ok(['DK', 'DQ'].includes(kit.face(id.slice(6))), `Stufe ${level}: ${id}`);
});

/* ------------------------------------------------------------------ */
/* Profi (Stufe 4)                                                      */
/* ------------------------------------------------------------------ */
/** Mit fix zählen feste Stichproben statt der Uhr: Gleiche Lagen ergeben gleiche Züge, egal wie schnell der Rechner ist. */
const { PROFI } = brain._lab; const usual = { ...PROFI }; const steady = () => Object.assign(PROFI, { fix: 250, tries: 120, keep: 60 }); const byClock = () => Object.assign(PROFI, usual, { fix: 0 });
test('Profi: gültige Züge in allen Spielarten, ohne Ersatzzug, auch zu fünft', () => {
  steady(); const warnings = []; const warn = console.warn; console.warn = (...args) => warnings.push(args.map((a) => a?.stack || a).join(' '));
  try {
    [[{}, 4], [{ schweinchen: true, superschweinchen: true, armut: true, genscher: true, schmeissen: true, klaerung: true }, 4], [{ schwarzesau: 'immer', nullsolo: true, pflichtansage: true, zweiteDulle: true }, 4], [{ neunen: false, pflichtsolo: true, koenigssolo: true, mischsolo: 'dbk' }, 5]].forEach(([options, players], i) => {
      const table = new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, rounds: 1, seed: 70 + i }); const rng = makeRng(i); let steps = 0;
      while (!table.over) { assert.ok(++steps < 900); if (table.roundOver) { table.nextRound(); continue; } if (table.auto()) { table.runAuto(); continue; } const seat = table.turns()[0]; const id = think(table, seat, brain, 4, rng, { ms: 40 }); assert.ok(table.legal(seat).some((a) => a.id === id)); table.act(seat, id); }
    });
  } finally { console.warn = warn; }
  assert.deepEqual(warnings, []);
});

test('Profi: nimmt den fetten Stich billig, kontert nicht ohne Grund, meldet Hochzeit und Damensolo an, hält die Bedenkzeit ein', () => {
  steady(); const ask = (table, seat, i = 0) => think(table, seat, brain, 4, makeRng(100 + i));
  const fat = replay(1, [
    'HT DQ DQ HJ DK D9 CT HK H9 SA SK S9', 'SQ CJ CJ DT DK D9 CA C9 ST ST SK S9', 'HT CQ HQ SJ DJ DJ DT CA CK HA HA SA', 'CQ SQ HQ SJ HJ DA DA CT CK C9 HK H9',
  ], '!2:re SA CT S9 S9 CA CK CT C9 !2:90 HA HK H9 DT !0:kontra SQ CQ HJ D9 CK C9 SA CA ST DJ H9 SK DJ SJ DQ DK HJ D9 DT CQ DA DQ CJ');
  for (let i = 0; i < 3; i++) assert.equal(kit.face(ask(fat, 2, i).slice(6)), 'HQ', 'mit der billigsten Dame, die reicht');
  const calm = replay(0, ['HT HT CQ SQ SQ HQ CJ SJ DA D9 CK S9', 'CQ HQ HJ DK CA CK C9 HK H9 SA ST S9', 'CJ HJ DJ DT CA CT CT C9 HA HA H9 ST', 'DQ DQ SJ DJ DA DT DK D9 HK SA SK SK'], '!0:re CQ DJ D9 DA HQ DT SJ D9 !0:90 SA ST SK S9 !0:60 DK CJ DQ SQ CQ HJ HJ');
  for (let i = 0; i < 3; i++) assert.notEqual(ask(calm, 3, i), 'sagen:kontra');
  const table = new Table({ game, manifest, players: 4, rounds: 1, seed: 1, dealer: 3 }); table.state.hands = bridal(0); assert.equal(ask(table, 0), 'hochzeit');
  const strong = ['CQ.0', 'SQ.0', 'SQ.1', 'HQ.0', 'DQ.0', 'CA.0', 'CA.1', 'CT.0', 'SA.0', 'SA.1', 'HA.0', 'DA.0']; const rest = kit.shuffle(kit.buildDeck(manifest.deck).filter((c) => !strong.includes(c)), makeRng(2)); table.state.hands = [strong, rest.slice(0, 12), rest.slice(12, 24), rest.slice(24, 36)]; assert.equal(ask(table, 0), 'solo');
  byClock(); const from = performance.now(); think(fat, 2, brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - from < 2500, 'die Uhr gilt');
});
