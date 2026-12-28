import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, playerCounts, clone, seatNames } from '../core/runtime.js';
import makeGame from '../packs/games/siebzehn-und-vier/game.js';
import makeBrain from '../packs/games/siebzehn-und-vier/ai.js';

const folder = new URL('../packs/games/siebzehn-und-vier/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);
const DECK = kit.buildDeck(manifest.deck);
const VALUE = { A: 11, K: 4, Q: 3, J: 2, T: 10, 9: 9, 8: 8, 7: 7 };
const total = (hand) => kit.sum(hand, (c) => VALUE[c[1]]);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
/** Tisch, an dem Sitz 0 zuerst die Bank hält. */
const newTable = (players = 2, options = {}, extra = {}) => new Table({ game, manifest, players, rounds: 1, seed: 3, dealer: 0, options, ...extra });
const ids = (table, seat) => table.legal(seat).map((a) => a.id);
const card = (face) => `${face}.0`;

/**
 * Legt fest, welche Karten kommen. hands: je Sitz die ersten zwei Karten ('SA ST'), draws: was danach gezogen wird.
 * Gegeben wird ab dem Nachbarn der Bank, die Bank zuletzt.
 */
function rig(table, hands, draws = '') {
  const s = table.state; const n = hands.length;
  const given = hands.map((h) => h.split(' ').map(card));
  const order = Array.from({ length: n }, (_, k) => (s.bank + 1 + k) % n);
  const next = [...order.map((i) => given[i][1]), ...draws.split(' ').filter(Boolean).map(card)];
  const first = order.map((i) => given[i][0]);
  const rest = DECK.filter((c) => !next.includes(c) && !first.includes(c));
  if (s.blind) { s.stock = [...rest, ...[...first, ...next].reverse()]; return table; }
  s.hands = given.map((h) => [h[0]]);
  s.stock = [...rest, ...next.reverse()];
  return table;
}
/** Führt alles aus, was der Tisch von selbst tut. until: bei dieser Phase anhalten. */
function flow(table, until) { const events = []; while (table.auto() && table.state.phase !== until) events.push(...table.runAuto()); return events; }
/** Alle setzen denselben Betrag, danach bekommt jeder die zweite Karte. */
function stake(table, n) { for (const s of table.turns().slice()) table.act(s, `setze:${n}`); return flow(table); }
const next = (table) => { for (const s of table.turns().slice()) table.act(s, 'weiter'); };
const worthOf = (table) => kit.sum(table.state.coins) - kit.sum(table.state.debt);

/** Spielt eine Partie. pick(table, sitz) liefert die Aktion, watch(table) läuft nach jedem Schritt. */
function play(table, pick, watch = () => {}) {
  for (let guard = 0; !table.over; guard++) {
    assert.ok(guard < 5000, 'die Partie endet nicht');
    let events = [];
    if (table.roundOver) table.nextRound();
    else if (table.auto()) events = table.runAuto();
    else { const seat = table.turns()[0]; events = table.act(seat, pick(table, seat)); }
    watch(table, events);
  }
  return table;
}
const randomly = (rng) => (table, seat) => rng.pick(ids(table, seat));

/* ------------------------------------------------------------------ */
/* Beschreibung und Regeltexte                                          */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig, Regeltexte liegen in beiden Sprachen vor', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(playerCounts(manifest), [2, 3, 4, 5, 6, 7]);
  for (const [lang, file] of Object.entries(manifest.rules)) {
    const text = await readFile(new URL(file, folder), 'utf8');
    const words = text.split(/\s+/).filter((w) => /\p{L}|\d/u.test(w)).length;
    assert.ok(words >= 180 && words <= 520, `${file}: ${words} Wörter`);
    assert.match(text, lang === 'de' ? /Spielmünzen/ : /toy coins/);
    assert.ok(!/[–—]| - |\||\]\(/.test(text), `${file}: nur Absätze, Überschriften, Listen und Fettdruck`);
  }
});

