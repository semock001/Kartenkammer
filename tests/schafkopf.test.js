/*
 * Schafkopf: Ansagen, Ruf-Ass, Stiche, Abrechnung nach BSV, Hausregeln, KI.
 * Aufruf: node --test tests/schafkopf.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, defaultOptions, think } from '../core/runtime.js';

const folder = new URL('../packs/games/schafkopf/', import.meta.url);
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
const RUF = { type: 'ruf', suit: 'C', tout: false, seat: 0 };
const WENZ = { type: 'wenz', suit: null, tout: false, seat: 0 };
const GEIER = { type: 'geier', suit: null, tout: false, seat: 0 };
const SOLO = (suit, tout = false) => ({ type: 'solo', suit, tout, seat: 0 });
const RAMSCH = { type: 'ramsch', suit: null, tout: false, seat: null };

const cards = (hand) => hand.split(' ').filter(Boolean).map((f) => `${f}.0`);
/** Laufendes Spiel mit vorgegebenen Händen. Sitz 0 spielt aus und ist, wenn nicht anders angegeben, der Spieler. */
function playing(hands, type = RUF, options = {}) {
  const state = setup(options);
  events.length = 0;
  state.hands = hands.map(cards);
  state.phase = 'play';
  state.game = { ...type };
  state.bids = ['weiter', 'weiter', 'weiter', 'weiter'];
  state.size = options.kurz ? 6 : 8;
  state.turn = 0;
  return state;
}
/** Spielt Blätter der Reihe nach aus und sammelt volle Stiche ein. */
function go(state, faces) {
  for (const f of faces.split(' ')) {
    const seat = state.turn;
    const action = game.legal(state, seat).find((a) => a.card && kit.face(a.card) === f);
    assert.ok(action, `Sitz ${seat} darf ${f} spielen, erlaubt: ${faces_(state, seat)}`);
    game.apply(state, seat, action.id, ctx());
    if (game.auto(state)) game.apply(state, null, game.auto(state).id, ctx());
  }
  return state;
}
const faces_ = (state, seat) => game.legal(state, seat).filter((a) => a.card).map((a) => kit.face(a.card)).sort();
const ids = (state, seat) => game.legal(state, seat).map((a) => a.id);
const extra = (state, seat) => ids(state, seat).filter((id) => !id.startsWith('karte:'));

/** Rest des Spiels, wie ihn die Abrechnung braucht: Augen und Stiche frei gesetzt. */
const value = (r) => { const x = game.settle({ type: 'ruf', tout: false, size: 8, runs: 0, stoss: false, re: false, legt: 0, muss: false, tricks: 4, ...r }); return (x.won ? 1 : -1) * x.value; };
const check = (name, r, points) => test(name, () => assert.equal(value(r), points));

/* ------------------------------------------------------------------ */
/* Abrechnung (BSV 4.1 und 4.2)                                         */
/* ------------------------------------------------------------------ */
check('Rufspiel mit 61 gewonnen: 1 Punkt', { eyes: 61 }, 1);
check('60 Augen genügen der Spielerpartei nicht', { eyes: 60 }, -1);
check('90 Augen: Die Gegenspieler sind mit 30 aus dem Schneider', { eyes: 90 }, 1);
check('91 Augen: Schneider', { eyes: 91 }, 2);
check('31 Augen: Die Spielerpartei ist aus dem Schneider', { eyes: 31 }, -1);
check('30 Augen: Die Spielerpartei verliert mit Schneider', { eyes: 30 }, -2);
check('Alle Stiche: Schneider und Schwarz', { eyes: 120, tricks: 8 }, 3);
check('120 Augen, aber ein leerer Stich für die Gegner: nur Schneider', { eyes: 120, tricks: 7 }, 2);
check('Kein Stich: verloren mit Schneider und Schwarz', { eyes: 0, tricks: 0 }, -3);
check('0 Augen, aber ein Stich: nicht schwarz', { eyes: 0, tricks: 1 }, -2);
check('Laufende zählen je 1', { eyes: 70, runs: 4 }, 5);
check('Laufende verteuern auch ein verlorenes Spiel', { eyes: 50, runs: 3 }, -4);
check('Solo und Wenz haben Grundtarif 5', { type: 'solo', eyes: 61 }, 5);
check('Wenz mit Schneider und zwei Laufenden', { type: 'wenz', eyes: 95, runs: 2 }, 8);
check('Stoß verdoppelt alles', { eyes: 95, runs: 3, stoss: true }, 10);
check('Stoß und Re vervierfachen', { type: 'solo', eyes: 61, stoss: true, re: true }, 20);
check('Tout: Grundtarif und Laufende mal zwei, ohne Schneider und Schwarz', { type: 'solo', tout: true, eyes: 120, tricks: 8, runs: 3 }, 16);
check('Tout mit 115 Augen, aber einem verlorenen Stich', { type: 'wenz', tout: true, eyes: 115, tricks: 7 }, -10);
check('Sie: vierfach mit acht Laufenden', { type: 'sie', eyes: 0, tricks: 0, runs: 8 }, 52);
check('Zweimal gelegt: mal vier', { eyes: 61, legt: 2 }, 4);
check('Muss-Spiel: 60 Augen genügen', { eyes: 60, muss: true }, 1);
check('Muss-Spiel: 59 reichen nicht, mit 30 aus dem Schneider', { eyes: 30, muss: true }, -1);
check('Muss-Spiel: 29 Augen sind Schneider', { eyes: 29, muss: true }, -2);

/* ------------------------------------------------------------------ */
/* Stiche                                                               */
/* ------------------------------------------------------------------ */
function winnerOf(trick, type = SOLO('H')) {
  const s = playing(trick.split(' '), type);
  for (const c of trick.split(' ')) game.apply(s, s.turn, `karte:${c}.0`, ctx());
  game.apply(s, null, 'einsammeln', ctx());
  return s.winners[0];
}

test('Trumpfreihenfolge: Damen, Buben, Herz', () => {
  const order = ['CQ', 'SQ', 'HQ', 'DQ', 'CJ', 'SJ', 'HJ', 'DJ', 'HA', 'HT', 'HK', 'H9', 'H8', 'H7'];
  for (const type of [RUF, SOLO('H'), RAMSCH]) {
    for (let i = 1; i < order.length; i++) {
      assert.equal(winnerOf(`${order[i]} ${order[i - 1]} S7 S8`, type), 1, `${order[i - 1]} schlägt ${order[i]}`);
      assert.equal(winnerOf(`${order[i - 1]} ${order[i]} S7 S8`, type), 0);
    }
  }
  assert.equal(winnerOf('DA H7 DT DK'), 1, 'Herz 7 sticht Fehl');
});

