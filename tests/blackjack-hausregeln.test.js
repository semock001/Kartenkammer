/*
 * Blackjack: alle Hausregeln, einzeln in gebauten Lagen und gemischt in ganzen Partien.
 * Aufruf: node --test tests/blackjack-hausregeln.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, playerCounts, clone, seatNames, defaultOptions, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/blackjack/game.js';
import makeBrain from '../packs/games/blackjack/ai.js';

const folder = new URL('../packs/games/blackjack/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
const newTable = (players = 1, options = {}, extra = {}) => new Table({ game, manifest, players, rounds: 1, seed: 3, dealer: 0, options, ...extra });
const ids = (table, seat = 0) => table.legal(seat).map((a) => a.id);
const plays = (table, seat = 0) => ids(table, seat).join(' ');
/** Nächste Karten festlegen: reihum ab Sitz 0, die Bank zuletzt, zweimal. Die europäische Bank bekommt erst nur eine, ihre zweite steht vorn in draws, wenn niemand mehr zieht. */
function rig(table, hands, bank, draws = '') {
  const split = (t) => t.split(' ').filter(Boolean); const h = hands.map(split); const b = split(bank);
  const faces = [...h.map((x) => x[0]), b[0], ...h.map((x) => x[1]), ...b.slice(1), ...split(draws)];
  const s = table.state; const top = faces.map((f) => { const i = s.stock.findIndex((c) => c.startsWith(f)); assert.ok(i >= 0, f); return s.stock.splice(i, 1)[0]; });
  s.stock.push(...top.reverse());
  return table;
}
function flow(table, until) { const events = []; while (table.auto() && table.state.phase !== until) events.push(...table.runAuto()); return events; }
const act = (table, ...actions) => { for (const a of actions) { table.act(table.turns()[0], a); flow(table); } return table; };
/** Ein Blatt allein gegen die Bank: Karten festlegen, bet setzen, Aktionen ausführen. */
function solo(hand, bank, draws = '', actions = [], options = {}, bet = 10) { const table = rig(newTable(1, options), [hand], bank, draws); table.act(0, `setze:${bet}`); flow(table); return act(table, ...actions); }
const won = (table, seat = 0) => table.state.hands[seat].map((h) => h.won);
const prompt = (table, seat = 0) => table.view(seat).prompt.de;
const EU = { spielart: 'europa' };

/* ------------------------------------------------------------------ */
/* Beschreibung                                                         */
/* ------------------------------------------------------------------ */
test('paket.json: Voreinstellungen wie bisher, Texte ohne Gedankenstriche', () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(defaultOptions(manifest), { spielart: 'klassisch', guthaben: 100, decks: 6, mischen: 'spaet', auszahlung: '32', gleichstand: 'zurueck', viele: 0, sieben: false, weich17: false, nurerster: false, doppeln: 'alle', nachteilen: true, teilen: 3, zehnen: false, asse: 'eine', aufgeben: false, frueh: false, versicherung: false, paare: false, drei: false });
  for (const o of manifest.options) { assert.ok(o.help?.de && o.help.en, o.id); assert.ok(!/[–—]/.test(JSON.stringify(o)), o.id); }
});

