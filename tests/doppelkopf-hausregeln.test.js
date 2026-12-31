/*
 * Doppelkopf: alle Hausregeln, einzeln in gebauten Lagen und gemischt in ganzen Partien.
 * Aufruf: node --test tests/doppelkopf-hausregeln.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, defaultOptions, cleanOptions, playerCounts, roundChoices, think } from '../core/runtime.js';

const folder = new URL('../packs/games/doppelkopf/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = (await import(new URL('game.js', folder).href)).default(kit);
const brain = (await import(new URL('ai.js', folder).href)).default(kit);

// think() fängt Fehler der KI ab und spielt dann irgendetwas. Hier sollen sie auffallen.
console.warn = (...args) => { throw args.find((x) => x instanceof Error) || new Error(args.join(' ')); };

/* ------------------------------------------------------------------ */
/* Helfer                                                               */
/* ------------------------------------------------------------------ */
const SEATS = [0, 1, 2, 3];
const events = [];
const ctx = (seed = 1) => ({ rng: makeRng(seed), emit: (e) => events.push(e) });
const said = () => events.filter((e) => e.type === 'say' || e.type === 'bonus').map((e) => e.text.de);
const setup = (options = {}, extra = {}) => {
  events.length = 0;
  return game.setup({ players: 4, options: { ...defaultOptions(manifest), ...options }, dealer: 3, round: 1, rounds: 8, carry: null, rng: makeRng(1), manifest, emit: (e) => events.push(e), ...extra });
};
/** Blätter als Text in Karten-IDs. */
const cards = (hands) => { const used = {}; return hands.map((h) => h.split(' ').filter(Boolean).map((f) => { used[f] = (used[f] ?? -1) + 1; return `${f}.${used[f]}`; })); };
/** Füllt vorgegebene Karten mit dem Rest des Blatts auf je zwölf auf. ban: Karten, die ein Sitz nicht bekommen soll. */
function full(fixed, { ban = () => false, seed = 5 } = {}) {
  const deck = kit.shuffle(kit.buildDeck(manifest.deck), makeRng(seed));
  const take = (f) => deck.splice(deck.findIndex((c) => kit.face(c) === f), 1)[0];
  const hands = fixed.map((h) => h.split(' ').filter(Boolean).map(take));
  const order = SEATS.slice().sort((a, b) => Number(!deck.some((c) => ban(b, c))) - Number(!deck.some((c) => ban(a, c))) || 0).reverse();
  for (const s of order) for (let i = 0; hands[s].length < 12;) { if (i >= deck.length) throw new Error('Blatt geht nicht auf'); if (ban(s, deck[i])) i++; else hands[s].push(deck.splice(i, 1)[0]); }
  return hands;
}
/** Laufendes Spiel mit vorgegebenen Händen. Sitz 0 spielt aus. */
function playing(hands, options, type = { type: 'normal' }, size) {
  const state = setup(options);
  events.length = 0;
  Object.assign(state, { hands: cards(hands), phase: 'play', game: type, bids: ['gesund', 'gesund', 'gesund', 'gesund'], turn: 0 });
  state.size = size ?? state.hands[0].length;
  return state;
}
function act(state, seat, id, c = ctx()) {
  assert.ok(game.legal(state, seat).some((a) => a.id === id), `${id} ist für Sitz ${seat} erlaubt: ${game.legal(state, seat).map((a) => a.id).join(' ')}`);
  game.apply(state, seat, id, c);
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
/** Meldet reihum. */
const bids = (state, list) => { for (const b of list) act(state, state.turn, b); return state; };
const types = (state) => state.bonus.map((b) => b.type);
const settle = (eyesRe, { re = -1, kontra = -1, bonus = [], solo = null, tricksRe, tricksKontra, ...rest } = {}) => {
  const call = (l) => (l < 0 ? null : { level: l, late: false });
  return game.settle({
    eyes: { re: eyesRe, kontra: 240 - eyesRe }, tricks: { re: tricksRe ?? (eyesRe === 0 ? 0 : 6), kontra: tricksKontra ?? (eyesRe === 240 ? 0 : 6) },
    calls: { re: call(re), kontra: call(kontra) }, bonus, solo, bock: false, ...rest,
  });
};
/** Fertiges Spiel mit vorgegebenem Endstand. Sitz 0 und 2 hatten die Kreuz-Damen. */
function finished(eyes, options, change = {}) {
  const s = playing(['', '', '', ''], options, { type: 'normal' }, 12);
  s.log = [0, 2].map((seat, i) => ({ seat, card: `CQ.${i}` }));
  Object.assign(s, { phase: 'end', eyes, tricks: [3, 3, 3, 3] }, change);
  return game.result(s);
}

/* ------------------------------------------------------------------ */
/* Paket                                                                */
/* ------------------------------------------------------------------ */
test('paket.json: gültig, alte Vorgaben unverändert, neue Regeln aus', () => {
  assert.deepEqual(validateManifest(manifest), []);
  const old = { neunen: true, dullen: true, zweiteDulle: false, schweinchen: false, karlchen: true, bock: false };
  const today = { bockherz: true, bocknull: true, schwarzesau: 'aus', schweinwann: 'gleich', schmeissanlass: 'wenig', armuttausch: 'frei', klaerfrist: 3, soloaufspiel: 'vorhand', mischsolo: 'aus', solodullen: true, gegenalte: true, ansagewert: 2, fristen: 'ddv', bockstapel: 'hinten' };
  for (const o of manifest.options) assert.equal(o.default, { ...old, ...today }[o.id] ?? false, o.id);
  assert.deepEqual(roundChoices(manifest, 4), { default: 4, choices: [4, 8, 12, 24] });
  assert.deepEqual(playerCounts(manifest), [4, 5]);
});

/* ------------------------------------------------------------------ */
/* Armut                                                                */
/* ------------------------------------------------------------------ */
const POOR = 'DJ HQ D9 CA CK C9 SA SK S9 HA HK H9';
const rich = () => full([POOR, '', '', ''], { seed: 3 });

test('Armut: drei Trümpfe hinlegen, reihum fragen, tauschen, Parteien stehen fest', () => {
  const s = setup({ armut: true });
  s.hands = rich();
  const trumps = s.hands[0].slice(0, 3);
  bids(s, ['armut', 'gesund', 'gesund', 'gesund']);
  assert.equal(s.phase, 'armut-legen');
  assert.ok(said().includes('Armut!'));
  act(s, 0, 'hinlegen');
  assert.deepEqual(s.armut.cards.slice().sort(), trumps.slice().sort());
  // Die drei Karten liegen verdeckt in der Mitte, nur ihr Besitzer sieht sie
  const zone = (seat) => game.view(s, seat).zones.find((z) => z.id === 'armut').cards.map((c) => c.face);
  assert.deepEqual(zone(1), [null, null, null]);
  assert.deepEqual(zone(-1), [null, null, null]);
  assert.deepEqual(zone(0).sort(), ['D9', 'DJ', 'HQ']);
  assert.equal(game.view(s, 1).seats[0].cards, 9);
  act(s, 1, 'ablehnen');
  assert.equal(game.turn(s), 2);
  act(s, 2, 'nehmen');
  assert.equal(s.hands[2].length, 15);
  assert.equal(s.hands[0].length, 9);
  const back = s.hands[2].filter((c) => !trumps.includes(c) && c[0] !== 'D' && !'QJ'.includes(c[1]) && c.slice(0, 2) !== 'HT').slice(0, 2).concat(trumps[0]);
  for (const c of back) act(s, 2, `wahl:${c}`);
  assert.equal(JSON.stringify(game.view(s, 1)).includes(back[0]), false, 'Die Auswahl bleibt geheim');
  act(s, 2, 'zurueckgeben');
  assert.equal(said().at(-1), 'Ein Trumpf zurück');
  assert.equal(s.game.trumps, 1);
  assert.deepEqual(s.hands.map((h) => h.length), [12, 12, 12, 12]);
  assert.equal(s.phase, 'play');
  assert.equal(game.turn(s), 0, 'Es spielt aus, wer links vom Geber sitzt');
  const badges = game.view(s, 3).seats.map((x) => x.badges.map((b) => b.text.de));
  assert.ok(badges[0].includes('Re') && badges[2].includes('Re') && badges[1].includes('Kontra') && badges[3].includes('Kontra'));
  s.phase = 'end'; s.eyes = [60, 40, 90, 50];
  assert.deepEqual(game.result(s).points, [1, -1, 1, -1]);
});

test('Armut: Mit weniger als drei Trümpfen wird Fehl dazugelegt', () => {
  const s = setup({ armut: true });
  s.hands = full(['DJ CA CK C9 SA SK S9 ST HA HK H9 CT', '', '', '']);
  bids(s, ['armut', 'gesund', 'gesund', 'gesund']);
  assert.ok(!game.legal(s, 0).some((a) => a.id === 'hinlegen'));
  assert.ok(!game.legal(s, 0).some((a) => a.card && kit.face(a.card) === 'DJ'), 'Der Trumpf geht immer mit');
  const c9 = s.hands[0].find((c) => kit.face(c) === 'C9');
  const s9 = s.hands[0].find((c) => kit.face(c) === 'S9');
  act(s, 0, `wahl:${c9}`); act(s, 0, `wahl:${s9}`);
  assert.deepEqual(game.legal(s, 0).filter((a) => a.card).map((a) => a.selected), [true, true]);
  act(s, 0, `wahl:${c9}`); act(s, 0, `wahl:${c9}`);
  act(s, 0, 'hinlegen');
  assert.deepEqual(s.armut.cards.map(kit.face).sort(), ['C9', 'DJ', 'S9']);
});

test('Armut: Nimmt niemand, gibt derselbe Geber neu. Solo geht vor Armut, Armut vor Hochzeit', () => {
  const s = setup({ armut: true });
  s.hands = rich();
  const before = s.hands.flat().sort();
  bids(s, ['armut', 'gesund', 'gesund', 'gesund']);
  act(s, 0, 'hinlegen');
  for (const seat of [1, 2, 3]) act(s, seat, 'ablehnen');
  assert.equal(s.phase, 'vorbehalt');
  assert.deepEqual([s.dealer, s.turn, s.game, s.armut], [3, 0, null, null]);
  assert.deepEqual(s.hands.flat().sort(), before);
  assert.ok(events.some((e) => e.type === 'deal'));

  const a = setup({ armut: true });
  a.hands = full([POOR, 'CQ CQ', '', '']);
  bids(a, ['armut', 'hochzeit', 'gesund', 'gesund']);
  assert.equal(a.game.type, 'armut');
  assert.equal(a.bids[1], 'vorbehalt');
  const b = setup({ armut: true });
  b.hands = rich();
  bids(b, ['armut', 'gesund', 'solo', 'solo:N', 'gesund']);
  assert.deepEqual(b.game, { type: 'solo', solo: 'N', seat: 2 });
  const c = setup({ armut: true });
  c.hands = full(['DJ HQ D9 DA CA CK', '', '', '']);
  assert.ok(!game.legal(c, 0).some((x) => x.id === 'armut'), 'Vier Trümpfe sind keine Armut');
});

test('Armut: Wer mitgespielt hat, kennt die getauschten Karten, die anderen nur die Zahl der Trümpfe', () => {
  const rng = makeRng(9);
  const s = setup({ armut: true });
  s.hands = rich();
  bids(s, ['armut', 'gesund', 'gesund', 'gesund']);
  act(s, 0, 'hinlegen');
  act(s, 1, 'nehmen');
  const trump = (c) => c[0] === 'D' || 'QJ'.includes(c[1]) || c.slice(0, 2) === 'HT';
  const back = s.hands[1].filter(trump).slice(0, 2).concat(s.hands[1].filter((c) => !trump(c)).slice(0, 1));
  for (const c of back) act(s, 1, `wahl:${c}`);
  act(s, 1, 'zurueckgeben');
  assert.equal(said().at(-1), 'Zwei Trümpfe zurück');
  for (let i = 0; i < 40; i++) {
    const fromTaker = game.determinize(s, 1, rng);
    assert.ok(back.every((c) => fromTaker.hands[0].includes(c)));
    const fromPoor = game.determinize(s, 0, rng);
    assert.ok(s.armut.cards.filter((c) => !back.includes(c)).every((c) => fromPoor.hands[1].includes(c)));
    for (const seat of [2, 3]) {
      const d = game.determinize(s, seat, rng);
      assert.equal(d.hands[0].filter(trump).length, 2);
      assert.deepEqual([d.armut.cards, d.armut.back], [[], []], 'Die echten Karten stecken nicht in der Stichprobe');
    }
  }
});

/* ------------------------------------------------------------------ */
/* Schmeißen                                                            */
/* ------------------------------------------------------------------ */
test('Schmeißen: fünf Neunen, fünf Könige, acht Volle oder kein hoher Trumpf', () => {
  const label = (hand, options = {}) => {
    const s = setup({ schmeissen: true, ...options });
    s.hands[0] = cards([hand])[0];
    return game.legal(s, 0).find((a) => a.id === 'schmeissen')?.label.de ?? null;
  };
  assert.equal(label('C9 C9 S9 S9 H9 CQ SQ CJ DA HA CA SA'), 'Neu geben (5 Neunen)');
  assert.equal(label('CK CK SK SK HK CQ SQ CJ DA HA CA SA'), 'Neu geben (5 Könige)');
  assert.equal(label('CA CA CT CT SA SA HT DA CQ SQ CJ D9'), 'Neu geben (8 Volle)');
  assert.equal(label('DA DT DK D9 D9 CA CK C9 SA SK HA HK'), 'Neu geben (kein hoher Trumpf)');
  assert.equal(label('DA DT DK D9 DJ CA CK C9 SA SK HA HK'), null);
  assert.equal(label('CA CA CT CT SA SA HT CQ SQ CJ DJ D9'), null, 'Sieben Volle reichen nicht');
  assert.equal(label('DA DA DK D9 D9 CA CK C9 SA SK HA HK', { schweinchen: true }), null, 'Schweinchen sind hohe Trümpfe');
  assert.equal(label('C9 C9 S9 S9 H9 CQ SQ CJ DA HA CA SA', { schmeissen: false }), null);
});

test('Schmeißen: Derselbe Geber gibt sofort neu, die Vorbehalte beginnen von vorn', () => {
  const s = setup({ schmeissen: true });
  s.hands = full(['', 'C9 C9 S9 S9 H9', '', '']);
  const old = JSON.stringify(s.hands);
  bids(s, ['gesund', 'schmeissen']);
  assert.ok(said().includes('Neu geben: 5 Neunen'));
  assert.deepEqual([s.phase, s.dealer, s.turn, s.bids], ['vorbehalt', 3, 0, [null, null, null, null]]);
  assert.notEqual(JSON.stringify(s.hands), old);
});

/* ------------------------------------------------------------------ */
/* Abrechnung                                                           */
/* ------------------------------------------------------------------ */
test('Re und Kontra verdoppeln: Spielwert mal zwei je Ansage, Sonderpunkte einfach', () => {
  const value = (...a) => settle(...a).value;
  assert.equal(value(125, { verdoppeln: true }), 1);
  assert.equal(value(158, { re: 0, verdoppeln: true }), (1 + 1) * 2);
  assert.equal(value(158, { re: 1, kontra: 0, verdoppeln: true }), (1 + 1 + 1) * 4);
  assert.equal(value(100, { kontra: 0, verdoppeln: true }), (1 + 1) * 2);
  assert.equal(value(158, { re: 0, verdoppeln: true, bonus: [{ type: 'fuchs', party: 'kontra' }, { type: 'doppelkopf', party: 're' }, { type: 'doppelkopf', party: 're' }] }), 4 + 1);
  assert.equal(settle(120, { re: 1, kontra: 1, verdoppeln: true }).winner, null);
  const r = finished([100, 50, 34, 56], { verdoppeln: true }, { calls: { re: { level: 0 }, kontra: null } });
  assert.deepEqual(r.points, [2, -2, 2, -2]);
  assert.deepEqual(r.lines.map((l) => l.value), ['+1', '× 2']);
});

test('Feigheit: mehr als zwei Stufen über der Ansage ist verloren, nicht im Solo', () => {
  const w = (eyes, o = {}) => settle(eyes, { feigheit: true, ...o });
  assert.equal(w(180).winner, 're', 'unter 90 ohne Ansage geht noch');
  assert.deepEqual([w(181).winner, w(181).coward, w(181).value], ['kontra', 're', 1 + 1 + 2]);
  assert.equal(w(210, { re: 0 }).winner, 're');
  assert.equal(w(211, { re: 0 }).winner, 'kontra');
  assert.equal(w(239, { re: 1 }).winner, 're');
  assert.equal(w(240, { re: 1 }).winner, 'kontra', 'schwarz nach „keine 90“');
  assert.equal(w(59).winner, 're', 'gilt auch für Kontra');
  assert.equal(w(59).value, 1 + 2, '„Gegen die Alten“ gibt es dafür nicht');
  assert.equal(w(200, { solo: 0 }).winner, 're');
  assert.equal(settle(200).winner, 're');
  const r = finished([150, 20, 50, 20], { feigheit: true });
  assert.deepEqual(r.points, [-4, 4, -4, 4]);
  assert.equal(r.title.de, 'Feigheit! Re verliert trotz 200 zu 40');
  assert.deepEqual(r.winners, [1, 3]);
});

/* ------------------------------------------------------------------ */
/* Pflichtsolo                                                          */
/* ------------------------------------------------------------------ */
test('Pflichtsolo: freiwillig geht es vor Lustsolo, der Alleinspieler spielt aus, derselbe gibt noch einmal', () => {
  const s = setup({ pflichtsolo: true }, { carry: { pflicht: [true, false, false, false] } });
  bids(s, ['solo', 'solo:H', 'gesund', 'solo', 'solo:Q', 'gesund']);
  assert.deepEqual(s.game, { type: 'solo', solo: 'Q', seat: 2, duty: true });
  assert.equal(game.turn(s), 2);
  assert.equal(game.view(s, 0).facts.find((f) => f.label.de === 'Pflichtsolo offen').value, '{s1}, {s2}, {s3}');
  s.phase = 'end'; s.eyes = [60, 60, 100, 20];
  const r = game.result(s);
  assert.deepEqual(r.carry, { pflicht: [true, false, true, false] });
  assert.equal(r.nextDealer, 3);
  const lust = setup({ pflichtsolo: true }, { carry: { pflicht: [true, true, true, true] } });
  bids(lust, ['gesund', 'gesund', 'solo', 'solo:Q', 'gesund']);
  assert.deepEqual([lust.game.duty, game.turn(lust)], [undefined, 0]);
});

test('Pflichtsolo: Vorführung in den letzten Runden, ohne Vorbehalte', () => {
  const s = setup({ pflichtsolo: true }, { round: 7, carry: { pflicht: [true, false, true, false] } });
  assert.deepEqual([s.forced, s.turn], [true, 1]);
  assert.ok(said().includes('Mein Pflichtsolo'));
  assert.ok(!game.legal(s, 1).some((a) => a.id === 'zurueck'));
  assert.deepEqual(game.legal(s, 0), []);
  act(s, 1, 'solo:C');
  assert.deepEqual([s.phase, s.game.seat, s.game.duty, game.turn(s)], ['play', 1, true, 1]);
  s.phase = 'end'; s.eyes = [60, 60, 100, 20];
  assert.equal('nextDealer' in game.result(s), false, 'Nach einer Vorführung wandert der Geber weiter');
  assert.equal(setup({ pflichtsolo: true }, { round: 6, carry: { pflicht: [true, false, true, false] } }).forced, false);
});

test('Pflichtsolo: Bei zu wenigen Runden ruht die Regel', () => {
  const s = setup({ pflichtsolo: true }, { rounds: 4, round: 4 });
  assert.deepEqual([s.pflicht, s.forced], [null, false]);
  assert.equal(game.view(s, 0).facts.find((f) => f.label.de === 'Pflichtsolo').value.de, 'erst ab 8 Runden');
});

test('Pflichtsolo: In jeder Partie spielt jeder genau eines, zu viert und zu fünft', () => {
  const rng = makeRng(3);
  for (const players of [4, 5]) {
    for (let i = 0; i < 12; i++) {
      const t = new Table({ game, manifest, players, options: { pflichtsolo: true, armut: i % 2 === 0 }, rounds: 2 * players, seed: i });
      const duty = new Array(players).fill(0);
      while (!t.over || t.roundOver) {
        if (t.roundOver) {
          const s = t.state.inner || t.state;
          if (s.game.duty) duty[t.state.sits ? t.state.sits[s.game.seat] : s.game.seat]++;
          if (t.over) break;
          t.nextRound(); continue;
        }
        if (t.auto()) { t.runAuto(); continue; }
        const seat = t.turns()[0];
        let legal = t.legal(seat);
        if (legal.some((a) => a.id === 'gesund') && rng() < 0.9) legal = legal.filter((a) => a.id !== 'solo');
        t.act(seat, rng.pick(legal).id);
      }
      assert.deepEqual(duty, new Array(players).fill(1), `Partie ${i} zu ${players}`);
    }
  }
});

/* ------------------------------------------------------------------ */
/* Trumpf und Sonderpunkte                                              */
/* ------------------------------------------------------------------ */
test('Superschweinchen: erst nach den Schweinchen, dann höher als sie', () => {
  const on = { schweinchen: true, superschweinchen: true };
  const s = playing(['HT D9 C9', 'DA DA C9', 'S9 S9 HA', 'D9 D9 SA'], on);
  s.hands[0] = ['HT.0', 'CJ.0', 'C9.0']; s.hands[3] = ['D9.0', 'D9.1', 'SA.0'];
  go(s, 'HT DA S9 D9');
  assert.equal(s.winners[0], 3);
  assert.deepEqual(said().slice(0, 2), ['Schweinchen!', 'Superschweinchen!']);
  assert.deepEqual(types(s), [], 'Ein Schweinchen ist kein Fuchs mehr');
  assert.ok(game.view(s, 0).seats[3].badges.some((b) => b.text.de === 'Superschweinchen'));
  const early = playing(['HT CJ C9', 'DK DA DA', 'S9 S9 HA', 'D9 D9 SA'], on);
  go(early, 'HT DK S9 D9');
  assert.equal(early.supers, null, 'Vor den Schweinchen ist die Karo-Neun ein kleiner Trumpf');
  assert.equal(early.winners[0], 0);
  const tens = playing(['HT CJ CK', 'DA DA CK', 'SK SK HA', 'DT DT SA'], { ...on, neunen: false });
  go(tens, 'HT DA SK DT');
  assert.equal(tens.winners[0], 3, 'Ohne Neunen sind es die Karo-Zehnen');
});

test('Karlchen fangen, Fuchs am End', () => {
  const on = { karlchenfang: true, fuchsend: true };
  const s = go(playing(['CJ', 'DQ', 'CQ', 'C9'], on), 'CJ DQ CQ C9');
  assert.deepEqual(s.bonus.map((b) => [b.type, b.seat, b.from]), [['karlchenfang', 2, 0]]);
  s.log.push({ seat: 0, card: 'CQ.1' });
  assert.ok(!game.result(s).lines.some((l) => l.label.de.includes('Karlchen')), 'Beim Partner gelandet');
  s.log.pop(); s.log.push({ seat: 1, card: 'CQ.1' });
  assert.ok(game.result(s).lines.some((l) => l.label.de.includes('Karlchen gefangen (Re)')));
  const fox = go(playing(['DK', 'DA', 'D9', 'S9'], on), 'DK DA D9 S9');
  assert.deepEqual(types(fox), ['fuchsend']);
  assert.deepEqual(types(go(playing(['DK', 'DA', 'D9', 'S9']), 'DK DA D9 S9')), []);
  assert.deepEqual(types(go(playing(['DK CA', 'DA CK', 'D9 C9', 'S9 S9'], on), 'DK DA D9 S9')), [], 'Nur im letzten Stich');
});

test('Dulle fangen, im letzten Stich gilt die erste', () => {
  const on = { zweiteDulle: true, dullenfang: true };
  const s = go(playing(['HT C9', 'HT C9', 'S9 S9', 'D9 SK'], on), 'HT HT S9 D9');
  assert.deepEqual(s.bonus.map((b) => [b.type, b.seat, b.from]), [['dullenfang', 1, 0]]);
  const last = { ...on, letztedulle: true };
  assert.equal(go(playing(['HT', 'HT', 'S9', 'D9'], last), 'HT HT S9 D9').winners[0], 0);
  assert.equal(go(playing(['HT', 'HT', 'S9', 'D9'], on), 'HT HT S9 D9').winners[0], 1);
  assert.equal(go(playing(['HT C9', 'HT C9', 'S9 S9', 'D9 SK'], last), 'HT HT S9 D9').winners[0], 1, 'Vorher sticht die zweite');
});

test('Königssolo: Nur die Könige sind Trumpf', () => {
  assert.ok(!game.legal(Object.assign(setup(), { choosing: 'solo' }), 0).some((a) => a.id === 'solo:K'));
  const s = setup({ koenigssolo: true });
  act(s, 0, 'solo'); act(s, 0, 'solo:K');
  bids(s, ['gesund', 'gesund', 'gesund']);
  assert.deepEqual(s.game, { type: 'solo', solo: 'K', seat: 0 });
  assert.ok(said().includes('Königssolo'));
  const win = (trick) => go(playing(trick.split(' ').map((f) => `${f} S9`), { koenigssolo: true }, { type: 'solo', solo: 'K', seat: 0 }), trick).winners[0];
  assert.equal(win('CQ DK HT CA'), 1);
  assert.equal(win('DK HK SK CK'), 3);
  assert.equal(win('HJ HQ HT HA'), 3, 'Die Dulle ist gewöhnliches Herz');
  assert.equal(win('C9 CJ CQ DQ'), 2);
});

test('Schweinchen: erst das zweite, oder nur mit Ansage vor der eigenen ersten Karte', () => {
  const hands = ['DA DA C9', 'HT DK S9', 'D9 HT S9', 'D9 CQ SA'];
  const both = go(playing(hands, { schweinchen: true }), 'DA HT D9 D9');
  assert.deepEqual([both.winners[0], types(both)], [0, []], 'sonst sticht schon das erste');
  const second = go(playing(hands, { schweinchen: true, schweinwann: 'zweites' }), 'DA HT D9 D9');
  assert.deepEqual([second.winners[0], second.pigs], [1, 0]);
  assert.deepEqual(second.bonus.map((b) => [b.type, b.seat, b.from]), [['fuchs', 1, 0]], 'das erste ist noch ein Fuchs');
  assert.ok(said().includes('Schweinchen!'));
  go(second, 'DK HT CQ DA');
  assert.equal(second.winners[1], 0, 'das zweite ist der höchste Trumpf'); assert.equal(second.bonus.length, 1);

  const on = { schweinchen: true, schweinwann: 'ansage' };
  const late = playing(hands, on);
  assert.ok(game.legal(late, 0).some((a) => a.id === 'schweinchen'));
  go(late, 'DA HT D9 D9');
  assert.deepEqual([late.winners[0], late.pigs, types(late)], [1, null, ['fuchs']], 'nicht angesagt, also Fuchs');
  assert.ok(!game.legal(late, 0).some((a) => a.id === 'schweinchen'), 'jetzt ist es zu spät');
  const told = playing(hands, on); act(told, 0, 'schweinchen'); go(told, 'DA HT D9 D9');
  assert.deepEqual([told.winners[0], types(told)], [0, []]);
  const waiting = playing(['C9 C9', 'S9 S9', 'H9 H9', 'DA DA'], on);
  assert.ok(game.legal(waiting, 3).some((a) => a.id === 'schweinchen'), 'auch bevor man an der Reihe ist');
});

test('Hyperschweinchen: Nach den Superschweinchen stehen beide Karo-Könige ganz oben', () => {
  const on = { schweinchen: true, superschweinchen: true };
  const hands = ['HT CJ C9', 'DA DA C9', 'D9 D9 HA', 'DK DK SA'];
  const s = go(playing(hands, { ...on, hyperschweinchen: true }), 'HT DA D9 DK');
  assert.equal(s.winners[0], 3);
  assert.deepEqual(said().slice(0, 3), ['Schweinchen!', 'Superschweinchen!', 'Hyperschweinchen!']);
  assert.ok(game.view(s, 0).seats[3].badges.some((b) => b.text.de === 'Hyperschweinchen'));
  assert.equal(go(playing(hands, on), 'HT DA D9 DK').winners[0], 2);
  assert.equal(setup({ hyperschweinchen: true }).opt.hyperschweinchen, false, 'allein ergibt es keinen Sinn');
});

/* ------------------------------------------------------------------ */
/* Soli                                                                 */
/* ------------------------------------------------------------------ */
test('Gemischtes Solo und Köhler: Damen vor Buben, Könige vor Damen', () => {
  const offers = (options) => game.legal(Object.assign(setup(options), { choosing: 'solo' }), 0).map((a) => a.id).filter((id) => ['solo:M', 'solo:O', 'solo:X'].includes(id));
  assert.deepEqual([offers({}), offers({ mischsolo: 'db' }), offers({ mischsolo: 'dbk', nullsolo: true })], [[], ['solo:M'], ['solo:M', 'solo:O', 'solo:X']]);
  const win = (solo, trick) => go(playing(trick.split(' ').map((f) => `${f} S9`), { mischsolo: 'dbk' }, { type: 'solo', solo, seat: 0 }), trick).winners[0];
  assert.equal(win('M', 'CJ DQ HT DK'), 1, 'die kleinste Dame schlägt den größten Buben');
  assert.equal(win('M', 'HA HT HK DJ'), 3, 'Herz-Zehn und König sind Fehl');
  assert.equal(win('O', 'CQ DK CA HK'), 3, 'Köhler: Könige stechen Damen');
  assert.equal(win('O', 'CQ CJ HQ SQ'), 0);
  const s = playing(['CQ', 'S9', 'S9', 'D9'], { mischsolo: 'db' }, { type: 'solo', solo: 'M', seat: 0 });
  assert.equal(game.view(s, 0).facts.find((x) => x.label.de === 'Trumpf').value.de, 'Damen und Buben');
});

test('Nullsolo: kein Stich, fester Wert, endet beim ersten Stich des Alleinspielers', () => {
  const X = { type: 'solo', solo: 'X', seat: 0 };
  const good = ['C9 S9', 'CK SK', 'CA SA', 'CT ST'];
  const won = go(playing(good, { nullsolo: true }, X), 'C9 CK CA CT SA ST S9 SK');
  assert.equal(won.phase, 'end');
  assert.deepEqual(game.result(won).points, [9, -3, -3, -3], '1 gewonnen und 2 fürs Nullsolo, dreifach');
  assert.equal(game.result(won).title.de, 'Nullsolo gewonnen, kein Stich');
  const lost = go(playing(['CA S9', 'CK SK', 'C9 SA', 'CT ST'], { nullsolo: true }, X), 'CA CK C9 CT');
  assert.deepEqual([lost.phase, lost.winners.length], ['end', 1], 'der erste Stich genügt');
  assert.deepEqual(game.result(lost).points, [-9, 3, 3, 3]);
  // Re und Kontra gehen, Absagen nicht
  const called = playing(good, { nullsolo: true }, X); act(called, 0, 'sagen:re'); act(called, 1, 'sagen:kontra');
  assert.ok(!game.legal(called, 0).some((a) => a.id.startsWith('sagen')));
  assert.deepEqual(game.result(go(called, 'C9 CK CA CT SA ST S9 SK')).points, [21, -7, -7, -7], '3 und zweimal 2');
  const twice = playing(good, { nullsolo: true, verdoppeln: true }, X); act(twice, 0, 'sagen:re');
  assert.deepEqual(game.result(go(twice, 'C9 CK CA CT SA ST S9 SK')).points, [18, -6, -6, -6]);
  // Reihenfolge wie im Fleischlosen, kein Trumpf
  assert.equal(go(playing(['CK S9', 'CT S9', 'CQ S9', 'HT S9'], { nullsolo: true }, { ...X, seat: 3 }), 'CK CT CQ HT').winners[0], 1);
  // Mitten in der Schwarzen Sau gibt es kein Nullsolo mehr
  const sow = Object.assign(playing(good, { nullsolo: true, schwarzesau: 'immer' }, { type: 'sau', seat: 0, solo: null, clarified: 1 }), { phase: 'sau' });
  assert.ok(!game.legal(sow, 0).some((a) => a.id === 'solo:X'));
});

test('Farbsolo ohne Dullen: Die Herz-Zehn ist dann gewöhnliches Herz', () => {
  const win = (solo, trick, options) => go(playing(trick.split(' ').map((f) => `${f} S9`), options, solo ? { type: 'solo', solo, seat: 0 } : undefined), trick).winners[0];
  const off = { solodullen: false };
  assert.deepEqual([win('C', 'HA HT HK SA', {}), win('C', 'HA HT HK SA', off)], [1, 0]);
  assert.deepEqual([win('D', 'DK HT D9 DJ', {}), win('D', 'DK HT D9 DJ', off)], [1, 3], 'auch im Karosolo');
  assert.deepEqual([win('H', 'HK HT HA HJ', {}), win('H', 'HK HT HA H9', off)], [1, 2], 'im Herzsolo steht sie unter dem Ass');
  assert.equal(win(null, 'DK HT D9 DJ', off), 1, 'im Normalspiel bleibt sie der höchste Trumpf');
});

test('Solo-Aufspiel: links vom Geber oder der Alleinspieler', () => {
  const lead = (options) => { const s = setup(options); bids(s, ['gesund', 'gesund']); act(s, 2, 'solo'); act(s, 2, 'solo:Q'); bids(s, ['gesund']); return game.turn(s); };
  assert.deepEqual([lead({}), lead({ soloaufspiel: 'solist' })], [0, 2]);
});

test('Schmeißen aus weiteren Anlässen', () => {
  const label = (hand, schmeissanlass, options = {}) => { const s = setup({ schmeissen: true, schmeissanlass, ...options }); s.hands[0] = cards([hand])[0]; return game.legal(s, 0).find((a) => a.id === 'schmeissen')?.label.de ?? null; };
  const rows = [['CA CT SA ST HA DA DT SK CK HK DK CQ', '93 Augen', 'augen'], ['C9 C9 S9 S9 CJ CJ SJ SJ HJ HJ CQ SQ', '18 Augen', 'augen'], ['CA CA SA SA HA CQ SQ CJ D9 DJ DK DQ', '5 Asse', 'alles'],
    ['C9 C9 S9 S9 CK CK SK SK CQ SQ CJ DA', '8 Könige und Neunen', 'alles'], ['CQ SQ CJ CA CT CK C9 SA SK S9 HA HK', 'nur drei Trümpfe', 'alles']];
  for (const [hand, why, from] of rows) {
    assert.equal(label(hand, 'wenig'), null, why);
    assert.equal(label(hand, 'augen'), from === 'augen' ? `Neu geben (${why})` : null);
    assert.equal(label(hand, 'alles'), `Neu geben (${why})`);
  }
  assert.equal(label(rows[4][0], 'alles', { armut: true }), null, 'dafür gibt es die Armut');
});

test('Armut ohne Trumpf zurück, solange genug Fehl da ist', () => {
  const taken = (hand, options) => { const s = setup({ armut: true, ...options }); s.hands = full([POOR, hand, '', '']); bids(s, ['armut', 'gesund', 'gesund', 'gesund']); act(s, 0, 'hinlegen'); act(s, 1, 'nehmen'); return s; };
  const back = (s) => game.legal(s, 1).filter((a) => a.id.startsWith('wahl:')).map((a) => kit.face(a.card)).sort();
  const strong = 'HT HT CQ SQ SQ HJ CJ CJ DA DT CT ST';
  assert.ok(back(taken(strong)).includes('CQ'));
  const two = taken(strong, { armuttausch: 'fehl' });
  assert.ok(back(two).includes('CQ'), 'mit nur zwei Fehlkarten muss ein Trumpf mit');
  const three = taken('HT HT CQ SQ SQ HJ CJ CJ DA CK CT ST', { armuttausch: 'fehl' });
  assert.deepEqual(back(three), ['CK', 'CT', 'ST']);
  assert.match(game.view(three, 1).why[three.hands[1].find((c) => kit.face(c) === 'CQ')].de, /nicht zurück/);
  for (const c of ['CK', 'CT', 'ST']) act(three, 1, game.legal(three, 1).find((a) => a.card && kit.face(a.card) === c).id);
  act(three, 1, 'zurueckgeben');
  assert.equal(three.game.trumps, 0);
});

/* ------------------------------------------------------------------ */
/* Ansagen, Bock, Hochzeit                                              */
/* ------------------------------------------------------------------ */
test('Hochzeit nur bis zum zweiten Stich', () => {
  const hands = ['HT HT CQ CQ', 'DK DK CK CK', 'DT DT SK SK', 'C9 C9 S9 S9'];
  const wed = () => ({ type: 'hochzeit', seat: 0, partner: null, clarified: 0 });
  const two = 'HT DK DT C9 HT DK DT C9';
  assert.equal(go(playing(hands, {}, wed(), 12), two).game.clarified, 0);
  const s = go(playing(hands, { klaerfrist: 2 }, wed(), 12), two);
  assert.deepEqual([s.game.clarified, s.game.partner], [2, null]);
  assert.ok(said().includes('Dann spiele ich allein!'));
  assert.match(game.view(playing(hands, { klaerfrist: 2 }, wed(), 12), 1).facts.find((x) => x.label.de === 'Partner').value.de, /1 bis 2/);
});

test('Herzdurchlauf: ein Sonderpunkt, wenn alle vier Herz bedienen', () => {
  const hands = ['HA C9', 'HK C9', 'H9 S9', 'HK S9'];
  assert.deepEqual(types(go(playing(hands, { herzdurchlauf: true }), 'HA HK H9 HK')), ['herz']);
  assert.ok(said().includes('Herzstich!'));
  assert.deepEqual(types(go(playing(hands, {}), 'HA HK H9 HK')), []);
  assert.deepEqual(types(go(playing(['HA C9', 'HK C9', 'HT S9', 'HK S9'], { herzdurchlauf: true }), 'HA HK HT HK')), [], 'die Dulle ist Trumpf');
  const r = settle(130, { bonus: [{ type: 'herz', party: 're' }] });
  assert.equal(r.value, 2); assert.equal(r.items.at(-1).label.de, 'Herzstich durchgelaufen (Re)');
});

test('Punkt gegen die Alten und Wert der Ansagen', () => {
  assert.deepEqual([settle(100).value, settle(100, { noOld: true }).value], [2, 1]);
  assert.deepEqual([settle(130, { re: 0 }).value, settle(130, { re: 0, callWorth: 1 }).value, settle(130, { re: 0, callWorth: 0 }).value], [3, 2, 1]);
  assert.ok(!settle(130, { re: 0, callWorth: 0 }).items.some((i) => /angesagt/.test(i.label.de)));
  assert.equal(settle(160, { re: 1, callWorth: 0 }).value, 3, 'gewonnen, unter 90 und „keine 90“ zählen weiter');
  const calls = { calls: { re: { level: 0 }, kontra: null } };
  assert.deepEqual(finished([100, 50, 40, 50], { gegenalte: false, ansagewert: 1 }, { ...calls }).points, [2, -2, 2, -2]);
  assert.deepEqual(finished([50, 100, 40, 50], { gegenalte: false }).points, [-1, 1, -1, 1]);
  assert.equal(setup({ verdoppeln: true, ansagewert: 1 }).opt.callWorth, 0, 'wer verdoppelt, zählt keine Punkte dazu');
});

test('Fristen: Turnier, streng und locker', () => {
  const lines = (options, size = 12) => { const s = playing(['', '', '', ''], options, { type: 'normal' }, size); return [0, 1, 2, 3, 4].map((l) => game.deadline(s, l)); };
  assert.deepEqual(lines({}), [11, 10, 9, 8, 7]);
  assert.deepEqual(lines({ fristen: 'streng' }), [12, 11, 10, 9, 8]);
  assert.deepEqual(lines({ fristen: 'locker' }), [11, 9, 6, 3, 1]);
  assert.deepEqual(lines({ fristen: 'locker', neunen: false }, 10), [9, 8, 5, 3, 1]);
  const nine = 'CQ D9 DJ C9 S9 H9 CK SK HK';
  const can = (fristen) => { const s = playing([nine, nine, '', ''], { fristen }, { type: 'normal' }, 12); s.calls.re = { level: 0, late: false }; return game.legal(s, 0).some((a) => a.id === 'sagen:90'); };
  assert.deepEqual([can('ddv'), can('locker')], [false, true], 'mit neun Karten');
  const s = playing([`${nine} CA SA`, '', '', ''], { fristen: 'streng' }, { type: 'normal' }, 12);
  assert.ok(!game.legal(s, 0).some((a) => a.id === 'sagen:re'), 'nach der ersten Karte ist es zu spät');
});

test('Bock nach verlorenem Solo, doppelter Bock', () => {
  const solo = { game: { type: 'solo', solo: 'Q', seat: 0 } };
  assert.equal(finished([100, 50, 34, 56], { bock: true }, solo).carry, null);
  assert.deepEqual(finished([100, 50, 34, 56], { bock: true, bocksolo: true }, solo).carry, { bock: 4 });
  assert.equal(finished([140, 40, 30, 30], { bock: true, bocksolo: true }, solo).carry, null, 'gewonnen');
  const run = (change, bockstapel = 'doppelt') => finished([100, 50, 34, 56], { bock: true, bockstapel }, { hearts: true, ...change }).carry;
  assert.deepEqual(run({ bock: 3 }, 'hinten'), { bock: 6 });
  assert.deepEqual(run({ bock: 0 }), { bock: 4 });
  assert.deepEqual(run({ bock: 3 }), { twin: 2, bock: 4 }, 'zwei Spiele vierfach, zwei doppelt');
  assert.deepEqual(run({ bock: 3, twin: 2 }), { twin: 2, bock: 5 }, 'mehr als vierfach gibt es nicht, der Rest hängt sich an');
  const plain = finished([100, 50, 34, 56], { bock: true }).points[0];
  assert.deepEqual([finished([100, 50, 34, 56], { bock: true }, { bock: 2 }).points[0], finished([100, 50, 34, 56], { bock: true, bockstapel: 'doppelt' }, { bock: 2, twin: 1 }).points[0]], [plain * 2, plain * 4]);
});

test('Pflichtansage: 30 Augen im ersten Stich', () => {
  const hands = ['CA CQ D9', 'CA CJ D9', 'CT CQ DJ', 'CK SA SA'];
  const s = go(playing(hands, { pflichtansage: true }, undefined, 12), 'CA CA CT CK');
  assert.deepEqual([s.calls.re, s.calls.kontra], [{ level: 0, late: false }, null]);
  assert.ok(said().includes('Pflicht: Re!'));
  assert.match(game.view(s, 0).prompt.de, /Du musstest „Re“ ansagen/);
  assert.ok(game.view(s, 1).seats[0].badges.some((b) => b.text.de === 'Re'), 'Damit ist die Partei bekannt');
  const t = playing(hands, { pflichtansage: true }, undefined, 12);
  t.hands = cards(['CA CQ D9 S9 S9 SK SK H9 H9 HK HK', 'CA CJ', 'CT CQ DJ D9 DK DK DT DT DA DA DQ', 'CK SA']);
  act(t, 2, 'sagen:re');
  go(t, 'CA CA CT CK');
  assert.equal(t.calls.re.level, 1, 'Re war schon gesagt: keine 90');
  assert.ok(said().includes('Pflicht: keine 90!'));
  const small = go(playing(['CA CQ', 'CK CJ', 'CK CQ', 'C9 SA'], { pflichtansage: true }, undefined, 12), 'CA CK CK C9');
  assert.equal(small.calls.re, null);
  const second = go(playing(['C9 CA CQ', 'C9 CA CJ', 'CK CT CQ', 'CK CT SA'], { pflichtansage: true }, undefined, 12), 'C9 C9 CK CK CT CT CA CA');
  assert.deepEqual(second.calls, { re: null, kontra: null }, 'Nur der erste Stich zählt');
});

test('Anlässe für Bock: Vorgabe wie bisher, jeder einzeln schaltbar', () => {
  const split = [60, 60, 60, 60];
  const zero = { bonus: [{ type: 'fuchs', seat: 1, from: 0 }] };
  assert.deepEqual(finished([100, 50, 34, 56], { bock: true }, zero).carry, { bock: 4 });
  assert.equal(finished([100, 50, 34, 56], { bock: true, bocknull: false }, zero).carry, null);
  assert.deepEqual(finished([100, 50, 34, 56], { bock: true }, { hearts: true }).carry, { bock: 4 });
  assert.equal(finished([100, 50, 34, 56], { bock: true, bockherz: false }, { hearts: true }).carry, null);
  assert.equal(finished(split, { bock: true }).carry, null);
  assert.deepEqual(finished(split, { bock: true, bock120: true }).carry, { bock: 4 });
  const lost = { calls: { re: { level: 1 }, kontra: null } };
  assert.equal(finished([100, 50, 40, 50], { bock: true }, lost).carry, null);
  assert.deepEqual(finished([100, 50, 40, 50], { bock: true, bockansage: true }, lost).carry, { bock: 4 });
  assert.equal(finished([130, 20, 40, 50], { bock: true, bockansage: true }, lost).carry, null, 'Ansage gehalten');
});

const WED = (by) => ({ type: 'hochzeit', seat: 0, partner: null, clarified: 0, by });
test('Klärungsstich: Der Ansager wählt, die anderen hören es', () => {
  const s = setup({ klaerung: true });
  s.hands = full(['CQ CQ', '', '', '']);
  act(s, 0, 'hochzeit');
  assert.deepEqual(game.legal(s, 0).map((a) => a.id), ['hochzeit:fremd', 'hochzeit:trumpf', 'hochzeit:fehl', 'zurueck']);
  assert.ok(!JSON.stringify(game.view(s, 1)).includes('Hochzeit'), 'Die Auswahl sieht nur er');
  act(s, 0, 'hochzeit:trumpf');
  bids(s, ['gesund', 'gesund', 'gesund']);
  assert.equal(s.game.by, 'trumpf');
  assert.ok(said().includes('Hochzeit, Trumpfstich!'));
  const hands = ['C9 CQ CQ SK', 'CA HT D9 C9', 'CK DK S9 C9', 'CK DJ S9 C9'];
  const trump = go(playing(hands, { klaerung: true }, WED('trumpf'), 12), 'C9 CA CK CK');
  assert.deepEqual([trump.game.partner, trump.game.clarified], [null, 0], 'Fehlstich klärt nicht');
  go(trump, 'HT DK DJ CQ');
  assert.deepEqual([trump.game.partner, trump.game.clarified], [1, 2]);
  assert.equal(go(playing(hands, { klaerung: true }, WED('fehl'), 12), 'C9 CA CK CK').game.partner, 1);
  // Kein Trumpfstich an andere in drei Stichen: allein, auch wenn der dritte Stich an jemand anderen ging
  const none = go(playing(['C9 C9 S9 CQ', 'CA CA SK D9', 'CK CK SK DJ', 'CT CT SA DK'], { klaerung: true }, WED('trumpf'), 12), 'C9 CA CK CT CA CK CT C9 SK SK SA S9');
  assert.deepEqual([none.game.partner, none.game.clarified], [null, 3]);
  assert.equal(events.at(-1).seat, 0);
});

/* ------------------------------------------------------------------ */
/* Genscher                                                             */
/* ------------------------------------------------------------------ */
test('Genscher: neuer Partner beim ersten Karo-König, Augen zählen neu, Absagen verfallen', () => {
  const hands = ['CA CQ DK DK S9', 'CK HT CQ D9 HK', 'C9 CJ DT H9 H9', 'CT SA SA DJ DQ'];
  const s = playing(hands, { genscher: true }, undefined, 5);
  s.calls.re = { level: 1, late: false }; s.said[1] = 're'; s.saidAt[1] = 0; s.last[1] = 1;
  go(s, 'CA CK C9 CT');
  assert.ok(game.legal(s, 0).some((a) => a.id === 'genscher' && a.quiet));
  act(s, 0, 'genscher');
  assert.deepEqual(game.legal(s, 0).map((a) => a.id), ['partner:1', 'partner:2', 'partner:3', 'zurueck']);
  assert.equal(JSON.stringify(game.view(s, 1)).includes('Genscher'), false, 'Bis zur Wahl merkt es niemand');
  act(s, 0, 'partner:3');
  assert.deepEqual(s.trick.map((x) => kit.face(x.card)), ['DK'], 'Der Karo-König wird dabei gespielt');
  assert.ok(said().includes('Genscher: {s3}!'));
  assert.deepEqual(game.view(s, 2).seats.map((x) => x.badges.map((b) => b.text.de).find((b) => b === 'Re' || b === 'Kontra')), ['Re', 'Kontra', 'Kontra', 'Re']);
  assert.equal(s.calls.re.level, 0, 'Re bleibt, die Absage verfällt');
  assert.ok(!game.view(s, 2).seats[1].badges.some((b) => b.text.de.startsWith('Sagt')), 'Sitz 1 gehört nicht mehr zu Re');
  go(s, 'HT DT DJ');
  s.phase = 'end'; s.eyes = [100, 30, 60, 50];
  assert.deepEqual(game.result(s).winners, [0, 3]);
});

test('Genscher: nur mit beiden Königen, nicht im Solo, nicht vor der Klärung, nicht in der Armut', () => {
  const hands = ['DK DK S9', 'CK HT CQ', 'C9 CJ DT', 'CT CQ SA'];
  const can = (type, h = hands) => game.legal(playing(h, { genscher: true }, type), 0).some((a) => a.id === 'genscher');
  assert.ok(can());
  assert.ok(can({ type: 'hochzeit', seat: 1, partner: 2, clarified: 1 }));
  assert.ok(!can({ type: 'hochzeit', seat: 1, partner: null, clarified: 0 }));
  assert.ok(!can({ type: 'hochzeit', seat: 1, partner: null, clarified: 3 }));
  assert.ok(!can({ type: 'solo', solo: 'D', seat: 1 }));
  assert.ok(!can({ type: 'armut', seat: 1, partner: 2, trumps: 0 }));
  assert.ok(!can({ type: 'sau', seat: null, solo: null, clarified: 0 }));
  assert.ok(!can(undefined, ['DK S9 S9', 'DK HT CQ', 'C9 CJ DT', 'CT CQ SA']));
});

test('Genscher gegen ein stilles Solo: Danach spielen zwei gegen zwei', () => {
  const s = playing(['DK DK S9', 'CQ CQ HT', 'C9 CJ DT', 'CT SK SA'], { genscher: true });
  act(s, 0, 'genscher'); act(s, 0, 'partner:2');
  assert.deepEqual([s.game.side, s.game.from.type], ['kontra', 'normal']);
  go(s, 'HT DT CT CQ CJ SK DK CQ C9 SA S9');
  s.eyes[3] += 100; s.eyes[2] += 84; // fehlende Augen bis 240
  assert.ok(!game.result(s).lines.some((l) => l.label.de.includes('Alleinspieler')));
  assert.deepEqual(game.result(s).winners, [1, 3]);
});

/* ------------------------------------------------------------------ */
/* Schwarze Sau                                                         */
/* ------------------------------------------------------------------ */
test('Schwarze Sau: Die zweite Pik-Dame macht zum Alleinspieler, der sein Solo wählt', () => {
  const s = setup({ schwarzesau: 'immer' });
  bids(s, ['gesund', 'gesund', 'gesund', 'gesund']);
  assert.equal(s.game.type, 'sau');
  s.hands = cards(['SQ CA HA C9', 'CQ SA SA CK', 'SQ DJ D9 H9', 'DK H9 HK SK']);
  s.size = 4; events.length = 0;
  assert.deepEqual(SEATS.map((x) => game.legal(s, x).filter((a) => a.id.startsWith('sagen')).length), [0, 0, 0, 0], 'Noch gibt es keine Parteien');
  go(s, 'SQ CQ DJ DK');
  assert.equal(s.phase, 'play');
  assert.equal(game.view(s, 0).facts.find((f) => f.label.de === 'Pik-Damen gespielt').value.de, '1 von 2');
  go(s, 'SA SQ SK CA');
  assert.deepEqual([s.phase, s.game.seat, game.turn(s)], ['sau', 2, 2]);
  assert.ok(said().includes('Schwarze Sau!'));
  assert.deepEqual(game.legal(s, 1), []);
  act(s, 2, 'solo:N');
  assert.deepEqual([s.phase, s.game.solo, game.turn(s)], ['play', 'N', 2]);
  assert.deepEqual(game.view(s, 0).seats[2].badges.map((b) => b.text.de), ['Fleischlos', 'Re']);
  assert.deepEqual(game.legal(s, 2).filter((a) => !a.card).map((a) => a.id), ['sagen:re'], 'Jetzt darf angesagt werden');
  go(s, 'H9 HK HA SA C9 CK D9 H9');
  assert.equal(s.winners[2], 0, 'Das Herz-Ass bleibt oben');
  s.eyes = [40, 60, 121, 19];
  const r = game.result(s);
  assert.equal(r.title.de, 'Schwarze Sau gewonnen mit 121 zu 119');
  assert.deepEqual(r.points, [-1, -1, 3, -1]);
});

test('Schwarze Sau: Ein Vorbehalt verhindert sie, im letzten Stich gibt es nichts mehr zu wählen', () => {
  const s = setup({ schwarzesau: 'immer' });
  s.hands = full(['CQ CQ', '', '', '']);
  bids(s, ['hochzeit', 'gesund', 'gesund', 'gesund']);
  assert.equal(s.game.type, 'hochzeit');
  const last = go(playing(['SQ', 'CQ', 'SQ', 'D9'], { schwarzesau: 'immer' }, { type: 'sau', seat: null, solo: null, clarified: 0 }), 'SQ CQ SQ D9');
  assert.deepEqual([last.phase, last.game.seat, last.game.solo], ['end', 1, null]);
  assert.equal(game.result(last).points[1], -3 * game.result(last).points[0]);
});

test('Schwarze Sau nach Bock: Eine Runde lang, sobald die Bockrunde vorbei ist', () => {
  const o = { bock: true, schwarzesau: 'bock' };
  assert.deepEqual(finished([100, 50, 34, 56], o, { bock: 2 }).carry, { bock: 1 });
  assert.deepEqual(finished([100, 50, 34, 56], o, { bock: 1 }).carry, { sau: 4 });
  assert.deepEqual(finished([100, 50, 34, 56], o, { bock: 0, sau: 4 }).carry, { sau: 3 });
  assert.equal(finished([100, 50, 34, 56], o, { bock: 0, sau: 1 }).carry, null);
  const kind = (carry) => bids(setup(o, { carry }), ['gesund', 'gesund', 'gesund', 'gesund']).game.type;
  assert.deepEqual([kind({ sau: 2 }), kind({ bock: 1, sau: 2 }), kind(null)], ['sau', 'normal', 'normal']);
});

/* ------------------------------------------------------------------ */
/* Zu fünft                                                             */
/* ------------------------------------------------------------------ */
test('Zu fünft: Der Geber setzt aus, bekommt null Punkte und sieht keine Karten', () => {
  const t = new Table({ game, manifest, players: 5, options: { bock: true }, rounds: 5, seed: 4, dealer: 2 });
  const rng = makeRng(8);
  assert.deepEqual(t.legal(2), []);
  const v = t.view(2);
  assert.equal(v.idle, true);
  assert.deepEqual(v.seats.map((s) => s.cards), [12, 12, 0, 12, 12]);
  assert.ok(v.zones.every((z) => z.cards.every((c) => c.face === null)));
  assert.equal(t.view(3).idle, false);
  assert.equal(t.view(3).zones.find((z) => z.owner === 3).cards.filter((c) => c.face).length, 12);
  assert.deepEqual(t.turns(), [3], 'Links vom Geber beginnt');
  const dealers = [];
  while (!t.over) {
    if (t.roundOver) { t.nextRound(); continue; }
    if (!t.auto()) {
      const seat = t.turns()[0];
      assert.notEqual(seat, t.dealer);
      t.act(seat, rng.pick(t.legal(seat)).id);
      continue;
    }
    t.runAuto();
    if (t.roundOver) {
      dealers.push(t.dealer);
      assert.equal(t.result.points[t.dealer], 0);
      assert.deepEqual(t.result.aside, [t.dealer]);
      assert.ok(!t.result.winners.includes(t.dealer));
      assert.equal(kit.sum(t.result.points), 0);
      if (t.result.carry) assert.ok(t.result.carry.bock <= 5 + 4);
    }
  }
  assert.deepEqual(dealers, [2, 3, 4, 0, 1]);
});

/* ------------------------------------------------------------------ */
/* Alles durcheinander                                                  */
/* ------------------------------------------------------------------ */
const mixed = (rng) => { const o = {}; for (const x of manifest.options) o[x.id] = x.type === 'toggle' ? rng() < 0.5 : rng.pick(x.choices).value; return cleanOptions(manifest, o); };
/** Zufälliger Zug, der die seltenen Regeln bevorzugt, damit sie auch wirklich vorkommen. */
function curious(legal, rng) {
  const rare = legal.filter((a) => ['armut', 'genscher', 'nehmen', 'schmeissen'].includes(a.id) || (a.id === 'hochzeit' && rng() < 0.3));
  if (rare.length && rng() < 0.6) return rng.pick(rare).id;
  if (legal.some((a) => a.id === 'gesund') && rng() < 0.93) legal = legal.filter((a) => a.id !== 'solo');
  return rng.pick(legal).id;
}

test('Viele Partien mit zufälligen Regeln: Ansicht, Stichprobe und Punkte stimmen, der Rechenkern der KI rechnet gleich', () => {
  const rng = makeRng(17);
  const seen = {};
  const level = (c) => (c ? c.level : -1);
  for (let i = 0; i < 260; i++) {
    const players = 4 + (i % 2);
    const t = new Table({ game, manifest, players, options: mixed(rng), rounds: i % 5 ? 2 : 2 * players, seed: 1000 + i });
    let guard = 0;
    while (true) {
      assert.ok(++guard < 9000, 'hängt');
      const s = t.state.inner || t.state;
      if (t.roundOver) {
        const g = s.game;
        seen[g.type] = (seen[g.type] || 0) + 1;
        assert.equal(kit.sum(t.result.points), 0);
        if (g.solo === 'X') seen.null = (seen.null || 0) + 1; else assert.equal(kit.sum(s.eyes), 240);
        for (const k of ['pigs', 'supers', 'hypers']) if (s[k] !== null) seen[k] = (seen[k] || 0) + 1;
        const own = t.state.sits ? t.state.sits.map((x) => t.result.points[x]) : t.result.points;
        brain._lab.build(s, 0, false, null);
        for (const p of SEATS) assert.equal(brain._lab.mine(p, level(s.calls.re), level(s.calls.kontra)) * (s.bock ? (s.twin ? 4 : 2) : 1) + 0, own[p], `Partie ${i}, ${g.type}, ${JSON.stringify(t.options)}`);
        if (t.over) break;
        t.nextRound(); continue;
      }
      if (t.auto()) { t.runAuto(); continue; }
      if (rng() < 0.12) {
        const seat = rng.int(players);
        const d = game.determinize(t.state, seat, rng);
        const inner = d.inner || d;
        assert.equal(inner.loose, undefined, `passende Verteilung gefunden (${s.phase}, ${s.game && s.game.type})`);
        assert.deepEqual(game.view(d, seat), game.view(t.state, seat));
        assert.deepEqual(game.legal(d, seat), game.legal(t.state, seat));
        assert.deepEqual(inner.hands.map((h) => h.length), s.hands.map((h) => h.length));
        assert.deepEqual(inner.hands.flat().sort(), s.hands.flat().sort());
      }
      const seat = t.turns()[0];
      t.act(seat, curious(t.legal(seat), rng));
    }
  }
  for (const type of ['null', 'pigs', 'supers']) assert.ok(seen[type] >= 3, `${type}: ${seen[type]}`);
  for (const type of ['normal', 'solo', 'hochzeit', 'armut', 'genscher', 'sau']) assert.ok(seen[type] >= 10, `${type}: ${seen[type]}`);
});

test('Gespeicherte Partien laufen an jeder Stelle weiter', () => {
  const rng = makeRng(23);
  for (let i = 0; i < 12; i++) {
    let t = new Table({ game, manifest, players: 4 + (i % 2), options: { ...mixed(rng), armut: true }, rounds: 2, seed: 70 + i });
    while (!t.over) {
      t = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), { game, manifest });
      if (t.roundOver) { t.nextRound(); continue; }
      if (t.auto()) { t.runAuto(); continue; }
      const seat = t.turns()[0];
      t.act(seat, curious(t.legal(seat), rng));
    }
  }
});