test('Farben: Ass, 10, König, 9, 8, 7; fremde Farbe sticht nicht', () => {
  assert.equal(winnerOf('CK CT CA C9'), 2);
  assert.equal(winnerOf('CK CT C9 C8'), 1);
  assert.equal(winnerOf('C7 SA DA ST'), 0);
});

test('Farbsolo: Die gewählte Farbe ist Trumpf, Herz nicht mehr', () => {
  assert.equal(winnerOf('HA D7 HT HK', SOLO('D')), 1);
  assert.equal(winnerOf('DA HA D7 DJ', SOLO('D')), 3);
});

test('Wenz: Nur die Buben sind Trumpf, die Dame steht zwischen König und 9', () => {
  assert.equal(winnerOf('CA DJ CQ HA', WENZ), 1);
  assert.equal(winnerOf('CQ CK C9 HA', WENZ), 1);
  assert.equal(winnerOf('C9 CQ HA SA', WENZ), 1);
  assert.equal(winnerOf('DJ HJ SJ CJ', WENZ), 3);
});

test('Geier: Nur die Damen sind Trumpf, der Bube steht zwischen König und 9', () => {
  assert.equal(winnerOf('CA DQ CJ HA', GEIER), 1);
  assert.equal(winnerOf('CJ CK C9 HA', GEIER), 1);
  assert.equal(winnerOf('C9 CJ HA SA', GEIER), 1);
});

test('Bedienen: Trumpf, Farbe, freie Wahl', () => {
  const s = playing(['HA C7', 'CQ CK S7', 'S8 S9 D7', 'H7 HK CJ']);
  go(s, 'HA');
  assert.deepEqual(faces_(s, 1), ['CQ'], 'Die Kreuz-Dame ist Trumpf');
  go(s, 'CQ');
  assert.deepEqual(faces_(s, 2), ['D7', 'S8', 'S9'], 'Ohne Trumpf ist alles erlaubt');
  go(s, 'S8');
  assert.deepEqual(faces_(s, 3), ['CJ', 'H7', 'HK']);
  const t = playing(['SK C7', 'SQ SJ S7', 'D7 D8', 'ST D9'], RUF);
  go(t, 'SK');
  assert.deepEqual(faces_(t, 1), ['S7'], 'Pik-Dame und Pik-Bube bedienen kein Pik');
});

/* ------------------------------------------------------------------ */
/* Ruf-Ass                                                              */
/* ------------------------------------------------------------------ */
test('Rufen: nicht das eigene Ass, nur mit einer weiteren Karte der Farbe, nie Herz', () => {
  const s = setup();
  s.hands[0] = cards('CQ SQ HA H9 CA C7 S8 DJ');
  game.apply(s, 0, 'spielen', ctx());
  const calls = ids(s, 0).filter((id) => id.startsWith('ruf'));
  assert.deepEqual(calls, ['ruf:S'], 'Kreuz-Ass selbst, in Karo nur der Bube');
});

test('Ruf-Zwang: Wird die Ruffarbe angespielt, muss das Ass fallen', () => {
  const s = playing(['C7 H7', 'CA CT CK H8', 'C9 H9', 'S7 HK']);
  go(s, 'C7');
  assert.deepEqual(faces_(s, 1), ['CA']);
  assert.match(game.view(s, 1).prompt.de, /Kreuz-Ass muss fallen/);
  go(s, 'CA C9 S7');
  assert.equal(s.winners[0], 1);
  assert.ok(events.some((e) => e.type === 'bonus' && e.seat === 1 && e.text.de === 'Mitspieler!'));
});

test('Das Ruf-Ass darf vor der Suche nicht abgeworfen werden, im letzten Stich schon', () => {
  const s = playing(['SA C7 H7', 'CA CT D7', 'S8 C8 C9', 'S9 D8 D9']);
  go(s, 'SA');
  assert.deepEqual(faces_(s, 1), ['CT', 'D7'], 'Kein Pik: alles außer dem Ruf-Ass');
  go(s, 'D7 S8 S9');
  go(s, 'H7');
  assert.deepEqual(faces_(s, 1), ['CT'], 'Auch auf Trumpf nicht');
  go(s, 'CT C8 D8');
  assert.deepEqual(faces_(s, 1), []);
  go(s, 'C7');
  assert.deepEqual(faces_(s, 1), ['CA']);
  const last = playing(['S7', 'CA', 'S8', 'S9']);
  go(last, 'S7');
  assert.deepEqual(faces_(last, 1), ['CA'], 'Die letzte Karte ist immer erlaubt');
});

test('Unter dem Ruf-Ass ausspielen nur beim Davonlaufen, das Ass selbst immer', () => {
  const s = playing(['CA CT CK H7', 'H8 H9 S7 S8', 'C7 C8 D7 D8', 'HA HT D9 S9'], { ...RUF, seat: 2 });
  assert.deepEqual(faces_(s, 0), ['CA', 'H7'], 'Drei Karten genügen nicht');
  const run = playing(['CA CT CK C9 H7', 'H8 H9 S7 S8 D7', 'C7 D8 DT DK DA', 'C8 HT D9 S9 ST'], { ...RUF, seat: 2 });
  assert.deepEqual(faces_(run, 0), ['C9', 'CA', 'CK', 'CT', 'H7'], 'Mit vier Karten darf man davonlaufen');
  assert.match(game.view(run, 0).prompt.de, /davonlaufen/);
});

