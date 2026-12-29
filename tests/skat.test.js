import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, clone } from '../core/runtime.js';
import makeGame from '../packs/games/skat/game.js';
import makeBrain from '../packs/games/skat/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/skat/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);
const DECK = kit.buildDeck(manifest.deck);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
const ids = (text) => (text ? text.trim().split(/\s+/).map((c) => `${c}.0`) : []);
const newTable = (options = {}, extra = {}) => new Table({ game, manifest, players: 3, rounds: 3, seed: 1, dealer: 0, options, ...extra });
const actions = (table, seat) => table.legal(seat).map((a) => a.id);
const eyes = (list) => kit.sum(list, kit.eyes);

/** Tisch mit vorgegebenen Blättern. Geber ist Sitz 0, Vorhand also Sitz 1. */
function deal(hands, options) {
  const table = newTable(options);
  const given = hands.map(ids);
  const rest = DECK.filter((c) => !given.flat().includes(c));
  table.state.hands = given.map((h) => h.concat(rest.splice(0, 10 - h.length)));
  table.state.skat = rest;
  assert.equal(rest.length, 2);
  return table;
}

/**
 * Rechnet ein fertig gespieltes Spiel ab. ten = Blatt des Alleinspielers,
 * own = seine Augen samt Skat, tricks = seine Stiche.
 */
function score({ game: g, ten, skat, own = 70, tricks = 7, bid = 18, hand = false, ann = {}, kontra = 1, wertung = 'isko' }) {
  const table = newTable({ wertung });
  const s = table.state;
  const cards = ids(ten);
  const laid = ids(skat);
  assert.equal(cards.length, 10);
  assert.equal(laid.length, 2);
  const others = DECK.filter((c) => !cards.includes(c) && !laid.includes(c));
  assert.equal(others.length, 20);
  Object.assign(s, {
    phase: 'end', declarer: 1, game: g, hand, kontra, skat: laid, hands: [[], [], []],
    played: [others.slice(0, 10), cards, others.slice(10)],
    ann: { schneider: false, schwarz: false, ouvert: false, ...ann },
    tricks: [10 - tricks, tricks, 0], eyes: [120 - own, own - eyes(laid), 0],
  });
  s.bid.value = bid;
  return game.result(s);
}
const value = (input) => score(input).points[1];

/** Lässt Sitz 1 (Vorhand) das Spiel für den kleinsten Reizwert bekommen. */
function forehandDeclares(table) {
  table.act(2, 'pass');
  table.act(0, 'pass');
  table.act(1, 'bid:18');
}

/* ------------------------------------------------------------------ */
/* Beschreibung                                                         */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig und Regeln liegen in beiden Sprachen vor', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const file of Object.values(manifest.rules)) {
    const text = await readFile(new URL(`../packs/games/skat/${file}`, import.meta.url), 'utf8');
    assert.ok(text.length > 2000, `${file} ist zu kurz`);
    assert.ok(!/[–—]| - |\||\]\(/.test(text), `${file}: nur Absätze, Überschriften, Listen und Fettdruck`);
  }
});

/* ------------------------------------------------------------------ */
/* Reizen                                                               */
/* ------------------------------------------------------------------ */
test('Reizwerte: vollständige Liste von 18 bis 264', () => {
  const official = [18, 20, 22, 23, 24, 27, 30, 33, 35, 36, 40, 44, 45, 46, 48, 50, 54, 55, 59, 60, 63, 66, 70, 72, 77, 80, 81, 84, 88, 90,
    96, 99, 100, 108, 110, 117, 120, 121, 126, 130, 132, 135, 140, 143, 144, 150, 153, 154, 156, 160, 162, 165, 168, 170, 176, 180, 187, 192,
    198, 204, 216, 240, 264];
  const table = newTable();
  const seen = [];
  for (;;) {
    const bid = table.legal(2).find((a) => a.id.startsWith('bid:'));
    if (!bid) break;
    seen.push(Number(bid.id.slice(4)));
    table.act(2, bid.id);
    table.act(1, `hold:${seen.at(-1)}`);
  }
  assert.deepEqual(seen, official);
  assert.deepEqual(actions(table, 2), ['pass']);
});

test('Reizreihenfolge: Mittelhand reizt Vorhand, Hinterhand reizt den Sieger', () => {
  const table = newTable();
  assert.deepEqual(table.turns(), [2], 'Mittelhand sagt zuerst');
  assert.deepEqual(actions(table, 1), [], 'Vorhand muss warten');
  table.act(2, 'bid:18');
  assert.deepEqual(table.turns(), [1], 'Vorhand hört');
  table.act(1, 'hold:18');
  assert.deepEqual(table.turns(), [2]);
  table.act(2, 'bid:20');
  table.act(1, 'pass');
  assert.deepEqual(table.turns(), [0], 'Hinterhand sagt weiter');
  assert.ok(actions(table, 0).includes('bid:22'));
  table.act(0, 'bid:22');
  assert.deepEqual(table.turns(), [2], 'jetzt hört Mittelhand');
  table.act(2, 'hold:22');
  table.act(0, 'pass');
  assert.equal(table.state.declarer, 2);
  assert.equal(table.state.bid.value, 22);
  assert.equal(table.state.phase, 'skat');
});

