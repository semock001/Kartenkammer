import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, clone, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/skat/game.js';
import makeBrain from '../packs/games/skat/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/skat/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);
const DECK = kit.buildDeck(manifest.deck);

/* ------------------------------------------------------------------ */
/* Hilfen (wie in skat.test.js: Geber ist Sitz 0, Vorhand also Sitz 1)  */
/* ------------------------------------------------------------------ */
const ids = (text) => (text ? text.trim().split(/\s+/).map((c) => `${c}.0`) : []);
const eyes = (list) => kit.sum(list, kit.eyes);
const newTable = (options = {}, extra = {}) => new Table({ game, manifest, players: 3, rounds: 30, seed: 1, dealer: 0, options, ...extra });
const actions = (table, seat) => table.legal(seat).map((a) => a.id);
const play = (table, list) => { for (const [seat, ...moves] of list) for (const id of moves) table.act(seat, id); };
const says = (events) => events.filter((e) => e.type === 'say' || e.type === 'bonus').map((e) => e.text.de);
const allPass = (table) => play(table, [[2, 'pass'], [0, 'pass'], [1, 'pass']]);

/** Legt die Blätter fest. Fehlende Karten kommen aus dem Rest, die letzten zwei sind der Skat. */
function setHands(state, hands, skat = '') {
  const given = hands.map(ids);
  const laid = ids(skat);
  const rest = DECK.filter((c) => !given.flat().includes(c) && !laid.includes(c));
  state.hands = given.map((h) => h.concat(rest.splice(0, 10 - h.length)));
  state.skat = laid.concat(rest);
  assert.equal(state.skat.length, 2);
}
function deal(hands, options, skat, extra) { const table = newTable(options, extra); setHands(table.state, hands, skat); return table; }

/** Beginnt die nächste Runde mit einer vorgegebenen Warteschlange (Bock- oder Ramschrunde). */
function withQueue(queue, options, extra = {}) {
  const table = newTable({ bock: true, ramschrunde: true, ...options }, extra);
  table.carry = { queue };
  table.round = 0;
  table.opening.push(...table._startRound());
  return table;
}

/** Ein fertig gespieltes Spiel: Alleinspieler ist Sitz 1, own sind seine Augen samt Skat. */
function finished(options, { game: g = 'H', ten = 'CJ DJ HA HT HK H9 H8 SA ST S7', skat = 'C7 C8', own = 70, tricks = 7, bid = 18, hand = false, ann = {}, kontra = 1, last = null, gift, table = newTable({ wertung: 'isko', ...options }) } = {}) {
  const s = table.state;
  const cards = ids(ten);
  const laid = ids(skat);
  const others = DECK.filter((c) => !cards.includes(c) && !laid.includes(c));
  Object.assign(s, {
    phase: 'end', declarer: 1, game: g, hand, kontra, skat: laid, hands: [[], [], []], played: [others.slice(0, 10), cards, others.slice(10)],
    ann: { schneider: false, schwarz: false, ouvert: false, ...ann }, tricks: [10 - tricks, tricks, 0], eyes: [120 - own, own - eyes(laid), 0], last,
  });
  if (gift) Object.assign(s.gift, gift);
  s.bid.value = bid;
  return s;
}
const settle = (options, spec) => game.result(finished(options, spec));
const lastTrick = (winner, card) => ({ winner, cards: [{ seat: 1, card: `${card}.0` }, { seat: 2, card: 'S8.0' }, { seat: 0, card: 'S9.0' }] });

/** Vorhand (Sitz 1) bekommt das Spiel für 18. */
const forehandDeclares = (table) => play(table, [[2, 'pass'], [0, 'pass'], [1, 'bid:18']]);
/** Startet direkt mit einem angesagten Spiel von Sitz 1. */
function started(table, g, extra = {}) {
  Object.assign(table.state, { declarer: 1, game: g, phase: 'play', turn: 1, ...extra });
  table.state.bid.value = 18;
  return table;
}

/** Ansicht und Aktionen dürfen sich nicht ändern, wenn nur Verdecktes neu verteilt wird. */
function noLeaks(table, rng) {
  const s = table.state;
  for (let seat = -1; seat < table.players; seat++) {
    const other = game.determinize(s, seat, rng);
    assert.deepEqual(game.view(other, seat), game.view(s, seat), `Sitz ${seat} in ${s.phase || s.inner.phase}`);
    if (seat >= 0) assert.deepEqual(game.legal(other, seat), game.legal(s, seat));
    const inner = (x) => x.inner || x;
    const count = (x) => [...inner(x).hands.flat(), ...inner(x).skat].sort();
    assert.deepEqual(count(other), count(s), 'keine Karte verloren oder doppelt');
  }
}

/* ------------------------------------------------------------------ */
/* Schieberamsch                                                        */
/* ------------------------------------------------------------------ */
test('Schieberamsch: aufnehmen und weitergeben, blind schieben verdoppelt', () => {
  const table = deal(['', 'CJ SA ST SK S9 S8 HA D7 D8 C7', ''], { ramsch: true, schieben: true }, 'DA HJ');
  allPass(table);
  assert.equal(table.state.phase, 'schieben');
  assert.deepEqual(table.turns(), [1], 'Vorhand beginnt');
  assert.deepEqual(actions(table, 1), ['aufnehmen', 'schieben']);
  table.act(1, 'aufnehmen');
  assert.equal(table.state.hands[1].length, 12);
  assert.ok(!actions(table, 1).includes('wahl:CJ.0') && !actions(table, 1).includes('wahl:HJ.0'), 'Buben bleiben auf der Hand');
  assert.match(table.view(1).why['HJ.0'].de, /Buben/);
  play(table, [[1, 'wahl:DA.0', 'wahl:SA.0', 'weitergeben']]);
  assert.deepEqual(table.state.skat, ids('DA SA'));
  assert.deepEqual(table.turns(), [2]);
  assert.deepEqual(says(table.act(2, 'schieben')), ['Ungesehen weiter!']);
  assert.equal(table.view(0).facts.find((f) => f.label.de === 'Geschoben').value, '× 2');
  table.act(0, 'aufnehmen');
  assert.ok(ids('DA SA').every((c) => table.state.hands[0].includes(c)), 'zwei Plätze weiter liegen noch dieselben Karten');
  play(table, [[0, 'wahl:SA.0', 'wahl:DA.0', 'weitergeben']]);
  assert.equal(table.state.phase, 'play');
  assert.deepEqual(table.turns(), [1]);
  const end = (blind, tricks, points, options = {}) => game.result({ ...clone(table.state), rules: { ...table.state.rules, ...options }, phase: 'end', push: { blind, took: [], laid: [[], [], []] }, tricks, eyes: points }).points;
  assert.deepEqual(end([2], [3, 4, 3], [30, 60, 30]), [0, -120, 0]);
  assert.deepEqual(end([0, 1, 2], [3, 4, 3], [30, 60, 30]), [0, -480, 0], 'dreimal geschoben: mal 8');
  assert.deepEqual(end([2], [0, 6, 4], [0, 70, 50]), [0, -280, 0], 'Jungfrau und einmal geschoben');
  assert.deepEqual(end([2], [0, 10, 0], [0, 120, 0]), [0, 240, 0], 'auch der Durchmarsch verdoppelt sich');
});

