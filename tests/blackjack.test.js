import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, playerCounts, clone, seatNames } from '../core/runtime.js';
import makeGame from '../packs/games/blackjack/game.js';
import makeBrain from '../packs/games/blackjack/ai.js';

const folder = new URL('../packs/games/blackjack/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);
const SHOE = kit.buildDeck(manifest.deck);

/* ------------------------------------------------------------------ */
/* Hilfen: eigene Zählweise, unabhängig vom Spiel                       */
/* ------------------------------------------------------------------ */
const VALUE = { A: 1, T: 10, J: 10, Q: 10, K: 10 };
const low = (cards) => kit.sum(cards, (c) => VALUE[c[1]] || Number(c[1]));
const soft = (cards) => cards.some((c) => c[1] === 'A') && low(cards) <= 11;
const total = (cards) => low(cards) + (soft(cards) ? 10 : 0);
const isJack = (cards) => cards.length === 2 && total(cards) === 21;

const newTable = (players = 1, options = {}, extra = {}) => new Table({ game, manifest, players, rounds: 1, seed: 3, dealer: 0, options, ...extra });
const ids = (table, seat = 0) => table.legal(seat).map((a) => a.id);
const plays = (table, seat = 0) => ids(table, seat).join(' ');

/**
 * Legt fest, welche Karten als Nächstes kommen. Gegeben wird reihum ab Sitz 0, die Bank zuletzt, zweimal.
 * hands: je Sitz die ersten zwei Karten ('SA ST'), bank: offene und verdeckte Karte, draws: was danach gezogen wird.
 */
function rig(table, hands, bank, draws = '') {
  const split = (t) => t.split(' ').filter(Boolean); const h = hands.map(split); const b = split(bank);
  const faces = [...h.map((x) => x[0]), b[0], ...h.map((x) => x[1]), b[1], ...split(draws)];
  const s = table.state; const top = faces.map((f) => { const i = s.stock.findIndex((c) => c.startsWith(f)); assert.ok(i >= 0, f); return s.stock.splice(i, 1)[0]; });
  s.stock.push(...top.reverse());
  return table;
}
/** Führt alles aus, was der Tisch von selbst tut. until: bei dieser Phase anhalten. */
function flow(table, until) { const events = []; while (table.auto() && table.state.phase !== until) events.push(...table.runAuto()); return events; }
/** Alle setzen denselben Betrag, danach wird gegeben. */
function stake(table, n = 10, until) { for (const s of table.turns().slice()) table.act(s, `setze:${n}`); return flow(table, until); }
const act = (table, ...actions) => { for (const a of actions) { table.act(table.turns()[0], a); flow(table); } return table; };
/** Ein Blatt allein gegen die Bank: Karten festlegen, 10 setzen, Aktionen ausführen. */
const solo = (hand, bank, draws, actions = [], options = {}) => act(stakeOn(rig(newTable(1, options), [hand], bank, draws)), ...actions);
const stakeOn = (table) => { stake(table, 10); return table; };
/** Letztes Blatt mit Ergebnis; liegt noch auf dem Tisch, während schon wieder gesetzt wird. */
const won = (table, seat = 0) => table.state.hands[seat].map((h) => h.won);

/** Spielt eine Partie. pick(table, sitz) liefert die Aktion, watch(table, events) läuft nach jedem Schritt. */
function play(table, pick, watch = () => {}) {
  for (let guard = 0; !table.over; guard++) {
    assert.ok(guard < 9000, 'die Partie endet nicht');
    let events = [];
    if (table.roundOver) table.nextRound();
    else if (table.auto()) events = table.runAuto();
    else { const seat = table.turns()[0]; events = table.act(seat, pick(table, seat)); }
    watch(table, events);
  }
  return table;
}
const randomly = (rng) => (table, seat) => rng.pick(ids(table, seat));
const anyOptions = (n) => ({ guthaben: [50, 100, 200][n % 3], weich17: n % 2 === 0, aufgeben: n % 4 < 2, versicherung: n % 5 < 3 });

/* ------------------------------------------------------------------ */
/* Beschreibung und Regeltexte                                          */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig, Regeltexte liegen in beiden Sprachen vor', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(playerCounts(manifest), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(SHOE.length, 312);
  assert.equal(new Set(SHOE).size, 312, 'jedes Exemplar hat seine eigene ID');
  for (const [lang, file] of Object.entries(manifest.rules)) {
    const text = await readFile(new URL(file, folder), 'utf8');
    const words = text.split(/\s+/).filter((w) => /\p{L}|\d/u.test(w)).length;
    assert.ok(words >= 250 && words <= 760, `${file}: ${words} Wörter`);
    assert.match(text, lang === 'de' ? /Spielmünzen/ : /toy coins/);
    assert.match(text, lang === 'de' ? /3 zu 2[^]*gerade/ : /3 to 2[^]*even/, 'die Lösung gegen halbe Münzen steht im Text');
    assert.match(text, lang === 'de' ? /Bank auf Dauer leicht im Vorteil/ : /dealer has a slight edge in the long run/);
    assert.ok(!/[–—]| - |\||\]\(/.test(text), `${file}: nur Absätze, Überschriften, Listen und Fettdruck`);
  }
});

/* ------------------------------------------------------------------ */
/* Kartenwerte                                                          */
/* ------------------------------------------------------------------ */
test('Werte: Bilder 10, Zahlen nach Zahl, Ass 1 oder 11', () => {
  for (const [hand, value] of [['SK H5', 15], ['SQ HJ', 20], ['ST H2', 12], ['S9 H3', 12], ['SA H6', 17], ['SA HA', 12], ['S2 H3', 5]]) {
    const table = stakeOn(rig(newTable(), [hand], 'D7 D9'));
    assert.equal(table.view(0).score.left, value, hand);
  }
  assert.match(solo('SA H6', 'D7 D9').view(0).prompt.de, /Du hast 7 oder 17, die Bank zeigt 7/);
  const table = solo('SA H6', 'D7 D9', 'S9', ['karte']);
  assert.equal(table.view(0).score.left, 16, 'das Ass zählt jetzt 1');
  assert.match(table.view(0).prompt.de, /Du hast 16,/);
  act(table, 'karte');
  const twice = solo('SA HA', 'D7 D9', 'S9', ['karte']);
  assert.deepEqual([twice.state.hands[0][0].status, total(twice.state.hands[0][0].cards)], ['steht', 21], 'zwei Asse und eine 9 sind 21');
});