test('Jede Tipp-Begründung und jeder Einsteigertipp hat beide Sprachen', () => {
  const rng = makeRng(29);
  for (let i = 0; i < 30; i++) {
    const t = new Table({ game, manifest, players: 4, options: mixed(rng), rounds: 1, seed: 200 + i });
    while (!t.over) {
      if (t.auto()) { t.runAuto(); continue; }
      const seat = t.turns()[0];
      const v = t.view(seat);
      for (const x of [v.prompt, v.tip]) assert.ok(x && x.de && x.en, `Phase ${v.phase}`);
      for (const a of t.legal(seat)) if (!['zurueck'].includes(a.id)) { const why = game.explain(t.state, seat, a.id); assert.ok(why && why.de && why.en, a.id); }
      t.act(seat, curious(t.legal(seat), rng));
    }
  }
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI spielt mit zufälligen Regeln auf allen Stufen vollständige Partien', () => {
  const rng = makeRng(31);
  for (let i = 0; i < 14; i++) {
    const players = 4 + (i % 2);
    const t = new Table({ game, manifest, players, options: mixed(rng), rounds: i % 7 === 3 ? 2 * players : 1, seed: 400 + i });
    let guard = 0;
    while (!t.over) {
      assert.ok(++guard < 3000, 'hängt');
      if (t.roundOver) { t.nextRound(); continue; }
      if (t.auto()) { t.runAuto(); continue; }
      const seat = t.turns()[0];
      const legal = t.legal(seat);
      const level = i < 3 ? 1 + ((seat + i) % 3) : 1 + ((seat + i) % 2);
      const id = legal.length === 1 ? legal[0].id : brain.choose({ view: t.view(seat), legal, seat, level, rng, options: t.options, game, sample: () => t.sample(seat, rng) });
      assert.ok(legal.some((a) => a.id === id), `${id} ist erlaubt`);
      t.act(seat, id);
    }
  }
});

