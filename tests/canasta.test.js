/* Regeln von Canasta: Geben, Paket, erste Auslage, wilde Karten, Dreien, Canastas, Schlussmachen, Abrechnung, Hausregeln, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/canasta/game.js';
import makeBrain from '../packs/games/canasta/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/canasta/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed });
/** „SK HK X2“ → Karten-IDs. Gleiche Karten bekommen verschiedene Nummern: aus dem ganzen Blatt der Reihe nach. */
const maker = () => { const seen = {}; return (text) => text.split(' ').filter(Boolean).map((c) => { const f = c === 'X' ? 'X0' : c; seen[f] = (seen[f] ?? -1) + 1; return f === 'X0' ? deck.filter(game.isJoker)[seen[f]] : `${f}.${seen[f]}`; }); };
const deck = kit.buildDeck(manifest.deck);
/** Lage bauen. melds: je Team { K: 'SK HK DK' }, pile: Paket von unten nach oben. */
function setup({ hands, melds = [], pile = 'C9', stock = 'S5 S6 S7 S8 S9', options = {}, phase = 'ziehen', sum, turn = 0, laid }) {
  const ids = maker(); const t = newTable(hands.length, options); const s = t.state;
  Object.assign(s, { hands: hands.map(ids), pile: ids(pile), stock: ids(stock), phase, turn, pick: [], neu: [], reds: s.reds.map(() => []), known: hands.map(() => []), laid: laid || hands.map(() => false), sum: sum || s.sum.map(() => 0), busy: false });
  s.melds = s.reds.map((_, i) => Object.fromEntries(Object.entries(melds[i] || {}).map(([r, text]) => [r, ids(text)]))); return t;
}
const pick = (t, text) => { const s = t.state; for (const f of text.split(' ')) { const c = s.hands[s.turn].find((x) => !s.pick.includes(x) && (f === 'X' ? game.isJoker(x) : x.startsWith(f))); assert.ok(c, `${f} fehlt`); t.act(s.turn, `wahl:${c}`); } };
const can = (t, id) => t.legal(t.state.turn).some((a) => a.id === id);
const all = (s) => [...s.hands.flat(), ...s.stock, ...s.pile, ...s.reds.flat(), ...s.melds.flatMap((m) => Object.values(m).flat()), ...(s.foot || []).flatMap((f) => f || [])];

test('Geben: 108 Karten, je nach Spielerzahl 15, 13 oder 11, rote Dreien liegen gleich aus', () => {
  for (const [n, each] of [[2, 15], [3, 13], [4, 11]]) for (let seed = 1; seed < 12; seed++) {
    const { state: s } = newTable(n, {}, seed); assert.equal(new Set(all(s)).size, 108); assert.deepEqual(s.hands.map((h) => h.length), Array(n).fill(each)); assert.ok(!s.hands.flat().some(game.isRed));
    const top = s.pile.at(-1); assert.ok(!game.isWild(top) && !game.isRed(top)); assert.equal(s.reds.length, n === 4 ? 2 : n);
  }
});

test('Erste Auslage: 50, 90 oder 120 Punkte je nach Stand, im Minus 15', () => {
  const lage = (sum) => setup({ hands: ['S4 H4 D4 SK HK DK CA HA C5 C6 C7', 'C8', 'D8', 'H8'], phase: 'spielen', sum: [sum, 0] });
  let t = lage(0); pick(t, 'S4 H4 D4'); assert.ok(!can(t, 'auslegen')); assert.match(t.view(0).prompt.de, /50 Punkte, das sind 15/); pick(t, 'SK HK DK'); assert.ok(!can(t, 'auslegen'), '45 reichen nicht');
  t = lage(-20); pick(t, 'S4 H4 D4'); assert.ok(can(t, 'auslegen')); assert.equal(game.need(lage(1500).state, 0), 90); assert.equal(game.need(lage(3000).state, 0), 120);
  t = lage(0); assert.equal(game.ready(t.state, 0), null, 'ohne Joker reicht es nicht');
  t = setup({ hands: ['SA HA X C5 C6 C7', 'C8', 'D8', 'H8'], phase: 'spielen' }); t.act(0, 'fertige'); assert.ok(can(t, 'auslegen')); t.act(0, 'auslegen'); assert.equal(t.state.melds[0].A.length, 3); assert.ok(game.isJoker(t.state.melds[0].A[0]));
});