test('Ablauf: gleichzeitig setzen, zwei offene Karten, reihum ab Sitz 0, zuletzt die Bank', () => {
  const table = rig(newTable(3), ['ST S6', 'HT H7', 'DT D8'], 'C6 CT', 'S2 C5');
  assert.deepEqual(table.turns(), [0, 1, 2]);
  assert.match(table.view(0).prompt.de, /Blatt 1 von 5/);
  table.act(2, 'setze:4'); table.act(0, 'setze:10');
  assert.deepEqual(table.turns(), [1], 'die Reihenfolge beim Setzen ist egal');
  assert.deepEqual(table.state.coins, [90, 100, 96], 'der Einsatz liegt auf dem Tisch');
  table.act(1, 'setze:2');
  flow(table);
  const v = table.view(1); const bank = v.zones.find((z) => z.id === 'bank');
  assert.equal(bank.owner, undefined, 'die Bank ist kein Sitz');
  assert.deepEqual(bank.cards.map((c) => c.face), ['C6', null]);
  assert.equal(bank.label.de, 'Bank: 6');
  for (let s = 0; s < 3; s++) assert.ok(v.zones.find((z) => z.id === `hand${s}`).cards.every((c) => c.face), 'alle Spielerkarten liegen offen');
  assert.deepEqual(table.turns(), [0]);
  assert.equal(plays(table), 'karte stehen doppeln');
  assert.deepEqual(ids(table, 1), [], 'wer nicht dran ist, wartet');
  table.act(0, 'karte');
  assert.deepEqual(table.turns(), [0], 'man darf mehrmals ziehen');
  assert.equal(plays(table), 'karte stehen', 'verdoppeln geht nur mit zwei Karten');
  table.act(0, 'stehen'); table.act(1, 'stehen'); table.act(2, 'stehen');
  assert.equal(table.state.phase, 'decken');
  flow(table);
  assert.equal(total(table.state.house), 21);
  assert.deepEqual(table.state.delta, [-10, -2, -4]);
  assert.match(table.view(0).prompt.de, /18 gegen 21 reicht nicht\. Du verlierst 10 Münzen\. Was setzt du jetzt\?/);
});

/* ------------------------------------------------------------------ */
/* Gewinnen, verlieren, Gleichstand                                      */
/* ------------------------------------------------------------------ */
test('Höhere Summe gewinnt, Gleichstand gibt den Einsatz zurück, Bank über 21 zahlt alle aus', () => {
  for (const [mine, bank, draws, change] of [['ST S9', 'DT D8', '', 10], ['ST S8', 'DT D9', '', -10], ['ST S8', 'DT D8', '', 0], ['ST S3', 'D6 DT', 'CK', 10]]) {
    const table = solo(mine, bank, draws, ['stehen']);
    assert.deepEqual(won(table), [change], `${mine} gegen ${bank} ${draws}`);
    assert.equal(table.state.coins[0], 100 + change);
  }
  assert.match(solo('ST S8', 'DT D8', '', ['stehen']).view(0).prompt.de, /Gleichstand, dein Einsatz kommt zurück/);
});

test('Überkauft: Der Einsatz ist sofort weg, und die Bank zieht nicht mehr', () => {
  const table = stakeOn(rig(newTable(), ['ST S6'], 'D6 D5', 'CK CK'));
  table.act(0, 'karte');
  assert.equal(table.state.hands[0][0].status, 'zuviel');
  assert.equal(table.state.hands[0][0].won, -10);
  flow(table);
  assert.equal(table.state.house.length, 2, 'die Bank deckt nur auf');
  assert.equal(table.state.coins[0], 90);
  assert.ok(table.view(0).zones[0].cards.every((c) => c.dim));
});

test('21 bleibt von selbst stehen', () => {
  const table = stakeOn(rig(newTable(), ['S5 S6'], 'D6 DT', 'CK C5'));
  table.act(0, 'karte');
  assert.equal(table.state.phase, 'pause');
  flow(table);
  assert.equal(total(table.state.house), 21);
  assert.deepEqual(won(table), [0]);
});

/* ------------------------------------------------------------------ */
/* Blackjack                                                            */
/* ------------------------------------------------------------------ */
test('Blackjack zahlt sofort 3 zu 2, immer in ganzen Münzen', () => {
  for (const [guthaben, steps] of [[50, [2, 4, 6, 10]], [100, [2, 4, 10, 20]], [200, [4, 10, 20, 50]]]) for (const n of steps) {
    assert.equal(n % 2, 0, 'gerade Einsätze');
    const table = rig(newTable(1, { guthaben }), ['SA SK'], 'D7 D9');
    const events = stake(table, n);
    assert.equal(table.state.coins[0], guthaben + n * 1.5);
    assert.ok(events.some((e) => e.type === 'bonus' && e.text === 'Blackjack!' && e.value === n * 1.5));
    assert.equal(table.state.house.length, 2, 'für niemanden muss die Bank noch ziehen');
  }
  const table = rig(newTable(2), ['SA SK', 'S5 S6'], 'D7 D9');
  stake(table);
  assert.deepEqual(table.turns(), [1], 'wer Blackjack hat, ist fertig');
});

test('Blackjack der Bank: Sie sieht vorher nach, kassiert den einfachen Einsatz, Blackjack dagegen ist Gleichstand', () => {
  for (const bank of ['DA DK', 'DK DA']) {
    const table = rig(newTable(2), ['S8 H8', 'SA SK'], bank);
    stake(table, 10, 'nachsehen');
    assert.equal(table.state.phase, 'nachsehen');
    assert.equal(table.view(0).zones.find((z) => z.id === 'bank').cards[1].face, null, 'noch verdeckt');
    assert.match(table.view(0).prompt.de, /sieht nach, ob sie Blackjack hat/);
    flow(table);
    assert.deepEqual(table.state.delta, [-10, 0]);
    assert.equal(table.state.phase, 'setzen', 'niemand durfte vorher verdoppeln oder teilen');
    assert.match(table.view(1).prompt.de, /Blackjack gegen Blackjack/);
    assert.equal(table.view(0).zones.find((z) => z.id === 'bank').label.de, 'Bank: Blackjack');
  }
  assert.equal(rigPhase('D6 DA'), 'spiel', 'bei einer 6 gibt es nichts nachzusehen');
  function rigPhase(bank) { const t = rig(newTable(), ['S8 S9'], bank); t.act(0, 'setze:10'); t.runAuto(); return t.state.phase; }
});

test('21 aus drei Karten und der Bank ist kein Blackjack', () => {
  const table = solo('S5 S6', 'D9 D2', 'CK CK', ['karte']);
  assert.equal(total(table.state.house), 21);
  assert.deepEqual(won(table), [0], '21 gegen 21');
  assert.equal(solo('SA S5', 'D9 D8', 'C5', ['karte']).state.coins[0], 110, 'einfacher Gewinn');
});