/* ------------------------------------------------------------------ */
/* Kartenwerte und Ablauf                                               */
/* ------------------------------------------------------------------ */
test('Kartenwerte: Ass 11, König 4, Dame 3, Bube 2, Zahlenkarten nach Zahl', () => {
  for (const [rank, value] of Object.entries(VALUE)) {
    const table = rig(newTable(), ['S7 S8', `H${rank} D7`]);
    assert.equal(table.view(1).score.left, value, rank);
  }
});

test('Ablauf: erst setzen, dann zweite Karte, dann reihum, zuletzt die Bank', () => {
  const table = rig(newTable(3), ['S9 S8', 'H7 H8', 'D7 D8'], 'CJ');
  assert.deepEqual(table.turns(), [1, 2], 'alle außer der Bank setzen');
  assert.deepEqual(ids(table, 0), []);
  assert.deepEqual(ids(table, 1), ['setze:1', 'setze:2', 'setze:5', 'setze:10']);
  assert.equal(table.state.hands[1].length, 1, 'beim Setzen kennt man nur die erste Karte');
  table.act(2, 'setze:5');
  assert.deepEqual(table.turns(), [1], 'die Reihenfolge beim Setzen ist egal');
  table.act(1, 'setze:2');
  flow(table);
  assert.deepEqual(table.turns(), [1]);
  assert.deepEqual(ids(table, 1), ['karte', 'genug']);
  assert.deepEqual(ids(table, 2), [], 'wer nicht dran ist, wartet');
  table.act(1, 'karte');
  assert.equal(total(table.state.hands[1]), 17);
  assert.deepEqual(table.turns(), [1], 'man darf mehrmals ziehen');
  table.act(1, 'genug');
  assert.deepEqual(table.turns(), [2]);
  table.act(2, 'genug');
  flow(table);
  assert.equal(table.state.phase, 'bank');
  assert.deepEqual(table.turns(), [0]);
});

test('Überkauft: Der Einsatz ist sofort weg, auch wenn die Bank sich danach überkauft', () => {
  const table = rig(newTable(3), ['S9 S7', 'HT H7', 'D9 D8'], 'C8 CT');
  stake(table, 5);
  table.act(1, 'karte');
  assert.equal(table.state.status[1], 'zuviel');
  assert.deepEqual(table.state.coins, [55, 45, 50], 'gezahlt wird sofort');
  assert.ok(table.view(2).zones.find((z) => z.id === 'hand1').cards.every((c) => c.face), 'überkaufte Karten liegen offen');
  flow(table);
  assert.deepEqual(table.turns(), [2]);
  table.act(2, 'genug');
  flow(table);
  table.act(0, 'karte');
  flow(table);
  assert.equal(total(table.state.hands[0]), 26);
  assert.deepEqual(table.state.coins, [50, 45, 55], 'die Bank zahlt nur, wer noch im Spiel ist');
});

test('Sind alle überkauft, muss die Bank nicht mehr ziehen', () => {
  const table = rig(newTable(), ['S7 S8', 'HT H9'], 'DT');
  stake(table, 2);
  table.act(1, 'karte');
  flow(table);
  assert.equal(table.state.phase, 'fertig');
  assert.equal(table.state.hands[0].length, 2);
  assert.deepEqual(table.state.coins, [52, 48]);
});

test('Näher an 21 gewinnt, Gleichstand gehört der Bank', () => {
  for (const [house, mine, change] of [['ST S8', 'HT H9', 5], ['ST S9', 'HT D9', -5], ['ST S9', 'H9 D9', -5]]) {
    const table = rig(newTable(), [house, mine]);
    stake(table, 5);
    table.act(1, 'genug');
    flow(table);
    table.act(0, 'genug');
    flow(table);
    assert.deepEqual(table.state.coins, [50 - change, 50 + change], `${mine} gegen ${house}`);
    assert.equal(table.state.phase, 'fertig');
  }
  assert.match(tied().view(1).prompt.de, /Gleichstand gehört der Bank/);
  function tied() { const t = rig(newTable(), ['ST S9', 'HT D9']); stake(t, 5); t.act(1, 'genug'); flow(t); t.act(0, 'genug'); flow(t); return t; }
});