test('Wilde Karten: mindestens zwei echte, höchstens drei wilde, sonst wählt man die Reihe', () => {
  const t = setup({ hands: ['X X C2 D2 SQ C5 C6 C7', 'C8', 'D8', 'H8'], melds: [{ K: 'SK HK DK CK', 9: 'S9 H9 D9' }], phase: 'spielen' });
  pick(t, 'X'); assert.ok(!can(t, 'auslegen')); assert.ok(can(t, 'an:K') && can(t, 'an:9')); t.act(0, 'an:K'); assert.equal(t.state.melds[0].K.length, 5);
  pick(t, 'X C2 D2'); assert.ok(!can(t, 'an:K'), 'das wären vier'); assert.ok(can(t, 'an:9')); t.act(0, `wahl:${t.state.pick.at(-1)}`); pick(t, 'SQ'); assert.ok(!can(t, 'auslegen'), 'nur eine echte Karte');
});

test('Paket: passt zur eigenen Reihe, mit Paar oder mit Joker, gefroren nur mit Paar', () => {
  const offen = { melds: [{ K: 'SK HK DK' }], pile: 'S4 H5 CK' }; let t = setup({ hands: ['C5 C6 C7', 'C8', 'D8', 'H8'], ...offen }); t.act(0, 'paket'); assert.equal(t.state.melds[0].K.length, 4); assert.equal(t.state.hands[0].length, 5); assert.deepEqual(t.state.pile, []); assert.equal(t.state.known[0].length, 2);
  t = setup({ hands: ['C5 C6 C7', 'C8', 'D8', 'H8'], ...offen, pile: 'S4 X CK' }); assert.ok(!can(t, 'paket'), 'gefroren'); assert.equal(t.view(0).zones.find((z) => z.id === 'pile').label.de, 'gefroren');
  t = setup({ hands: ['CK HK C7 C6', 'C8', 'D8', 'H8'], ...offen, pile: 'S4 X DK' }); assert.ok(can(t, 'paket'));
  t = setup({ hands: ['HQ X C7 C6', 'C8', 'D8', 'H8'], ...offen, pile: 'S4 CQ' }); t.act(0, 'paket'); assert.equal(t.state.melds[0].Q.length, 3);
  t = setup({ hands: ['HQ X C7 C6', 'C8', 'D8', 'H8'], ...offen, pile: 'S4 CQ', options: { gefroren: true } }); assert.ok(!can(t, 'paket'));
  t = setup({ hands: ['CK HK C7 C6', 'C8', 'D8', 'H8'], ...offen, pile: 'S4 C3' }); assert.ok(!can(t, 'paket'), 'schwarze Drei sperrt');
  t = setup({ hands: ['C5 C6 C7', 'C8', 'D8', 'H8'], melds: [{ 9: 'S9 H9 D9 C9 S9 H9 D9' }], pile: 'S4 C9', options: { fertig: true } }); assert.ok(!can(t, 'paket')); t = setup({ hands: ['C5 C6 C7', 'C8', 'D8', 'H8'], melds: [{ 9: 'S9 H9 D9 C9 S9 H9 D9' }], pile: 'S4 C9' }); assert.ok(can(t, 'paket'));
});

test('Paket als erste Auslage: braucht ein Paar und genug Punkte aus Hand und oberster Karte', () => {
  let t = setup({ hands: ['CK HK C7 C6', 'C8', 'D8', 'H8'], pile: 'S4 H5 DK' }); assert.ok(!can(t, 'paket'), '30 Punkte reichen nicht');
  t = setup({ hands: ['CK HK SA HA DA C7 C6', 'C8', 'D8', 'H8'], pile: 'S4 H5 DK' }); t.act(0, 'paket'); assert.equal(t.state.melds[0].K.length, 3); assert.equal(t.state.melds[0].A.length, 3); assert.equal(t.state.hands[0].length, 4);
  t = setup({ hands: ['CK X C7 C6 SA', 'C8', 'D8', 'H8'], pile: 'S4 H5 DK' }); assert.ok(!can(t, 'paket'), 'ein Joker ersetzt das Paar nicht');
});