/* ------------------------------------------------------------------ */
/* Verdoppeln                                                           */
/* ------------------------------------------------------------------ */
test('Verdoppeln: doppelter Einsatz, genau eine Karte', () => {
  const table = stakeOn(rig(newTable(), ['S5 S6'], 'D6 DT', 'C4 C9'));
  table.act(0, 'doppeln');
  assert.equal(table.state.coins[0], 80);
  assert.equal(table.state.hands[0][0].bet, 20);
  flow(table);
  assert.equal(table.state.hands[0][0].cards.length, 3);
  assert.equal(total(table.state.house), 25);
  assert.equal(table.state.coins[0], 120);
  assert.deepEqual(won(solo('S5 S6', 'D6 DT', 'C4 C2', ['doppeln'])), [-20]);
  assert.deepEqual(won(solo('ST S6', 'D6 DT', 'CK', ['doppeln'])), [-20], 'auch überkauft kostet es doppelt');
});

test('Verdoppeln und Teilen nur, wenn die Münzen reichen', () => {
  const table = rig(newTable(), ['S8 H8'], 'D6 DT');
  table.state.coins[0] = 19;
  stake(table, 10);
  assert.equal(plays(table), 'karte stehen');
  assert.throws(() => table.act(0, 'doppeln'), /illegal/);
  const enough = rig(newTable(), ['S8 H8'], 'D6 DT');
  enough.state.coins[0] = 20;
  stake(enough, 10);
  assert.equal(plays(enough), 'karte stehen doppeln teilen');
});

/* ------------------------------------------------------------------ */
/* Teilen                                                               */
/* ------------------------------------------------------------------ */
test('Teilen: zwei Blätter mit eigenem Einsatz, jedes für sich gespielt und abgerechnet', () => {
  const table = stakeOn(rig(newTable(), ['S8 H8'], 'D6 DT', 'C3 CT  CK  C2'));
  assert.equal(plays(table), 'karte stehen doppeln teilen');
  table.act(0, 'teilen');
  assert.deepEqual(table.state.hands[0].map((h) => h.cards.map(kit.face)), [['S8', 'C3'], ['H8', 'CT']]);
  assert.equal(table.state.coins[0], 80);
  const v = table.view(0);
  assert.deepEqual(v.zones.find((z) => z.id === 'hand0').cards.map((c) => c.face), ['S8', 'C3'], 'das aktive Blatt liegt in der Hand');
  assert.equal(v.zones.find((z) => z.id === 'blatt2').label.de, 'Dein Blatt 2: 18');
  assert.match(v.prompt.de, /Dein Blatt 1 hat 11, die Bank zeigt 6/);
  act(table, 'doppeln');                                            // verdoppeln nach dem Teilen ist erlaubt
  assert.equal(table.state.at, 1);
  assert.equal(table.view(0).zones.find((z) => z.id === 'blatt1').label.de, 'Dein Blatt 1: 21');
  act(table, 'stehen');
  assert.equal(total(table.state.house), 18);
  assert.deepEqual(won(table), [20, 0]);
  assert.equal(table.state.coins[0], 120);
  assert.match(table.view(0).prompt.de, /Deine 2 Blätter bringen zusammen 20 Münzen/);
});

test('Teilen geht bei gleichem Wert, bis zu drei Blätter', () => {
  assert.ok(plays(solo('SK HT', 'D6 DT')).includes('teilen'), 'König und Zehn haben den gleichen Wert');
  assert.ok(!plays(solo('SK H9', 'D6 DT')).includes('teilen'));
  const table = solo('S8 H8', 'D6 DT', 'C8 D8  S3 S2', ['teilen']);
  assert.ok(plays(table).includes('teilen'), 'noch eine 8, noch einmal teilen');
  act(table, 'teilen');
  assert.equal(table.state.hands[0].length, 3);
  assert.deepEqual(table.state.hands[0].map((h) => h.cards[0]).map(kit.face), ['S8', 'C8', 'H8'], 'das neue Blatt liegt gleich daneben');
  assert.ok(total(table.state.hands[0][2].cards) === 16);
  act(table, 'stehen', 'stehen');
  assert.ok(!plays(table).includes('teilen'), 'bei drei Blättern ist Schluss');
  assert.equal(table.state.coins[0], 70);
});

test('Geteilte Asse: je eine Karte, kein weiteres Teilen, 21 ist kein Blackjack', () => {
  const table = stakeOn(rig(newTable(), ['SA HA'], 'D6 DT', 'CK CA  C3'));
  table.act(0, 'teilen');
  assert.equal(table.state.phase, 'pause', 'nichts mehr zu entscheiden');
  assert.match(table.view(0).prompt.de, /Geteilte Asse/);
  flow(table);
  assert.deepEqual(table.state.hands[0].map((h) => h.cards.length), [2, 2]);
  assert.equal(total(table.state.house), 19);
  assert.deepEqual(won(table), [10, -10], '21 zahlt einfach');
});

/* ------------------------------------------------------------------ */
/* Die Bank                                                             */
/* ------------------------------------------------------------------ */
test('Bank zieht bis 16 und steht ab 17, auch bei Soft 17', () => {
  const table = solo('ST S8', 'D6 DA', 'C4', ['stehen']);
  assert.equal(table.state.house.length, 2, '7 oder 17: Sie bleibt stehen');
  assert.deepEqual(won(table), [10]);
  const long = solo('ST S8', 'D2 D3', 'C4 C5 C2 C6', ['stehen']);
  assert.equal(low(long.state.house), 22);
  assert.deepEqual(won(long), [10]);
});

test('Hausregel: Bank zieht bei Soft 17, aber nicht bei harter 17', () => {
  const on = { weich17: true };
  const table = solo('ST S8', 'D6 DA', 'C4', ['stehen'], on);
  assert.equal(total(table.state.house), 21);
  assert.deepEqual(won(table), [-10]);
  assert.equal(solo('ST S8', 'DT D7', '', ['stehen'], on).state.house.length, 2);
  assert.equal(solo('ST S8', 'D7 DA', '', ['stehen'], on).state.house.length, 2, 'Soft 18 steht');
  assert.equal(solo('ST S8', 'D6 DA', 'CK', ['stehen'], on).state.house.length, 3, 'danach harte 17');
});