test('Bank über 21 zahlt alle aus, die noch im Spiel sind', () => {
  const table = rig(newTable(4), ['ST S7', 'HT H7', 'D9 D8', 'CK CQ'], 'HA');
  stake(table, 10);
  for (const s of [1, 2, 3]) table.act(s, 'genug');
  flow(table);
  table.act(0, 'karte');
  assert.equal(table.state.phase, 'zieht', 'kurz warten, dann kommt die Karte');
  assert.equal(table.state.hands[0].length, 2);
  flow(table);
  assert.equal(total(table.state.hands[0]), 28);
  assert.deepEqual(table.state.coins, [20, 60, 60, 60], 'auch 7 Punkte reichen dann');
});

test('Genau 21: sofort offen, bleibt von selbst stehen, nur 21 der Bank schlägt es', () => {
  const table = rig(newTable(3), ['ST S8', 'HT H9', 'D9 D8'], 'CJ');
  stake(table, 5);
  const events = table.act(1, 'karte');
  assert.equal(table.state.status[1], 'ein');
  assert.ok(events.some((e) => e.type === 'bonus' && e.seat === 1));
  assert.ok(table.view(0).seats[1].badges.some((b) => b.text === '21!'));
  flow(table);
  assert.deepEqual(table.turns(), [2], 'ohne Rückfrage geht es weiter');
  table.act(2, 'genug');
  flow(table);
  table.act(0, 'genug');
  flow(table);
  assert.deepEqual(table.state.delta, [0, 5, -5]);

  const tie = rig(newTable(), ['ST SA', 'HT HA']);
  stake(tie, 5);
  assert.equal(tie.state.phase, 'fertig', 'niemand muss mehr etwas entscheiden');
  assert.deepEqual(tie.state.coins, [55, 45], '21 gegen 21 gehört der Bank');
});

/* ------------------------------------------------------------------ */
/* Zwei Asse                                                            */
/* ------------------------------------------------------------------ */
test('Feuer gewinnt sofort und zahlt je nach Hausregel mehr', () => {
  for (const feuer of [1, 2, 3]) {
    const table = rig(newTable(3, { feuer }), ['SA HA', 'CA DA', 'D9 D8']);
    stake(table, 5);
    assert.equal(table.state.status[1], 'feuer');
    assert.deepEqual(table.state.coins, [50 - 5 * feuer, 50 + 5 * feuer, 50]);
    assert.deepEqual(table.turns(), [2], 'die Übrigen spielen weiter');
    table.act(2, 'genug');
    flow(table);
    assert.deepEqual(table.state.coins, [55 - 5 * feuer, 50 + 5 * feuer, 45], 'bezahltes Feuer bleibt bezahlt, auch wenn die Bank selbst Feuer hat');
  }
});

test('Feuer gibt es nur mit den ersten zwei Karten', () => {
  const table = rig(newTable(), ['S7 S8', 'HA HJ'], 'DA');
  stake(table, 5);
  table.act(1, 'karte');
  assert.equal(table.state.status[1], 'zuviel');
  assert.deepEqual(table.state.coins, [55, 45]);
});

test('Feuer der Bank schlägt sogar 21 und kassiert einfach', () => {
  const table = rig(newTable(3), ['SA HA', 'CT CA', 'D9 DT']);
  stake(table, 5);
  table.act(2, 'genug');
  flow(table);
  assert.equal(table.state.phase, 'fertig');
  assert.deepEqual(table.state.coins, [60, 45, 45]);
});