test('Rote Drei wird ersetzt, eine Zwei friert ein, eine schwarze Drei sperrt', () => {
  const t = setup({ hands: ['C5 C6 D2 C3', 'C8 S8', 'D8', 'H8'], melds: [{}, { 8: 'H8 D8 S8' }], stock: 'S5 S6 H3', pile: 'C9' }); t.act(0, 'stapel'); assert.equal(t.state.reds[0].length, 1); assert.equal(t.state.hands[0].length, 5);
  pick(t, 'D2'); t.act(0, 'abwerfen'); assert.ok(game.frozen(t.state, 1)); assert.equal(t.state.turn, 1); assert.ok(!can(t, 'paket'));
});

test('Schluss: nur mit Canasta, Bonus 100, verdeckt 200 und ohne Mindestpunkte', () => {
  let t = setup({ hands: ['SK C5', 'C8 C9', 'D8', 'H8'], melds: [{ K: 'CK HK DK' }], phase: 'spielen' }); pick(t, 'SK'); assert.ok(!can(t, 'auslegen')); assert.match(t.view(0).prompt.de, /Canasta/);
  t = setup({ hands: ['SK C5', 'CA C9', 'D8', 'H8'], melds: [{ K: 'CK HK DK CK HK DK' }, { 4: 'S4 H4 D4' }], phase: 'spielen', laid: [true, false, false, false] }); pick(t, 'SK'); t.act(0, 'auslegen'); pick(t, 'C5'); t.act(0, 'abwerfen');
  assert.ok(t.roundOver); assert.deepEqual(t.result.points, [70 + 500 + 100 - 10, 15 - 30 - 10, 660, -25]); assert.deepEqual(t.result.winners, [0, 2]); assert.equal(t.result.heads[2].de, '+660 für euch');
  t = setup({ hands: ['S4 H4 D4 C4 S4 H4 D4', 'C8', 'D8', 'H8'], phase: 'spielen' }); t.act(0, 'fertige'); t.act(0, 'auslegen'); assert.ok(t.roundOver && t.state.hidden); assert.equal(t.result.points[0], 35 + 500 + 200 - 10);
  t = setup({ hands: ['S4 H4 D4 C4 S4 H4 D4', 'C8'], phase: 'spielen' }); assert.equal(t.state.rules.goals, 2, 'zu zweit braucht man zwei');
});

test('Schwarze Dreien liegen nur beim Schluss, rote zählen ohne Auslage minus', () => {
  const voll = { 9: 'S9 H9 D9 C9 S9 H9 D9' }; let t = setup({ hands: ['C3 S3 C3 C5 C6', 'C8', 'D8', 'H8'], melds: [voll], phase: 'spielen' }); pick(t, 'C3 S3 C3'); assert.ok(!can(t, 'auslegen')); t = setup({ hands: ['C3 S3 C3 C5', 'C8', 'D8', 'H8'], melds: [voll], phase: 'spielen' }); pick(t, 'C3 S3 C3'); assert.ok(can(t, 'auslegen'));
  t = setup({ hands: ['C5', 'C8', 'D8', 'H8'], melds: [voll], phase: 'spielen' }); t.state.reds = [['H3.0'], ['D3.0', 'H3.1']]; pick(t, 'C5'); t.act(0, 'abwerfen'); assert.ok(t.result.lines.some((l) => l.label.de.includes('rote Drei') && l.value === '100')); assert.ok(t.result.lines.some((l) => l.value === '−200'));
  t = setup({ hands: ['C5', 'C8', 'D8', 'H8'], melds: [voll, { K: 'SK HK DK' }], phase: 'spielen', options: { dreien: true } }); t.state.reds = [['H3.0'], ['D3.0']]; pick(t, 'C5'); t.act(0, 'abwerfen'); assert.ok(t.result.lines.some((l) => l.value === '−100'), 'mit Hausregel braucht es ein Canasta');
});