test('Schieberamsch: Stichproben wissen, was jeder wissen kann', () => {
  const rng = makeRng(3);
  const table = deal(['CJ C9 C8 H9 H8 H7 D9 CQ SQ S7', 'SA ST SK S9 S8 HA D7 D8 C7 HK', ''], { ramsch: true, schieben: true }, 'DA HJ');
  allPass(table);
  play(table, [[1, 'aufnehmen', 'wahl:DA.0', 'wahl:HA.0', 'weitergeben']]);
  const places = (seat, card) => { const seen = new Set(); for (let i = 0; i < 60; i++) { const s = game.determinize(table.state, seat, rng); seen.add(s.skat.includes(card) ? 'Skat' : s.hands.findIndex((h) => h.includes(card))); } return [...seen].sort(); };
  assert.deepEqual(places(1, 'DA.0'), ['Skat'], 'Sitz 1 hat die Karten selbst gelegt');
  assert.ok(places(2, 'DA.0').length === 3, 'Sitz 2 hat nichts gesehen');
  assert.ok(!places(2, 'CJ.0').includes('Skat'), 'geschoben werden keine Buben');
  noLeaks(table, rng);
  table.act(2, 'aufnehmen');
  noLeaks(table, rng);
  assert.deepEqual(places(1, 'DA.0'), [2]);
  play(table, [[2, 'wahl:DA.0', 'wahl:DT.0', 'weitergeben']]);
  assert.deepEqual(places(1, 'DA.0'), [2, 'Skat'], 'behalten oder weitergegeben');
  assert.deepEqual(places(2, 'DA.0'), ['Skat']);
  play(table, [[0, 'schieben']]);
  assert.deepEqual(places(2, 'DA.0'), ['Skat'], 'der Letzte hat nicht hineingesehen');
  noLeaks(table, rng);
  assert.deepEqual(game.determinize(table.state, 0, rng).push.laid, [[], [], []], 'fremde Karten verrät die Stichprobe nicht');
});

/* ------------------------------------------------------------------ */
/* Bock- und Ramschrunden                                               */
/* ------------------------------------------------------------------ */
test('Bockrunden: Anlässe, Verdoppeln und Anhängen', () => {
  const bock = { bock: true };
  const queue = (options, spec) => settle(options, spec).carry?.queue;
  assert.equal(settle({}, { own: 60 }).carry, undefined, 'ohne Regel nichts');
  assert.deepEqual(queue(bock, { own: 61 }), []);
  assert.deepEqual(queue(bock, { own: 60 }), [{ kind: 'bock', left: 3, size: 3 }], '60 zu 60');
  assert.deepEqual(queue(bock, { own: 50 }), []);
  assert.deepEqual(queue(bock, { own: 50, kontra: 2 }), [{ kind: 'bock', left: 3, size: 3 }], 'erfolgreiches Kontra');
  assert.deepEqual(queue(bock, { own: 70, kontra: 2 }), [], 'Kontra verloren');
  assert.deepEqual(queue(bock, { game: 'G', own: 50 }), [{ kind: 'bock', left: 3, size: 3 }], 'verlorener Grand');
  assert.deepEqual(queue(bock, { game: 'G', own: 60, kontra: 2 }), [{ kind: 'bock', left: 3, size: 3 }], 'drei Anlässe, eine Bockrunde');

  const running = (left, options, spec) => { const table = withQueue([{ kind: 'bock', left, size: 3 }, ...(options.ramschrunde ? [{ kind: 'ramsch', left: 3, size: 3 }] : [])], { wertung: 'isko', ramschrunde: false, ...options }); return game.result(finished({}, { ...spec, table })); };
  const heart = { own: 70 };
  assert.deepEqual(running(3, {}, heart).points, [0, 40, 0], 'Herz mit 1 zählt 20, in der Bockrunde 40');
  assert.deepEqual(running(3, { wertung: 'seeger' }, { own: 50 }).points, [80, -180, 80], 'auch die Turnierpunkte verdoppeln sich');
  assert.equal(running(3, { wertung: 'seeger' }, { own: 50 }).total, '-180');
  assert.deepEqual(running(3, {}, heart).lines.at(-1).label.de, 'Bockrunde');
  assert.deepEqual(running(3, {}, heart).carry.queue, [{ kind: 'bock', left: 2, size: 3 }]);
  assert.deepEqual(running(1, {}, heart).carry.queue, []);
  assert.deepEqual(running(2, {}, { own: 60 }).carry.queue, [{ kind: 'bock', left: 4, size: 6 }], 'hängt sich hinten an, vervielfacht nicht');
  assert.deepEqual(running(2, { ramschrunde: true }, { own: 60 }).carry.queue.map((x) => [x.kind, x.left]), [['bock', 1], ['ramsch', 3], ['bock', 3], ['ramsch', 3]], 'jede Bockrunde bekommt ihre Ramschrunde');
  assert.match(running(2, {}, { own: 60 }).notes.at(-1).de, /^60 zu 60: Hinten kommt eine Bockrunde dazu/);
});

test('Bockrunden am Tisch: Anzeige, Ende nach drei Spielen, Eingepasst zählt mit', () => {
  const table = withQueue([{ kind: 'bock', left: 3, size: 3 }], { ramschrunde: false });
  const fact = () => table.view(0).facts.find((f) => /Bockrunde/.test(f.label.de))?.value.de;
  for (const text of ['1 von 3 (× 2)', '2 von 3 (× 2)', '3 von 3 (× 2)', undefined]) {
    assert.equal(fact(), text);
    const v = (table.dealer + 1) % 3;
    play(table, [[(v + 1) % 3, 'pass'], [(v + 2) % 3, 'pass'], [v, 'pass']]);
    assert.ok(table.roundOver);
    table.nextRound();
  }
});

test('In der letzten Runde der Partie wird keine Bockrunde mehr angekündigt', () => {
  const last = newTable({ bock: true, wertung: 'isko' }, { rounds: 1 });
  assert.deepEqual(game.result(finished({}, { own: 60, table: last })).notes, []);
  assert.match(settle({ bock: true }, { own: 60 }).notes.at(-1).de, /Jetzt kommt eine Bockrunde, 3 Spiele/);
});

test('Ramschrunden: ohne Reizen, auch wenn Ramsch sonst aus ist', () => {
  const table = withQueue([{ kind: 'ramsch', left: 3, size: 3 }]);
  assert.equal(table.state.phase, 'play');
  assert.equal(table.state.game, 'R');
  assert.equal(table.view(0).facts[0].value.de, '1 von 3');
  const after = game.result({ ...clone(table.state), phase: 'end', tricks: [3, 4, 3], eyes: [30, 60, 30] });
  assert.deepEqual(after.points, [0, -60, 0], 'zählt einfach');
  assert.deepEqual(after.carry.queue, [{ kind: 'ramsch', left: 2, size: 3 }]);
  // Nach der Bockrunde kommt die Ramschrunde an die Reihe.
  const bock = withQueue([{ kind: 'bock', left: 1, size: 3 }, { kind: 'ramsch', left: 3, size: 3 }]);
  allPass(bock);
  assert.match(bock.result.notes.at(-1).de, /Ramschrunde/);
  bock.nextRound();
  assert.equal(bock.state.game, 'R');
});

test('Grand Hand statt Ramsch: reihum gefragt, der Ramsch der Ramschrunde wird nachgeholt', () => {
  const table = withQueue([{ kind: 'ramsch', left: 3, size: 3 }], { grandhand: true, schieben: true, kontra: true, kontra18: true, wertung: 'isko' });
  assert.equal(table.state.phase, 'grandhand');
  setHands(table.state, ['C7 C8 C9 S7 S8 S9 H7 H8 H9 D7', 'D8 D9 DT', 'CJ SJ HJ CA CT SA ST HA HT DA']);
  assert.deepEqual(table.turns(), [1]);
  table.act(1, 'mitspielen');
  table.act(2, 'grandhand');
  assert.equal(table.state.phase, 'ansage');
  assert.ok(!actions(table, 2).some((id) => id.startsWith('spiel:') || id === 'zurueck'), 'nur Grand Hand, kein anderes Spiel');
  assert.ok(actions(table, 2).includes('zusatz:schneider'));
  assert.deepEqual(says(table.act(2, 'ansagen')), ['Grand Hand']);
  assert.equal(table.state.phase, 'kontra', 'Kontra dürfen hier alle geben');
  table.act(1, 'weiter');
  table.act(0, 'weiter');
  assert.deepEqual(table.turns(), [1], 'Vorhand spielt aus');
  const s = Object.assign(clone(table.state), { phase: 'end', hands: [[], [], []], played: [table.state.hands[0], table.state.hands[1], table.state.hands[2]], tricks: [0, 1, 9], eyes: [0, 10, 110 - eyes(table.state.skat)] });
  const r = game.result(s);
  assert.equal(r.points[2], 24 * (3 + 1 + 1 + 1), 'mit 3, Spiel, Hand, Schneider');
  assert.equal(r.nextDealer, 0, 'derselbe Geber gibt noch einmal');
  assert.deepEqual(r.carry.queue, [{ kind: 'ramsch', left: 3, size: 3 }]);

  // Sagt niemand etwas, geht es mit dem Schieben weiter.
  const quiet = withQueue([{ kind: 'ramsch', left: 3, size: 3 }], { grandhand: true, schieben: true });
  for (const seat of [1, 2, 0]) quiet.act(seat, 'mitspielen');
  assert.equal(quiet.state.phase, 'schieben');
  // Und im gewöhnlichen Ramsch nach dreimal Passen gilt es genauso.
  const passed = newTable({ ramsch: true, grandhand: true });
  allPass(passed);
  assert.equal(passed.state.phase, 'grandhand');
});