/* ------------------------------------------------------------------ */
/* Einsätze, Münzen, Bank                                               */
/* ------------------------------------------------------------------ */
test('Einsätze sind durch das eigene Guthaben und die Bank begrenzt', () => {
  const table = newTable(3);
  table.state.coins = [50, 7, 50];
  assert.deepEqual(ids(table, 1), ['setze:1', 'setze:2', 'setze:5']);
  table.state.coins = [9, 50, 50];
  assert.deepEqual(ids(table, 1), ['setze:1', 'setze:2'], 'die Bank kann nur zweimal 4 decken');
  assert.match(table.legal(1)[0].group.de, /deckt je 4/);
  assert.throws(() => table.act(1, 'setze:10'), /illegal/);
  assert.deepEqual(ids(newTable(2, { guthaben: 100 }), 1), ['setze:2', 'setze:5', 'setze:10', 'setze:20']);
  assert.deepEqual(ids(newTable(2, { guthaben: 20 }), 1), ['setze:1', 'setze:2', 'setze:5']);
});

test('Nullsumme: Münzen wandern nur zwischen den Spielern, Nachschub zählt als Minus', () => {
  const rng = makeRng(21); let refills = 0;
  for (let n = 0; n < 60; n++) {
    const players = 2 + (n % 6); const guthaben = [20, 50, 100][n % 3];
    const table = newTable(players, { guthaben, bank: n % 2 ? 'bleibt' : 'reihum', feuer: 1 + (n % 3) }, { rounds: 3, seed: n });
    let sum = 0;
    play(table, randomly(rng), (t) => {
      assert.equal(worthOf(t), players * guthaben);
      if (t.state.phase === 'setzen') for (let s = 0; s < players; s++) assert.ok(t.state.coins[s] > 0, 'wer mitspielt, hat Münzen');
      if (t.roundOver) { assert.equal(kit.sum(t.result.points), 0); sum += 1; }
    });
    assert.equal(sum, 3);
    assert.deepEqual(table.totals, table.state.coins.map((c, i) => c - table.state.debt[i] - guthaben), 'Gesamt ist genau der Gewinn seit Beginn');
    refills += kit.sum(table.state.debt) > 0 ? 1 : 0;
  }
  assert.ok(refills > 3, 'der Nachschub kam auch wirklich vor');
});

test('Pleite: Der Tisch legt nach, man spielt weiter, am Ende zählt es als Minus', () => {
  const table = rig(newTable(2), ['ST S9', 'HT H7']);
  table.state.coins = [90, 10];
  stake(table, 10);
  table.act(1, 'genug');
  flow(table);
  table.act(0, 'genug');
  flow(table);
  assert.deepEqual(table.state.coins, [100, 0]);
  next(table);
  assert.deepEqual(table.state.coins, [100, 20]);
  assert.deepEqual(table.state.debt, [0, 20]);
  assert.equal(table.state.bank, 1);
  assert.ok(ids(table, 0).length > 1, 'auch gegen die frisch gefüllte Bank lässt sich setzen');
  assert.ok(table.view(1).facts.some((f) => f.label.de === 'Nachschub'));

  const poor = newTable(7);
  poor.state.coins = [5, 5, 5, 5, 5, 5, 320]; poor.state.next = 1; poor.state.phase = 'fertig'; poor.state.wait = [0, 1, 2, 3, 4, 5, 6];
  next(poor);
  assert.equal(poor.state.coins[1], 25, 'die Bank muss jeden kleinsten Einsatz decken können');
  assert.equal(poor.state.coins[2], 5, 'mit fünf Münzen spielt man noch ohne Nachschub');
  for (const s of poor.turns()) assert.ok(ids(poor, s).includes('setze:1'));
});

test('Die Bank wandert reihum, jeder hält sie je Runde gleich oft', () => {
  const rng = makeRng(4);
  for (const players of playerCounts(manifest)) {
    const table = newTable(players, {}, { rounds: 2, dealer: players - 1, seed: players });
    const seen = [[], []];
    play(table, randomly(rng), (t) => { if (t.state.phase === 'geben') seen[t.round - 1].push(t.state.bank); });
    for (const list of seen) {
      assert.ok(list.length >= 5 && list.length <= 8, `${list.length} Blätter`);
      for (let s = 0; s < players; s++) assert.equal(list.filter((b) => b === s).length, list.length / players);
      list.forEach((b, i) => { if (i) assert.equal(b, (list[i - 1] + 1) % players); });
    }
  }
});