/* ------------------------------------------------------------------ */
/* Aufgeben und Versicherung                                            */
/* ------------------------------------------------------------------ */
test('Hausregel Aufgeben: halber Einsatz zurück, nur mit den ersten zwei Karten', () => {
  assert.ok(!plays(solo('ST S6', 'DT D7')).includes('aufgeben'), 'im Standard aus');
  const on = { aufgeben: true };
  const table = solo('ST S6', 'DT D7', '', ['aufgeben'], on);
  assert.deepEqual(won(table), [-5]);
  assert.equal(table.state.coins[0], 95);
  assert.equal(table.state.house.length, 2);
  assert.ok(!plays(solo('S2 S3', 'DT D7', 'C4', ['karte'], on)).includes('aufgeben'), 'nicht mehr nach der dritten Karte');
  assert.ok(!plays(solo('S8 H8', 'DT D7', 'C4 C5', ['teilen'], on)).includes('aufgeben'), 'nicht nach dem Teilen');
  assert.deepEqual(won(solo('ST S6', 'DT DA', '', [], on)), [-10], 'gegen Blackjack hilft Aufgeben nicht');
});

test('Hausregel Versicherung: halber Einsatz, zahlt 2 zu 1, nur bei einem Ass der Bank', () => {
  const on = { versicherung: true };
  assert.equal(solo('ST S8', 'DA D7').state.phase, 'spiel', 'im Standard fragt niemand');
  assert.equal(solo('ST S8', 'DT D7', '', [], on).state.phase, 'spiel', 'bei einer Zehn auch nicht');
  const hit = solo('ST S8', 'DA DK', '', [], on);
  assert.equal(plays(hit), 'ohne versichern');
  assert.equal(hit.legal(0)[0].tone, 'gold', 'ohne Versicherung ist der Hauptknopf');
  assert.match(hit.view(0).tip.de, /Auf Dauer verlierst du/);
  act(hit, 'versichern');
  assert.deepEqual([hit.state.delta[0], hit.state.coins[0]], [0, 100], 'der Verlust ist ausgeglichen');
  const miss = solo('ST S8', 'DA D7', '', ['versichern'], on);
  assert.deepEqual([miss.state.delta[0], miss.state.coins[0]], [-5, 85]);
  act(miss, 'stehen');
  assert.equal(miss.state.coins[0], 95, '18 gegen 18: Nur die Versicherung ist weg');
  assert.equal(solo('SA SK', 'DA DK', '', ['versichern'], on).state.coins[0], 110, 'Blackjack gegen Blackjack plus Versicherung');
  assert.equal(solo('ST S8', 'DA DK', '', ['ohne'], on).state.coins[0], 90);
  const poor = rig(newTable(2, on), ['ST S8', 'ST S7'], 'DA D7'); poor.state.coins[0] = 12;
  stake(poor, 10);
  assert.deepEqual(poor.turns(), [1], 'wer den halben Einsatz nicht hat, wird nicht gefragt');
});

/* ------------------------------------------------------------------ */
/* Münzen                                                               */
/* ------------------------------------------------------------------ */
test('Einsätze: gerade Beträge, durch das Guthaben begrenzt, der letzte ist der Hauptknopf', () => {
  const table = newTable();
  assert.deepEqual(ids(table), ['setze:2', 'setze:4', 'setze:10', 'setze:20']);
  assert.equal(table.legal(0).filter((a) => a.tone === 'gold').length, 1);
  table.state.coins[0] = 13;
  assert.deepEqual(ids(table), ['setze:2', 'setze:4', 'setze:10']);
  assert.throws(() => table.act(0, 'setze:20'), /illegal/);
  const again = solo('ST S9', 'DT D8', '', ['stehen']);
  const gold = again.legal(0).find((a) => a.tone === 'gold');
  assert.deepEqual([gold.id, gold.label.de], ['setze:10', 'Wieder 10']);
  assert.match(gold.group.de, /Blatt 2 von 5/);
  again.state.coins[0] = 9;
  assert.equal(again.legal(0).find((a) => a.tone === 'gold').id, 'setze:4', 'reicht es nicht, wird der nächstkleinere vorgeschlagen');
});

test('Fast pleite: Der Tisch legt nach, niemand fliegt raus, am Ende zählt es als Minus', () => {
  const table = rig(newTable(), ['ST S8'], 'DT D9');
  table.state.coins[0] = 14; table.state.base[0] = 14;
  stake(table, 10);
  const events = (() => { table.act(0, 'stehen'); return flow(table); })();
  assert.deepEqual([table.state.coins[0], table.state.debt[0]], [44, 40]);
  assert.ok(events.some((e) => e.type === 'bonus' && e.text.de === 'Nachschub' && e.value === 40));
  assert.match(table.view(0).tip.de, /40 Münzen nachgelegt\. Am Ende zählen sie als Minus/);
  assert.ok(table.view(0).facts.some((f) => f.label.de === 'Nachschub'));
  assert.ok(ids(table).length >= 3);
});

test('Buchhaltung: Kein Schritt lässt Münzen entstehen oder verschwinden', () => {
  const rng = makeRng(21); let hands = 0; const seen = { refill: 0, split: 0, doubled: 0, jack: 0, up: 0, safe: 0, tie: 0, shuffle: 0 };
  for (let n = 0; n < 120; n++) {
    const players = 1 + (n % 7); const options = anyOptions(n);
    const table = newTable(players, options, { rounds: 3, seed: n });
    let bank = 0; let round = 1; let done = 0; let paid = 0;
    play(table, randomly(rng), (t, events) => {
      const s = t.state;
      if (t.round !== round) { round = t.round; bank += paid; }
      paid = s.bank;
      const table = kit.sum(s.hands.flat(), (h) => (h.won === null ? h.bet : 0)) + (['setzen', 'mischen', 'geben'].includes(s.phase) ? kit.sum(s.bets) : 0) + (['versichern', 'nachsehen'].includes(s.phase) ? kit.sum(s.safe) : 0);
      assert.equal(kit.sum(s.coins) + table + bank + s.bank - kit.sum(s.debt), players * options.guthaben, `Phase ${s.phase}`);
      assert.ok(s.coins.every((c) => Number.isInteger(c) && c >= 0), 'ganze Münzen, nie unter null');
      assert.equal(s.stock.length + s.out.length + s.house.length + kit.sum(s.hands.flat(), (h) => h.cards.length), 312, 'alle Karten sind da');
      if (events.some((e) => e.text?.de === 'Nachschub')) seen.refill += 1;
      if (s.phase === 'mischen') seen.shuffle += 1;
      const over = events.length && (s.phase === 'setzen' || s.phase === 'fertig') && s.wait.length === players && s.house.length && done !== s.blatt * 10 + (s.phase === 'fertig' ? 1 : 0);
      if (!over) return;
      done = s.blatt * 10 + (s.phase === 'fertig' ? 1 : 0);
      s.hands.forEach((list, i) => {                                // jedes Blatt mit der eigenen Zählweise nachrechnen
        let sum = 0;
        for (const h of list) {
          hands += 1; const mine = total(h.cards); const house = total(s.house); const bet = h.bet; let want;
          if (h.status === 'auf') { want = -bet / 2; seen.up += 1; } else if (mine > 21) want = -bet;
          else if (isJack(h.cards) && list.length === 1) { want = isJack(s.house) ? 0 : bet * 1.5; seen.jack += 1; } else if (isJack(s.house)) want = -bet;
          else want = house > 21 || mine > house ? bet : mine === house ? 0 : -bet;
          assert.equal(h.won, want, `${h.cards} gegen ${s.house}`);
          sum += want; if (h.doubled) seen.doubled += 1; if (list.length > 1) seen.split += 1; if (!want) seen.tie += 1;
        }
        if (s.safe[i]) { seen.safe += 1; sum += isJack(s.house) ? 2 * s.safe[i] : -s.safe[i]; }
        assert.equal(s.delta[i], sum);
      });
    });
    assert.deepEqual(table.totals, table.state.coins.map((c, i) => c - table.state.debt[i] - options.guthaben), 'Gesamt ist genau der Gewinn seit Beginn');
  }
  assert.ok(hands > 6000, `${hands} Blätter`);
  for (const [what, times] of Object.entries(seen)) assert.ok(times > 5, `${what} kam nur ${times}-mal vor`);
});