/* ------------------------------------------------------------------ */
/* Kontra, Bock und Hirsch                                              */
/* ------------------------------------------------------------------ */
const announce = (table, seat, ...extra) => play(table, [[seat, 'handspiel', 'spiel:G', ...extra, 'ansagen']]);

test('Bock und Hirsch: nach Re noch zweimal verdoppeln', () => {
  const table = newTable({ kontra: true, hirsch: true });
  forehandDeclares(table);
  announce(table, 1);
  play(table, [[2, 'weiter'], [0, 'kontra'], [1, 're']]);
  assert.equal(table.state.phase, 'bock');
  assert.deepEqual(table.turns(), [0], 'nur der Kontra-Spieler');
  table.act(0, 'bock');
  assert.deepEqual(table.turns(), [1]);
  table.act(1, 'hirsch');
  assert.equal(table.state.kontra, 16);
  assert.equal(table.state.phase, 'play');
  assert.ok(table.view(2).seats[1].badges.some((b) => b.text.de === 'Hirsch'));
  assert.equal(settle({}, { kontra: 8 }).points[1], 160);
  assert.equal(settle({}, { kontra: 16, own: 50 }).points[1], -640);
  assert.equal(settle({}, { kontra: 16 }).lines.at(-1).label.de, 'Kontra, Re, Bock und Hirsch');
  const plain = newTable({ kontra: true });
  forehandDeclares(plain);
  announce(plain, 1);
  play(plain, [[2, 'kontra'], [1, 're']]);
  assert.equal(plain.state.phase, 'play', 'ohne die Regel ist nach Re Schluss');
});

test('Kontra nur, wer 18 nicht ausgelassen hat', () => {
  const rule = { kontra: true, kontra18: true };
  // Mittelhand passt bei 18, Hinterhand auch: Niemand darf Kontra geben.
  const none = newTable(rule);
  forehandDeclares(none);
  announce(none, 1);
  assert.equal(none.state.phase, 'play');
  // Mittelhand sagt 18, Vorhand passt darauf, Hinterhand passt bei 20: Nur Hinterhand darf.
  const one = newTable(rule);
  play(one, [[2, 'bid:18'], [1, 'pass'], [0, 'pass']]);
  announce(one, 2);
  assert.equal(one.state.phase, 'kontra');
  assert.deepEqual(one.turns(), [0], 'Hinterhand wurde nie nach 18 gefragt');
  one.act(0, 'weiter');
  assert.equal(one.state.phase, 'play', 'Vorhand hat bei 18 gepasst');
  // Wer mitgereizt hat, darf.
  const both = newTable(rule);
  play(both, [[2, 'bid:18'], [1, 'hold:18'], [2, 'pass'], [0, 'bid:20'], [1, 'pass']]);
  announce(both, 0);
  assert.deepEqual(both.turns(), [1]);
  both.act(1, 'weiter');
  assert.deepEqual(both.turns(), [2]);
});

/* ------------------------------------------------------------------ */
/* Zählweisen                                                           */
/* ------------------------------------------------------------------ */
test('Grand zählt 20: Wert, Reizleiter und Ansicht', () => {
  const grand = { game: 'G', ten: 'CJ HJ HA HT CA CT SA ST D7 D8' };
  assert.equal(settle({ grand20: true }, grand).points[1], 40);
  assert.equal(settle({}, grand).points[1], 48);
  const table = newTable({ grand20: true });
  const seen = [];
  for (;;) {
    const bid = table.legal(2).find((a) => a.id.startsWith('bid:'));
    if (!bid) break;
    seen.push(Number(bid.id.slice(4)));
    table.act(2, bid.id);
    table.act(1, `hold:${seen.at(-1)}`);
  }
  assert.ok(seen.includes(220) && seen.includes(200) && !seen.includes(264) && !seen.includes(240));
  started(table, 'G');
  assert.equal(table.view(1).score.left, 20);
});

test('Verlorene Handspiele zählen nur einfach, verlorene Skatspiele weiter doppelt', () => {
  const rule = { handeinfach: true };
  assert.equal(settle(rule, { own: 50, hand: true }).points[1], -30);
  assert.equal(settle(rule, { own: 50 }).points[1], -40);
  assert.equal(settle(rule, { own: 70, hand: true }).points[1], 30);
  assert.equal(settle({}, { own: 50, hand: true }).points[1], -60);
  assert.equal(settle(rule, { game: 'N', ten: 'C7 C8 C9 S7 S8 H7 H8 D7 D8 D9', skat: 'CA SA', hand: true, tricks: 1 }).points[1], -35);
  assert.deepEqual(settle(rule, { own: 50, hand: true }).lines.at(-1).value, '× −1');
});

test('Bierlachs: nur Minus, Ende am Ziel auch bei Gleichstand der anderen', () => {
  const rule = { bierlachs: 301, wertung: 'seeger' };
  assert.deepEqual(settle(rule, { own: 70 }).points, [-20, 0, -20], 'gewonnen: beide Gegenspieler schreiben an');
  assert.deepEqual(settle(rule, { own: 50 }).points, [0, -40, 0], 'verloren zählt doppelt, ohne Turnierpunkte');
  assert.equal(settle(rule, { own: 70 }).total, undefined);
  assert.equal(settle(rule, { own: 70 }).lines.at(-1).value, '−20');
  const table = newTable(rule);
  assert.equal(table.goal, 301);
  const end = (state) => game.result({ ...clone(table.state), ...state, game: 'R', phase: 'end', tricks: [3, 4, 3], eyes: [30, 60, 30] });
  assert.equal(end({ totals: [0, -240, 0] }).matchOver, undefined);
  assert.equal(end({ totals: [0, -241, 0] }).matchOver, true);
  const sweep = game.result({ ...clone(table.state), game: 'R', phase: 'end', tricks: [0, 10, 0], eyes: [0, 120, 0] });
  assert.deepEqual(sweep.points, [-120, 0, -120], 'Durchmarsch ohne Plus');
  assert.deepEqual(cleanOptions(manifest, { bierlachs: 301, wertung: 'isko' }).wertung, 'seeger', 'die Abrechnung ist dann ausgeblendet');
  assert.equal(newTable({}).goal, null, 'Vorgabe: feste Rundenzahl');

  // Eine ganze Partie, zu dritt und zu viert: Schluss ist genau dann, wenn jemand 301 erreicht.
  for (const players of [3, 4]) {
    const t = newTable({ bierlachs: 301, ramsch: true, kontra: true }, { players, rounds: undefined, seed: 8 });
    const rng = makeRng(players);
    while (!t.over) {
      if (t.roundOver) { assert.ok(Math.min(...t.totals) > -301); t.nextRound(); continue; }
      if (t.auto()) { t.runAuto(); continue; }
      const seat = t.turns()[0];
      t.act(seat, think(t, seat, brain, 1, rng));
    }
    assert.ok(Math.min(...t.totals) <= -301 && Math.max(...t.totals) <= 0);
  }
});