test('Hinterhand gewinnt, wenn der Hörer passt', () => {
  const table = newTable();
  table.act(2, 'pass');
  assert.deepEqual(table.turns(), [0]);
  table.act(0, 'bid:18');
  assert.deepEqual(table.turns(), [1]);
  table.act(1, 'pass');
  assert.equal(table.state.declarer, 0);
});

test('Vorhand darf zuletzt 18 sagen oder einpassen', () => {
  const play = newTable();
  play.act(2, 'pass');
  play.act(0, 'pass');
  assert.deepEqual(play.turns(), [1]);
  assert.deepEqual(actions(play, 1), ['bid:18', 'pass']);
  play.act(1, 'bid:18');
  assert.equal(play.state.declarer, 1);

  const passed = newTable();
  for (const seat of [2, 0, 1]) passed.act(seat, 'pass');
  assert.ok(passed.roundOver);
  assert.deepEqual(passed.result.points, [0, 0, 0]);
  assert.deepEqual(passed.result.winners, []);
  passed.nextRound();
  assert.equal(passed.dealer, 1, 'der Nächste gibt');
});

test('Hinweis beim Reizen nennt den Rechenweg und bleibt am eigenen Sitz', () => {
  const table = deal(['', '', 'CJ SJ ST SK SQ S9 S8 HA D7 C8']);
  assert.equal(table.view(2).prompt.de, 'Bietest du 18?');
  assert.match(table.view(2).tip.de, /^Dein Blatt reicht bis 33: Pik mit 2, Spiel 3\. /);
  for (const seat of [-1, 0, 1]) assert.doesNotMatch(JSON.stringify([table.view(seat).prompt, table.view(seat).tip]), /33|Pik/);
  table.act(2, 'bid:18');
  table.act(1, 'hold:18');
  assert.ok(actions(table, 2).includes('bid:33'), 'Sprung auf das eigene Limit');
  assert.match(deal(['', '', 'S7 S8 HQ H9 CK C9 DK D8 HT CQ']).view(2).tip.de, /schwach/);
});

/* ------------------------------------------------------------------ */
/* Skat, Drücken, Ansage                                                */
/* ------------------------------------------------------------------ */
test('Skat aufnehmen, Karten an- und abwählen, drücken, zurücknehmen', () => {
  const table = newTable();
  forehandDeclares(table);
  const skat = table.state.skat.slice();
  table.act(1, 'skat');
  assert.equal(table.state.hands[1].length, 12);
  assert.ok(!actions(table, 1).includes('druecken'));
  table.act(1, `wahl:${skat[0]}`);
  assert.equal(table.legal(1).find((a) => a.card === skat[0]).selected, true);
  table.act(1, `wahl:${skat[0]}`);
  assert.deepEqual(table.state.pick, []);
  const [a, b, c] = table.state.hands[1];
  for (const card of [a, b, c]) table.act(1, `wahl:${card}`);
  assert.deepEqual(table.state.pick, [b, c], 'die dritte Wahl ersetzt die älteste');
  table.act(1, 'druecken');
  assert.deepEqual(table.state.skat, [b, c]);
  assert.equal(table.state.hands[1].length, 10);
  table.act(1, 'zurueck');
  assert.equal(table.state.hands[1].length, 12);
  assert.equal(table.state.phase, 'druecken');
});

test('Ansagen von Schneider, Schwarz und Ouvert gibt es nur im Handspiel', () => {
  const withSkat = newTable();
  forehandDeclares(withSkat);
  withSkat.act(1, 'skat');
  for (const card of withSkat.state.skat.concat(withSkat.state.hands[1].slice(0, 2))) withSkat.act(1, `wahl:${card}`);
  withSkat.act(1, 'druecken');
  assert.ok(!actions(withSkat, 1).includes('ansagen'), 'erst ein Spiel wählen');
  withSkat.act(1, 'spiel:H');
  assert.ok(!actions(withSkat, 1).some((id) => id.startsWith('zusatz')));
  withSkat.act(1, 'spiel:N');
  assert.deepEqual(actions(withSkat, 1).filter((id) => id.startsWith('zusatz')), ['zusatz:ouvert'], 'Null ouvert geht auch mit Skat');

  const hand = newTable();
  forehandDeclares(hand);
  hand.act(1, 'handspiel');
  hand.act(1, 'spiel:G');
  hand.act(1, 'zusatz:ouvert');
  const on = () => hand.legal(1).filter((a) => a.id.startsWith('zusatz') && a.selected).map((a) => a.id);
  assert.deepEqual(on(), ['zusatz:schneider', 'zusatz:schwarz', 'zusatz:ouvert'], 'Ouvert schließt die anderen ein');
  hand.act(1, 'zusatz:schwarz');
  assert.deepEqual(on(), ['zusatz:schneider']);
  hand.act(1, 'ansagen');
  assert.deepEqual(hand.state.ann, { schneider: true, schwarz: false, ouvert: false });
  assert.equal(hand.state.skat.length, 2);
});