test('Davonlaufen: Der Tisch erkennt den Mitspieler, danach ist das Ass frei', () => {
  const s = playing(['CA CT CK C9 H7', 'H8 H9 S7 S8 D7', 'C7 D8 DT DK DA', 'C8 HT D9 S9 ST'], { ...RUF, seat: 2 });
  const badge = (viewer, who) => game.view(s, viewer).seats[who].badges.map((b) => b.text.de);
  assert.deepEqual(badge(1, 0), []);
  go(s, 'C9 H8 C7');
  assert.deepEqual(badge(1, 0), [], 'Noch könnte das Ass vom Letzten kommen');
  events.length = 0;
  go(s, 'C8');
  assert.equal(s.winners[0], 1);
  assert.deepEqual(badge(1, 0), ['Mitspieler']);
  assert.deepEqual(badge(1, 3), ['Partner']);
  assert.deepEqual(badge(0, 3), []);
  assert.ok(events.some((e) => e.type === 'bonus' && e.text.de === 'Davongelaufen!'));
  // Sitz 1 spielt Pik: Sitz 0 darf das Ass jetzt abwerfen
  go(s, 'S7 D8 S9');
  assert.deepEqual(faces_(s, 0), ['CA', 'CK', 'CT', 'H7']);
  // Wird die Farbe noch einmal angespielt, muss das Ass nicht mehr fallen
  const again = playing(['CA CT CK C9 H7', 'H8 H9 S7 S8 D7', 'C7 D8 DT DK DA', 'C8 HT D9 S9 ST'], { ...RUF, seat: 2 });
  go(again, 'CK H8 C7 C8');
  again.hands[1].push('CQ.0'); again.hands[3] = cards('HT D9 S9 C7');
  again.turn = 3;
  go(again, 'C7');
  assert.deepEqual(faces_(again, 0), ['C9', 'CA', 'CT']);
});

test('Hat jemand die Ruffarbe schon gespielt, darf niemand mehr davonlaufen müssen: Das Ass liegt offen', () => {
  const s = playing(['C7 H7 S7', 'CA CT CK', 'C9 D7 D8', 'C8 D9 S9']);
  go(s, 'C7 CA C9 C8');
  assert.deepEqual(faces_(s, 1), ['CK', 'CT'], 'Danach gelten für die Ruffarbe keine Sonderregeln');
});

test('Kurze Karte: Davonlaufen mit dem Ass und zwei weiteren', () => {
  const s = playing(['CA CT CK H9', 'HT H9 S9 SK', 'C9 D9 DT DK', 'HA HK ST SA'], { ...RUF, seat: 2 }, { kurz: true });
  assert.deepEqual(faces_(s, 0), ['CA', 'CK', 'CT', 'H9']);
});

/* ------------------------------------------------------------------ */
/* Ansagen                                                              */
/* ------------------------------------------------------------------ */
/** Alle vier sagen nacheinander etwas an. Ein '+' schaltet Tout ein. */
function bids(list, options) {
  const s = setup(options);
  events.length = 0;
  s.hands = ['CQ HA H9 C7 C8 S7 S8 D7', 'SQ HK H8 CA C9 CK S9 DA', 'HQ DQ H7 HT ST SK D8 D9', 'CJ SJ HJ DJ CT SA DT DK'].map(cards);
  for (const b of list) {
    const seat = s.turn;
    if (b !== 'weiter') {
      game.apply(s, seat, 'spielen', ctx());
      if (b.endsWith('+') !== s.tout) game.apply(s, seat, 'tout', ctx());
    }
    assert.ok(ids(s, seat).includes(b), `${b} erlaubt für Sitz ${seat}: ${ids(s, seat)}`);
    game.apply(s, seat, b, ctx());
  }
  return s;
}

test('Das höchste Spiel gilt: Rufspiel, Wenz, Solo, Wenz Tout, Solo Tout', () => {
  assert.deepEqual(bids(['ruf:C', 'weiter', 'weiter', 'weiter']).game, { type: 'ruf', suit: 'C', tout: false, seat: 0 });
  assert.deepEqual(bids(['ruf:C', 'weiter', 'weiter', 'wenz']).game, { type: 'wenz', suit: null, tout: false, seat: 3 });
  assert.deepEqual(bids(['wenz', 'weiter', 'solo:D', 'weiter']).game, { type: 'solo', suit: 'D', tout: false, seat: 2 });
  assert.deepEqual(bids(['solo:H', 'wenz+', 'weiter', 'weiter']).game, { type: 'wenz', suit: null, tout: true, seat: 1 });
  assert.deepEqual(bids(['wenz+', 'weiter', 'weiter', 'solo:S+']).game, { type: 'solo', suit: 'S', tout: true, seat: 3 });
});

test('Bei gleichem Rang gewinnt der frühere Sitz, und Übertrumpftes bleibt geheim', () => {
  const s = bids(['wenz', 'wenz', 'weiter', 'weiter']);
  assert.equal(s.game.seat, 0);
  assert.equal(s.bids[1], 'spielt');
  assert.equal(s.turn, 0, 'Links vom Geber wird ausgespielt');
  const t = bids(['ruf:C', 'weiter', 'solo:D', 'weiter']);
  assert.equal(JSON.stringify(game.view(t, 1)).includes('Rufspiel'), false);
});

test('Wer überbieten will, braucht ein höheres Spiel; jedes „Ich spiele auch“ eine Stufe mehr', () => {
  const at = (list, options) => { const s = bids(list, options); game.apply(s, s.turn, 'spielen', ctx()); return ids(s, s.turn); };
  assert.ok(!at(['ruf:C']).some((id) => id.startsWith('ruf')));
  assert.ok(at(['ruf:C']).includes('wenz'));
  assert.ok(!at(['ruf:C', 'wenz']).includes('wenz'));
  assert.ok(at(['ruf:C', 'wenz']).includes('solo:C'));
  assert.deepEqual(at(['ruf:C', 'wenz', 'solo:H']), ['solo:C+', 'solo:S+', 'solo:H+', 'solo:D+', 'wenz+', 'zurueck']);
  assert.ok(at(['ruf:C'], { geier: true }).includes('geier'));
  assert.ok(!at(['ruf:C', 'geier'], { geier: true }).includes('geier'));
  assert.ok(at(['ruf:C', 'geier'], { geier: true }).includes('wenz'));
  assert.ok(!at([]).includes('geier'), 'Geier nur als Hausregel');
});

test('Während der Ansage sieht niemand, was der andere spielen will', () => {
  const s = bids(['wenz']);
  assert.deepEqual(game.view(s, 1).seats[0].badges.map((b) => b.text.de), ['Spielt']);
  game.apply(s, 1, 'spielen', ctx());
  assert.deepEqual(game.view(s, 2), game.view(bids(['ruf:C']), 2), 'Auch das Überlegen bleibt unsichtbar');
});