/* ------------------------------------------------------------------ */
/* Spitze, Revolution, Schenken                                         */
/* ------------------------------------------------------------------ */
test('Spitze: nur mit dem kleinsten Trumpf, eine Stufe mehr, sonst verloren', () => {
  const ten = 'CJ DJ HA HT HK H9 H7 SA ST S7';
  const ann = { spitze: true };
  assert.equal(settle({ spitze: true }, { ten, ann, last: lastTrick(1, 'H7') }).points[1], 30, 'mit 1, Spiel 2, Spitze 3');
  const missed = settle({ spitze: true }, { ten, ann, last: lastTrick(1, 'H9') });
  assert.equal(missed.points[1], -60, 'mit einem anderen Trumpf reicht es nicht');
  assert.match(missed.title.de, /Spitze hat gefehlt/);
  assert.equal(settle({ spitze: true }, { ten, ann, last: { ...lastTrick(1, 'H7'), winner: 2 } }).points[1], -60);
  assert.equal(settle({ spitze: true }, { game: 'G', ten: 'CJ SJ DJ CA CT CK HA HT SA DA', ann, last: lastTrick(1, 'DJ') }).points[1], 96, 'Grand mit 2, Spiel 3, Spitze 4');

  const table = deal(['', `${ten}`, ''], { spitze: true }, 'C7 C8');
  forehandDeclares(table);
  play(table, [[1, 'skat', 'wahl:C7.0', 'wahl:C8.0', 'druecken', 'spiel:S']]);
  assert.ok(actions(table, 1).includes('zusatz:spitze'), 'die Pik-Sieben ist da');
  table.act(1, 'spiel:C');
  assert.ok(!actions(table, 1).includes('zusatz:spitze'), 'die Kreuz-Sieben liegt im Skat');
  table.act(1, 'spiel:H');
  const before = table.view(1).score.total;
  table.act(1, 'zusatz:spitze');
  assert.equal(table.view(1).score.total, before + 10);
  assert.match(table.view(1).prompt.de, /Herz-Sieben/);
  assert.deepEqual(says(table.act(1, 'ansagen')), ['Herz mit Spitze']);
  const without = newTable({});
  forehandDeclares(without);
  play(without, [[1, 'handspiel', 'spiel:C']]);
  assert.ok(!actions(without, 1).includes('zusatz:spitze'));
});

test('Revolution: Wert 92, die Gegenspieler tauschen, der Alleinspieler sieht nichts', () => {
  const table = deal(['H9 HT HQ HK HA CA CK CQ CT CJ', 'S7 S8 S9 D7 D9 DJ H7 H8 C7 C9', ''], { revolution: true, handeinfach: true });
  forehandDeclares(table);
  play(table, [[1, 'handspiel', 'spiel:N', 'zusatz:revolution']]);
  assert.deepEqual(table.legal(1).filter((a) => a.selected).map((a) => a.id), ['spiel:N', 'zusatz:ouvert', 'zusatz:revolution'], 'schließt Ouvert ein');
  assert.equal(table.view(1).score.total, 92);
  assert.deepEqual(says(table.act(1, 'ansagen')), ['Revolution']);
  assert.equal(table.state.phase, 'tausch');
  assert.deepEqual(table.turns(), [2]);
  const rng = makeRng(4);
  noLeaks(table, rng);
  const open = (seat, id) => table.view(seat).zones.find((z) => z.id === id)?.cards.every((c) => c.face);
  assert.ok(open(2, 'hand1') && open(2, 'partner') && open(0, 'partner'), 'die Gegenspieler sehen beide Blätter');
  assert.ok(!open(1, 'partner') && !open(1, 'hand0') && !open(1, 'hand2') && !open(-1, 'hand2'));
  const [mine, his] = [table.state.hands[2][0], 'HA.0'];
  play(table, [[2, `eigene:${mine}`]]);
  noLeaks(table, rng);
  play(table, [[2, `tausch:${his}`]]);
  assert.ok(table.state.hands[2].includes(his) && table.state.hands[0].includes(mine));
  table.act(2, 'fertig');
  assert.deepEqual(table.turns(), [0], 'dann darf der andere');
  table.act(0, 'fertig');
  assert.equal(table.state.phase, 'play');
  assert.deepEqual(table.turns(), [1]);
  assert.ok(open(0, 'hand2') && open(2, 'hand0'), 'die Partner sehen einander weiter');
  noLeaks(table, rng);
  const value = (tricks, options) => settle({ revolution: true, ...options }, { game: 'N', ten: 'C7 C8 C9 S7 S8 H7 H8 D7 D8 D9', skat: 'CA SA', hand: true, tricks, ann: { ouvert: true, revolution: true }, bid: 60 }).points[1];
  assert.equal(value(0), 92);
  assert.equal(value(1), -184);
  assert.equal(value(1, { handeinfach: true }), -92);
});

test('Revolution: höchstens zehn Tausche, und hoch gereizt bleibt beim Null nur sie', () => {
  const table = deal(['', '', ''], { revolution: true });
  forehandDeclares(table);
  table.state.bid.value = 80;
  table.act(1, 'handspiel');
  assert.equal(table.legal(1).find((a) => a.id === 'spiel:N').label.de, 'Revolution');
  play(table, [[1, 'spiel:N']]);
  assert.ok(!actions(table, 1).some((id) => id.startsWith('zusatz')), 'nichts abzuwählen');
  table.act(1, 'ansagen');
  assert.equal(table.state.ann.revolution, true);
  for (let i = 0; i < 10; i++) play(table, [[2, `eigene:${table.state.hands[2][0]}`, `tausch:${table.state.hands[0][0]}`]]);
  assert.deepEqual(actions(table, 2), ['fertig']);
  const skat = newTable({ revolution: true });
  forehandDeclares(skat);
  skat.state.bid.value = 80;
  skat.act(1, 'skat');
  play(skat, [[1, ...skat.state.hands[1].slice(0, 2).map((c) => `wahl:${c}`), 'druecken']]);
  assert.ok(!actions(skat, 1).includes('spiel:N'), 'mit Skat gibt es keine Revolution');
});

/** Spielt einen Stich, bei dem jeder die erste erlaubte Karte legt. */
function trick(table) { for (let i = 0; i < 3; i++) { const seat = table.turns()[0]; table.act(seat, actions(table, seat).find((id) => id.startsWith('play:'))); } table.runAuto(); }

test('Schenken: erst nach dem ersten Stich, beide Gegenspieler und der Alleinspieler müssen wollen', () => {
  const make = (g = 'H', extra = {}) => { const table = deal(['', 'CJ SJ HJ HA HT HK H9 SA ST CA', ''], { schenken: true, wertung: 'isko' }, 'D7 D8'); return started(table, g, extra); };
  const table = make();
  assert.ok(![0, 2].some((s) => actions(table, s).includes('schenken')), 'noch kein Stich gespielt');
  trick(table);
  assert.ok(actions(table, 0).includes('schenken') && actions(table, 2).includes('schenken'), 'auch wer nicht dran ist, darf aufgeben');
  assert.ok(!actions(table, 1).includes('schenken'));
  const turn = table.turns()[0];
  assert.deepEqual(says(table.act(0, 'schenken')), ['Schenken wir?']);
  assert.deepEqual(table.turns(), [2]);
  table.act(2, 'weiterspielen');
  assert.deepEqual(table.turns(), [turn], 'weiter, wo es stand');
  assert.ok(!actions(table, 0).includes('schenken') && actions(table, 2).includes('schenken'), 'jeder nur einmal');
  const refuse = Table.restore(table.snapshot(), { game, manifest });
  play(table, [[2, 'schenken'], [0, 'zustimmen']]);
  assert.deepEqual(table.turns(), [1]);
  table.act(1, 'annehmen');
  assert.ok(table.roundOver);
  assert.equal(table.result.points[1], 40, 'Herz mit 3, Spiel 4, kein Schneider');
  assert.match(table.result.title.de, /geschenkt/);

  play(refuse, [[2, 'schenken'], [0, 'zustimmen'], [1, 'ablehnen']]);
  assert.equal(refuse.state.phase, 'play');
  assert.equal(refuse.view(1).meters[0].goal, 90, 'jetzt sind 90 Augen nötig');
  assert.ok(!actions(refuse, 2).includes('schenken'), 'nur ein Angebot je Spiel');
  assert.equal(settle({ schenken: true }, { own: 80, gift: { must: true } }).points[1], -40, 'ohne Schneider verloren');
  assert.equal(settle({ schenken: true }, { own: 92, gift: { must: true } }).points[1], 30, 'mit Schneider eine Stufe mehr');

  // Beim Null gibt es nichts abzulehnen.
  const zero = deal(['', 'C7 C8 C9 S7 S8 H7 H8 D7 D8 D9', ''], { schenken: true, wertung: 'isko' });
  started(zero, 'N');
  trick(zero);
  play(zero, [[0, 'schenken'], [2, 'zustimmen']]);
  assert.equal(zero.result.points[1], 23);
});