test('Joker-Canasta: eigene Reihe aus Jokern und Zweien', () => {
  const lage = (joker) => setup({ hands: ['X X C2 D2 S2 H2 C2 C5 C6', 'C8', 'D8', 'H8'], melds: [{ K: 'SK HK DK', Q: 'SQ HQ DQ' }], phase: 'spielen', options: { joker } });
  let t = lage(0); pick(t, 'X X C2 D2 S2 H2 C2'); assert.ok(!can(t, 'auslegen')); t = lage(2000); pick(t, 'X X C2 D2 S2 H2 C2'); t.act(0, 'auslegen'); assert.equal(t.state.melds[0].W.length, 7); assert.ok(game.account(t.state, 0).lines.some((l) => l.v === 2000));
});

test('Leerer Stapel: Wer das Paket nicht nehmen kann, beendet die Runde', () => {
  const t = setup({ hands: ['C5 C6 C7', 'C8 S9', 'D8', 'H8'], stock: '', phase: 'spielen' }); pick(t, 'C5'); t.act(0, 'abwerfen'); assert.ok(t.roundOver && t.state.dry); assert.equal(t.result.title.de, 'Der Stapel ist leer');
});

test('Zufallspartien mit allen Hausregeln: Keine Karte geht verloren, nichts wird verraten', () => {
  for (let k = 0; k < 24; k++) {
    const rng = makeRng(k + 1); const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable([2, 3, 4, 6][k % 4], options, k); const deal = all(t.state).length; let steps = 0;
    while (!t.roundOver) {
      assert.ok(steps++ < 9000, 'hängt'); const [seat] = t.turns(); const l = t.legal(seat); const named = l.filter((a) => a.label && !a.quiet); t.act(seat, (named.length && rng() < 0.6 ? rng.pick(named) : rng.pick(l)).id);
      if (steps % 40 === 0 && !t.roundOver) { assert.equal(new Set(all(t.state)).size, deal); assert.equal(all(t.state).length, deal); for (let s = 0; s < t.players; s++) { const x = game.determinize(t.state, s, rng); assert.deepEqual(game.view(x, s), game.view(t.state, s)); assert.equal(new Set(all(x)).size, deal); } }
    }
  }
});

test('KI: spielt auf allen Stufen erlaubt zu Ende, nimmt ein großes Paket und legt Fertiges aus', () => {
  for (const [n, options] of [[2, {}], [3, { gefroren: true }], [4, { joker: 1000, fertig: true, dreien: true }]]) { const t = newTable(n, options, 5); const rng = makeRng(2); let steps = 0; while (!t.roundOver) { assert.ok(steps++ < 3000, 'hängt'); const s = t.state.turn; t.act(s, think(t, s, brain, (s % 3) + 1, rng)); } assert.equal(t.result.points.length, n); }
  const t = setup({ hands: ['CK HK C7 C6 C5', 'C8 C4 D4 D5 D6', 'D8 S4 S5 S6 D7', 'H8 H4 H5 H6 H7'], melds: [{ A: 'SA HA DA' }], pile: 'S4 H5 D9 C9 CT D8 DK', stock: 'S5 S6 S7 S8 S9 ST SJ SQ C4 C5 C6 C7 C8 C9' }); for (const level of [2, 3]) assert.equal(think(t, 0, brain, level, makeRng(1)), 'paket');
});

test('Tipp: Von zwei gleichen Karten ist jede recht, der Tipp dreht sich nicht im Kreis', () => {
  const t = new Table({ game, manifest, players: 2, rounds: 1, seed: 8, dealer: 1 }); t.act(0, 'stapel'); const s = t.state; s.melds[0] = {}; s.hands[0] = ['C3.0', 'C3.1', 'S9.0', 'HK.0']; s.pick = ['C3.1'];
  let id = null; for (let i = 0; i < 6; i++) { id = think(t, 0, brain, 3, makeRng(1)); if (id === 'abwerfen') break; t.act(0, id); } const { goal } = brain; assert.equal(id, 'abwerfen'); assert.ok(goal().cards.length === 1);
  const why = game.explain(s, 0, `wahl:${goal().cards[0]}`, goal()); assert.ok(why.de.length > 8);
});