test('Null nur, wenn der Wert zum Reizwert passt', () => {
  const at = (bid, hand) => {
    const table = newTable();
    forehandDeclares(table);
    table.state.bid.value = bid;
    if (hand) table.act(1, 'handspiel');
    else {
      table.act(1, 'skat');
      for (const card of table.state.hands[1].slice(0, 2)) table.act(1, `wahl:${card}`);
      table.act(1, 'druecken');
    }
    const button = table.legal(1).find((a) => a.id === 'spiel:N');
    if (!button) return null;
    table.act(1, 'spiel:N');
    return `${button.label.de}${actions(table, 1).includes('zusatz:ouvert') ? '' : '!'}`;
  };
  assert.equal(at(23, false), 'Null');
  assert.equal(at(24, false), 'Null ouvert!', 'nur noch offen möglich');
  assert.equal(at(46, false), 'Null ouvert!');
  assert.equal(at(48, false), null);
  assert.equal(at(35, true), 'Null');
  assert.equal(at(36, true), 'Null ouvert!');
  assert.equal(at(60, true), null);
});

test('Warnung vor dem Überreizen kennt nur das eigene Blatt', () => {
  const table = deal(['', 'CJ HJ DA DT DK D9 D8 SA ST S7', '']);
  forehandDeclares(table);
  table.state.skat = ids('C7 C8');
  table.state.hands = [table.state.hands[0], table.state.hands[1], DECK.filter((c) => !table.state.hands[0].concat(table.state.hands[1], ids('C7 C8')).includes(c))];
  table.act(1, 'skat');
  for (const card of ids('C7 C8')) table.act(1, `wahl:${card}`);
  table.act(1, 'druecken');
  table.act(1, 'spiel:D');
  assert.match(table.view(1).prompt.de, /61/);
  assert.equal(table.view(1).score.total, 18);
  table.state.bid.value = 24;
  assert.match(table.view(1).prompt.de, /zählt nur 18, gereizt sind 24/);
  table.state.bid.value = 40;
  assert.match(table.view(1).prompt.de, /sicher überreizt, höchstens 36/);
  assert.equal(table.view(0).score, null, 'der Entwurf ist geheim');
});

/* ------------------------------------------------------------------ */
/* Abrechnung                                                           */
/* ------------------------------------------------------------------ */
const SPADE1 = 'CJ HJ SA ST SK S9 S8 HA HT D7'; // Pik mit 1
test('Farbspiele: Grundwert mal Stufen', () => {
  assert.equal(value({ game: 'D', ten: 'CJ HJ DA DT DK D9 D8 SA ST S7', skat: 'C7 C8' }), 18, 'Karo mit 1, Spiel 2');
  assert.equal(value({ game: 'S', ten: SPADE1, skat: 'C7 C8' }), 22, 'Pik mit 1, Spiel 2');
  assert.equal(value({ game: 'H', ten: 'CJ SJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8' }), 30, 'Herz mit 2, Spiel 3');
  assert.equal(value({ game: 'H', ten: 'CJ SJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', hand: true }), 40, 'Herz Hand mit 2');
  assert.equal(value({ game: 'S', ten: 'SA ST SK SQ S9 S8 S7 HA HT CA', skat: 'C7 C8' }), 55, 'Pik ohne 4, Spiel 5');
  assert.equal(value({ game: 'S', ten: 'ST SK SQ S9 S8 S7 HA HT CA CT', skat: 'C7 C8' }), 66, 'Pik ohne 5, Spiel 6');
  assert.equal(value({ game: 'C', ten: 'CJ SJ HJ DJ CA CT CQ C9 HA SA', skat: 'D7 D8' }), 84, 'Kreuz mit 6 (vier Buben, Ass, Zehn), Spiel 7');
});

test('Grand: Grundwert 24, höchstens vier Spitzen', () => {
  assert.equal(value({ game: 'G', ten: 'CJ HJ HA HT CA CT SA ST D7 D8', skat: 'C7 C8' }), 48, 'mit 1');
  assert.equal(value({ game: 'G', ten: 'CJ SJ HJ DJ CA CT SA ST D7 D8', skat: 'C7 C8' }), 120, 'mit 4, Spiel 5');
  assert.equal(value({ game: 'G', ten: 'HA HT HK CA CT CK SA ST DA DT', skat: 'C7 C8' }), 120, 'ohne 4, Spiel 5');
});

test('Schneider und Schwarz, gespielt und angesagt', () => {
  assert.equal(value({ game: 'C', ten: 'CJ HJ CA CT CK C9 C8 HA HT D7', skat: 'S7 S8', own: 90, tricks: 9 }), 36, 'mit 1, Spiel 2, Schneider 3');
  assert.equal(value({ game: 'C', ten: 'CJ HJ CA CT CK C9 C8 HA HT D7', skat: 'S7 S8', own: 89, tricks: 9 }), 24, '89 Augen sind kein Schneider');
  assert.equal(value({ game: 'C', ten: 'CJ HJ CA CT CK C9 C8 HA HT D7', skat: 'S7 S8', own: 120, tricks: 10 }), 48, 'dazu Schwarz 4');
  assert.equal(value({ game: 'C', ten: 'CJ HJ CA CT CK C9 C8 HA HT D7', skat: 'S7 S8', own: 120, tricks: 9 }), 36, 'ein leerer Stich verhindert Schwarz');
  const grand = { game: 'G', ten: 'SJ HJ HA HT CA CT SA ST DA DT', skat: 'C7 C8', hand: true };
  assert.equal(value({ ...grand, own: 95, tricks: 9, ann: { schneider: true } }), 120, 'Grand Hand ohne 1, Spiel 2, Hand 3, Schneider 4, angesagt 5');
  assert.equal(value({ ...grand, own: 120, tricks: 10, ann: { schneider: true, schwarz: true } }), 168, 'Schwarz angesagt: 7 mal 24');
});