test('Schenken: Wer höher gereizt hat, als ein einfacher Gewinn zählt, wird gewarnt', () => {
  const table = deal(['', 'CJ HJ HA HT HK H9 H8 SA ST CA', ''], { schenken: true, wertung: 'isko' }, 'D7 D8');
  started(table, 'H');
  table.state.bid.value = 30;
  trick(table);
  play(table, [[0, 'schenken'], [2, 'zustimmen']]);
  assert.match(table.view(1).prompt.de, /nur 20, gereizt sind 30/);
  assert.equal(think(table, 1, brain, 2, makeRng(1)), 'ablehnen');
  table.act(1, 'annehmen');
  assert.match(table.result.title.de, /überreizt/);
  assert.equal(table.result.points[1], -60);
});

/* ------------------------------------------------------------------ */
/* Ramsch im Einzelnen, Pflichtramsch, Einpassen                        */
/* ------------------------------------------------------------------ */
const ramschEnd = (options, tricks, points, skat = 'HT D7') => {
  const table = deal(['', '', ''], { ramsch: true, ...options }, skat);
  allPass(table);
  return game.result({ ...clone(table.state), phase: 'end', tricks, eyes: points });
};

test('Ramsch: Jungfrau, Durchmarsch und wohin der Skat geht', () => {
  assert.deepEqual(ramschEnd({}, [0, 6, 4], [0, 70, 50]).points, [0, -140, 0]);
  assert.deepEqual(ramschEnd({ jungfrau: false }, [0, 6, 4], [0, 70, 50]).points, [0, -70, 0], 'die Jungfrau zählt nicht');
  assert.ok(!ramschEnd({ jungfrau: false }, [0, 6, 4], [0, 70, 50]).lines.some((l) => /Jungfrau/.test(l.label.de)));
  // Alle Augen, aber ein leerer Stich ging weg
  assert.deepEqual(ramschEnd({}, [1, 9, 0], [0, 120, 0]).points, [0, -240, 0], 'neun Stiche sind kein Durchmarsch');
  assert.deepEqual(ramschEnd({ durchmarsch: 'augen' }, [1, 9, 0], [0, 120, 0]).points, [0, 120, 0]);
  assert.match(ramschEnd({ durchmarsch: 'augen' }, [1, 9, 0], [0, 120, 0]).title.de, /Alle Augen/);
  assert.deepEqual(ramschEnd({ durchmarsch: 'aus' }, [0, 10, 0], [0, 120, 0]).points, [0, -240, 0], 'ohne Durchmarsch verliert man mit allen Stichen');
  // Skat mit zehn Augen: letzter Stich, Verlierer oder niemand
  assert.deepEqual(ramschEnd({ ramschskat: 'verlierer' }, [3, 4, 3], [30, 60, 20]).points, [0, -70, 0], '60 und die 10 aus dem Skat');
  assert.deepEqual(ramschEnd({ ramschskat: 'niemand' }, [3, 4, 3], [30, 60, 20]).points, [0, -60, 0]);
  assert.deepEqual(ramschEnd({ ramschskat: 'verlierer', durchmarsch: 'augen' }, [1, 9, 0], [0, 110, 0]).points, [0, 120, 0], 'ohne Skat sind 110 alle Augen');
  for (const [to, gain] of [['letzter', 10], ['verlierer', 0], ['niemand', 0]]) {
    const table = deal(['C7', 'C8', 'C9'], { ramsch: true, ramschskat: to }, 'HT D7');
    allPass(table);
    Object.assign(table.state, { tricks: [3, 3, 3], hands: [ids('C7'), ids('C8'), ids('C9')], turn: 1 });
    play(table, [[1, 'play:C8.0'], [2, 'play:C9.0'], [0, 'play:C7.0']]);
    table.runAuto();
    assert.equal(table.state.eyes[2], gain, to);
  }
});

test('Ramsch: kleine Zehn und Buben schieben', () => {
  const trick = (options, ...cards) => { const table = deal([cards[2], cards[0], cards[1]], { ramsch: true, ...options }); allPass(table); play(table, [[1, `play:${cards[0]}.0`], [2, `play:${cards[1]}.0`], [0, `play:${cards[2].slice(0, 2)}.0`]]); table.runAuto(); return table.state.last.winner; };
  assert.equal(trick({}, 'CK', 'CT', 'CQ'), 2, 'sonst sticht die Zehn den König');
  assert.equal(trick({ ramschzehn: true }, 'CK', 'CT', 'CQ'), 1);
  assert.equal(trick({ ramschzehn: true }, 'C9', 'CT', 'C8'), 2, 'über der Neun steht sie noch');
  assert.equal(trick({ ramschzehn: true }, 'CK', 'CT', 'DJ H7 H8 H9 D7 D8 D9 S7 S8 S9'), 0, 'Buben bleiben Trumpf');
  assert.match(newTable({ ramsch: true, ramschzehn: true }).view(0).prompt.de, /./);
  const push = (options) => { const table = deal(['', 'CJ SA ST SK S9 S8 HA D7 D8 C7', ''], { ramsch: true, schieben: true, ...options }, 'DA HJ'); allPass(table); table.act(1, 'aufnehmen'); return table; };
  assert.ok(!actions(push({}), 1).includes('wahl:CJ.0'));
  const free = push({ bubenschieben: true });
  assert.ok(actions(free, 1).includes('wahl:CJ.0'));
  assert.equal(free.view(1).why, undefined);
  play(free, [[1, 'wahl:CJ.0', 'wahl:HJ.0', 'weitergeben']]);
  const rng = makeRng(1); const places = new Set();
  for (let i = 0; i < 80; i++) places.add(game.determinize(free.state, 2, rng).skat.some((c) => c[1] === 'J'));
  assert.deepEqual([...places].sort(), [false, true], 'im Skat können jetzt Buben liegen');
  noLeaks(free, rng);
});

test('Pflichtramsch: Nach einem verlorenen Grand Hand folgt eine Ramschrunde, auch ohne Bock', () => {
  const lost = (options, spec) => settle({ pflichtramsch: true, ...options }, { game: 'G', own: 50, hand: true, ...spec });
  const ramsch = { kind: 'ramsch', left: 3, size: 3 }; const bock = { kind: 'bock', left: 3, size: 3 };
  assert.deepEqual(lost().carry.queue, [ramsch]);
  assert.match(lost().notes.at(-1).de, /^Grand Hand verloren: Jetzt kommt eine Ramschrunde, 3 Spiele/);
  assert.deepEqual(lost({}, { own: 70 }).carry.queue, [], 'gewonnen');
  assert.deepEqual(lost({}, { hand: false }).carry.queue, [], 'nur aus der Hand');
  assert.deepEqual(lost({}, { game: 'H' }).carry.queue, [], 'nur der Grand');
  assert.deepEqual(lost({ bock: true }).carry.queue, [bock, ramsch]);
  assert.deepEqual(lost({ bock: true, ramschrunde: true }).carry.queue, [bock, ramsch], 'nicht zweimal');
  const table = newTable({ pflichtramsch: true, wertung: 'isko' });
  table.carry = { queue: [ramsch] }; table.round = 0; table._startRound();
  assert.equal(table.state.game, 'R', 'ohne Reizen');
  assert.equal(table.state.queue[0].left, 3);
});