/** Tisch in der Vorbehaltsrunde mit gebauten Blättern. Sitz 0 beginnt. */
const seated = (hands, options, rounds = 8) => { const t = new Table({ game, manifest, players: 4, options: cleanOptions(manifest, options), rounds, seed: 1, dealer: 3 }); t.state.hands = hands; return t; };
const answer = (t, seat, level, n = 3) => [...new Set(Array.from({ length: n }, (_, i) => think(t, seat, brain, level, makeRng(50 + i))))];
const isTrump = (c) => c[0] === 'D' || 'QJ'.includes(c[1]) || c.slice(0, 2) === 'HT';

test('KI: meldet Armut, nimmt sie nur mit starkem Blatt und gibt Fehl zurück', () => {
  const hands = full([POOR, 'HT HT CQ SQ SQ HJ CJ CJ DA DT CT ST', '', 'CT ST DK HA HK SA D9 DJ CA SK HJ C9'], { seed: 2 });
  for (const level of [1, 2, 3]) {
    const t = seated(hands.map((h) => h.slice()), { armut: true });
    assert.deepEqual(answer(t, 0, level), ['armut'], `Stufe ${level}`);
    t.act(0, 'armut'); t.act(1, 'gesund'); t.act(2, 'gesund'); t.act(3, 'gesund');
    t.act(0, think(t, 0, brain, level, makeRng(1)));
    assert.deepEqual(answer(t, 1, level), ['nehmen'], `Stufe ${level}: starkes Blatt`);
    t.act(1, 'ablehnen'); t.act(2, 'ablehnen');
    assert.deepEqual(answer(t, 3, level), ['ablehnen'], `Stufe ${level}: schwaches Blatt`);
    const u = seated(hands.map((h) => h.slice()), { armut: true });
    u.act(0, 'armut'); for (const s of [1, 2, 3]) u.act(s, 'gesund');
    u.act(0, 'hinlegen'); u.act(1, 'nehmen');
    let clicks = 0;
    while (u.state.phase === 'armut-tauschen') { assert.ok(++clicks < 5); u.act(1, think(u, 1, brain, level, makeRng(clicks))); }
    assert.ok(u.state.game.trumps <= 1, `Stufe ${level}: behält seine Trümpfe`);
  }
});