/* ------------------------------------------------------------------ */
/* Schlitten                                                            */
/* ------------------------------------------------------------------ */
test('Der Schlitten bleibt über Blätter und Runden erhalten', () => {
  const rng = makeRng(9); const table = newTable(3, {}, { rounds: 2, seed: 12 });
  const seen = new Set(); let left = 312;
  play(table, randomly(rng), (t) => {
    const s = t.state;
    if (s.phase === 'mischen') { seen.clear(); left = 312; return; }
    if (s.phase === 'spiel') for (const c of [...s.house, ...s.hands.flat().flatMap((h) => h.cards)]) if (!seen.has(c)) { assert.ok(!s.out.includes(c), `${c} kam schon`); seen.add(c); }
    if (s.phase === 'spiel') { assert.ok(s.stock.length <= left); left = s.stock.length; }
  });
  assert.equal(table.round, 2);
  assert.ok(left < 312 - 60, 'nach zwei Runden fehlen viele Karten');
});

test('Nach drei Vierteln wird sichtbar neu gemischt, aber erst zwischen zwei Blättern', () => {
  const table = newTable(2); const s = table.state;
  s.out = s.stock.splice(0, 312 - 78);
  assert.match(table.view(0).tip.de, /drei Vierteln gespielt.*neu gemischt/);
  table.act(0, 'setze:4'); table.act(1, 'setze:4');
  assert.equal(s.phase, 'mischen');
  assert.match(table.view(0).prompt.de, /neu gemischt/);
  assert.ok(table.auto().delay >= 1500, 'Zeit zum Lesen');
  table.runAuto();
  assert.equal(s.stock.length, 312); assert.equal(s.out.length, 0);
  assert.equal(new Set(s.stock).size, 312);
  assert.equal(table.view(0).zones.find((z) => z.id === 'schlitten').count, 312);
  const early = newTable(2); early.state.out = early.state.stock.splice(0, 312 - 79);
  early.act(0, 'setze:4'); early.act(1, 'setze:4');
  assert.equal(early.state.phase, 'geben');
});

test('Wird der Schlitten mitten im Blatt leer, kommen die gespielten Karten zurück', () => {
  const table = newTable(7, {}, { seed: 5 }); const s = table.state;
  s.out = s.stock.splice(0, 312 - 79);
  for (let i = 0; i < 7; i++) table.act(i, 'setze:2');
  s.out.push(...s.stock.splice(0, 60));                             // nur noch 19 Karten: reicht nicht für alle
  play(table, (t, seat) => { const l = ids(t, seat); return l.includes('karte') ? 'karte' : l[0]; }, (t) => {
    const all = [...t.state.stock, ...t.state.out, ...t.state.house, ...t.state.hands.flat().flatMap((h) => h.cards)];
    assert.deepEqual([all.length, new Set(all).size], [312, 312]);
  });
  assert.ok(table.over);
});

/* ------------------------------------------------------------------ */
/* Runde und Ergebnis                                                   */
/* ------------------------------------------------------------------ */
test('Allein: gewonnen ist, wer am Ende mehr hat; kein Wort über Gegner', () => {
  const rng = makeRng(31); let up = 0; let down = 0;
  for (let n = 0; n < 60; n++) {
    const table = newTable(1, anyOptions(n), { rounds: 2, seed: 40 + n });
    play(table, randomly(rng), (t, events) => {
      const { table: _, ...own } = t.view(0); const text = JSON.stringify([own, t.auto() ? [] : t.legal(0), events]);
      const slip = /.{0,40}(NaN|Infinity|\bandere[nr]?\b|Gegner|others|opponent|\{s0\}|Alle sind|Everyone).{0,20}/i.exec(text);
      assert.equal(slip, null, slip?.[0]);
      if (!t.roundOver) return;
      const [p] = t.result.points;
      assert.deepEqual(t.result.winners, p > 0 ? [0] : []);
      assert.equal(t.result.total, p > 0 ? `+${p}` : p < 0 ? `−${-p}` : '±0');
      if (p > 0) up += 1; else down += 1;
    });
  }
  assert.ok(up > 10 && down > 10);
});

test('Mehrere Spieler: Vorn liegt, wer am meisten gewonnen hat; wer im Plus ist, hat gewonnen', () => {
  const rng = makeRng(4); let none = 0;
  for (let n = 0; n < 40; n++) {
    const table = newTable(2 + (n % 6), {}, { seed: 300 + n });
    let hands = 0;
    play(table, randomly(rng), (t) => { if (t.state.phase === 'geben') hands += 1; });
    const r = table.result; const top = Math.max(...r.points);
    assert.equal(hands, 5);
    assert.deepEqual(r.winners, r.points.map((_, i) => i).filter((i) => r.points[i] > 0));
    if (top <= 0) none += 1;
    assert.ok(r.title.de && r.title.en && r.lines.every((l) => l.label.de && l.label.en));
    assert.equal(kit.sum(r.points) + table.state.bank, 0, 'was die Spieler verlieren, gewinnt die Bank');
  }
  assert.ok(none > 0, 'auch das kam vor');
});