test('Alle sagen weiter: Derselbe Geber gibt in derselben Runde neu', () => {
  const s = bids(['weiter', 'weiter', 'weiter', 'weiter']);
  assert.equal(s.phase, 'neu');
  assert.equal(game.turn(s), null);
  const before = JSON.stringify(s.hands);
  game.apply(s, null, game.auto(s).id, ctx());
  assert.equal(s.phase, 'ansage');
  assert.equal(s.dealer, 3);
  assert.equal(s.turn, 0);
  assert.notEqual(JSON.stringify(s.hands), before);
  assert.deepEqual(s.bids, [null, null, null, null]);
  assert.equal(events.at(-1).type, 'deal');
});

test('Sie: Alle vier Damen und vier Buben gewinnen sofort', () => {
  const deck = kit.buildDeck(manifest.deck);
  const top = deck.filter((c) => 'QJ'.includes(kit.rank(c)));
  const s = setup();
  s.phase = 'neu';
  // Ein Zufall, der die acht Karten auf Sitz 1 legt: Mischen wird durch passende Werte nachgestellt
  let found = null;
  const target = [...deck.filter((c) => !top.includes(c)).slice(0, 8), ...top, ...deck.filter((c) => !top.includes(c)).slice(8)];
  const work = deck.slice();
  const steps = [];
  for (let i = work.length - 1; i > 0; i--) { const j = work.indexOf(target[i]); steps.push((j + 0.5) / (i + 1)); [work[i], work[j]] = [work[j], work[i]]; }
  const rng = () => steps.shift();
  game.apply(s, null, 'neu', { rng, emit: (e) => { if (e.type === 'say') found = e; } });
  assert.equal(s.phase, 'sie');
  assert.equal(found.seat, 1);
  assert.equal(game.view(s, 0).zones[1].cards.filter((c) => c.face).length, 8, 'Das Blatt wird gezeigt');
  game.apply(s, null, game.auto(s).id, ctx());
  const r = game.result(s);
  assert.deepEqual(r.points, [-52, 156, -52, -52]);
  assert.deepEqual(r.winners, [1]);
});

/* ------------------------------------------------------------------ */
/* Stoß und Re                                                          */
/* ------------------------------------------------------------------ */
const FOUR = ['CQ SQ C7 H7', 'CA S7 S8 D7', 'HA HT S9 D8', 'HK H9 SA D9'];
test('Stoß nur für Gegenspieler und nur vor der eigenen ersten Karte', () => {
  const s = playing(FOUR);
  s.size = 4;
  assert.deepEqual(extra(s, 0), [], 'Der Spieler nicht');
  assert.deepEqual(extra(s, 1), [], 'Der Mitspieler mit dem Ruf-Ass auch nicht');
  assert.deepEqual(extra(s, 2), ['stoss']);
  assert.deepEqual(extra(s, 3), ['stoss']);
  go(s, 'CQ S7 HA');
  assert.deepEqual(extra(s, 2), [], 'Nach der eigenen ersten Karte zu spät');
  assert.deepEqual(extra(s, 3), ['stoss']);
  game.apply(s, 3, 'stoss', ctx());
  assert.equal(s.turn, 3, 'Danach ist derselbe Sitz dran');
  assert.deepEqual(extra(s, 0), ['re']);
  assert.deepEqual(extra(s, 1), []);
  go(s, 'HK');
  assert.deepEqual(extra(s, 0), ['re'], 'Re bis zur zweiten Karte');
  go(s, 'C7');
  assert.deepEqual(extra(s, 0), []);
});

test('Stoß verrät: Wer ihn gibt, hat das Ruf-Ass nicht', () => {
  const s = playing(FOUR);
  s.size = 4;
  game.apply(s, 2, 'stoss', ctx());
  assert.deepEqual(game.view(s, 0).seats[2].badges.map((b) => b.text.de), ['Stoß']);
  assert.deepEqual(game.view(s, 3).seats[2].badges.map((b) => b.text.de), ['Partner', 'Stoß'], 'Für den anderen Gegenspieler steht damit der Partner fest');
  assert.deepEqual(game.view(s, 0).seats[1].badges, []);
  assert.equal(game.view(s, 0).score.right, 2);
});

test('Option Stoß aus, und kein Stoß im Ramsch und Muss-Spiel', () => {
  const off = playing(FOUR, RUF, { stoss: false }); off.size = 4;
  assert.deepEqual(extra(off, 2), []);
  const ramsch = playing(FOUR, RAMSCH); ramsch.size = 4;
  assert.deepEqual(extra(ramsch, 2), []);
  const muss = playing(FOUR); muss.size = 4; muss.muss = 0;
  assert.deepEqual(extra(muss, 2), []);
});

/* ------------------------------------------------------------------ */
/* Abrechnung am Spielzustand                                           */
/* ------------------------------------------------------------------ */
/** Spiel mit vorgegebenem Endstand über result(). owners: Trümpfe von oben, je Karte der Sitz. */
function finished({ type = RUF, eyes, tricks = [2, 2, 2, 2], partner = 2, runs = '', options = {}, stoss = null, re = false, legt = 0, muss = null, size = 8 }) {
  const s = playing(['', '', '', ''], type, { kurz: size === 6, ...options });
  const list = type.type === 'wenz' ? ['CJ', 'SJ', 'HJ', 'DJ'] : ['CQ', 'SQ', 'HQ', 'DQ', 'CJ', 'SJ', 'HJ', 'DJ', ...['A', 'T', 'K', '9', '8', '7'].map((r) => `${type.suit && type.type === 'solo' ? type.suit : 'H'}${r}`)];
  s.log = kit.buildDeck({ suits: ['C', 'S', 'H', 'D'], ranks: size === 6 ? ['9', 'T', 'J', 'Q', 'K', 'A'] : ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] }).map((card) => {
    const k = list.indexOf(kit.face(card));
    return { seat: k >= 0 && runs[k] !== undefined ? Number(runs[k]) : type.type === 'ruf' && card === `${type.suit}A.0` ? partner : 1, card };
  });
  s.phase = 'end'; s.eyes = eyes; s.tricks = tricks; s.stoss = stoss; s.re = re; s.muss = muss;
  s.legt = [0, 1, 2, 3].map((i) => i < legt); s.winners = Array(size).fill(0);
  return game.result(s);
}