test('KI: wirft ein schlechtes Blatt weg und behält ein gutes', () => {
  const bad = seated(full(['C9 C9 S9 S9 H9 H9 D9 CK SK HK DK HK', '', '', '']), { schmeissen: true });
  const good = seated(full(['C9 C9 S9 S9 H9 HT HT CQ SQ SQ CJ CA', '', '', '']), { schmeissen: true });
  for (const level of [2, 3]) {
    assert.deepEqual(answer(bad, 0, level), ['schmeissen']);
    assert.notDeepEqual(answer(good, 0, level), ['schmeissen']);
  }
});

test('KI: nutzt starke Blätter fürs Pflichtsolo früher als fürs Lustsolo', () => {
  const hand = 'CQ SQ HQ DQ CA CT SA ST HA C9 S9 DK';
  const now = (options, carry) => { const t = seated(full([hand, '', '', '']), options); if (carry) t.state.pflicht.done = carry; return think(t, 0, brain, 3, makeRng(4)); };
  const t = seated(full([hand, '', '', '']), { pflichtsolo: true });
  t.state.pflicht.left = 5;   // nur noch eine Runde Luft bis zur Vorführung
  assert.equal(think(t, 0, brain, 3, makeRng(4)), 'solo');
  assert.equal(now({ pflichtsolo: true }, [true, true, true, true]), now({}), 'Mit erledigtem Pflichtsolo spielt sie wie sonst');
});