test('Alle passen: neu geben statt weiterzählen', () => {
  const table = newTable({ einpassen: 'neu' });
  const before = table.state.hands.map((h) => h.slice());
  assert.deepEqual(says(allPassEvents(table)).slice(-1), ['Neu geben!']);
  assert.equal(table.roundOver, false);
  assert.equal(table.round, 1);
  assert.equal(table.state.phase, 'reizen');
  assert.deepEqual(table.turns(), [2], 'derselbe Geber, Mittelhand reizt wieder');
  assert.notDeepEqual(table.state.hands, before);
  assert.deepEqual([...table.state.hands.flat(), ...table.state.skat].sort(), DECK.slice().sort());
  assert.deepEqual(table.state.bid.shy, [false, false, false]);
  const usual = newTable({}); allPass(usual); assert.ok(usual.roundOver);
  const ramsch = newTable(cleanOptions(manifest, { ramsch: true, einpassen: 'neu' })); allPass(ramsch); assert.equal(ramsch.state.game, 'R', 'mit Ramsch gibt es kein Einpassen');
});
function allPassEvents(table) { const out = []; for (const seat of [2, 0, 1]) out.push(...table.act(seat, 'pass')); return out; }

/* ------------------------------------------------------------------ */
/* Alte Werte, Pott, Anlässe, spätes Kontra                             */
/* ------------------------------------------------------------------ */
test('Alte Nullwerte: 20, 30, 40 und 60, auch in der Reizleiter', () => {
  const value = (hand, ouvert, options = { nullwerte: 'alt' }) => settle(options, { game: 'N', tricks: 0, own: 0, skat: 'C7 C8', hand, ann: { ouvert } }).points[1];
  assert.deepEqual([value(false, false), value(true, false), value(false, true), value(true, true)], [20, 30, 40, 60]);
  assert.deepEqual([value(false, false, {}), value(true, true, {})], [23, 59]);
  const ladderOf = (options) => { const table = newTable(options); const out = []; for (let i = 0; i < 9; i++) { const bid = table.legal(table.turns()[0]).find((a) => /^(bid|hold)/.test(a.id)); if (bid.id.startsWith('bid')) out.push(Number(bid.id.slice(4))); table.act(table.turns()[0], bid.id); } return out; };
  assert.deepEqual(ladderOf({ nullwerte: 'alt' }), [18, 20, 22, 24, 27]);
  assert.deepEqual(ladderOf({}), [18, 20, 22, 23, 24]);
  const table = newTable({ nullwerte: 'alt' }); setHands(table.state, ['', 'C7 C8 C9 S7 S8 H7 H8 D7 D8 D9', '']);
  forehandDeclares(table); play(table, [[1, 'handspiel', 'spiel:N']]);
  assert.equal(table.view(1).score.total, 30);
});

test('Grand ouvert mit 36: höchster Wert 360, Farbspiele nicht ouvert', () => {
  const all = { schneider: true, schwarz: true, ouvert: true };
  const top = (options) => settle(options, { game: 'G', ten: 'CJ SJ HJ DJ CA CT SA ST HA HT', skat: 'C7 C8', own: 120, tricks: 10, hand: true, ann: all });
  assert.equal(top({}).points[1], 264, '24 mal 11');
  assert.equal(top({ ouvertalt: true }).points[1], 360, '36 mal 10, die Stufe für Ouvert fällt weg');
  assert.ok(!top({ ouvertalt: true }).lines.some((l) => l.label.de === 'Ouvert'));
  assert.equal(settle({ ouvertalt: true }, { game: 'G', own: 70 }).points[1], 48, 'der gewöhnliche Grand bleibt bei 24');
  const table = newTable({ ouvertalt: true }); forehandDeclares(table);
  play(table, [[1, 'handspiel', 'spiel:H']]);
  assert.ok(!actions(table, 1).includes('zusatz:ouvert'));
  table.act(1, 'spiel:G');
  assert.ok(actions(table, 1).includes('zusatz:ouvert'));
  table.act(1, 'zusatz:ouvert');
  assert.equal(table.view(1).score.left, 36);
});

test('Pott: Verlierer zahlen ein, der nächste Grand räumt ab', () => {
  const withPot = (pot, options, spec) => { const table = newTable({ wertung: 'isko', pott: 20, ...options }); table.state.pot = pot; return game.result(finished({}, { ...spec, table })); };
  const lost = withPot(0, {}, { own: 50 });
  assert.deepEqual(lost.points, [0, -60, 0], 'Herz mit 1 verloren: −40, dazu 20 in den Pott');
  assert.equal(lost.total, '-60'); assert.equal(lost.carry.pot, 20);
  assert.deepEqual(withPot(60, {}, { own: 70 }).points, [0, 20, 0], 'ein Farbspiel holt den Pott nicht');
  assert.equal(withPot(60, {}, { own: 70 }).carry.pot, 60);
  const grand = withPot(60, {}, { game: 'G', own: 70 });
  assert.deepEqual(grand.points, [0, 48 + 60, 0]); assert.equal(grand.carry.pot, 0); assert.match(grand.lines.at(-1).label.de, /Pott gehört dir/);
  // In der Bockrunde verdoppelt sich nur das Spiel
  const bock = withQueue([{ kind: 'bock', left: 3, size: 3 }], { wertung: 'isko', ramschrunde: false, pott: 50 });
  assert.deepEqual(game.result(finished({}, { own: 50, table: bock })).points, [0, -130, 0]);
  // Ramsch mit zwei Verlierern: beide zahlen
  const ramsch = newTable({ ramsch: true, pott: 20 }); allPass(ramsch); ramsch.state.pot = 20;
  const r = game.result({ ...clone(ramsch.state), phase: 'end', tricks: [4, 4, 2], eyes: [50, 50, 20] });
  assert.deepEqual(r.points, [-70, -70, 0]); assert.equal(r.carry.pot, 60);
  assert.equal(newTable({ bierlachs: 301, pott: 20 }).state.rules.pott, 0, 'im Bierlachs gibt es kein Plus und keinen Pott');
  const four = newTable({ wertung: 'isko', pott: 20 }, { players: 4 }); finished({}, { own: 50, table: { state: four.state.inner } });
  assert.deepEqual(game.result(four.state).points, [0, 0, -60, 0]);
  const next = newTable({ pott: 20 }); next.carry = { pot: 40 }; next.round = 0; next._startRound();
  assert.equal(next.view(0).facts.find((x) => x.label.de === 'Pott').value.de, '40 Punkte');
});

test('Weitere Anlässe für Bock: Re, Schneider, Schnapszahl', () => {
  const many = { bock: true, bockanlass: 'viele' };
  const count = (options, spec) => settle(options, spec).carry.queue.length;
  assert.equal(count({ bock: true }, { own: 70, kontra: 4 }), 0);
  assert.equal(count(many, { own: 70, kontra: 4 }), 1, 'gewonnenes Re');
  assert.equal(count(many, { own: 70 }), 0);
  assert.equal(count({ bock: true }, { own: 30 }), 0); assert.equal(count(many, { own: 30 }), 1); assert.equal(count(many, { own: 31 }), 0);
  const from = (total) => { const table = newTable({ ...many, wertung: 'isko' }); table.state.totals[1] = total; return game.result(finished({}, { own: 70, table })); };
  assert.equal(from(91).carry.queue.length, 1, '91 und 20 sind 111'); assert.match(from(91).notes.at(-1).de, /^Schnapszahl 111/);
  assert.equal(from(-242).carry.queue.length, 1, 'auch im Minus'); assert.equal(from(90).carry.queue.length, 0); assert.equal(from(2).carry.queue.length, 0, '22 ist keine');
});