test('Höchste Spiele: Grand ouvert mit 4 ist 264, Kreuz ouvert mit 11 ist 216', () => {
  const all = { own: 120, tricks: 10, hand: true, ann: { schneider: true, schwarz: true, ouvert: true } };
  assert.equal(value({ game: 'G', ten: 'CJ SJ HJ DJ CA CT CK CQ C9 C8', skat: 'C7 D7', ...all }), 264);
  assert.equal(value({ game: 'C', ten: 'CJ SJ HJ DJ CA CT CK CQ C9 C8', skat: 'C7 D7', ...all }), 216);
});

test('Nullspiele haben feste Werte: 23, 35, 46, 59', () => {
  const ten = 'C7 C8 C9 S7 S8 H7 H8 D7 D8 D9';
  for (const [hand, ouvert, v] of [[false, false, 23], [true, false, 35], [false, true, 46], [true, true, 59]]) {
    const base = { game: 'N', ten, skat: 'CA SA', hand, ann: { ouvert } };
    assert.equal(value({ ...base, tricks: 0, own: 22 }), v);
    assert.equal(value({ ...base, tricks: 1, own: 22 }), -2 * v);
  }
});

test('Verloren: 60 Augen reichen nicht, der Wert zählt doppelt', () => {
  assert.equal(value({ game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', own: 61 }), 20);
  assert.equal(value({ game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', own: 60 }), -40);
  assert.equal(value({ game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', own: 31 }), -40, 'mit 31 aus dem Schneider');
  assert.equal(value({ game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', own: 30 }), -60, 'im Schneider verloren');
  assert.equal(value({ game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', own: 0, tricks: 0 }), -80, 'Schwarz verloren');
});

test('Angesagte Stufe verfehlt: verloren, die Ansage zählt mit', () => {
  const heart = { game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', hand: true };
  assert.equal(value({ ...heart, own: 75, ann: { schneider: true } }), -100, 'mit 1, Spiel 2, Hand 3, Schneider 4, angesagt 5');
  assert.equal(value({ ...heart, own: 110, tricks: 9, ann: { schneider: true, schwarz: true } }), -140, 'Schwarz angesagt, ein Stich abgegeben');
});

test('Überreizt: nächstes Vielfaches des Grundwerts, doppelt', () => {
  const club = { game: 'C', ten: 'CJ HJ CA CT CK C9 C8 HA HT D7', skat: 'S7 S8' };
  assert.equal(value({ ...club, own: 80, bid: 40 }), -96, 'Kreuz mit 1 bei 40: gerechnet wird 48');
  assert.equal(value({ ...club, own: 80, bid: 24 }), 24, 'genau erreicht ist nicht überreizt');
  assert.equal(value({ ...club, own: 90, bid: 36 }), 36, 'Schneider rettet das Spiel');
  assert.equal(value({ ...club, own: 89, bid: 36 }), -72);
  assert.match(score({ ...club, own: 80, bid: 40 }).title.de, /überreizt/);
});

test('Der Skat zählt bei den Spitzen mit, auch im Handspiel', () => {
  const ten = 'HJ DJ HA HT HK H9 H8 SA ST S7';
  assert.equal(value({ game: 'H', ten, skat: 'C7 C8', hand: true, bid: 40 }), 40, 'ohne 2, Spiel 3, Hand 4');
  assert.equal(value({ game: 'H', ten, skat: 'CJ C8', hand: true, bid: 40 }), -80, 'Kreuz-Bube im Skat: nur noch mit 1, überreizt');
  assert.equal(value({ game: 'H', ten, skat: 'CJ SJ', hand: true, bid: 40 }), 90, 'beide im Skat: mit 7, Spiel 8, Hand 9');
});

test('Seeger-Fabian: 50 für den Alleinspieler, 40 für jeden Gegenspieler', () => {
  const heart = { game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', wertung: 'seeger' };
  assert.deepEqual(score({ ...heart, own: 61 }).points, [0, 70, 0]);
  assert.deepEqual(score({ ...heart, own: 60 }).points, [40, -90, 40]);
  assert.deepEqual(score({ ...heart, own: 60, wertung: 'isko' }).points, [0, -40, 0]);
  assert.deepEqual(score({ ...heart, own: 60 }).winners, [2, 0], 'die Gegenspieler gewinnen gemeinsam');
});

test('Kontra und Re verdoppeln den Spielwert, nicht die Seeger-Punkte', () => {
  const heart = { game: 'H', ten: 'CJ DJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8' };
  assert.equal(value({ ...heart, kontra: 2 }), 40);
  assert.equal(value({ ...heart, kontra: 4, own: 50 }), -160);
  assert.deepEqual(score({ ...heart, kontra: 2, own: 50, wertung: 'seeger' }).points, [40, -130, 40]);
});

test('Der Rechenweg in den Zeilen ergibt das Ergebnis', () => {
  const r = score({ game: 'H', ten: 'CJ SJ HA HT HK H9 H8 SA ST S7', skat: 'C7 C8', hand: true, wertung: 'seeger' });
  assert.deepEqual(r.lines.map((l) => `${l.label.de}: ${l.value}`), [
    'Grundwert Herz: 10', 'mit 2: 2', 'Spiel: + 1', 'Hand: + 1', '10 mal 4: = 40', 'Seeger-Fabian: Spiel gewonnen: + 50',
  ]);
  assert.equal(r.total, '90');
  assert.equal(r.title.de, '{s1}: Herz Hand gewonnen, 70 zu 50 Augen');
});

/* ------------------------------------------------------------------ */
/* Kartenspiel                                                          */
/* ------------------------------------------------------------------ */
/** Startet direkt mit einem angesagten Spiel. Alleinspieler ist Sitz 1 (Vorhand). */
function started(hands, g, { options, hand = false, ann = {} } = {}) {
  const table = deal(hands, options);
  Object.assign(table.state, { declarer: 1, game: g, hand, phase: 'play', turn: 1, ann: { schneider: false, schwarz: false, ouvert: false, ...ann } });
  table.state.bid.value = 18;
  return table;
}
const playable = (table, seat) => actions(table, seat).map((id) => id.slice(5, 7)).sort();

test('Buben sind Trumpf und müssen auf Trumpf bedient werden', () => {
  const table = started(['CJ C7 H9 S7', 'HA HT HK SJ D7', 'DJ DA DT CA'], 'H');
  table.act(1, 'play:HA.0');
  assert.deepEqual(playable(table, 2).filter((c) => ['DJ', 'DA', 'DT', 'CA'].includes(c)), ['DJ'], 'Karo-Bube ist Herz-Trumpf, kein Karo');
});

test('Farbe bedienen, sonst freie Wahl', () => {
  const table = started(['S7 S8 S9 C7 C8 C9 D8 D9 DQ SK', 'DA HA HT HK HQ H9 H8 H7 DT DK', 'D7 CJ SJ HJ DJ CA CT CK SA ST'], 'H');
  table.act(1, 'play:DA.0');
  assert.deepEqual(playable(table, 2), ['D7'], 'Karo muss bedient werden, der Karo-Bube zählt nicht als Karo');
  table.act(2, 'play:D7.0');
  assert.deepEqual(playable(table, 0), ['D8', 'D9', 'DQ']);
  table.act(0, 'play:DQ.0');
  assert.deepEqual(table.auto().id, 'collect');
  assert.deepEqual(actions(table, 1), [], 'erst wird der Stich eingesammelt');
  table.runAuto();
  assert.equal(table.state.eyes[1], 14);
  table.act(1, 'play:DT.0');
  assert.equal(playable(table, 2).length, 9, 'ohne Karo ist alles erlaubt, auch Trumpf');
  assert.match(table.view(2).prompt.de, /freie Wahl/);
});

test('Rangfolge: Zehn schlägt König, im Null gilt König vor Dame, Bube, Zehn', () => {
  const lead = (g, cards) => {
    const table = started([cards[2], cards[0], cards[1]], g);
    for (const [seat, c] of [[1, cards[0]], [2, cards[1]], [0, cards[2]]]) table.act(seat, `play:${c}.0`);
    table.runAuto();
    return table.state.last.winner;
  };
  assert.equal(lead('G', ['SK', 'ST', 'SQ']), 2, 'Zehn vor König');
  assert.equal(lead('N', ['ST', 'S9', 'SJ']), 0, 'im Null ist der Bube eine normale Pik-Karte über der Zehn');
  assert.equal(lead('G', ['CJ', 'SJ', 'HJ']), 1, 'Kreuz-Bube ist der höchste');
  assert.equal(lead('H', ['SA', 'ST', 'S7']), 1);
});

test('Null endet beim ersten Stich des Alleinspielers', () => {
  const table = started(['S7 S8', 'SA', 'S9 ST'], 'N');
  table.act(1, 'play:SA.0');
  table.act(2, 'play:S9.0');
  table.act(0, 'play:S7.0');
  table.runAuto();
  assert.ok(table.roundOver);
  assert.equal(table.result.points[1], -46 - 50);
});

test('Kontra: beide Gegenspieler der Reihe nach, dann Re', () => {
  const announce = (options) => {
    const table = newTable(options);
    forehandDeclares(table);
    table.act(1, 'handspiel');
    table.act(1, 'spiel:G');
    table.act(1, 'ansagen');
    return table;
  };
  assert.equal(announce({}).state.phase, 'play', 'ohne Option kein Kontra');
  const table = announce({ kontra: true });
  assert.deepEqual(table.turns(), [2]);
  table.act(2, 'weiter');
  assert.deepEqual(table.turns(), [0]);
  table.act(0, 'kontra');
  assert.deepEqual(table.turns(), [1]);
  table.act(1, 're');
  assert.equal(table.state.kontra, 4);
  assert.deepEqual(table.turns(), [1], 'Vorhand spielt aus');
  assert.equal(table.view(0).score.right % 4, 0);
});

test('Ramsch: meiste Augen verlieren, Jungfrau verdoppelt, Durchmarsch gewinnt', () => {
  const table = newTable({ ramsch: true });
  for (const seat of [2, 0, 1]) table.act(seat, 'pass');
  assert.equal(table.state.game, 'R');
  assert.deepEqual(table.turns(), [1]);
  const end = (tricks, points) => game.result({ ...clone(table.state), phase: 'end', tricks, eyes: points });
  assert.deepEqual(end([3, 4, 3], [30, 60, 30]).points, [0, -60, 0]);
  assert.deepEqual(end([0, 6, 4], [0, 70, 50]).points, [0, -140, 0]);
  assert.deepEqual(end([4, 4, 2], [50, 50, 20]).points, [-50, -50, 0]);
  assert.deepEqual(end([0, 10, 0], [0, 120, 0]).points, [0, 120, 0]);
});

/* ------------------------------------------------------------------ */
/* Geheimnisse und Stichproben                                          */
/* ------------------------------------------------------------------ */
test('Spitzen: Gegenspieler sehen nur eine Untergrenze aus gespielten Karten', () => {
  const table = started(['DJ C8 S7 S8', 'CJ SJ HJ HA HT H9 H8 SA CA D7', 'C9 CT S9 ST'], 'H');
  assert.equal(table.view(1).score.right, 4, 'mit 3, Spiel 4: der Alleinspieler weiß es genau');
  assert.doesNotMatch(table.view(1).score.rightLabel.de, /mindestens/);
  assert.equal(table.view(0).score.right, 2, 'mindestens mit oder ohne 1, Spiel 2');
  table.act(1, 'play:CJ.0');
  assert.equal(table.view(0).score.right, 2, 'mit 1, Spiel 2');
  assert.match(table.view(0).score.rightLabel.de, /mindestens/);
});

test('Ouvert liegt offen, sonst bleibt jedes fremde Blatt verdeckt', () => {
  const closed = started(['', '', ''], 'G');
  for (const seat of [-1, 0, 2]) assert.ok(closed.view(seat).zones.find((z) => z.id === 'hand1').cards.every((c) => c.face === null));
  const open = started(['', '', ''], 'N', { ann: { ouvert: true } });
  for (const seat of [-1, 0, 2]) assert.ok(open.view(seat).zones.find((z) => z.id === 'hand1').cards.every((c) => c.face));
  assert.ok(open.view(1).zones.find((z) => z.id === 'hand0').cards.every((c) => c.face === null));
  assert.equal(open.view(0).zones.find((z) => z.id === 'skat').cards[0].face, null);
});

test('Stichproben: eigenes Blatt fest, Fehlfarben beachtet, gedrückte Karten kennt nur der Alleinspieler', () => {
  const rng = makeRng(5);
  const table = new Table({ game, manifest, players: 3, rounds: 12, seed: 77 });
  let checked = 0;
  while (!table.over) {
    if (table.roundOver) { table.nextRound(); continue; }
    if (table.auto()) { table.runAuto(); continue; }
    const seat = table.turns()[0];
    const s = table.state;
    if (s.phase === 'play') {
      for (let me = 0; me < 3; me++) {
        const x = game.determinize(s, me, rng);
        assert.deepEqual(x.hands[me], s.hands[me]);
        assert.deepEqual([...x.hands.flat(), ...x.skat].sort(), [...s.hands.flat(), ...s.skat].sort(), 'keine Karte verloren oder doppelt');
        for (let p = 0; p < 3; p++) {
          assert.equal(x.hands[p].length, s.hands[p].length);
          for (const c of x.hands[p]) {
            const g = s.game !== 'N' && (c[1] === 'J' || c[0] === s.game) ? 'T' : c[0];
            assert.ok(!s.voids[p].includes(g), `Sitz ${p} hat ${g} nicht bedient und kann ${c} nicht haben`);
          }
        }
        if (me === s.declarer && !s.hand) assert.deepEqual(x.skat, s.skat);
        checked++;
      }
    }
    table.act(seat, rng.pick(table.legal(seat)).id);
  }
  assert.ok(checked > 200);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI: Gegenspieler schmiert dem Partner und übernimmt nicht', () => {
  // Sitz 1 spielt Herz und legt eine Karo-Dame vor. Sitz 2 hat den Stich mit dem
  // Ass, Sitz 0 kann Karo nicht bedienen: Zwei blanke Zehnen warten, stechen wäre Unsinn.
  const table = started(['CT C8 C7 ST S9 S8 S7 HQ H7 DJ', 'CJ SJ HJ HA HT HK H9 CA DQ SK', 'DA DT DK D9 D8 CK CQ C9 SA SQ'], 'H');
  table.act(1, 'play:DQ.0');
  table.act(2, 'play:DA.0');
  for (const level of [2, 3]) {
    let good = 0;
    for (let i = 0; i < 5; i++) if (['play:CT.0', 'play:ST.0'].includes(think(table, 0, brain, level, makeRng(i)))) good++;
    assert.ok(good >= 4, `Stufe ${level} schmiert eine Zehn (${good} von 5)`);
  }
});

test('KI: starkes Blatt wird gereizt, schwaches nicht', () => {
  const strong = deal(['', '', 'CJ SJ HJ SA ST SK S9 HA HT DA']);
  const weak = deal(['', '', 'S7 S9 HQ H9 CK C9 DK D8 HT CQ']);
  for (const level of [1, 2, 3]) {
    assert.equal(think(strong, 2, brain, level, makeRng(level)), 'bid:18');
    assert.equal(think(weak, 2, brain, level, makeRng(level)), 'pass');
  }
});

test('KI: vollständige Partien auf allen Stufen, mit allen Optionen, ohne Ersatzzug', () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.map((a) => a?.stack || a).join(' '));
  try {
    const setups = [
      { levels: [1, 1, 1], options: {}, rounds: 6 },
      { levels: [2, 1, 2], options: { kontra: true, ramsch: true, wertung: 'isko' }, rounds: 6 },
      { levels: [3, 2, 1], options: { kontra: true }, rounds: 1 },
    ];
    setups.forEach(({ levels, options, rounds }, i) => {
      const rng = makeRng(i + 10);
      const table = new Table({ game, manifest, players: 3, options, rounds, seed: 40 + i });
      let steps = 0;
      while (!table.over) {
        assert.ok(++steps < 3000, 'die Partie endet nicht');
        if (table.roundOver) { table.nextRound(); continue; }
        if (table.auto()) { table.runAuto(); continue; }
        const seat = table.turns()[0];
        table.act(seat, think(table, seat, brain, levels[seat], rng));
      }
      assert.equal(table.history.length, rounds);
      const s = table.state;
      if (s.game && s.game !== 'N') assert.equal(kit.sum(s.eyes) + (s.game === 'R' ? 0 : eyes(s.skat)), 120, 'alle Augen verteilt');
    });
  } finally { console.warn = warn; }
  assert.deepEqual(warnings, []);
});

test('KI: springt mitten in der Ansage ein und achtet, was der Mensch schon entschieden hat', () => {
  // Der Mensch hat Hand gewählt und Schwarz angekreuzt, dann läuft seine Zeit ab.
  const hand = deal(['', 'CJ SJ HA HT HK H9 H8 SA CA D7', '']);
  forehandDeclares(hand);
  for (const id of ['handspiel', 'spiel:D', 'zusatz:schwarz']) hand.act(1, id);
  for (let i = 0; i < 8 && hand.state.phase === 'ansage'; i++) hand.act(1, think(hand, 1, brain, 2, makeRng(i)));
  assert.ok(['H', 'G'].includes(hand.state.game), 'Karo hatte nur eine Karte');
  assert.equal(hand.state.hand, true);
  assert.equal(hand.state.ann.schwarz, false);

  // Der Mensch hat zwei Karten gewählt: Es bleibt bei seinem Skat.
  const laid = deal(['', 'CJ SJ HA HT HK H9 H8 SA CA D7', '']);
  forehandDeclares(laid);
  for (const id of ['skat', 'wahl:CA.0', 'wahl:H8.0']) laid.act(1, id);
  for (let i = 0; i < 8 && laid.state.phase !== 'play'; i++) laid.act(1, think(laid, 1, brain, 3, makeRng(i)));
  assert.deepEqual(laid.state.skat.slice().sort(), ids('CA H8'));
  assert.ok(laid.state.game);
});

/* ------------------------------------------------------------------ */
/* Zu viert                                                             */
/* ------------------------------------------------------------------ */
test('Zu viert setzt der Geber aus, die anderen spielen zu dritt', () => {
  const table = newTable({}, { players: 4, dealer: 2 });
  assert.deepEqual(table.state.sits, [3, 0, 1]);
  assert.deepEqual(table.turns(), [0], 'Mittelhand sitzt zwei Plätze links vom Geber');
  assert.deepEqual(actions(table, 2), []);
  for (const seat of [-1, 0, 1, 2, 3]) {
    const v = table.view(seat);
    assert.equal(v.seats.length, 4);
    assert.equal(v.seats[2].cards, 0);
    assert.deepEqual(v.zones.filter((z) => z.kind === 'hand').map((z) => z.owner), [3, 0, 1]);
    for (const z of v.zones) if (z.kind === 'hand') assert.equal(z.cards.some((c) => c.face), z.owner === seat, `Sitz ${seat} sieht Hand ${z.owner}`);
  }
  assert.match(table.view(2).prompt.de, /^Du setzt aus\. \{s0\}/);
});

test('Zu viert: Bei verlorenem Spiel bekommen alle anderen 30 Punkte, auch der Geber', () => {
  const table = newTable({}, { players: 4, dealer: 0 });
  const inner = score({ game: 'H', ten: 'CJ HA HT HK HQ H9 H8 SA S7 D7', skat: 'D8 C7', own: 50, tricks: 5, wertung: 'seeger' });
  assert.deepEqual(inner.points, [40, -90, 40]);   // zu dritt: Herz mit 1, Spiel 2 = 20, doppelt und minus 50
  const s = table.state.inner;
  const ten = ids('CJ HA HT HK HQ H9 H8 SA S7 D7'); const laid = ids('D8 C7');
  const rest = DECK.filter((c) => !ten.includes(c) && !laid.includes(c));
  Object.assign(s, { phase: 'end', declarer: 1, game: 'H', skat: laid, hands: [[], [], []], played: [rest.slice(0, 10), ten, rest.slice(10)], tricks: [5, 5, 0], eyes: [70, 50 - eyes(laid), 0] });
  s.bid.value = 18;
  const r = game.result(table.state);
  assert.deepEqual(r.points, [30, 30, -90, 30]);
  assert.deepEqual([r.winners, r.aside], [[1, 3, 0], []]);   // wer Punkte bekommt, hat auch gewonnen
  assert.match(r.title.de, /^\{s2\}: /);
});

test('Zu viert spielt die KI eine ganze Partie, jeder gibt einmal', () => {
  const table = newTable({}, { players: 4, rounds: undefined, seed: 5 });
  assert.equal(table.rounds, 4);
  const rng = makeRng(9);
  const dealers = [];
  while (!table.over) {
    if (table.roundOver) { table.nextRound(); continue; }
    if (table.auto()) { table.runAuto(); continue; }
    if (dealers.length < table.round) dealers.push(table.state.out);
    const seat = table.turns()[0];
    const id = think(table, seat, brain, 1, rng);
    assert.ok(actions(table, seat).includes(id), id);
    table.act(seat, id);
  }
  assert.deepEqual(dealers, [0, 1, 2, 3]);
});

/* ------------------------------------------------------------------ */
/* Profi (Stufe 4)                                                      */
/* ------------------------------------------------------------------ */
/** Mit fix zählen feste Stichproben statt der Uhr: Gleiche Lagen ergeben gleiche Züge, egal wie schnell der Rechner ist. */
const { PROFI } = brain._lab; const usual = { ...PROFI }; const steady = () => Object.assign(PROFI, { fix: 0.03, tries: 20, plans: 4 }); const byClock = () => Object.assign(PROFI, usual, { fix: 0 });
test('Profi: gültige Züge in allen Spielarten, ohne Ersatzzug, auch zu viert', () => {
  steady(); const warnings = []; const warn = console.warn; console.warn = (...args) => warnings.push(args.map((a) => a?.stack || a).join(' '));
  try {
    [[{}, 3], [{ kontra: true, kontrawann: 'karte', ramsch: true, schieben: true, grandhand: true, schenken: true }, 3], [{ wertung: 'isko', spitze: true, revolution: true, kontra: true }, 4]].forEach(([options, players], i) => {
      const table = new Table({ game, manifest, players, options: options, rounds: 1, seed: 70 + i }); const rng = makeRng(i); let steps = 0;
      while (!table.over) { assert.ok(++steps < 900); if (table.roundOver) { table.nextRound(); continue; } if (table.auto()) { table.runAuto(); continue; } const seat = table.turns()[0]; const id = think(table, seat, brain, 4, rng, { ms: 40 }); assert.ok(table.legal(seat).some((a) => a.id === id)); table.act(seat, id); }
    });
  } finally { console.warn = warn; }
  assert.deepEqual(warnings, []);
});

test('Profi: schmiert dem Partner, zieht den letzten Trumpf und hält sich an die Bedenkzeit', () => {
  steady(); PROFI.fix = 0.2; const table = started(['CT C8 C7 ST S9 S8 S7 HQ H7 DJ', 'CJ SJ HJ HA HT HK H9 CA DQ SK', 'DA DT DK D9 D8 CK CQ C9 SA SQ'], 'H');
  table.act(1, 'play:DQ.0'); table.act(2, 'play:DA.0');
  for (let i = 0; i < 4; i++) assert.ok(['play:CT.0', 'play:ST.0'].includes(think(table, 0, brain, 4, makeRng(i))), 'eine Zehn in den Stich des Partners');
  byClock(); const from = performance.now(); think(table, 0, brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - from < 2500, 'die Uhr gilt');
});

test('Profi: sieht nur, was sein Sitz sieht', () => {
  // Zwei Tische, für Sitz 0 nicht zu unterscheiden: Dem Partner und dem Alleinspieler sind verdeckte Karten vertauscht
  steady(); PROFI.fix = 0.1; const mine = 'CT C8 C7 ST S9 S8 S7 HQ H7 DJ';
  const pick = (solo, mate) => { const table = started([mine, solo, mate], 'H'); table.act(1, 'play:DQ.0'); table.act(2, 'play:DA.0'); return think(table, 0, brain, 4, makeRng(5)); };
  assert.equal(pick('CJ SJ HJ HA HT HK H9 CA DQ SK', 'DA DT DK D9 D8 CK CQ C9 SA SQ'), pick('CJ SJ HJ HA HT CK CQ C9 DQ SA', 'DA DT DK D9 D8 HK H9 CA SK SQ'));
});

test('Profi: zieht als Alleinspieler Trumpf, reizt ein starkes Blatt und passt mit einem schwachen', () => {
  steady(); PROFI.fix = 0.2; const table = started(['C8 C7 ST S9 S8 HQ H7 DK D9 CQ', 'CJ SJ HJ HA HT HK H9 H8 CA SA', 'DA DT D8 D7 CK CT C9 SK SQ DJ'], 'H');
  assert.match(think(table, 1, brain, 4, makeRng(1)), /^play:(CJ|SJ|HJ|H.)/, 'erst die Trümpfe der anderen holen');
  const bid = (hand) => { const t = deal(['', '', hand]); assert.equal(t.turns()[0], 2); return think(t, 2, brain, 4, makeRng(2)); };
  assert.equal(bid('CJ SJ HA HT HK H9 CA CT SA D7'), 'bid:18'); assert.equal(bid('C7 C8 SQ S9 HK H9 DT D8 CQ SK'), 'pass');
});