test('Rufspiel: Beide gewinnen, beide zahlen, Summe null', () => {
  const r = finished({ eyes: [50, 20, 25, 25], runs: '01' });
  assert.deepEqual(r.points, [1, -1, 1, -1]);
  assert.deepEqual(r.winners, [0, 2]);
  assert.equal(r.title.de, 'Rufspiel gewonnen mit 75 zu 45');
  assert.deepEqual(finished({ eyes: [30, 40, 30, 20], runs: '01' }).points, [-1, 1, -1, 1]);
});

test('Laufende: ab drei im Rufspiel und Solo, ab zwei im Wenz, gemeinsam in der Partei', () => {
  const runs = (o) => finished({ eyes: [50, 20, 25, 25], ...o }).points[1];
  assert.equal(runs({ runs: '021' }), -1, 'Zwei Laufende zählen im Rufspiel nicht');
  assert.equal(runs({ runs: '0201' }), -1 - 3, 'Spieler und Mitspieler zusammen drei');
  assert.equal(runs({ runs: '13130' }), -1 - 4, 'Auch vier Laufende der Gegenspieler erhöhen den Wert');
  assert.equal(finished({ type: WENZ, eyes: [70, 20, 20, 10], runs: '001' }).points[1], -7);
  assert.equal(finished({ type: WENZ, eyes: [70, 20, 20, 10], runs: '012' }).points[1], -5);
  assert.equal(finished({ type: SOLO('D'), eyes: [70, 20, 20, 10], runs: '0000000000001' }).points[1], -13, 'Im Solo höchstens acht');
  assert.equal(runs({ runs: '00000000000000' }), -1 - 14, 'Im Rufspiel bis zu vierzehn');
});

test('Einzelspiele: Der Spieler bekommt oder zahlt dreimal', () => {
  const won = finished({ type: SOLO('S'), eyes: [61, 20, 20, 19], runs: '01' });
  assert.deepEqual(won.points, [15, -5, -5, -5]);
  assert.equal(won.totalSeat, 0);
  assert.equal(won.total, '15');
  assert.equal(won.title.de, 'Pik-Solo gewonnen mit 61 zu 59');
  const lost = finished({ type: WENZ, eyes: [60, 20, 20, 20], runs: '01', stoss: 2 });
  assert.deepEqual(lost.points, [-30, 10, 10, 10]);
  assert.deepEqual(lost.winners, [1, 2, 3]);
  assert.equal(lost.total, '−30');
});

test('Tout endet mit dem ersten verlorenen Stich', () => {
  const s = playing(['CQ C7', 'H7 CA', 'H8 S7', 'H9 S8'], SOLO('H', true));
  go(s, 'CQ H7 H8 H9');
  assert.equal(s.phase, 'play');
  go(s, 'C7 CA S7 S8');
  assert.equal(s.phase, 'end');
  const r = game.result(s);
  assert.equal(r.title.de, 'Herz-Solo Tout verloren im 2. Stich');
  assert.deepEqual(r.points, [-30, 10, 10, 10]);
});

test('Ein ganzes Rufspiel von Hand: Augen, Stiche und Abrechnung stimmen', () => {
  const s = playing(['CQ SQ HA HT H9 C7 SA S7', 'HQ CJ HK CA CK ST S9 D7', 'DQ SJ H8 CT C9 D8 DT DK', 'HJ DJ H7 C8 SK S8 DA D9']);
  go(s, 'CQ HK H8 H7 SQ CJ SJ DJ SA S9 D8 S8');
  assert.deepEqual(s.winners, [0, 0, 0]);
  go(s, 'C7 CA C9 C8');
  assert.equal(s.winners[3], 1);
  go(s, 'HQ DQ HJ H9');
  go(s, 'CK CT DA HT');
  go(s, 'HA D7 DT SK S7 ST DK D9');
  assert.equal(s.phase, 'end');
  assert.equal(kit.sum(s.eyes), 120);
  const r = game.result(s);
  assert.equal(kit.sum(r.points), 0);
  assert.equal(r.points[0], r.points[1]);
  assert.deepEqual(r.winners, [0, 1]);
  assert.deepEqual(r.points, [6, 6, -6, -6], 'Schneider, Schwarz und drei Laufende');
});

/* ------------------------------------------------------------------ */
/* Hausregeln                                                           */
/* ------------------------------------------------------------------ */
test('Kurze Karte: 24 Blatt, sechs für jeden, 120 Augen', () => {
  const s = setup({ kurz: true });
  assert.ok(s.hands.every((h) => h.length === 6));
  assert.ok(s.hands.flat().every((c) => !'78'.includes(kit.rank(c))));
  assert.equal(kit.sum(s.hands.flat(), kit.eyes), 120);
  assert.equal(finished({ size: 6, eyes: [120, 0, 0, 0], tricks: [6, 0, 0, 0], runs: '01' }).points[0], 3);
});

test('Legen: Jede Münze verdoppelt, gesehen wird nur die erste Hälfte', () => {
  const s = setup({ legen: true });
  assert.deepEqual(game.turn(s), [0, 1, 2, 3]);
  const mine = game.view(s, 1).zones[1].cards;
  assert.equal(mine.filter((c) => c.face).length, 4);
  assert.deepEqual(mine.filter((c) => c.face).map((c) => c.id).sort(), s.hands[1].slice(0, 4).sort());
  game.apply(s, 1, 'legen', ctx());
  assert.deepEqual(game.turn(s), [0, 2, 3]);
  for (const x of [0, 2]) game.apply(s, x, 'nicht', ctx());
  game.apply(s, 3, 'legen', ctx());
  assert.equal(s.phase, 'ansage');
  assert.equal(game.view(s, 1).zones[1].cards.filter((c) => c.face).length, 8);
  assert.deepEqual(finished({ eyes: [50, 20, 25, 25], runs: '01', options: { legen: true }, legt: 2 }).points, [4, -4, 4, -4]);
});