/* ------------------------------------------------------------------ */
/* Schlitten                                                            */
/* ------------------------------------------------------------------ */
test('Ein bis acht Kartenspiele, gemischt wird rechtzeitig', () => {
  for (const decks of [1, 2, 4, 6, 8]) { const s = newTable(2, { decks }).state; assert.deepEqual([s.stock.length, new Set(s.stock).size], [52 * decks, 52 * decks]); }
  const phase = (decks, players, left) => { const t = newTable(players, { decks }); const s = t.state; s.out = s.stock.splice(0, 52 * decks - left); for (let i = 0; i < players; i++) t.act(i, 'setze:2'); return t; };
  assert.equal(phase(8, 2, 105).state.phase, 'geben'); assert.equal(phase(8, 2, 104).state.phase, 'mischen'); assert.equal(phase(1, 1, 14).state.phase, 'geben'); assert.equal(phase(1, 1, 13).state.phase, 'mischen');
  const full = phase(1, 7, 40); assert.equal(full.state.phase, 'mischen', 'für sieben Spieler reichen 40 Karten nicht sicher'); assert.match(prompt(full), /Das Kartenspiel wird neu gemischt/); full.runAuto(); assert.equal(full.state.stock.length, 52);
  assert.match(prompt(phase(2, 1, 20)), /Beide Kartenspiele/); assert.match(prompt(phase(8, 1, 20)), /Alle acht Kartenspiele/);
});
test('Mischen nach jedem Blatt: Der Schlitten ist beim Geben immer voll', () => {
  const table = newTable(2, { mischen: 'immer', decks: 2 }); const rng = makeRng(1); let hands = 0;
  while (!table.over) { if (table.auto()) { const was = table.state.phase; table.runAuto(); assert.notEqual(table.state.phase, 'mischen'); if (was === 'geben') { hands += 1; assert.equal(table.state.stock.length, 104 - 6); assert.equal(table.state.out.length, 0); } } else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
  assert.equal(hands, 5);
});
test('Ein Kartenspiel, das mitten im Blatt ausgeht: Ein weiteres hilft aus und verschwindet beim Mischen', () => {
  const table = newTable(1, { decks: 1 }); const s = table.state; table.act(0, 'setze:2'); table.runAuto(); if (s.phase !== 'spiel') flow(table);
  s.hands[0][0].cards = ['C2.0', 'S2.0']; s.hands[0][0].status = 'dran'; s.turn = 0; s.phase = 'spiel'; s.stock = []; s.out = [];
  table.act(0, 'karte'); const extra = s.hands[0][0].cards[2]; assert.match(extra, /\.1$/); assert.equal(s.stock.length, 51); assert.equal(new Set([...s.stock, ...s.hands[0][0].cards]).size, 54);
});

/* ------------------------------------------------------------------ */
/* Auszahlung                                                           */
/* ------------------------------------------------------------------ */
test('Blackjack zahlt 3 zu 2, 6 zu 5, 1 zu 1 oder 2 zu 1, gerundet auf ganze Münzen', () => {
  const pays = (auszahlung, bet) => won(solo('SA SK', 'D7 D9', '', [], { auszahlung }, bet))[0];
  assert.deepEqual([2, 4, 10, 20].map((n) => pays('32', n)), [3, 6, 15, 30]); assert.deepEqual([2, 4, 10, 20].map((n) => pays('65', n)), [2, 5, 12, 24], '2,4 und 4,8 werden 2 und 5'); assert.equal(pays('11', 10), 10); assert.equal(pays('21', 10), 20);
});
test('Gleichstand: Die Bank gewinnt, aber nicht bei zweimal Blackjack', () => {
  const on = { gleichstand: 'bank' }; const table = solo('ST S8', 'DT D8', '', ['stehen'], on); assert.deepEqual(won(table), [-10]); assert.match(prompt(table), /18 gegen 18: Gleichstand gehört der Bank/);
  assert.deepEqual(won(solo('ST S8', 'DT D8', '', ['stehen'])), [0]); assert.deepEqual(won(solo('SA SK', 'DA DK', '', [], on)), [0]);
});
test('Viele Karten gewinnen sofort, noch bevor die Bank spielt', () => {
  const draws = 'C3 C4 C2'; const three = ['karte', 'karte', 'karte'];           // 2 + 5 + 3 + 4 + 2 = 16
  const table = solo('S2 S5', 'DT D9', draws, three, { viele: 5 }); assert.deepEqual(won(table), [10]); assert.match(prompt(table), /Fünf Karten bis 21! Du gewinnst 10 Münzen/); assert.equal(table.state.house.length, 2);
  assert.equal(solo('S2 S5', 'DT D9', draws, three, { viele: 6 }).state.phase, 'spiel'); assert.deepEqual(won(solo('S2 S5', 'DT D9', draws, [...three, 'stehen'])), [-10], 'ohne die Hausregel schlägt 19 die 16');
  assert.deepEqual(won(solo('S2 S5', 'DT D9', 'C3 C4 CT', three, { viele: 5 })), [-10], '24 ist überkauft');
});
test('Drei Siebenen zahlen 3 zu 2, nur ungeteilt', () => {
  const table = solo('S7 H7', 'DT D9', 'C7', ['karte'], { sieben: true }); assert.deepEqual(won(table), [15]); assert.match(prompt(table), /Drei Siebenen! Du gewinnst 15 Münzen/); assert.deepEqual(won(solo('S7 H7', 'DT D9', 'C7', ['karte'])), [10]);
  assert.deepEqual(won(solo('S7 H7', 'DT D9', 'C7', ['doppeln'], { sieben: true })), [30], 'verdoppelt');
  const split = solo('S7 H7', 'DT D9', 'C7 C2  D7', ['teilen', 'karte', 'stehen'], { sieben: true }); assert.deepEqual(won(split), [10, -10], 'nach dem Teilen eine gewöhnliche 21');
});

/* ------------------------------------------------------------------ */
/* Die europäische Bank                                                 */
/* ------------------------------------------------------------------ */
test('Europäische Bank: Die zweite Karte kommt erst am Schluss, niemand sieht nach', () => {
  const table = solo('ST S8', 'DT', 'D9', [], EU); assert.equal(table.state.phase, 'spiel'); assert.equal(table.state.house.length, 1); assert.equal(table.view(0).zones.find((z) => z.id === 'bank').cards.length, 1);
  act(table, 'stehen'); assert.deepEqual(table.state.house.map(kit.face), ['DT', 'D9']); assert.deepEqual(won(table), [-10]);
  assert.equal(solo('ST S6', 'DT', 'CK', ['karte'], EU).state.house.length, 1, 'sind alle überkauft, nimmt sie keine mehr');
});
test('Europäische Bank: Ihr Blackjack kostet auch das Verdoppelte und Geteilte, mit Hausregel nur den ersten Einsatz', () => {
  const only = { ...EU, nurerster: true };
  assert.deepEqual(won(solo('S5 S6', 'DT', 'C9 DA', ['doppeln'], EU)), [-20]); const kind = solo('S5 S6', 'DT', 'C9 DA', ['doppeln'], only); assert.deepEqual(won(kind), [-10]); assert.match(prompt(kind), /nur den ersten Einsatz/);
  const split = (o) => solo('S8 H8', 'DT', 'CT C9 DA', ['teilen', 'stehen', 'stehen'], o); assert.deepEqual(won(split(EU)), [-10, -10]); assert.equal(split(only).state.delta[0], -10); assert.equal(split(only).state.coins[0], 90);
  assert.equal(solo('S8 H8', 'DT', 'C5 C9 CK DA', ['teilen', 'karte', 'stehen'], only).state.delta[0], -10, 'ein Blatt überkauft: Der erste Einsatz ist schon weg');
  assert.deepEqual(won(solo('S5 S6', 'DT DA', '', [], { nurerster: true })), [-10], 'klassisch hat die Regel keine Wirkung');
});
test('Europäische Bank: Eigener Blackjack wartet nur bei Ass oder Zehn', () => {
  assert.deepEqual(won(solo('SA SK', 'D9', '', [], EU)), [15]); assert.equal(solo('SA SK', 'D9', '', [], EU).state.house.length, 1);
  assert.deepEqual(won(solo('SA SK', 'DT', 'D9', [], EU)), [15]); assert.deepEqual(won(solo('SA SK', 'DT', 'DA', [], EU)), [0]);
  const wait = rig(newTable(1, EU), ['SA SK'], 'DT', 'D9'); wait.act(0, 'setze:10'); flow(wait, 'pause'); assert.match(prompt(wait), /Nur ein Blackjack der Bank/); assert.equal(won(wait)[0], null);
});
test('Europäische Bank: Versicherung und Aufgeben', () => {
  const safe = solo('ST S8', 'DA', 'DK', ['versichern', 'stehen'], { ...EU, versicherung: true }); assert.deepEqual([safe.state.delta[0], safe.state.coins[0]], [0, 100]);
  const lost = solo('ST S8', 'DA', 'D6', ['versichern', 'stehen'], { ...EU, versicherung: true }); assert.equal(lost.state.delta[0], 5, '18 schlägt 17, minus 5 Versicherung');
  assert.deepEqual(won(solo('ST S6', 'DT', 'DA', ['aufgeben'], { ...EU, aufgeben: true })), [-5]);
});

/* ------------------------------------------------------------------ */
/* Beide Karten offen                                                   */
/* ------------------------------------------------------------------ */
test('Beide Bankkarten offen: Man sieht sie sofort, Blackjack der Bank endet gleich', () => {
  const on = { spielart: 'offen', versicherung: true }; const table = solo('ST S8', 'DT D9', '', [], on);
  assert.deepEqual(table.view(0).zones.find((z) => z.id === 'bank').cards.map((c) => c.face), ['DT', 'D9']); assert.match(prompt(table), /Du hast 18, die Bank 19/); assert.match(table.view(0).tip.de, /Die Bank bleibt bei 19/);
  assert.equal(solo('ST S8', 'DA D9', '', [], on).state.phase, 'spiel', 'keine Versicherung'); assert.deepEqual(won(solo('ST S8', 'DA DK', '', [], on)), [-10]); assert.deepEqual(won(solo('SA SQ', 'DA DK', '', [], on)), [0]);
  assert.deepEqual(won(act(table, 'stehen')), [-10]); assert.deepEqual(won(solo('ST S8', 'DT D6', 'CK', ['stehen'], on)), [10]);
});

/* ------------------------------------------------------------------ */
/* Verdoppeln und Teilen                                                */
/* ------------------------------------------------------------------ */
test('Verdoppeln nur mit 9 bis 11, nur mit 10 und 11 oder auch später', () => {
  const may = (hand, doppeln) => ids(solo(hand, 'D6 DT', '', [], { doppeln })).includes('doppeln');
  assert.deepEqual(['S3 S5', 'S4 S5', 'S4 S6', 'S5 S6', 'S5 S7', 'SA S8'].map((h) => may(h, 'neun')), [false, true, true, true, false, false]); assert.deepEqual(['S4 S5', 'S4 S6', 'S5 S6'].map((h) => may(h, 'zehn')), [false, true, true]); assert.ok(may('S5 S7', 'alle'));
  const late = solo('S3 S4', 'D6 DT', 'C4 CK C9', ['karte'], { doppeln: 'immer' }); assert.equal(plays(late), 'karte stehen doppeln'); act(late, 'doppeln'); assert.deepEqual(won(late), [20], '21 gegen 25'); assert.equal(plays(solo('S3 S4', 'D6 DT', 'C4', ['karte'])), 'karte stehen');
});
test('Kein Verdoppeln nach dem Teilen', () => {
  assert.ok(ids(solo('S8 H8', 'D6 DT', 'C3 CT', ['teilen'])).includes('doppeln')); assert.ok(!ids(solo('S8 H8', 'D6 DT', 'C3 CT', ['teilen'], { nachteilen: false })).includes('doppeln')); assert.ok(ids(solo('S5 S6', 'D6 DT', '', [], { nachteilen: false })).includes('doppeln'));
});
test('Teilen bis zu zwei, drei oder vier Blättern oder gar nicht, Bilder nur als echtes Paar', () => {
  const most = (teilen) => { const t = solo('S8 H8', 'D6 DT', 'C8 D8 S8 H8 C8 D8', [], { teilen }); while (ids(t).includes('teilen')) act(t, 'teilen'); return t.state.hands[0].length; };
  assert.deepEqual([1, 2, 3, 4].map(most), [1, 2, 3, 4]);
  const may = (hand, zehnen) => ids(solo(hand, 'D6 DT', '', [], { zehnen })).includes('teilen'); assert.deepEqual([may('SK HT', true), may('SK HK', true), may('SK HT', false), may('S8 H8', true)], [false, true, true, true]);
});
test('Geteilte Asse: eine Karte, noch einmal teilen oder normal weiterspielen', () => {
  const again = solo('SA HA', 'D6 DT', 'CA C5 C9 CK', ['teilen'], { asse: 'nochmal' }); assert.equal(plays(again), 'stehen teilen'); assert.match(again.view(0).tip.de, /noch einmal teilen/);
  act(again, 'teilen'); assert.deepEqual(again.state.hands[0].map((h) => h.cards.map(kit.face)), [['SA', 'C9'], ['CA', 'CK'], ['HA', 'C5']]); assert.equal(again.state.phase, 'setzen', 'mehr als eine Karte gibt es nicht');
  const two = solo('SA HA', 'D6 DT', 'CA C5', ['teilen'], { asse: 'nochmal', teilen: 2 }); assert.equal(two.state.phase, 'setzen', 'bei zwei Blättern ist Schluss');
  const free = solo('SA HA', 'D6 DT', 'C3 C4 C5 CK', ['teilen'], { asse: 'frei' }); assert.equal(plays(free), 'karte stehen doppeln'); act(free, 'karte'); assert.equal(free.state.hands[0][0].cards.length, 3);
});

/* ------------------------------------------------------------------ */
/* Früh aufgeben                                                        */
/* ------------------------------------------------------------------ */
test('Aufgeben, bevor die Bank nachsieht: Auch gegen Blackjack ist nur die Hälfte weg', () => {
  const on = { aufgeben: true, frueh: true };
  const ten = solo('ST S6', 'DT DA', '', [], on); assert.equal(plays(ten), 'ohne aufgeben'); assert.match(prompt(ten), /die Bank zeigt 10\. Aufgeben, bevor sie nachsieht/); act(ten, 'aufgeben'); assert.deepEqual(won(ten), [-5]);
  assert.deepEqual(won(solo('ST S6', 'DT DA', '', ['ohne'], on)), [-10]); assert.equal(solo('ST S6', 'D9 DA', '', [], on).state.phase, 'spiel', 'bei einer 9 fragt niemand'); assert.equal(solo('ST S6', 'DT D7', '', [], { frueh: true }).state.phase, 'spiel', 'ohne Aufgeben keine Wirkung');
  const both = solo('ST S6', 'DA D7', '', [], { ...on, versicherung: true }); assert.equal(plays(both), 'ohne versichern aufgeben'); assert.equal(both.legal(0)[0].label.de, 'Ohne Versicherung');
  const two = rig(newTable(2, on), ['ST S6', 'SA SK'], 'DT D7'); two.act(0, 'setze:10'); two.act(1, 'setze:10'); flow(two); assert.deepEqual(two.turns(), [0], 'wer Blackjack hat, wird nicht gefragt'); act(two, 'aufgeben'); assert.deepEqual(two.state.delta, [-5, 15]);
});

/* ------------------------------------------------------------------ */
/* Nebenwetten                                                          */
/* ------------------------------------------------------------------ */
/** Setzt 10 mit Nebenwetten und liefert ihr Ergebnis gleich nach dem Geben. */
function side(hand, up, id) { const t = rig(newTable(1, { paare: true, drei: true }), [hand], `${up} D2`); t.act(0, `wette:${id}`); t.act(0, 'setze:10'); assert.equal(t.state.coins[0], 88); t.runAuto(); return t.state.side[0][id].won; }
test('Paar-Wette: gleiche Karte 25, gleiche Farbe 12, sonst 6 zu 1', () => {
  assert.equal(side('S8 S8', 'DK', 'paar'), 50); assert.equal(side('S8 C8', 'DK', 'paar'), 24); assert.equal(side('S8 H8', 'DK', 'paar'), 12); assert.equal(side('SK SQ', 'DK', 'paar'), -2, 'König und Dame sind kein Paar');
});
test('21+3: Farbe 5, Reihe 10, Drilling 30, Reihe in einer Farbe 40, gleiche Karten 100 zu 1', () => {
  for (const [hand, up, times] of [['S2 S9', 'SK', 5], ['S8 H9', 'CT', 10], ['SA H2', 'C3', 10], ['SA HK', 'CQ', 10], ['S8 H8', 'C8', 30], ['S8 S9', 'ST', 40], ['S8 S8', 'S8', 100]]) assert.equal(side(hand, up, 'drei'), 2 * times, `${hand} ${up}`);
  assert.equal(side('SK HA', 'C2', 'drei'), -2, 'König, Ass, Zwei ist keine Reihe'); assert.equal(side('S8 H8', 'CK', 'drei'), -2);
});
test('Nebenwetten sind Schalter, begrenzen den Einsatz und stehen in der Abrechnung', () => {
  const table = rig(newTable(1, { paare: true, drei: true }), ['S8 S8'], 'D7 DT', 'C9'); assert.deepEqual(ids(table).slice(-2), ['wette:paar', 'wette:drei']); assert.deepEqual(ids(newTable()), ['setze:2', 'setze:4', 'setze:10', 'setze:20']);
  table.act(0, 'wette:drei'); assert.ok(table.legal(0).at(-1).selected); assert.match(table.view(0).tip.de, /Von 100 Münzen in der 21\+3-Wette kommen im Schnitt nur 95 zurück/); table.act(0, 'wette:drei'); assert.equal(table.state.coins[0], 100);
  table.act(0, 'wette:paar'); table.state.coins[0] = 21; assert.ok(!ids(table).includes('setze:20')); table.state.coins[0] = 100; table.act(0, 'setze:10'); flow(table); act(table, 'stehen');
  assert.equal(table.state.delta[0], 50 - 10, 'Wette gewonnen, Blatt verloren'); assert.equal(table.state.coins[0], 140); assert.ok(table.view(0).seats[0].badges.some((b) => b.text.de === 'Paar +50'));
  const rng = makeRng(1); while (!table.over) { if (table.auto()) table.runAuto(); else table.act(0, rng.pick(ids(table).filter((x) => !x.startsWith('wette')))); } assert.equal(table.result.lines.find((l) => l.label.de === 'Nebenwetten').value, '+50');
});
test('Die Quoten im Hilfetext stimmen: jede Kartenfolge durchgezählt', () => {
  const FACES = kit.buildDeck({ ...manifest.deck, copies: 1 }).map((c) => c.slice(0, 2)); const { sidePays, sideReturn } = game.tools;
  const count = (d) => {
    let pair = 0; let hits = 0; const n = 52 * d;
    for (const a of FACES) for (const b of FACES) { const ways = d * (d - (a === b ? 1 : 0)); const t = sidePays('paar', [a, b], 'C2'); if (t) { pair += ways * (t + 1); hits += ways; } }
    let three = 0; let hits3 = 0;
    for (let i = 0; i < 52; i++) for (let j = i; j < 52; j++) for (let k = j; k < 52; k++) { const ways = i === k ? (d * (d - 1) * (d - 2)) / 6 : i === j || j === k ? (d * (d - 1) * d) / 2 : d ** 3; const t = sidePays('drei', [FACES[i], FACES[j]], FACES[k]); if (t) { three += ways * (t + 1); hits3 += ways; } }
    const all = (n * (n - 1) * (n - 2)) / 6; return { paar: (100 * pair) / (n * (n - 1)), drei: (100 * three) / all, hits: (100 * hits) / (n * (n - 1)), hits3: (100 * hits3) / all };
  };
  for (const d of [1, 6, 8]) { const c = count(d); for (const id of ['paar', 'drei']) assert.ok(Math.abs(c[id] - sideReturn(id, d)) < 1e-9, `${id} mit ${d}: ${c[id]}`); }
  const six = count(6); const help = (id) => manifest.options.find((o) => o.id === id).help.de;
  assert.deepEqual([six.paar, six.drei, six.hits, six.hits3].map(Math.round), [94, 95, 7, 10]); assert.match(help('paare'), /etwa 7 von 100 Mal.*nur 94 zurück, mit einem sogar nur 53/); assert.match(help('drei'), /etwa 10 von 100 Mal.*nur 95 zurück/); assert.equal(Math.round(count(1).paar), 53);
});

/* ------------------------------------------------------------------ */
/* Alte Spielstände, gemischte Regeln                                   */
/* ------------------------------------------------------------------ */
test('Ein Spielstand aus der Zeit vor den Hausregeln läuft weiter', () => {
  const rng = makeRng(2);
  for (let k = 1; k < 40; k += 6) {
    const table = newTable(3, { versicherung: true }); for (let i = 0; i < k; i++) { if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
    const old = JSON.parse(JSON.stringify(table.snapshot())); for (const key of ['regeln', 'side', 'sideLast', 'extra', 'spare']) delete old.state[key];
    const back = Table.restore(old, { game, manifest }); while (!back.over) { if (back.auto()) back.runAuto(); else { const s = back.turns()[0]; back.act(s, think(back, s, brain, 3, rng)); } }
    assert.ok(back.result.points.every(Number.isInteger));
  }
});
const mixed = (rng) => cleanOptions(manifest, Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])));
test('Gemischte Hausregeln: Buchhaltung geht auf, nichts Geheimes, stimmige Texte, die KI spielt nur Erlaubtes', () => {
  const rng = makeRng(41); const warn = console.warn; console.warn = (...x) => { throw new Error(x.map((y) => y?.stack || y).join(' ')); }; const seen = new Set();
  const texts = (v, out = []) => { if (v && typeof v === 'object') { if ('de' in v) { assert.ok(v.de && v.en, JSON.stringify(v)); out.push(v); } else Object.values(v).forEach((x) => texts(x, out)); } return out; };
  try {
    for (let n = 0; n < 70; n++) {
      const players = playerCounts(manifest)[n % 7]; const options = mixed(rng); const table = newTable(players, options, { seed: 700 + n }); let guard = 0;
      while (!table.over) {
        assert.ok(++guard < 3000);
        let events; if (table.auto()) events = table.runAuto(); else { const s = table.turns()[0]; const id = n % 3 ? think(table, s, brain, 1 + ((n + s) % 3), rng) : rng.pick(ids(table, s)); seen.add(id.split(':')[0]); events = table.act(s, id); }
        const s = table.state; s.hands.flat().forEach((h) => seen.add(h.status));
        const early = ['setzen', 'mischen', 'geben'].includes(s.phase); const sides = early ? kit.sum(s.side.map((x, i) => (s.bets[i] ? kit.sum(Object.values(x), (y) => y.bet) : 0))) : 0; const safe = s.safe && ['versichern', 'nachsehen', 'spiel', 'pause', 'decken'].includes(s.phase) && !s.peeked ? kit.sum(s.safe) : 0;
        const onTable = (early ? kit.sum(s.bets) : 0) + kit.sum(s.hands.flat(), (h) => (h.won === null ? h.bet : 0)) + sides + safe;
        assert.equal(kit.sum(s.coins) + onTable + s.bank - kit.sum(s.debt), players * s.start, `Phase ${s.phase} ${JSON.stringify(options)}`); assert.ok(s.coins.every((c) => Number.isInteger(c) && c >= 0));
        const all = [...s.stock, ...s.out, ...s.house, ...s.hands.flat().flatMap((h) => h.cards)]; assert.equal(new Set(all).size, all.length); assert.ok(all.length >= 52 * options.decks);
        if (guard % 3) continue;
        const secret = [...s.stock, ...(s.open ? [] : s.house.slice(1))];
        for (let k = -1; k < players; k++) {
          const d = game.determinize(clone(s), k, rng); assert.deepEqual(game.view(d, k), game.view(s, k)); assert.deepEqual(game.legal(d, k), game.legal(s, k));
          const v = table.view(k); const text = JSON.stringify(v.zones); for (const c of secret) if (text.includes(`"${c}"`)) assert.fail(`Sitz ${k} sieht ${c}`);
          if (v.tip) assert.ok(v.tip.de.length <= 118 && v.tip.en.length <= 118, `${v.tip.de.length}/${v.tip.en.length} ${v.tip.de}`); assert.ok(v.prompt.de.length <= 118, v.prompt.de);
          const legal = table.auto() || table.over ? [] : table.legal(k); const why = legal.filter((a) => a.id !== 'weiter').map((a) => game.explain(s, k, a.id)); why.forEach((w, i) => assert.ok(w && w.de.length <= 90, `Begründung für ${legal[i].id}`));
          for (const x of texts([v.prompt, v.tip, v.seats, v.facts, v.zones, legal, why, events])) { const de = seatNames(x.de, (i) => (i === k ? 'Du' : 'Erna')); const en = seatNames(x.en, (i) => (i === k ? 'You' : 'Erna')); assert.ok(!/undefined|NaN|\{s|\[object/.test(de + en), de); assert.ok(!/\bDu (ist|hat|zieht|gibt|bleibt)\b|\bfür Du\b|\b1 Münzen|eine Ass|einer Ass/.test(de), de); assert.ok(!/\bYou (is|has|stays|gives)\b|\b1 coins|a ace|a 8\b/.test(en), en); }
        }
      }
    }
  } finally { console.warn = warn; }
  for (const x of ['wette', 'versichern', 'aufgeben', 'viele', 'teilen', 'doppeln']) assert.ok(seen.has(x), `${x} kam nie vor`);
});

/* ------------------------------------------------------------------ */
/* Die KI rechnet mit den Regeln                                        */
/* ------------------------------------------------------------------ */
test('Vorteil je Regelwerk: gerechnet, nah an den bekannten Werten', () => {
  const usual = game.tools.rules({}); const edge = (r = {}, o = {}) => { const R = { ...usual, ...r }; return 100 * brain.edge(R, { weich17: !!o.weich17, aufgeben: !!o.aufgeben, natural: game.tools.NATURAL[R.auszahlung] }); }; const base = edge();
  assert.ok(Math.abs(base + 0.43) < 0.1, `Grundspiel ${base.toFixed(2)} %`);
  // Wie viel eine Regel ausmacht, in Prozentpunkten (bekannte Richtwerte für sechs Kartenspiele).
  for (const [r, o, want] of [[{}, { weich17: true }, -0.21], [{ auszahlung: '65' }, {}, -1.36], [EU, {}, -0.11], [{ doppeln: 'neun' }, {}, -0.09], [{ doppeln: 'zehn' }, {}, -0.18], [{ nachteilen: false }, {}, -0.14], [{ asse: 'nochmal' }, {}, 0.07], [{ asse: 'frei' }, {}, 0.19], [{ doppeln: 'immer' }, {}, 0.23], [{ viele: 5 }, {}, 1.46], [{ viele: 6 }, {}, 0.16], [{}, { aufgeben: true }, 0.08], [{ decks: 1 }, {}, 0.48]]) { const d = edge(r, o) - base; assert.ok(Math.abs(d - want) < 0.15, `${JSON.stringify({ ...r, ...o })}: ${d.toFixed(2)} statt ${want}`); }
  assert.ok(Math.abs(edge({ gleichstand: 'bank' }) + 9.3) < 0.3); assert.ok(edge({ spielart: 'offen' }) > 5);
});
test('Stufe 3 passt ihre Züge an die Regeln an', () => {
  const rng = makeRng(3); const ask = (hand, bank, options = {}, draws = '', first = []) => think(solo(hand, bank, draws, first, options), 0, brain, 3, rng);
  assert.equal(ask('S5 S6', 'DT D7'), 'doppeln'); assert.equal(ask('S5 S6', 'DT', EU), 'karte', 'gegen einen möglichen Blackjack legt man nichts dazu'); assert.equal(ask('S5 S6', 'DT', { ...EU, nurerster: true }), 'doppeln');
  assert.equal(ask('S8 H8', 'DT D7'), 'teilen'); assert.equal(ask('S8 H8', 'DT', EU), 'karte');
  assert.equal(ask('S3 S9', 'D6 D7', {}, 'C2', []), 'stehen'); assert.equal(ask('S2 S3', 'D6 D7', { viele: 5 }, 'C3 C5', ['karte', 'karte']), 'karte', '13 aus vier Karten: Die fünfte gewinnt sofort'); assert.equal(ask('S2 S3', 'D6 D7', {}, 'C3 C5', ['karte', 'karte']), 'stehen');
  assert.equal(ask('ST S9', 'DT DT', { spielart: 'offen' }), 'karte', '19 verliert gegen offene 20 sicher'); assert.equal(ask('S2 ST', 'DT D6', { spielart: 'offen' }), 'stehen'); assert.equal(ask('ST S8', 'DT D8', { spielart: 'offen', gleichstand: 'bank' }), 'karte');
  assert.equal(ask('ST S6', 'DT D7', { aufgeben: true, frueh: true }), 'aufgeben'); assert.equal(ask('ST S9', 'DT D7', { aufgeben: true, frueh: true }), 'ohne');
  assert.equal(ask('SA HA', 'D6 DT', { asse: 'nochmal' }, 'CA C5', ['teilen']), 'teilen');
});
test('Stufe 3 setzt nach den Regeln und lässt die Nebenwetten liegen', () => {
  const rng = makeRng(3); const bet = (options) => think(newTable(1, options), 0, brain, 3, rng);
  assert.equal(bet({}), 'setze:4'); assert.equal(bet({ auszahlung: '65' }), 'setze:2'); assert.equal(bet({ viele: 5 }), 'setze:20'); for (let i = 0; i < 20; i++) assert.ok(bet({ paare: true, drei: true }).startsWith('setze:'));
});