test('Hausregel: Die Bank bleibt, bis sie verliert, dann bekommt sie der größte Gewinner', () => {
  const table = rig(newTable(3, { bank: 'bleibt' }), ['ST S9', 'HT H7', 'D9 D8']);
  stake(table, 5);
  table.act(1, 'genug'); table.act(2, 'genug'); flow(table); table.act(0, 'genug'); flow(table);
  assert.equal(table.state.next, 0);
  next(table);
  assert.equal(table.state.bank, 0);
  rig(table, ['ST S7', 'HT H8', 'DT D9']);
  table.act(1, 'setze:2'); table.act(2, 'setze:10'); flow(table);
  table.act(1, 'genug'); table.act(2, 'genug'); flow(table); table.act(0, 'genug'); flow(table);
  next(table);
  assert.equal(table.state.bank, 2);
});

test('Blind setzen: Die Karten kommen erst nach dem Einsatz', () => {
  const table = rig(newTable(3, { blind: true }), ['S9 S8', 'H7 H8', 'D7 D8']);
  for (const s of [-1, 0, 1, 2]) { const v = table.view(s); assert.equal(v.score, null); assert.ok(v.zones.filter((z) => z.kind === 'hand').every((z) => !z.cards.length)); }
  stake(table, 5);
  assert.deepEqual(table.state.hands, [['S9.0', 'S8.0'], ['H7.0', 'H8.0'], ['D7.0', 'D8.0']]);
});

test('Ergebnis: Punkte sind der Gewinn der Runde, Guthaben gehen in die nächste Runde mit', () => {
  const rng = makeRng(9);
  const table = newTable(4, {}, { rounds: 2, seed: 12 });
  let coins = null;
  while (!table.roundOver) { if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, rng.pick(ids(table, s))); } }
  const r = table.result; const top = Math.max(...r.points);
  assert.deepEqual(r.winners, r.points.map((_, i) => i).filter((i) => r.points[i] > 0));
  assert.ok(r.title.de && r.title.en && r.lines.every((l) => l.label.de && l.label.en));
  coins = table.state.coins.slice();
  table.nextRound();
  assert.equal(table.state.blatt, 1);
  table.state.coins.forEach((c, i) => assert.equal(c - table.state.debt[i], coins[i] - r.carry.debt[i]));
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
/** Alle Karten, die ein Sitz laut Regel kennen darf. */
const allowed = (s, seat) => new Set(s.hands.flatMap((h, i) => (i === seat || s.open[i] ? h : [])));

test('Aufdecken verrät nichts zu früh', () => {
  const rng = makeRng(77); let hiddenStanding = 0;
  for (let n = 0; n < 40; n++) {
    const table = newTable(2 + (n % 6), { blind: n % 5 === 0 }, { seed: 100 + n });
    play(table, randomly(rng), (t, events) => {
      const s = t.state;
      // Offen liegt nur, was überkauft ist, genau 21 oder Feuer hat, und die Bank erst, wenn alle fertig sind.
      if (['spiel', 'pause', 'geben', 'setzen', 'decken'].includes(s.phase)) {
        assert.equal(s.open[s.bank], false, `Bank offen in ${s.phase}`);
        s.open.forEach((o, i) => { if (o) assert.ok(['zuviel', 'ein', 'feuer'].includes(s.status[i])); });
      }
      if (s.phase === 'bank' || s.phase === 'zieht') s.hands.forEach((_, i) => { if (s.status[i] === 'steht') { hiddenStanding += 1; assert.equal(s.open[i], false, 'wer steht, bleibt bis zur Abrechnung verdeckt'); } });
      for (let seat = -1; seat < s.hands.length; seat++) {
        const known = allowed(s, seat); const text = JSON.stringify(t.view(seat));
        for (const c of DECK) if (!known.has(c)) assert.ok(!text.includes(c), `Sitz ${seat} sieht ${c} in ${s.phase}`);
        const all = t.view(seat).zones.flatMap((z) => z.cards.map((c) => c.id));
        assert.equal(new Set(all).size, all.length);
      }
      for (const e of events) {                                    // Ereignisse sehen alle: keine Karten, keine verdeckten Summen
        const said = JSON.stringify(e.text || '');
        assert.ok(!/Herz|Karo|Pik|Kreuz|[CSHD][7-9TJQKA]\.0/.test(said), said);
      }
    });
  }
  assert.ok(hiddenStanding > 50);
});