test('Ramsch: Die meisten Augen verlieren, jede Jungfrau verdoppelt', () => {
  const s = bids(['weiter', 'weiter', 'weiter', 'weiter'], { weiter: 'ramsch' });
  assert.equal(s.game.type, 'ramsch');
  assert.equal(s.turn, 0);
  const end = (eyes, tricks) => { const x = playing(['', '', '', ''], RAMSCH); x.phase = 'end'; x.eyes = eyes; x.tricks = tricks; x.log = []; return game.result(x); };
  assert.deepEqual(end([50, 30, 20, 20], [2, 2, 2, 2]).points, [-3, 1, 1, 1]);
  assert.deepEqual(end([50, 40, 30, 0], [3, 3, 2, 0]).points, [-6, 2, 2, 2]);
  assert.deepEqual(end([70, 50, 0, 0], [5, 3, 0, 0]).points, [-12, 4, 4, 4]);
  const sweep = end([0, 0, 120, 0], [0, 0, 8, 0]);
  assert.deepEqual(sweep.points, [-7, -7, 21, -7]);
  assert.deepEqual(sweep.winners, [2]);
  assert.deepEqual(end([40, 40, 20, 20], [2, 3, 2, 1]).points, [1, -3, 1, 1], 'Gleichstand: mehr Stiche verlieren');
});

test('Ramsch: Bei gleichen Augen und Stichen entscheiden die Trümpfe im Stichhaufen', () => {
  const s = playing(['', '', '', ''], RAMSCH);
  s.phase = 'end'; s.eyes = [35, 35, 25, 25]; s.tricks = [2, 2, 2, 2];
  s.winners = [0, 1];
  s.log = cards('HQ H7 S7 S8 CQ C7 C8 C9').map((card, i) => ({ seat: i % 4, card }));
  assert.deepEqual(game.result(s).points, [-3, 1, 1, 1], 'Mehr Trümpfe');
  s.log = cards('HQ D7 S7 S8 CQ C7 C8 C9').map((card, i) => ({ seat: i % 4, card }));
  assert.deepEqual(game.result(s).points, [1, -3, 1, 1], 'Gleich viele: der höhere Trumpf');
});

test('Muss-Spiel: Wer die Kreuz-Dame hat, muss rufen, sonst allein spielen', () => {
  const s = bids(['weiter', 'weiter', 'weiter', 'weiter'], { weiter: 'muss' });
  assert.equal(s.muss, 0);
  assert.equal(s.turn, 0);
  assert.deepEqual(ids(s, 0), ['ruf:C', 'ruf:S', 'ruf:D']);
  assert.match(game.view(s, 0).prompt.de, /musst du spielen/);
  game.apply(s, 0, 'ruf:C', ctx());
  assert.equal(s.phase, 'play');
  assert.deepEqual(finished({ eyes: [35, 30, 25, 30], runs: '01', muss: 0 }).points, [1, -1, 1, -1], '60 Augen genügen');
  const t = bids(['weiter', 'weiter', 'weiter'], { weiter: 'muss' });
  t.hands[0] = cards('CQ CA SA DA H7 H8 H9 HT');
  game.apply(t, 3, 'weiter', ctx());
  assert.deepEqual(ids(t, 0), ['solo:C', 'solo:S', 'solo:H', 'solo:D', 'wenz']);
});

/* ------------------------------------------------------------------ */
/* Ansicht: Was darf man wissen?                                        */
/* ------------------------------------------------------------------ */
test('Der Mitspieler bleibt geheim, bis das Ruf-Ass fällt', () => {
  const s = playing(FOUR);
  const text = (viewer) => game.view(s, viewer).seats.map((x) => x.badges.map((b) => b.text.de).join());
  assert.deepEqual(text(1), ['Spieler', 'Du bist Mitspieler', '', '']);
  assert.deepEqual(text(2), ['Spieler', '', 'Du bist Gegenspieler', '']);
  assert.deepEqual(text(0), ['Spieler', '', '', '']);
  assert.deepEqual(text(-1), ['Spieler', '', '', '']);
  assert.deepEqual(game.view(s, 0).meters, []);
  go(s, 'C7 CA HA HK');
  assert.deepEqual(text(0), ['Spieler', 'Mitspieler', '', '']);
  assert.deepEqual(game.view(s, 0).meters.map((m) => [m.value, m.goal]), [[0, 61], [26, 60]]);
});

test('Handsortierung: Trümpfe zuerst, je nach Spiel', () => {
  const hand = 'C7 HA DQ SA CJ D9 CT H7';
  const order = (type) => game.view(playing([hand, 'CA', 'S7', 'S8'], type), 0).zones[0].cards.map((c) => c.face);
  assert.deepEqual(order(RUF), ['DQ', 'CJ', 'HA', 'H7', 'CT', 'C7', 'D9', 'SA']);
  assert.deepEqual(order(WENZ), ['CJ', 'CT', 'C7', 'HA', 'H7', 'SA', 'DQ', 'D9']);
  assert.deepEqual(order(SOLO('D')), ['DQ', 'CJ', 'D9', 'CT', 'C7', 'HA', 'H7', 'SA']);
});

test('determinize: passt zu Fehlfarben, Ruf-Ass, Stoß und Muss-Spiel und verrät nichts', () => {
  const rng = makeRng(11);
  let n = 0;
  for (let i = 0; i < 160; i++) {
    const options = {};
    for (const o of manifest.options) options[o.id] = i % 3 === 0 ? o.default : o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value;
    const table = new Table({ game, manifest, players: 4, options, rounds: 1, seed: i });
    while (!table.over) {
      if (table.auto()) { table.runAuto(); continue; }
      const { state } = table;
      const seat = rng.int(4);
      const d = game.determinize(state, seat, rng);
      n++;
      assert.equal(d.loose, undefined, `passende Verteilung gefunden (${i})`);
      assert.deepEqual(game.view(d, seat), game.view(state, seat));
      assert.deepEqual(game.legal(d, seat), game.legal(state, seat));
      assert.deepEqual(d.hands.map((h) => h.length), state.hands.map((h) => h.length));
      assert.deepEqual(d.hands.flat().sort(), state.hands.flat().sort());
      if (state.phase === 'play' && state.game.type === 'ruf') {
        const ace = `${state.game.suit}A.0`;
        assert.ok(!d.hands[state.game.seat].includes(ace), 'Der Spieler hat das Ruf-Ass nie');
        if (state.stoss !== null) assert.ok(!d.hands[state.stoss].includes(ace));
        const plain = (c) => kit.suit(c) === state.game.suit && !'QJ'.includes(kit.rank(c));
        assert.ok(d.hands[state.game.seat].concat(d.log.filter((x) => x.seat === state.game.seat).map((x) => x.card)).some(plain), 'Der Spieler hat oder hatte die Ruffarbe');
      }
      if (state.muss !== null && seat !== state.muss && state.hands[state.muss].includes('CQ.0')) assert.ok(d.hands[state.muss].includes('CQ.0'));
      const who = rng.pick(table.turns());
      const legal = table.legal(who);
      table.act(who, legal.some((a) => a.id === 'weiter') && rng() < 0.5 ? 'weiter' : rng.pick(legal).id);
    }
  }
  assert.ok(n > 3000);
});