test('Spätes Kontra: bis zur eigenen ersten Karte, danach geht der Stich weiter', () => {
  const table = deal(['', 'CJ SJ HA HT HK H9 CA CT SA D7', ''], { kontra: true, kontrawann: 'karte', hirsch: true, wertung: 'isko' });
  forehandDeclares(table); play(table, [[1, 'handspiel', 'spiel:H', 'ansagen']]);
  assert.equal(table.state.phase, 'play', 'niemand wird vorher gefragt');
  assert.ok(actions(table, 0).includes('kontra') && actions(table, 2).includes('kontra') && !actions(table, 1).includes('kontra'));
  table.act(1, 'play:CA.0');
  assert.match(table.view(2).prompt.de, /^Kontra geht nur noch jetzt/);
  table.act(2, table.legal(2).find((a) => a.card).id);
  assert.ok(!actions(table, 2).includes('kontra'), 'Sitz 2 hat gespielt');
  assert.deepEqual(says(table.act(0, 'kontra')), ['Kontra!']);
  assert.deepEqual(table.turns(), [1]); assert.equal(table.state.phase, 're');
  table.act(1, 're'); assert.deepEqual(table.turns(), [0]); play(table, [[0, 'bock'], [1, 'weiter']]);
  assert.equal(table.state.phase, 'play'); assert.deepEqual(table.turns(), [0], 'hier ging es weiter'); assert.equal(table.state.kontra, 8); assert.equal(table.state.trick.length, 2);
  assert.ok(!actions(table, 0).includes('kontra'));
  table.act(0, table.legal(0).find((a) => a.card).id); table.runAuto();
  assert.ok([0, 1, 2].every((s) => !actions(table, s).includes('kontra')));
  // Wer 18 nicht gehalten hat, darf auch hier nicht
  const shy = newTable({ kontra: true, kontrawann: 'karte', kontra18: true }); forehandDeclares(shy); play(shy, [[1, 'handspiel', 'spiel:H', 'ansagen']]);
  assert.ok(!actions(shy, 0).includes('kontra') && !actions(shy, 2).includes('kontra'));
});

/* ------------------------------------------------------------------ */
/* Zu viert                                                             */
/* ------------------------------------------------------------------ */
test('Zu viert: Bockrunde über vier Spiele, Nachholen beim selben Geber, 60 statt 30 Punkte', () => {
  const table = withQueue([{ kind: 'bock', left: 1, size: 4 }], { ramschrunde: true }, { players: 4 });
  const s = table.state.inner;
  finished({}, { own: 60, table: { state: s } });
  const r = game.result(table.state);
  assert.deepEqual(r.points, [60, 60, -180, 60], 'Herz mit 1 verloren: −40 −50, doppelt');
  assert.deepEqual(r.carry.queue, [{ kind: 'bock', left: 4, size: 4 }, { kind: 'ramsch', left: 4, size: 4 }]);
  assert.match(r.notes[0].de, /60 Punkte, auch der Geber/);
  assert.match(r.notes[1].de, /4 Spiele/);

  const grand = withQueue([{ kind: 'ramsch', left: 4, size: 4 }], { grandhand: true }, { players: 4, dealer: 2 });
  assert.deepEqual(grand.turns(), [3]);
  play(grand, [[3, 'grandhand', 'ansagen']]);
  Object.assign(grand.state.inner, { phase: 'end', tricks: [10, 0, 0] });
  assert.equal(game.result(grand.state).nextDealer, 2);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI: Grand Hand statt Ramsch nur mit starkem Blatt', () => {
  const ask = (hand, level) => { const table = withQueue([{ kind: 'ramsch', left: 3, size: 3 }], { grandhand: true }); setHands(table.state, ['', hand, '']); return think(table, 1, brain, level, makeRng(level)); };
  for (const level of [1, 2, 3]) {
    assert.equal(ask('CJ SJ HJ CA CT CK HA HT SA ST', level), 'grandhand');
    assert.equal(ask('S7 S8 S9 HQ H9 H8 CK C9 D7 D8', level), 'mitspielen');
  }
});

test('KI: Schieberamsch, hohe Karten gehen weiter, blind schiebt nur ein sicheres Blatt', () => {
  const at = (hand) => { const table = deal(['', hand, ''], { ramsch: true, schieben: true }); allPass(table); return table; };
  for (const level of [2, 3]) {
    let blind = 0;
    for (let i = 0; i < 4; i++) if (think(at('S7 S8 S9 H7 H8 H9 C7 C8 D7 D8'), 1, brain, level, makeRng(i)) === 'schieben') blind++;
    assert.ok(blind >= 3, `Stufe ${level} schiebt mit lauter kleinen Karten blind (${blind} von 4)`);
    assert.equal(think(at('HJ SA ST SK HA HK CT CA DA DT'), 1, brain, level, makeRng(level)), 'aufnehmen');
  }
  for (const level of [1, 2, 3]) {
    const table = at('S7 S8 S9 HA H7 H8 CT D7 D8 D9');
    table.state.skat = ids('C7 C8');
    table.state.hands = [[], table.state.hands[1], []].map((h, i) => (i === 1 ? h : DECK.filter((c) => !table.state.hands[1].concat(table.state.skat).includes(c)).slice(i ? 10 : 0, i ? 20 : 10)));
    table.act(1, 'aufnehmen');
    while (table.state.phase === 'abgeben') table.act(1, think(table, 1, brain, level, makeRng(5)));
    assert.ok(table.state.push.laid[1].some((c) => ['HA.0', 'CT.0'].includes(c)), `Stufe ${level} gibt ${table.state.push.laid[1]} weiter`);
  }
});

test('KI: Revolution mit dichtem Blatt, und die Gegenspieler sortieren gegen ein lückenhaftes', () => {
  const tight = deal(['', 'S7 S9 SJ H7 H8 C7 C8 C9 D7 D8', ''], { revolution: true, wertung: 'isko' });
  forehandDeclares(tight);
  for (let i = 0; i < 12 && tight.state.declarer === 1 && ['skat', 'ansage'].includes(tight.state.phase); i++) tight.act(1, think(tight, 1, brain, 3, makeRng(i)));
  assert.equal(tight.state.ann.revolution, true);
  // So wie die Karten liegen, hält dieses Null ouvert. Erst mit der richtigen Verteilung fällt es.
  for (const level of [2, 3]) {
    const table = deal(['C7 C8 C9 CQ D8 DK DQ H9 S7 SK', 'D7 D9 DA DT H7 H8 HA HJ HK HT', ''], { revolution: true }, 'CT SA');
    const before = table.state.hands[0].slice().sort();
    forehandDeclares(table);
    play(table, [[1, 'handspiel', 'spiel:N', 'zusatz:revolution', 'ansagen']]);
    let moves = 0;
    while (table.state.phase === 'tausch') { assert.ok(++moves < 60); const seat = table.turns()[0]; table.act(seat, think(table, seat, brain, level, makeRng(moves))); }
    assert.notDeepEqual(table.state.hands[0].slice().sort(), before, `Stufe ${level} tauscht`);
    while (!table.roundOver) { if (table.auto()) { table.runAuto(); continue; } const seat = table.turns()[0]; table.act(seat, think(table, seat, brain, 3, makeRng(moves++))); }
    assert.ok(!table.result.winners.includes(1), 'das Spiel ist gekippt');
  }
});