test('KI: Genscher holt den Spieler mit den vielen Augen, Schwarze Sau wählt den passenden Trumpf', () => {
  for (const level of [1, 2, 3]) {
    // Sitz 0 ist Kontra. Sein alter Partner Sitz 2 hat nichts, Sitz 1 hat schon 80 Augen.
    const hands = full(['DK DK S9 SK', 'CQ HT', '', 'CQ']);
    const t = seated(hands, { genscher: true });
    for (const s of SEATS) t.act(s, 'gesund');
    Object.assign(t.state, { eyes: [30, 80, 0, 10], said: ['kontra', 're', 'kontra', 're'], saidAt: [0, 0, 0, 0], last: [null, 0, null, null], calls: { re: { level: 0, late: false }, kontra: null }, choosing: 'genscher' });
    if (level === 1) assert.deepEqual(answer(t, 0, level), ['partner:1']);
    else assert.ok(answer(t, 0, level).every((id) => id.startsWith('partner:')));

    const s = playing(['CQ SQ HQ DQ CA', 'CK CT SA HA D9', 'S9 SK ST H9 DJ', 'HJ SJ CJ C9 HK'], { schwarzesau: 'immer' }, { type: 'sau', seat: 0, solo: null, clarified: 7 }, 12);
    s.phase = 'sau';
    const used = new Set(s.hands.flat());
    kit.buildDeck(manifest.deck).filter((c) => !used.has(c)).forEach((card, i) => s.log.push({ seat: i % 4, card }));
    s.winners = [0, 1, 2, 3, 0, 1, 0];
    const rng = makeRng(6);
    // Der gebaute Verlauf ist kein echter, deshalb ohne Rückschlüsse: die Verteilung der Restkarten steht fest
    const id = brain.choose({ view: game.view(s, 0), legal: game.legal(s, 0), seat: 0, level, rng, game, sample: () => kit.clone(s) });
    assert.equal(id, 'solo:Q', `Stufe ${level}: vier Damen auf der Hand`);
  }
});