test('Texte: überall Deutsch und Englisch, keine halben Platzhalter', () => {
  const rng = makeRng(3);
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if ('de' in x || 'en' in x) {
      for (const l of ['de', 'en']) { assert.equal(typeof x[l], 'string'); assert.ok(x[l].trim() && !/undefined|null|NaN/.test(x[l]), x[l]); }
      assert.ok(!/\{s(?![0-3]\})/.test(x.de + x.en), x.de);
      return;
    }
    Object.values(x).forEach(walk);
  };
  for (let i = 0; i < 40; i++) {
    const options = { weiter: ['neu', 'ramsch', 'muss'][i % 3], legen: i % 2 > 0, geier: true, kurz: i % 5 === 0 };
    const table = new Table({ game, manifest, players: 4, options, rounds: 1, seed: 900 + i });
    while (!table.over) {
      for (let s = -1; s < 4; s++) { walk(table.view(s)); if (s >= 0) for (const a of table.legal(s)) { walk(a); walk(game.explain(table.state, s, a.id)); } }
      if (table.auto()) { table.runAuto(); continue; }
      const who = table.turns()[0];
      const legal = table.legal(who);
      table.act(who, legal.some((a) => a.id === 'weiter') && rng() < 0.6 ? 'weiter' : rng.pick(legal).id);
    }
    walk(table.result);
  }
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig', () => assert.deepEqual(validateManifest(manifest), []));

test('KI-Rechenkern erlaubt dieselben Karten und rechnet wie die Regeln', () => {
  const lab = brain._lab;
  const rng = makeRng(5);
  const seen = {};
  for (let i = 0; i < 600; i++) {
    const options = { weiter: rng.pick(['neu', 'ramsch', 'muss']), stoss: false, geier: rng() < 0.5, kurz: rng() < 0.3 };
    const table = new Table({ game, manifest, players: 4, options, rounds: 1, seed: i });
    while (table.state.phase !== 'play') {
      if (table.auto()) { table.runAuto(); continue; }
      const seat = table.turns()[0];
      const legal = table.legal(seat);
      table.act(seat, legal.some((a) => a.id === 'weiter') && rng() < 0.6 ? 'weiter' : rng.pick(legal).id);
    }
    const { state } = table;
    seen[state.game.type] = true;
    lab.contract(state.game, options.kurz, state.muss !== null);
    lab.begin(state.hands.map(lab.maskOf), state.first, -1);
    lab.countRuns();
    while (!table.over) {
      if (table.auto()) { table.runAuto(); continue; }
      const seat = table.turns()[0];
      assert.equal(lab.next(), seat);
      const legal = table.legal(seat);
      let mask = 0;
      for (const a of legal) mask |= 1 << lab.bit(a.card);
      assert.equal(lab.legalOf(seat), mask, `Runde ${i}`);
      const { card, id } = rng.pick(legal);
      table.act(seat, id);
      lab.play(seat, lab.bit(card));
    }
    // Im Ramsch löst der Rechenkern einen Gleichstand bei Augen und Stichen nicht weiter auf.
    const tie = state.game.type === 'ramsch' && new Set([0, 1, 2, 3].map((s) => `${state.eyes[s]}/${state.tricks[s]}`)).size < 4;
    if (!tie) for (const s of [0, 1, 2, 3]) assert.equal(lab.payoff(s), table.result.points[s], `Runde ${i}, ${state.game.type}`);
  }
  assert.deepEqual(Object.keys(seen).sort(), ['geier', 'ramsch', 'ruf', 'solo', 'wenz']);
});

/** Antwort des KI-Kopfs selbst, ohne den Ersatzzug aus think(). */
const ask = (state, seat, level, rng) => {
  const legal = game.legal(state, seat);
  const id = brain.choose({ view: game.view(state, seat), legal, seat, level, rng, game, options: {}, sample: () => game.determinize(state, seat, rng) });
  assert.ok(legal.some((a) => a.id === id), `${id} ist erlaubt`);
  return id;
};

test('KI spielt vollständige Partien auf allen Stufen und mit allen Optionen', () => {
  const rng = makeRng(5);
  const variants = [{}, { weiter: 'ramsch', legen: true }, { weiter: 'muss', geier: true }, { kurz: true, geier: true }, { kurz: true, weiter: 'ramsch', legen: true, stoss: false }];
  variants.forEach((options, i) => {
    const table = new Table({ game, manifest, players: 4, options, rounds: 4, seed: 40 + i });
    let guard = 0;
    while (!table.over) {
      assert.ok(++guard < 3000);
      if (table.auto()) { table.runAuto(); continue; }
      if (table.roundOver) { table.nextRound(); continue; }
      const seat = table.turns()[0];
      table.act(seat, ask(table.state, seat, 1 + ((seat + i) % 3), rng));
    }
    assert.equal(kit.sum(table.totals), 0);
  });
});

test('KI: starkes Blatt spielen, schwaches weitergeben, Ramsch und Muss-Spiel zu Ende bringen', () => {
  const rng = makeRng(2);
  const deck = kit.buildDeck(manifest.deck);
  const deal = (hand) => { const s = setup(); const mine = cards(hand); const rest = kit.shuffle(deck.filter((c) => !mine.includes(c)), rng); s.hands = [mine, rest.slice(0, 8), rest.slice(8, 16), rest.slice(16)]; return s; };
  for (const level of [2, 3]) {
    assert.equal(ask(deal('C7 C8 S7 S9 D7 D8 DK H7'), 0, level, rng), 'weiter', `Stufe ${level}`);
    const strong = deal('CQ SQ HQ CJ HA HT CA S7');
    assert.equal(ask(strong, 0, level, rng), 'spielen', `Stufe ${level}`);
    const wenz = deal('CJ SJ HJ CA CT SA ST HA');
    game.apply(wenz, 0, 'spielen', ctx());
    assert.match(ask(wenz, 0, level, rng), /^(wenz|tout)$/, `Stufe ${level}`);
  }
});

test('KI: Als Letzter dem Partner eine Volle geben, dem Gegner nichts schenken, fette Stiche nehmen', () => {
  const rng = makeRng(4);
  const deck = kit.buildDeck(manifest.deck);
  /** Herz-Solo von Sitz 0. Drei Karten liegen, Sitz 3 ist dran. Der Rest wird zufällig ergänzt. */
  const answer = (led, hand, level) => {
    const fixed = [...led.split(' ').map((f) => [`${f}.0`]), cards(hand)];
    const rest = kit.shuffle(deck.filter((c) => !fixed.flat().includes(c)), rng);
    const s = playing(['', '', '', ''], SOLO('H'), { stoss: false });
    s.bids[0] = 'solo:H';
    s.hands = fixed.map((h) => h.concat(rest.splice(0, 8 - h.length)));
    for (const f of led.split(' ')) game.apply(s, s.turn, `karte:${f}.0`, ctx());
    return ask(s, 3, level, rng).slice(6);
  };
  for (const level of [2, 3]) for (let i = 0; i < 5; i++) {
    assert.ok(kit.eyes(answer('H9 H8 CQ', 'CT CA SK S9 D7 D8 C9 C7', level)) >= 10, `Stufe ${level}: schmieren`);
    assert.ok(kit.eyes(answer('CQ H8 H7', 'CT CK SK S9 D7 D8 C9 ST', level)) < 10, `Stufe ${level}: nichts schenken`);
    assert.ok(['H9.0', 'CJ.0'].includes(answer('SA ST SK', 'H9 CJ D7 D8 C9 C7 DK DT', level)), `Stufe ${level}: fetten Stich stechen`);
  }
});

/* ------------------------------------------------------------------ */
/* Profi (Stufe 4)                                                      */
/* ------------------------------------------------------------------ */
/** Mit fix zählen feste Stichproben statt der Uhr: Gleiche Lagen ergeben gleiche Züge, egal wie schnell der Rechner ist. */
const { PROFI } = brain._lab; const usual = { ...PROFI }; const steady = () => Object.assign(PROFI, { fix: 300, tries: 120, keep: 60 }); const byClock = () => { delete PROFI.tries; delete PROFI.keep; Object.assign(PROFI, usual, { fix: 0 }); };
test('Profi: gültige Züge in allen Spielarten, ohne Ersatzzug, auch zu zweit und zu dritt', () => {
  steady(); const warnings = []; const warn = console.warn; console.warn = (...args) => warnings.push(args.map((a) => a?.stack || a).join(' '));
  try {
    [[{}, 4], [{ geier: true, farbwenz: true, farbgeier: true, bettel: 'mit', bettelopen: true, hochzeit: true }, 4], [{ weiter: 'ramsch', schieben: true, legen: true, stossbis: 'hirsch' }, 4], [{ kurz: true, weiter: 'muss', kreuz: 'immer' }, 4], [{}, 3], [{}, 2]].forEach(([options, players], i) => {
      const table = new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, rounds: 1, seed: 70 + i }); const rng = makeRng(i); let steps = 0;
      while (!table.over) { assert.ok(++steps < 900); if (table.roundOver) { table.nextRound(); continue; } if (table.auto()) { table.runAuto(); continue; } const seat = table.turns()[0]; const id = think(table, seat, brain, 4, rng, { ms: 40 }); assert.ok(table.legal(seat).some((a) => a.id === id)); table.act(seat, id); }
    });
  } finally { console.warn = warn; }
  assert.deepEqual(warnings, []);
});