test('determinize: gleiche Ansicht, vollständiges Blatt, passt zu allem Bekannten', () => {
  const rng = makeRng(31); let moved = 0; let checks = 0;
  for (let n = 0; n < 40; n++) {
    const table = newTable(2 + (n % 6), {}, { seed: 500 + n });
    play(table, randomly(rng), (t) => {
      if (t.roundOver || rng() < 0.5) return;
      const s = t.state; const before = clone(s);
      for (let seat = -1; seat < s.hands.length; seat++) {
        const d = game.determinize(s, seat, () => rng());
        assert.deepEqual(d.hands.flat().concat(d.stock).sort(), DECK.slice().sort(), 'jede Karte genau einmal');
        assert.deepEqual(game.view(d, seat), game.view(s, seat));
        assert.deepEqual(game.legal(d, seat), game.legal(s, seat));
        s.hands.forEach((h, i) => {
          assert.equal(d.hands[i].length, h.length);
          if (i === seat || s.open[i]) assert.deepEqual(d.hands[i], h);
          else if (s.status[i] === 'steht' || s.status[i] === 'dran') { checks += 1; assert.ok(total(d.hands[i]) < 21, 'wer steht, hat höchstens 20'); if (JSON.stringify(d.hands[i]) !== JSON.stringify(h)) moved += 1; }
        });
      }
      assert.deepEqual(s, before, 'das Original bleibt unberührt');
    });
  }
  assert.ok(moved / checks > 0.95, `nur ${moved} von ${checks} neu verteilt`);
});

test('determinize verteilt gleichmäßig: Die echte Karte ist nicht wahrscheinlicher als andere', () => {
  const table = rig(newTable(3), ['S9 S8', 'H7 H8', 'D7 D8']);
  stake(table, 5);
  table.act(1, 'genug');                                            // Sitz 1 steht, Sitz 2 denkt nach
  const rng = makeRng(8); const n = 6000; let same = 0;
  for (let i = 0; i < n; i++) if (game.determinize(table.state, 2, rng).hands[1][0] === 'H7.0') same += 1;
  assert.ok(Math.abs(same / n - 1 / 30) < 0.012, `echte Karte in ${(same / n * 100).toFixed(1)} % statt etwa 3,3 %`);
});