/* ------------------------------------------------------------ Profi (Stufe 4) */
/** Fragt Profi direkt, mit fester Zahl gedachter Verteilungen statt Uhr. Fehler im Gehirn fallen so auf. */
const fixed = (most) => makeBrain(kit, { most, least: most });
const ask4 = (t, mind, seed = 1, ms = 20, s = t.turns()[0]) => { const legal = t.legal(s); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat: s, level: 4, rng, ms, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
/** Der ganze Zug von Profi. Liefert, was er am Ende abwirft (Blatt), oder null, wenn er vorher Schluss macht. */
const turn4 = (t, seed, most = 120) => { const mind = fixed(most); const s = t.state.turn; for (let i = 0; i < 60 && !t.roundOver && t.state.turn === s; i++) { const id = ask4(t, mind, seed); const card = t.state.pick.at(-1); t.act(s, id); if (id === 'abwerfen') return kit.face(card); } return null; };
test('Profi: spielt in allen Spielweisen nur Erlaubtes und kommt zu Ende', () => {
  const mind = fixed(2); let k = 0; for (const [n, options] of [[4, {}], [2, {}], [3, { dritt: 'solo' }], [6, { sechs: 'dreier' }], [4, { art: 'samba' }], [4, { art: 'handfuss' }], [4, { art: 'bolivia' }], [4, { art: 'uruguay', joker: 1000 }], [4, { gefroren: true, fragen: 'muss', wilde: 2 }]]) {
    const t = newTable(n, options, 20 + k); k += 1; let steps = 0; while (!t.roundOver) { assert.ok(steps++ < 4000, JSON.stringify(options)); if (t.auto()) t.runAuto(); else t.act(t.turns()[0], ask4(t, mind, steps)); }
  }
});
test('Profi: nimmt ein großes Paket, macht Schluss, wenn er kann, und wirft dem Gegner kein volles Paket zu', () => {
  const stock = 'S5 S6 S7 S8 S9 ST SJ SQ C4 C5 C6 C7 C8 C9'; for (const seed of [1, 2, 3]) {
    assert.equal(ask4(setup({ hands: ['CK HK C7 C6 C5', 'C8 C4 D4 D5 D6', 'D8 S4 S5 S6 D7', 'H8 H4 H5 H6 H7'], melds: [{ A: 'SA HA DA' }], pile: 'S4 H5 D9 C9 CT D8 DK', stock }), fixed(120), seed), 'paket');
    const give = setup({ hands: ['CK C7 H7 C6 H5 SA', 'C8 C4 D4 D5 D6 DQ', 'D8 S4 S5 S6 D7', 'H8 H4 H5 H6 H7'], melds: [{ A: 'HA DA CA' }, { K: 'SK HK DK' }], pile: 'S4 H5 D9 C9 CT D8 DJ C9', stock, phase: 'spielen' }); assert.notEqual(turn4(give, seed), 'CK', 'Könige liegen beim Gegner, das Paket hat acht Karten');
    const out = setup({ hands: ['CK HK C7', 'C8', 'D8 S4', 'H8'], melds: [{ A: 'SA HA DA CA SA HA CA', K: 'SK DK SK' }, { Q: 'SQ HQ DQ CQ SQ HQ CQ', 9: 'S9 H9 D9' }], pile: 'S4', stock, phase: 'spielen' }); turn4(out, seed); assert.ok(out.roundOver, 'die Gegner haben je eine Karte: Schluss, solange es geht');
  }
});
test('Profi: hält sich an die Uhr', () => { const t = newTable(4, {}, 3); t.act(t.turns()[0], 'stapel'); const start = performance.now(); ask4(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