test('Profi: spielt ein starkes Blatt, passt mit einem schwachen, schmiert, sticht fette Stiche und hält die Bedenkzeit ein', () => {
  steady(); const rng = makeRng(6); const deck = kit.buildDeck(manifest.deck);
  const ask4 = (state, seat, more = {}) => { const legal = game.legal(state, seat); const id = brain.choose({ view: game.view(state, seat), legal, seat, level: 4, rng, game, sample: () => game.determinize(state, seat, rng), ...more }); assert.ok(legal.some((a) => a.id === id)); return id; };
  const deal = (hand) => { const s = setup(); const mine = cards(hand); const rest = kit.shuffle(deck.filter((c) => !mine.includes(c)), rng); s.hands = [mine, rest.slice(0, 8), rest.slice(8, 16), rest.slice(16)]; return s; };
  assert.equal(ask4(deal('C7 C8 S7 S9 D7 D8 DK H7'), 0), 'weiter'); assert.equal(ask4(deal('CQ SQ HQ CJ HA HT CA S7'), 0), 'spielen'); const wenz = deal('CJ SJ HJ CA CT SA ST HA'); game.apply(wenz, 0, 'spielen', ctx()); assert.match(ask4(wenz, 0), /^(wenz|tout)$/);
  const answer = (led, hand, more) => { const fixed = [...led.split(' ').map((f) => [`${f}.0`]), cards(hand)]; const rest = kit.shuffle(deck.filter((c) => !fixed.flat().includes(c)), rng); const s = playing(['', '', '', ''], SOLO('H'), { stoss: false }); s.bids[0] = 'solo:H'; s.hands = fixed.map((h) => h.concat(rest.splice(0, 8 - h.length))); for (const f of led.split(' ')) game.apply(s, s.turn, `karte:${f}.0`, ctx()); return ask4(s, 3, more).slice(6); };
  for (let i = 0; i < 3; i++) { assert.ok(kit.eyes(answer('H9 H8 CQ', 'CT CA SK S9 D7 D8 C9 C7')) >= 10, 'schmieren'); assert.ok(kit.eyes(answer('CQ H8 H7', 'CT CK SK S9 D7 D8 C9 ST')) < 10, 'nichts schenken'); assert.ok(['H9.0', 'CJ.0'].includes(answer('SA ST SK', 'H9 CJ D7 D8 C9 C7 DK DT')), 'fetten Stich stechen'); }
  byClock(); const from = performance.now(); answer('H9 H8 CQ', 'CT CA SK S9 D7 D8 C9 C7', { ms: 60 }); assert.ok(performance.now() - from < 2500, 'die Uhr gilt');
});