/* ------------------------------------------------------------------ */
/* Texte                                                                */
/* ------------------------------------------------------------------ */
test('Texte: beide Sprachen, kurze Tipps, stimmige Sätze mit „Du“', () => {
  const rng = makeRng(55);
  const texts = (value, out = []) => { if (value && typeof value === 'object') { if ('de' in value) { assert.ok(value.de && value.en, JSON.stringify(value)); out.push(value); } else Object.values(value).forEach((v) => texts(v, out)); } return out; };
  for (let n = 0; n < 40; n++) {
    const table = newTable(2 + (n % 6), { blind: n % 4 === 0, guthaben: [20, 50, 100][n % 3] }, { seed: 900 + n });
    play(table, randomly(rng), (t, events) => {
      for (let seat = -1; seat < t.players; seat++) {
        const v = t.view(seat); const legal = t.auto() ? [] : t.legal(seat);
        if (v.tip) assert.ok(v.tip.de.length <= 110 && v.tip.en.length <= 110, `${v.tip.de.length}: ${v.tip.de}`);
        const why = legal.filter((a) => a.id !== 'weiter').map((a) => game.explain(t.state, seat, a.id));
        why.forEach((w) => assert.ok(w && w.de.length < 90, 'Tipp ohne Begründung'));
        const { table: _, ...own } = v;
        for (const x of texts([own, legal, why, events])) {
          const de = seatNames(x.de, (i) => (i === seat ? 'Du' : 'Erna')); const en = seatNames(x.en, (i) => (i === seat ? 'You' : 'Erna'));
          assert.ok(!/undefined|NaN|\{s/.test(de + en), de);
          assert.ok(!/\bDu (ist|hat|deckt|zieht|geht|nimmt|hält|spielt)\b/.test(de), de);
          assert.ok(!/\bYou (is|has|turns|takes|went)\b/.test(en), en);
          assert.ok(!/\b1 Münzen|\b1 coins/.test(de + en), de);
        }
      }
    });
  }
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI spielt auf allen Stufen, mit allen Spielerzahlen und Hausregeln fehlerfrei', () => {
  const rng = makeRng(13); const warn = console.warn; const problems = [];
  console.warn = (...x) => problems.push(x.join(' '));
  try {
    let n = 0;
    for (const players of playerCounts(manifest)) for (const level of [1, 2, 3]) for (const blind of [false, true]) {
      n += 1;
      const table = newTable(players, { blind, guthaben: [20, 50, 100][n % 3], feuer: 1 + (n % 3), bank: n % 2 ? 'bleibt' : 'reihum' }, { seed: n });
      play(table, (t, seat) => {
        const legal = t.legal(seat);
        const id = brain.choose({ seat, level, rng, legal, view: t.view(seat), game, options: t.options, sample: () => t.sample(seat, rng) });
        assert.ok(legal.length === 1 || legal.some((a) => a.id === id), `Stufe ${level} antwortet ${id}`);
        return think(t, seat, brain, level, rng);
      });
      assert.ok(table.over);
    }
  } finally { console.warn = warn; }
  assert.deepEqual(problems, []);
});

test('Stufe 3 rechnet: setzt auf ein Ass hoch, auf einen König klein, zieht und steht vernünftig', () => {
  const rng = makeRng(3); const ask = (table, seat) => think(table, seat, brain, 3, rng);
  const bets = (first) => { const t = rig(newTable(), ['S7 S8', `${first} D9`]); return kit.sum(Array.from({ length: 60 }, () => Number(ask(t, 1).split(':')[1]))) / 60; };
  assert.ok(bets('HA') > 7, 'Ass'); assert.ok(bets('HK') < 2, 'König');

  const mine = (hand) => { const t = rig(newTable(), ['S7 S8', hand]); stake(t, 5); return ask(t, 1); };
  assert.equal(mine('H8 HK'), 'karte'); assert.equal(mine('HT D9'), 'genug'); assert.equal(mine('HK HQ'), 'karte');

  // Als Bank: gegen offene 21 hilft Stehenbleiben nicht, gegen verdeckte Blätter schon.
  const bank = (other, draws, act) => { const t = rig(newTable(), ['ST S8', other], draws); stake(t, 10); act(t); flow(t); assert.equal(t.state.phase, 'bank'); return ask(t, 0); };
  assert.equal(bank('HT H9', 'DJ', (t) => t.act(1, 'karte')), 'karte');
  assert.equal(bank('HT H9', '', (t) => t.act(1, 'genug')), 'genug');
});

test('Höhere Stufen schneiden über viele Blätter besser ab', () => {
  const rng = makeRng(17);
  for (const [strong, weak] of [[2, 1], [3, 1]]) {
    let gain = 0;
    for (let n = 0; n < 250; n++) {                                 // 1500 Blätter, Plätze abwechselnd
      const table = newTable(2, {}, { seed: 7000 + n, dealer: n % 2 });
      const level = (seat) => ((seat + (n >> 1)) % 2 ? strong : weak);
      play(table, (t, seat) => think(t, seat, brain, level(seat), rng));
      table.totals.forEach((p, s) => { if (level(s) === strong) gain += p; });
    }
    assert.ok(gain > 0, `Stufe ${strong} gegen ${weak}: ${gain} Münzen`);
  }
});

/* ------------------------------------------------------------------ */
/* Stufe 4: mit fester Zahl gedachter Blätter, damit nichts an der Rechenzeit hängt */
/* ------------------------------------------------------------------ */
const profi = makeBrain(kit, { welten: 1500, zeit: 1e6 });
test('Profi: zieht, solange es lohnt, hört rechtzeitig auf und rechnet als Bank mit den Einsätzen', () => {
  const rng = makeRng(5); const ask = (t, s) => think(t, s, profi, 4, rng, { ms: 1e6 });
  const at = (hand) => { const t = rig(newTable(2), ['S7 H8', hand]); for (const s of t.turns().slice()) t.act(s, 'setze:2'); while (t.auto()) t.runAuto(); return t; };
  assert.equal(ask(at('S9 D9'), 1), 'genug'); assert.equal(ask(at('SK D7'), 1), 'karte', '11: überkaufen geht nur mit einem Ass kaum'); assert.equal(ask(at('ST DK'), 1), 'genug'); assert.equal(ask(at('SQ D9'), 1), 'karte');
  const bank = (hand, big) => { const t = newTable(3, {}, { dealer: 0 }); const s = t.state; s.hands = [hand.split(' ').map(card), ['ST.0', 'SK.0', 'S2.0'].slice(0, 2), ['HT.0', 'H9.0']]; s.phase = 'bank'; s.status = ['bank', 'steht', big ? 'ein' : 'zuviel']; s.open = [true, false, true]; s.stakes = [0, 2, 10]; s.first = [0, 2, 10]; if (big) s.hands[2] = ['HT.0', 'H9.0', 'HJ.0']; s.stock = DECK.filter((c) => !s.hands.flat().includes(c)); return t; };
  assert.equal(ask(bank('C9 C8', false), 0), 'genug', 'gegen ein kleines Blatt genügt 17'); assert.equal(ask(bank('CK C7 CQ', true), 0), 'karte', 'zehn Münzen liegen offen bei 21, zwei sind noch zu holen');
});
test('Profi: setzt auf Ass und Zehn hoch, auf Kleines klein, und wer im letzten Blatt weit vorn liegt, riskiert nichts', () => {
  const rng = makeRng(6); const bet = (face, change = () => {}) => { const t = rig(newTable(3), ['S7 H8', `${face} D9`, 'H7 C8']); change(t.state); return Number(think(t, 1, profi, 4, rng, { ms: 1e6 }).split(':')[1]); }; assert.ok(bet('SA') >= 5); assert.ok(bet('S8') <= bet('SA'));
  const end = (mine) => (s) => { s.blatt = s.blaetter; s.coins = [50, 50 + mine, 50 - mine]; }; assert.ok(bet('S8', end(25)) <= 2, 'weit vorn'); assert.equal(bet('SA', end(-9)), 10, 'mit neun zurück und einem Ass');
});
test('Profi: spielt mit allen Hausregeln und Spielerzahlen zu Ende', () => {
  const quick = makeBrain(kit, { welten: 60, zeit: 1e6 }); const rng = makeRng(7); const sets = [{}, { karten: '52z', ass: 'einself', fuenf: 1, sieben: 3, kaufen: 'immer' }, { ganzebank: true, blind: true, gleichstand: 'zurueck', bank: 'feuer', feuerbank: true, feuer: 3 }, { regelbank: true, einundzwanzig: 'doppelt', kaufen: 'einmal', bank: 'fest', karten: '52', guthaben: 100 }, { bank: 'bleibt', einundzwanzig: 'sofort', guthaben: 20 }];
  sets.forEach((o, i) => { const t = newTable([3, 5, 2, 7, 4][i], o, { seed: 60 + i }); let n = 0; while (!t.over && n++ < 3000) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(s).some((a) => a.id === id)); t.act(s, id); } assert.ok(t.over, JSON.stringify(o)); });
});