test('KI: Schenken nur, wenn nichts mehr geht, und Spitze nur mit langem Trumpf', () => {
  const lost = deal(['C7 C8 S7 S8 S9 D7 D8 D9 H8 C9', 'CJ SJ HJ DJ HA HT HK HQ CA CT', ''], { schenken: true }, 'SA ST');
  started(lost, 'H');
  trick(lost); trick(lost); trick(lost); trick(lost);
  const open = deal(['CA CT CK C9 SA ST SK DA DT HJ', 'CJ H7 HK HQ H9 H8 S7 D7 D8 C8', ''], { schenken: true });
  started(open, 'H');
  trick(open);
  for (const level of [2, 3]) {
    lost.state.turn = 0;
    lost.state.eyes = [0, 60, 0];
    assert.equal(think(lost, 0, brain, level, makeRng(2)), 'schenken', `Stufe ${level}`);
    open.state.turn = 0;
    assert.notEqual(think(open, 0, brain, level, makeRng(2)), 'schenken');
  }
  const ask = (hand) => {
    const table = deal(['', hand, ''], { spitze: true, wertung: 'isko' }, 'C7 C8');
    forehandDeclares(table);
    play(table, [[1, 'skat', 'wahl:C7.0', 'wahl:C8.0', 'druecken', 'spiel:H']]);
    for (let i = 0; i < 6 && table.state.phase === 'ansage'; i++) table.act(1, think(table, 1, brain, 3, makeRng(i)));
    return !!table.state.ann.spitze;
  };
  assert.equal(ask('CJ SJ HJ DJ HA HT HK HQ H7 SA'), true);
  assert.equal(ask('CJ DJ HK HQ H9 H7 SA ST DA DT'), false);
});

/* ------------------------------------------------------------------ */
/* Alles durcheinander                                                  */
/* ------------------------------------------------------------------ */
const randomOptions = (rng) => Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.6 : rng.pick(o.choices).value]));

/** Prüft das Ergebnis einer Runde: Punkte, Augen und Warteschlange müssen zusammenpassen. */
test('KI: Durchmarsch im Ramsch durchziehen, und das späte Kontra nur gegen ein schwaches Spiel', () => {
  const table = deal(['', 'CJ SJ HJ DJ CA CT CK SA HA DA', ''], { ramsch: true }); allPass(table);
  const rng = makeRng(4);
  while (!table.roundOver) { if (table.auto()) { table.runAuto(); continue; } const s = table.turns()[0]; table.act(s, think(table, s, brain, s === 1 ? 3 : 1, rng)); }
  assert.deepEqual(table.result.points, [0, 120, 0]);
  const late = (mine) => { const t = deal([mine, '', ''], { kontra: true, kontrawann: 'karte' }); started(t, 'D'); t.state.hand = true; t.act(1, t.legal(1).find((a) => a.card).id); t.act(2, t.legal(2).find((a) => a.card).id); return think(t, 0, brain, 3, makeRng(2)); };
  assert.equal(late('CJ SJ HJ DJ DA DT DK DQ CA SA'), 'kontra');
  assert.notEqual(late('C7 C8 C9 S7 S8 S9 H7 H8 H9 HQ'), 'kontra');
});

test('KI: Der volle Pott lockt zum Grand', () => {
  const ask = (pot) => { const table = deal(['', 'CJ HJ CA CT CK SA S7 S8 D7 H8', ''], { pott: 50, wertung: 'isko' }, 'H7 D8'); table.state.pot = pot; forehandDeclares(table); play(table, [[1, 'skat']]); const rng = makeRng(9); while (table.state.phase !== 'play') table.act(table.turns()[0], think(table, table.turns()[0], brain, 3, rng)); return table.state.game; };
  assert.equal(ask(1000), 'G');
});

function checkRound(table, options) {
  const s = table.state.inner || table.state;
  const { points } = table.result;
  assert.equal(points.length, table.players);
  assert.ok(points.every(Number.isInteger), JSON.stringify(points));
  if (options.bierlachs) assert.ok(points.every((p) => p <= 0), 'im Bierlachs gibt es kein Plus');
  const all = [...s.hands.flat(), ...s.played.flat(), ...s.skat].sort();
  assert.deepEqual(all, DECK.slice().sort(), 'alle 32 Karten sind noch da');
  if (s.game === 'R' || (s.game && s.game !== 'N' && !s.gift.done)) assert.equal(kit.sum(s.eyes) + (s.game === 'R' && s.rules.skatTo === 'letzter' ? 0 : eyes(s.skat)), 120);
  if (options.pott) assert.ok(table.result.carry.pot >= 0 && table.result.carry.pot % options.pott === 0, 'der Pott verliert nichts');
  for (const q of table.result.carry?.queue || []) assert.ok(q.left >= 1 && q.left <= q.size && q.size % table.players === 0);
  for (let seat = -1; seat < table.players; seat++) assert.ok(table.view(seat).result);
}

test('Zufällige Hausregeln und zufällige Züge: jede Partie endet, nichts sickert durch', () => {
  const rng = makeRng(2024);
  const seen = {};
  for (let n = 0; n < 160; n++) {
    const options = cleanOptions(manifest, randomOptions(rng));
    const players = n % 4 === 3 ? 4 : 3;
    const table = new Table({ game, manifest, players, options, rounds: 9, seed: 100 + n });
    let steps = 0;
    while (!table.over && table.round <= 12) {
      assert.ok(++steps < 6000, `hängt mit ${JSON.stringify(options)}`);
      const s = table.state.inner || table.state;
      if (table.roundOver) { checkRound(table, options); if (table.round === 12) break; table.nextRound(); continue; }
      seen[s.phase] = (seen[s.phase] || 0) + 1;
      if (steps % 9 === 0) noLeaks(table, rng);
      if (table.auto()) { table.runAuto(); continue; }
      const seat = table.turns()[0];
      const legal = table.legal(seat);
      for (const a of legal) game.explain(table.state, seat, a.id);
      // Damit seltene Phasen oft genug vorkommen: gern passen, gern Null und Revolution, selten endlos wählen.
      const like = legal.find((a) => ['pass', 'handspiel', 'zusatz:revolution', 'spiel:N', 'schenken', 'kontra', 're', 'bock'].includes(a.id) && a.selected !== true);
      table.act(seat, like && rng() < 0.4 ? like.id : rng.pick(legal).id);
    }
  }
  for (const phase of ['schieben', 'abgeben', 'grandhand', 'kontra', 're', 'bock', 'hirsch', 'tausch', 'schenken', 'geschenk', 'play']) assert.ok(seen[phase] > 10, `${phase}: ${seen[phase]}`);
});

test('KI spielt Partien mit zufälligen Hausregeln auf allen Stufen ohne Ersatzzug', () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.map((a) => a?.stack || a).join(' '));
  try {
    const rng = makeRng(77);
    const run = (n, levels, rounds) => {
      const options = cleanOptions(manifest, { ...randomOptions(rng), bierlachs: 0, ...(n % 3 ? { ramsch: true, schieben: true } : {}) });
      const players = levels.length;
      const table = new Table({ game, manifest, players, options, rounds, seed: 900 + n });
      let steps = 0;
      while (!table.over) {
        assert.ok(++steps < 4000, `hängt mit ${JSON.stringify(options)}`);
        if (table.roundOver) { checkRound(table, options); table.nextRound(); continue; }
        if (table.auto()) { table.runAuto(); continue; }
        const seat = table.turns()[0];
        const id = think(table, seat, brain, levels[seat], rng);
        table.act(seat, id);
      }
      checkRound(table, options);
    };
    for (let n = 0; n < 24; n++) run(n, n % 4 === 3 ? [1, 1, 1, 1] : [1, 1, 1], 4);
    for (let n = 0; n < 4; n++) run(30 + n, [2, 1, 2], 3);
    run(50, [3, 1, 2], 1);
    run(51, [1, 3, 1], 1);
  } finally { console.warn = warn; }
  assert.deepEqual(warnings, []);
});

test('Die Vorgaben lassen das Spiel, wie es war', () => {
  const options = cleanOptions(manifest, {});
  assert.deepEqual(Object.fromEntries(Object.entries(options).filter(([, v]) => v !== false && v !== 0)), {
    wertung: 'seeger', einpassen: 'zaehlt', kontrawann: 'ansage', bockanlass: 'drei', jungfrau: true, durchmarsch: 'stiche', ramschskat: 'letzter', nullwerte: 'neu',
  });
  const table = newTable(options);
  assert.equal('carry' in game.result(finished({}, { table })), false);
  assert.ok(table.view(0).facts.every((f) => !/runde/i.test(f.label.de)));
});