test('KI: Nullsolo nur mit sicheren kleinen Karten, und die Gegner lassen dem Alleinspieler den Stich', () => {
  const low = seated(full(['C9 C9 CJ S9 S9 SJ H9 H9 HJ D9 D9 DJ', '', '', '']), { nullsolo: true });
  for (const level of [2, 3]) assert.deepEqual(answer(low, 0, level), ['solo'], `Stufe ${level}`);
  low.act(0, 'solo'); assert.deepEqual(answer(low, 0, 3), ['solo:X']);
  const usual = seated(full(['CQ SQ HQ DQ CJ SJ HT DA CA SA C9 S9', '', '', '']), { nullsolo: true });
  usual.act(0, 'solo'); assert.notDeepEqual(answer(usual, 0, 3), ['solo:X']);
  // Sitz 0 spielt allein und hat den König gelegt. Sitz 3 sitzt hinter ihm und bleibt darunter.
  const s = playing(['CK SA', 'CQ S9', 'CJ SK', 'CA C9'], { nullsolo: true }, { type: 'solo', solo: 'X', seat: 0 });
  s.turn = 0; for (const f of ['CK', 'CQ', 'CJ']) game.apply(s, s.turn, game.legal(s, s.turn).find((a) => a.card && kit.face(a.card) === f).id, ctx());
  for (const level of [2, 3]) assert.equal(brain.choose({ view: game.view(s, 3), legal: game.legal(s, 3), seat: 3, level, rng: makeRng(level), game, sample: () => game.determinize(s, 3, makeRng(level)) }), 'karte:C9.0', `Stufe ${level}`);
});