test('Guthaben, letzter Einsatz und Schlitten gehen in die nächste Runde mit, ohne die Reihenfolge zu verraten', () => {
  const rng = makeRng(9); const table = newTable(3, {}, { rounds: 2, seed: 12 });
  while (!table.roundOver) { if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
  const { carry } = table.result; const coins = table.state.coins.slice(); const rest = table.state.stock.slice();
  assert.deepEqual(carry.out, carry.out.slice().sort(), 'nur die offen gespielten Karten, sortiert');
  assert.ok(!carry.out.some((c) => rest.includes(c)));
  table.nextRound();
  assert.equal(table.state.blatt, 1);
  assert.deepEqual(table.state.stock.slice().sort(), rest.slice().sort(), 'dieselben Karten sind noch im Schlitten');
  table.state.coins.forEach((c, i) => assert.equal(c - table.state.debt[i], coins[i] - carry.debt[i]));
  assert.ok(table.legal(0).some((a) => a.tone === 'gold' && (a.id === `setze:${carry.last[0]}` || carry.last[0] > coins[0])));
});

test('Speichern und Fortsetzen mitten im Blatt', () => {
  const rng = makeRng(2); const table = newTable(4);
  for (let i = 0; i < 14; i++) { if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
  const copy = Table.restore(JSON.parse(JSON.stringify(table.snapshot())), { game, manifest });
  assert.deepEqual(copy.view(1), table.view(1));
  play(copy, randomly(makeRng(5))); play(table, randomly(makeRng(5)));
  assert.deepEqual(copy.totals, table.totals);
});

/* ------------------------------------------------------------------ */
/* Was sieht wer?                                                       */
/* ------------------------------------------------------------------ */
test('Die verdeckte Bankkarte und der Schlitten bleiben geheim, Karten-IDs sind eindeutig', () => {
  const rng = makeRng(77); let hidden = 0;
  for (let n = 0; n < 35; n++) {
    const table = newTable(1 + (n % 7), anyOptions(n), { seed: 100 + n, rounds: 2 });
    play(table, randomly(rng), (t, events) => {
      const s = t.state; const secret = [...s.stock, ...(s.open ? [] : s.house.slice(1))];
      if (['versichern', 'nachsehen', 'spiel', 'pause', 'decken'].includes(s.phase)) { assert.equal(s.open, false, s.phase); hidden += 1; }
      for (let seat = -1; seat < t.players; seat++) {
        const v = t.view(seat); const text = JSON.stringify(v) + (t.auto() ? '' : JSON.stringify(t.legal(seat)));
        const said = new Set(text.match(/[CSHD][2-9TJQKA]\.\d/g) || []);
        for (const c of secret) assert.ok(!said.has(c), `Sitz ${seat} sieht ${c} in ${s.phase}`);
        const all = v.zones.flatMap((z) => z.cards.map((c) => c.id));
        assert.equal(new Set(all).size, all.length);
      }
      assert.ok(!/[CSHD][2-9TJQKA]\.\d/.test(JSON.stringify(events)), 'Ereignisse nennen keine Karten');
    });
  }
  assert.ok(hidden > 300);
});

test('determinize: gleiche Ansicht, alle Karten einmal da, passt zum Nachsehen der Bank', () => {
  const rng = makeRng(31); let moved = 0; let checks = 0;
  for (let n = 0; n < 35; n++) {
    const table = newTable(1 + (n % 7), anyOptions(n), { seed: 500 + n });
    play(table, randomly(rng), (t) => {
      if (t.roundOver || rng() < 0.6) return;
      const s = t.state; const before = clone(s);
      for (let seat = -1; seat < t.players; seat++) {
        const d = game.determinize(s, seat, rng);
        assert.deepEqual([...d.stock, ...d.out, ...d.house, ...d.hands.flat().flatMap((h) => h.cards)].sort(), SHOE.slice().sort());
        assert.deepEqual(game.view(d, seat), game.view(s, seat));
        assert.deepEqual(game.legal(d, seat), game.legal(s, seat));
        if (!s.open) { checks += 1; if (d.house[1] !== s.house[1]) moved += 1; if (s.peeked) assert.ok(!isJack(d.house), 'nach dem Nachsehen ist Blackjack ausgeschlossen'); }
      }
      assert.deepEqual(s, before, 'das Original bleibt unberührt');
    });
  }
  assert.ok(moved / checks > 0.97, `nur ${moved} von ${checks} neu gemischt`);
});

test('determinize verteilt gleichmäßig: Vor dem Nachsehen ist Blackjack möglich, danach nicht', () => {
  const rng = makeRng(8); const n = 6000; const share = (table) => { let ten = 0; for (let i = 0; i < n; i++) if (isJack(game.determinize(table.state, 0, rng).house)) ten += 1; return ten / n; };
  const table = rig(newTable(), ['S9 S8'], 'DA D7'); stake(table, 10, 'nachsehen');
  assert.ok(Math.abs(share(table) - 96 / 309) < 0.02, 'so oft wie Zehnerwerte unter den unbekannten Karten');
  flow(table);
  assert.equal(share(table), 0);
});

/* ------------------------------------------------------------------ */
/* Texte                                                                */
/* ------------------------------------------------------------------ */
test('Texte: beide Sprachen, kurze Tipps, stimmige Sätze mit „Du“', () => {
  const rng = makeRng(55); const long = { prompt: '', why: '' };
  const texts = (value, out = []) => { if (value && typeof value === 'object') { if ('de' in value) { assert.ok(value.de && value.en, JSON.stringify(value)); out.push(value); } else Object.values(value).forEach((v) => texts(v, out)); } return out; };
  for (let n = 0; n < 70; n++) {
    const table = newTable(1 + (n % 7), anyOptions(n), { seed: 900 + n });
    play(table, randomly(rng), (t, events) => {
      for (let seat = -1; seat < t.players; seat++) {
        const v = t.view(seat); const legal = t.auto() ? [] : t.legal(seat);
        if (v.tip) assert.ok(v.tip.de.length <= 112 && v.tip.en.length <= 112, `${v.tip.de.length}/${v.tip.en.length}: ${v.tip.de}`);
        if (v.prompt.de.length > long.prompt.length) long.prompt = v.prompt.de;
        const why = legal.filter((a) => a.id !== 'weiter').map((a) => game.explain(t.state, seat, a.id));
        why.forEach((w, i) => { assert.ok(w && w.de.length <= 90 && w.en.length <= 90, `Begründung für ${legal[i].id}: ${w?.de}`); if (w.de.length > long.why.length) long.why = w.de; });
        const { table: _, ...own } = v;
        for (const x of texts([own, legal, why, events])) {
          const de = seatNames(x.de, (i) => (i === seat ? 'Du' : 'Erna')); const en = seatNames(x.en, (i) => (i === seat ? 'You' : 'Erna'));
          assert.ok(!/undefined|NaN|\{s|\[object/.test(de + en), de);
          assert.ok(!/\bDu (ist|hat|deckt|zieht|geht|nimmt|gibt)\b|\b(für|und) Du\b/.test(de), de);
          assert.ok(!/\bYou (is|has|turns|takes|went|gives)\b/.test(en), en);
          assert.ok(!/\b1 Münzen|\b1 coins/.test(de + en), de);
          assert.ok(!/eine Ass|einer Ass|a ace|a 8\b/.test(de + en), de + en);
        }
      }
    });
  }
  assert.ok(long.prompt.length <= 105, `längster Prompt: ${long.prompt}`);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI spielt auf allen Stufen, mit allen Spielerzahlen und Hausregeln fehlerfrei', () => {
  const rng = makeRng(13); const warn = console.warn; const problems = [];
  console.warn = (...x) => problems.push(x.join(' '));
  try {
    let n = 0;
    for (const players of playerCounts(manifest)) for (const level of [1, 2, 3]) for (let k = 0; k < 4; k++) {
      n += 1;
      const table = newTable(players, anyOptions(n), { seed: n });
      play(table, (t, seat) => {
        const legal = t.legal(seat);
        const id = brain.choose({ seat, level, rng, legal, view: t.view(seat), game, options: t.options, sample: () => t.sample(seat, rng) });
        assert.ok(legal.length === 1 || legal.some((a) => a.id === id), `Stufe ${level} antwortet ${id}`);
        return think(t, seat, brain, level, rng);
      });
    }
  } finally { console.warn = warn; }
  assert.deepEqual(problems, []);
});

/**
 * Rechnet nach, welche Entscheidung mit zwei Karten die beste ist. Die Wahrscheinlichkeiten gelten für sechs
 * Kartenspiele ohne die offene Bankkarte und werden danach festgehalten. Das genügt für jede Lage.
 */
function odds(up, h17) {
  const left = { 1: 24, 10: 96 }; for (let v = 2; v <= 9; v++) left[v] = 24; left[up] -= 1;
  const p = (v) => left[v] / 311; const no = up === 1 ? 10 : up === 10 ? 1 : 0;
  const best = (sum, ace) => (ace && sum <= 11 ? sum + 10 : sum);
  const ends = {};
  (function bank(sum, ace, cards, q) {
    const t = best(sum, ace);
    if (cards > 1 && (t > 17 || (t === 17 && !(h17 && t !== sum)))) { const k = Math.min(t, 22); ends[k] = (ends[k] || 0) + q; return; }
    for (let v = 1; v <= 10; v++) if (cards > 1 || v !== no) bank(sum + v, ace || v === 1, cards + 1, q * (cards === 1 ? p(v) / (1 - (no ? p(no) : 0)) : p(v)));
  })(up, up === 1, 1, 1);
  const stand = (t) => { let w = ends[22] || 0; for (let k = 17; k <= 21; k++) w += (k < t ? 1 : k > t ? -1 : 0) * (ends[k] || 0); return w; };
  const memo = {}; const each = (fn) => { let e = 0; for (let v = 1; v <= 10; v++) e += p(v) * fn(v); return e; };
  const hit = (sum, ace) => (memo[`${sum}${ace}`] ??= each((v) => (sum + v > 21 ? -1 : play1(sum + v, ace || v === 1))));
  const play1 = (sum, ace) => (best(sum, ace) === 21 ? stand(21) : Math.max(stand(best(sum, ace)), hit(sum, ace)));
  const dbl = (sum, ace) => 2 * each((v) => (sum + v > 21 ? -1 : stand(best(sum + v, ace || v === 1))));
  const two = (v) => each((x) => (v === 1 ? stand(best(1 + x, true)) : Math.max(play1(v + x, x === 1), dbl(v + x, x === 1))));   // ein geteiltes Blatt
  const split = (v) => (v === 1 ? 2 * two(1) : 2 * two(v) + p(v) * 2 * (two(v) - Math.max(play1(2 * v, false), dbl(2 * v, false))));   // noch einmal teilen, wenn wieder v kommt (genähert)
  return { karte: (s, a) => hit(s, a), stehen: (s, a) => stand(best(s, a)), doppeln: dbl, teilen: split };
}

test('Stufe 3 spielt in jeder Lage die Entscheidung mit dem besten Erwartungswert', () => {
  const rng = makeRng(3); let checked = 0; let close = 0;
  const FACE = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', 'T'];
  for (const weich17 of [false, true]) for (const aufgeben of [false, true]) for (let up = 1; up <= 10; up++) {
    const ev = odds(up, weich17);
    for (let a = 1; a <= 10; a++) for (let b = a; b <= 10; b++) {
      if (a === 1 && b === 10) continue;                            // Blackjack
      const table = rig(newTable(1, { weich17, aufgeben }), [`S${FACE[a]} H${FACE[b]}`], `D${FACE[up]} D${up === 1 ? 5 : 7}`);
      stake(table, 10);
      const legal = ids(table); const id = think(table, 0, brain, 3, rng);
      const value = Object.fromEntries(legal.map((x) => [x, x === 'aufgeben' ? -0.5 : ev[x](x === 'teilen' ? a : a + b, a === 1)]));
      const top = Math.max(...Object.values(value));
      checked += 1;
      if (value[id] < top) close += 1;
      assert.ok(value[id] >= top - 0.02, `${FACE[a]}+${FACE[b]} gegen ${FACE[up]}${weich17 ? ' (Soft 17)' : ''}: ${id} ${value[id].toFixed(3)}, besser ${JSON.stringify(value)}`);
    }
  }
  assert.equal(checked, 2160);
  assert.ok(close / checked < 0.03, `${close} knappe Abweichungen`);
});

test('Stufe 3 zählt nur, was alle gesehen haben, und setzt dann etwas höher', () => {
  const rng = makeRng(3); const ask = (table) => think(table, 0, brain, 3, rng);
  assert.equal(ask(newTable()), 'setze:4');
  const rich = newTable(); const small = rich.state.stock.filter((c) => low([c]) >= 2 && low([c]) <= 6).slice(0, 40);
  rich.state.stock = rich.state.stock.filter((c) => !small.includes(c)); rich.state.out = small;
  assert.equal(ask(rich), 'setze:20', 'viele hohe Karten übrig');
  assert.match(game.explain(rich.state, 0, 'setze:20').de, /viele Zehnen und Asse/);
  const poor = newTable(); const big = poor.state.stock.filter((c) => low([c]) === 10).slice(0, 40);
  poor.state.stock = poor.state.stock.filter((c) => !big.includes(c)); poor.state.out = big;
  assert.equal(ask(poor), 'setze:2');
  assert.equal(ask(solo('ST S8', 'DA D7', '', [], { versicherung: true })), 'ohne');
});

test('Stufen 2 und 3 verlieren je gesetzter Münze deutlich weniger als Stufe 1', () => {
  const loss = (level) => {
    const rng = makeRng(17); let units = 0; let n = 0;
    for (let g = 0; n < 6000; g++) {
      const table = newTable(4, {}, { seed: 7000 + g, rounds: 3 });
      play(table, (t, seat) => { const legal = t.legal(seat); return legal.length === 1 ? legal[0].id : brain.choose({ seat, level, rng, legal, game, options: t.options, sample: () => t.sample(seat, rng) }); }, (t, events) => {
        const s = t.state; if (events.length && s.house.length && ((s.phase === 'setzen' && s.wait.length === 4) || (s.phase === 'fertig' && s.wait.length === 4))) s.delta.forEach((d, i) => { units += d / s.last[i]; n += 1; });
      });
    }
    return units / n;
  };
  const [one, two, three] = [1, 2, 3].map(loss);
  assert.ok(two > one + 0.03 && three > one + 0.03, `je Münze: Stufe 1 ${one.toFixed(3)}, Stufe 2 ${two.toFixed(3)}, Stufe 3 ${three.toFixed(3)}`);
});

/* ------------------------------------------------------------------ */
/* Stufe 4                                                              */
/* ------------------------------------------------------------------ */
test('Profi rechnet genau: Grundstrategie mit vollem Schlitten, und mit den Karten, die wirklich noch da sind', () => {
  const R = { ...game.tools.rules({}) }; const ask = (cards, bank, left, rules = R) => brain.exact(rules, false, left, bank, true)(cards, false); const best = (v, list = ['stehen', 'karte', 'doppeln']) => list.reduce((a, b) => (v[b] > v[a] ? b : a));
  const full = (d, ...out) => brain.fresh(d, out); for (const [cards, up, want] of [[[10, 6], 10, 'karte'], [[10, 2], 6, 'stehen'], [[6, 5], 6, 'doppeln'], [[1, 7], 9, 'karte'], [[1, 7], 6, 'doppeln'], [[10, 7], 1, 'stehen'], [[5, 4], 2, 'karte']]) { const v = ask(cards, [up], full(6, ...cards, up)); assert.equal(best(v), want, `${cards} gegen ${up}`); const s = brain.solver(R, false, full(6, ...cards, up), [up], true)(cards, false, 1); for (const id of ['stehen', 'karte', 'doppeln']) assert.ok(Math.abs(v[id] - s[id]) < 0.01, `${id} ${cards} gegen ${up}`); }
  const high = [0, 1, 0, 0, 0, 0, 2, 2, 3, 3, 14]; assert.equal(best(ask([10, 6], [10], high)), 'stehen', 'fast nur noch Bilder: 16 bleibt stehen'); const small = [0, 1, 5, 5, 5, 5, 1, 1, 0, 0, 3]; assert.equal(best(ask([10, 2], [6], small)), 'karte', 'fast nur noch Kleines: 12 zieht auch gegen die Sechs');
  const ends = ask([10, 6], [10], full(1, 10, 10, 6)).ende; assert.ok(Math.abs(kit.sum(ends) - 1) < 1e-9);
});
test('Profi versichert nur, wenn mehr als jede dritte Karte ein Bild ist', () => {
  const t = newTable(1, { versicherung: true }); rig(t, ['SK S9'], 'HA H5'); stake(t, 10, 'x'); assert.equal(t.state.phase, 'versichern'); assert.equal(think(t, 0, brain, 4, makeRng(1)), 'ohne'); const s = t.state; const small = s.stock.filter((c) => '23456'.includes(c[1])); s.stock = s.stock.filter((c) => !small.includes(c)); s.out.push(...small); assert.equal(think(t, 0, brain, 4, makeRng(1)), 'versichern');
});
test('Profi setzt nach Stand: im letzten Blatt klein, wer führt, und so, dass es zum Einholen reicht, wer zurückliegt', () => {
  const last = (mine) => { const t = newTable(3); const s = t.state; s.blatt = s.blaetter; s.coins = [100 + mine, 100, 90]; s.last = [4, 4, 4]; return Number(think(t, 0, brain, 4, makeRng(1)).split(':')[1]); }; assert.ok(last(30) <= 4, 'mit 30 vorn'); assert.equal(last(-17), 20, 'mit 17 zurück'); assert.ok(last(-7) >= 10, 'mit 7 zurück');
  const alone = newTable(1); assert.equal(think(alone, 0, brain, 4, makeRng(1)), 'setze:2', 'allein gegen die Bank zählt nur der Schnitt'); const s = alone.state; const few = s.stock.filter((c) => '23456'.includes(c[1])).slice(0, 70); s.stock = s.stock.filter((c) => !few.includes(c)); s.out.push(...few); assert.ok(Number(think(alone, 0, brain, 4, makeRng(1)).split(':')[1]) >= 10, 'nur mit guten Karten im Schlitten mehr');
});
test('Profi spielt in allen Spielarten und Hausregeln richtig zu Ende', () => {
  const rng = makeRng(9); const sets = [{}, { spielart: 'europa', versicherung: true, nurerster: true, teilen: 4, asse: 'nochmal' }, { spielart: 'offen', decks: 1, viele: 5, sieben: true }, { aufgeben: true, frueh: true, versicherung: true, weich17: true, decks: 2 }, { doppeln: 'immer', gleichstand: 'bank', auszahlung: '65', mischen: 'immer', paare: true, drei: true, asse: 'frei', teilen: 4 }, { doppeln: 'neun', zehnen: true, guthaben: 200, decks: 8 }];
  sets.forEach((o, i) => { for (const players of [1, 3 + (i % 3)]) { const t = newTable(players, o, { seed: 40 + i, rounds: 1 }); let n = 0; while (!t.over && n++ < 2000) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, brain, 4, rng, { ms: 200 }); assert.ok(t.legal(s).some((a) => a.id === id)); t.act(s, id); } assert.ok(t.over, JSON.stringify(o)); } });
});