test('KI: sagt Schweinchen rechtzeitig an und spielt im Köhler mit', () => {
  const t = seated(full(['DA DA CQ SQ HJ CJ C9 S9 CA SA HK DK', '', '', '']), { schweinchen: true, schweinwann: 'ansage' });
  for (const x of SEATS) t.act(x, 'gesund');
  assert.deepEqual(answer(t, 0, 3), ['schweinchen']);
  const court = seated(full(['CK CK SK SK HK CQ CQ SQ SQ CJ CJ CA', '', '', '']), { mischsolo: 'dbk' });
  assert.deepEqual(answer(court, 0, 3), ['solo']); court.act(0, 'solo'); assert.deepEqual(answer(court, 0, 3), ['solo:O']);
});

test('KI: Schwarze Sau im selben Stich wie das erste Karo-Ass, danach gilt die neue Trumpfart', () => {
  const options = cleanOptions(manifest, { ...defaultOptions(manifest), schweinchen: true, schweinwann: 'zweites', schwarzesau: 'immer' }); let hits = 0;
  for (let seed = 1; hits < 60; seed++) {   // über den ganzen Rest der Runde, denn nicht jede Karte verrät den Fehler
    assert.ok(seed < 6000, 'die Lage kommt nicht vor'); const rng = makeRng(seed); const t = new Table({ game, manifest, players: 4, options, rounds: 1, seed });
    while (!t.over && !t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; }
      const s = t.state; const seat = t.turns()[0]; const legal = t.legal(seat); const at = s.game?.type === 'sau' && s.game.solo && s.game.solo !== 'D' ? s.log.slice((s.game.clarified - 1) * 4, s.game.clarified * 4) : [];
      if (s.phase === 'play' && legal.length > 1 && at.some((x) => x.card.startsWith('DA')) && at.some((x) => x.card.startsWith('SQ')) && s.pigs !== null && s.log.slice(0, s.game.clarified * 4).filter((x) => x.card.startsWith('DA')).length === 1) {
        for (const level of [1, 2]) { const id = brain.choose({ view: t.view(seat), legal, seat, level, rng, options: t.options, game, sample: () => t.sample(seat, rng) }); assert.ok(legal.some((a) => a.id === id), `Stufe ${level}: ${id}`); }
        hits++;
      }
      t.act(seat, curious(legal, rng));
    }
  }
});
