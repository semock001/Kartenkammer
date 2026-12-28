/* Regeln von Euchre: Geben, Trumpf bestimmen, die beiden Buben, allein spielen, Abrechnung, jede Hausregel, gedachte Verteilungen, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, playerCounts } from '../core/runtime.js';
import makeGame from '../packs/games/euchre/game.js';
import makeBrain from '../packs/games/euchre/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/euchre/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit); const lab = brain._lab;
const table = (options = {}, { players = 4, seed = 1, dealer = players - 1 } = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const short = (list) => list.map((a) => (a.card || a.id).replace('.0', '')).join(' ');
/** Vor dem Ansagen mit festen Blättern: up liegt offen, rest verdeckt. */
function blatt(hands, up, { options, dealer = 3, rest = '' } = {}) { const t = table(options, { players: hands.length, dealer }); const s = t.state; Object.assign(s, { phase: 'nehmen', stage: 1, hands: hands.map(ids), up: `${up}.0`, farbe: up[0], los: false, kitty: ids(rest).map((card) => ({ card, by: null })), queue: game.order(s), said: hands.map(() => null) }); [s.turn] = s.queue; return t; }
/** Mitten im Spiel. */
function lage(hands, { mode = 'H', maker = 0, turn = 0, count = 0, tricks, options, allein = false, aus = [], gegen = null } = {}) { const t = table(options, { players: hands.length }); Object.assign(t.state, { phase: 'spiel', hands: hands.map(ids), mode, maker, turn, count, tricks: tricks || hands.map(() => 0), allein, aus, gegen, up: null, kitty: [], queue: [], genommen: null }); return t; }
const go = (t, text) => { for (const c of ids(text)) t.act(t.turns()[0], `play:${c}`); while (!t.roundOver && t.auto()) t.runAuto(); };
const act = (t, ...list) => list.forEach((id) => t.act(t.turns()[0], id));
const can = (t) => short(t.legal(t.turns()[0]));
/** Fertige Runde: Stiche je Sitz. */
const ende = (tricks, { options, maker = 0, allein = false, gegen = null, aus = allein ? [2] : [] } = {}) => { const t = table(options, { players: tricks.length }); Object.assign(t.state, { phase: 'ende', mode: 'H', maker, allein, gegen, aus, tricks, count: 5, hands: tricks.map(() => []) }); return game.result(t.state); };

test('Geben: fünf Karten, eine offen, der Rest verdeckt, zu sechst mit 32 Karten', () => {
  assert.deepEqual(playerCounts(manifest), [2, 3, 4, 6]);
  for (const [players, options, all, kitty] of [[4, {}, 24, 3], [4, { blatt: 28 }, 28, 7], [4, { blatt: 32, benny: 'joker' }, 33, 12], [3, {}, 24, 8], [2, {}, 24, 13], [6, {}, 32, 1], [6, { benny: 'zwei' }, 33, 2]]) { const { state } = table(options, { players }); assert.deepEqual(state.hands.map((h) => h.length), Array(players).fill(5)); assert.equal(state.kitty.length, kitty); assert.equal(new Set([...state.hands.flat(), state.up, ...state.kitty.map((x) => x.card)]).size, all); }
});

test('Reihenfolge: rechter und linker Bube, der linke gehört ganz zum Trumpf', () => {
  const order = ids('HJ DJ HA HK HQ HT H9'); for (let i = 1; i < order.length; i++) assert.ok(game.height('H', order[i - 1]) > game.height('H', order[i])); assert.equal(game.group('H', 'DJ.0'), 'H'); assert.equal(game.group('S', 'CJ.0'), 'S'); assert.equal(game.group('H', 'CJ.0'), 'C'); assert.equal(game.group('N', 'DJ.0'), 'D');
  const t = lage(['HA C9', 'DJ D9', 'HK S9', 'HJ CT']); go(t, 'HA'); assert.equal(can(t), 'DJ', 'muss mit dem Karo-Buben Herz bedienen'); assert.match(t.view(1).why['D9.0'].de, /Herz bedienen/); go(t, 'DJ HK HJ'); assert.equal(t.state.tricks[3], 1);
  const d = lage(['DA C9', 'DJ S9', 'DK ST', 'D9 CT']); go(d, 'DA'); assert.equal(can(d), 'DJ S9', 'er muss kein Karo bedienen'); go(d, 'S9 DK D9'); assert.equal(d.state.tricks[0], 1);
});

test('Erste Runde: Wer bestellt, macht die Farbe zum Trumpf, der Geber nimmt auf und legt ab', () => {
  const t = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK'); assert.equal(can(t), 'passen nehmen nehmen:allein'); act(t, 'passen', 'nehmen'); assert.equal(t.state.mode, 'H'); assert.equal(t.state.maker, 1); assert.equal(t.state.phase, 'ablegen'); assert.deepEqual(t.turns(), [3]); assert.equal(t.legal(3).length, 6); assert.ok(t.state.hands[3].includes('HK.0'));
  act(t, 'leg:DA.0'); assert.equal(t.state.hands[3].length, 5); assert.equal(t.state.phase, 'spiel'); assert.equal(t.state.turn, 0); assert.equal(t.state.kitty.at(-1).by, 3);
});

test('Zweite Runde: eine andere Farbe, der Schalter für allein, sonst gibt der Nächste neu', () => {
  const t = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK'); act(t, 'passen', 'passen', 'passen', 'passen'); assert.equal(t.state.phase, 'farbe'); assert.equal(can(t), 'passen allein farbe:C farbe:S farbe:D'); act(t, 'allein'); assert.equal(t.legal(0)[1].selected, true); act(t, 'farbe:C'); assert.ok(t.state.allein); assert.deepEqual(t.state.aus, [2]); assert.equal(t.state.phase, 'spiel'); assert.equal(t.state.turn, 0);
  const n = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK'); act(n, 'passen', 'passen', 'passen', 'passen', 'allein', 'passen'); assert.equal(n.legal(1)[1].selected, false, 'der Schalter gilt nur für einen'); act(n, 'passen', 'passen', 'passen'); assert.equal(n.state.dealer, 0, 'der Geber wandert weiter'); assert.equal(n.state.phase, 'nehmen'); assert.deepEqual(n.turns(), [1]);
});

test('Geber muss: Passen alle, nennt er eine Farbe', () => { const t = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { options: { alle: 'geber' } }); act(t, ...Array(7).fill('passen')); assert.equal(can(t), 'allein farbe:C farbe:S farbe:D'); });

test('Allein: Der Partner setzt aus, ist er Geber, nimmt niemand die Karte', () => {
  const t = blatt(['HJ DJ HA CA C9', 'CT SK DT S9 D9', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { dealer: 2 }); act(t, 'passen', 'nehmen:allein'); assert.equal(t.state.phase, 'spiel'); assert.equal(t.state.up, 'HK.0'); assert.deepEqual(t.state.aus, [2]); assert.equal(t.state.turn, 3); go(t, 'CK CA CT'); assert.equal(t.state.count, 1, 'drei Karten machen den Stich'); assert.equal(t.state.turn, 0); assert.equal(t.view(2).idle, true);
});

test('Aufspiel beim Alleingang: links vom Geber oder links vom Alleinspieler', () => {
  for (const [aufspiel, first] of [['links', 0], ['gegner', 2]]) { const t = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { options: { aufspiel } }); act(t, 'passen', 'nehmen:allein'); assert.equal(t.state.phase, 'spiel', 'der Geber ist der Partner und setzt aus'); assert.equal(t.state.turn, first); }
});

test('Benny: höchster Trumpf, liegt er oben, wird die Farbe gelost', () => {
  for (const [benny, card] of [['joker', 'X1'], ['zwei', 'S2']]) { const t = lage(['HJ C9', `${card} D9`, 'HK S9', 'DJ CT'], { options: { benny } }); go(t, 'HJ'); assert.equal(can(t), card); go(t, `${card} HK DJ`); assert.equal(t.state.tricks[1], 1); }
  let t = null; for (let seed = 1; seed < 400 && !t; seed++) { const x = table({ benny: 'zwei' }, { seed }); if (x.state.up === 'S2.0') t = x; } assert.ok(t.state.los); assert.ok('CSHD'.includes(t.state.farbe)); const n = lage(['CA C9', 'X1 D9', 'CK S9', 'CJ CT'], { mode: 'N', options: { benny: 'joker' } }); go(n, 'CA'); assert.equal(can(n), 'X1 D9'); go(n, 'X1 CK CJ'); assert.equal(n.state.tricks[1], 1);
});

test('Ohne Trumpf: Buben sind gewöhnlich, umgekehrt gewinnt die Neun', () => {
  const o = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { options: { ohne: 'beide' } }); act(o, 'passen', 'passen', 'passen', 'passen'); assert.equal(can(o), 'passen allein farbe:C farbe:S farbe:D farbe:N farbe:L');
  const n = lage(['HJ C9', 'HQ D9', 'HA S9', 'H9 CT'], { mode: 'N' }); go(n, 'HJ HQ HA H9'); assert.equal(n.state.tricks[2], 1); const l = lage(['HJ C9', 'HQ D9', 'HA S9', 'H9 CT'], { mode: 'L' }); go(l, 'HJ HQ HA H9'); assert.equal(l.state.tricks[3], 1);
});

test('Farmer’s Hand: drei Neunen oder Zehnen tauschen', () => {
  let t = null; for (let seed = 1; seed < 300 && !t; seed++) { const x = table({ unten: true }, { seed }); if (x.state.phase === 'tausch') t = x; } assert.ok(t); const [s] = t.turns(); const a = t.legal(s).find((x) => x.id.startsWith('unten')); const r = a.id.slice(6); const hidden = t.state.kitty.map((x) => x.card); t.act(s, a.id); assert.ok(hidden.every((c) => t.state.hands[s].includes(c))); assert.equal(t.state.kitty.length, 3); assert.ok(t.state.kitty.every((x) => x.by === s && x.card[1] === r)); assert.equal(t.state.phase, 'nehmen'); assert.equal(table({ unten: true }, { players: 6 }).state.phase, 'nehmen', 'zu sechst liegen keine drei Karten verdeckt');
});

test('Neu geben bei schwachem Blatt', () => {
  const find = (neugeben, ok) => { for (let seed = 1; seed < 3000; seed++) { const x = table({ neugeben }, { seed }); if (x.state.phase === 'tausch' && ok(x.state.hands[x.state.turn])) return x; } return null; }; const t = find('bauer', () => true); const [s] = t.turns(); assert.ok(t.state.hands[s].every((c) => '9T'.includes(c[1]))); const before = t.state.hands.flat().join(); t.act(s, 'neu'); assert.notEqual(t.state.hands.flat().join(), before);
  const o = find('ohnebild', (h) => h.some((c) => c[1] === 'A')); const h = o.state.hands[o.state.turn]; assert.ok(h.every((c) => '9TA'.includes(c[1]) && c[0] !== o.state.farbe)); act(o, 'behalten'); assert.notEqual(o.state.turn, null);
});

test('Trumpf nur mit eigener Karte: Sonst wird von selbst gepasst', () => {
  const t = blatt(['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { options: { besitz: true } }); assert.equal(t.auto().id, 'passen'); t.runAuto(); assert.deepEqual(t.turns(), [1]); act(t, 'passen'); t.runAuto(); act(t, 'passen'); assert.equal(t.state.phase, 'farbe'); assert.equal(can(t), 'passen allein farbe:C farbe:S farbe:D'); act(t, 'passen'); assert.equal(can(t), 'passen allein farbe:C farbe:S farbe:D');
});

test('Kanadisch: Wer den Partner aufnehmen lässt, spielt allein', () => { const h = ['CA C9 S9 ST D9', 'HJ HA CT SK DT', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA']; const t = blatt(h, 'HK', { options: { partnerallein: true } }); assert.equal(can(t), 'passen nehmen nehmen:allein'); act(t, 'passen'); assert.equal(can(t), 'passen nehmen:allein'); act(t, 'passen', 'passen'); assert.equal(can(t), 'passen nehmen nehmen:allein', 'der Geber selbst ist frei'); });

test('Beste Karte vom Partner: Er gibt eine, der Spieler legt eine weg', () => {
  const t = blatt(['HJ DJ HA CA C9', 'CT SK DT S9 D9', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { options: { beste: true } }); act(t, 'nehmen:allein', 'leg:DA.0'); assert.equal(t.state.phase, 'beste'); assert.deepEqual(t.turns(), [2]); act(t, 'gib:SA.0'); assert.deepEqual(t.turns(), [0]); assert.equal(t.legal(0).length, 6); act(t, 'leg:C9.0'); assert.ok(t.state.hands[0].includes('SA.0')); assert.equal(t.state.phase, 'spiel');
});

test('Allein dagegenhalten: Der Partner des Gegners setzt aus, vier Punkte beim Auflaufen', () => {
  const t = blatt(['HJ DJ HA CA C9', 'CT SK DT S9 D9', 'DK DQ SA SQ CJ', 'H9 HT CK CQ DA'], 'HK', { options: { gegenallein: true } }); act(t, 'nehmen', 'leg:DA.0'); assert.equal(t.state.phase, 'gegen'); assert.deepEqual(t.turns(), [1]); act(t, 'weiter', 'gegen'); assert.deepEqual(t.state.aus, [1]); assert.equal(t.state.gegen, 3); assert.equal(t.state.phase, 'spiel'); assert.deepEqual(ende([2, 0, 0, 3], { gegen: 3, aus: [1] }).points, [0, 4, 0, 4]); assert.deepEqual(ende([3, 0, 0, 2], { gegen: 3, aus: [1] }).points, [1, 0, 1, 0]);
});

test('Abrechnung: ein Punkt, zwei für alle fünf, vier allein, zwei für die Gegner', () => {
  assert.deepEqual(ende([2, 1, 1, 1]).points, [1, 0, 1, 0]); assert.deepEqual(ende([3, 0, 2, 0]).points, [2, 0, 2, 0]); assert.deepEqual(ende([5, 0, 0, 0], { allein: true }).points, [4, 0, 4, 0]); assert.deepEqual(ende([4, 1, 0, 0], { allein: true }).points, [1, 0, 1, 0]); const r = ende([1, 2, 1, 1]); assert.deepEqual(r.points, [0, 2, 0, 2]); assert.deepEqual(r.winners, [1, 3]); assert.match(r.title.de, /aufgelaufen/);
  assert.deepEqual(ende([5, 0, 0, 0], { allein: true, options: { alleinwert: 5 } }).points, [5, 0, 5, 0]); assert.deepEqual(ende([0, 3, 0, 2]).points, [0, 2, 0, 2]); assert.deepEqual(ende([0, 3, 0, 2], { options: { super: true } }).points, [0, 4, 0, 4]); assert.deepEqual(ende([1, 3, 0, 1], { options: { super: true } }).points, [0, 2, 0, 2]);
});

test('Zu zweit, zu dritt, zu sechst: Seiten und Punkte', () => {
  assert.deepEqual(ende([3, 2]).points, [1, 0]); assert.deepEqual(ende([5, 0]).points, [2, 0]); assert.deepEqual(ende([2, 3]).points, [0, 2]); assert.deepEqual(ende([5, 0, 0]).points, [3, 0, 0]); assert.deepEqual(ende([2, 2, 1]).points, [0, 2, 2]); assert.deepEqual(ende([2, 2, 1], { options: { dritt: 'minus' } }).points, [-2, 0, 0]);
  assert.deepEqual(table({}, { players: 6 }).state.team, [0, 1, 0, 1, 0, 1]); assert.deepEqual(ende([1, 1, 1, 0, 1, 1]).points, [1, 0, 1, 0, 1, 0]); const p = { sechser: 'paare' }; assert.deepEqual(table(p, { players: 6 }).state.team, [0, 1, 2, 0, 1, 2]); assert.deepEqual(ende([1, 1, 1, 0, 1, 1], { options: p }).points, [0, 2, 2, 0, 2, 2]); assert.deepEqual(table({}, { players: 6 }).state.aus, []);
  const t = table({}, { players: 3 }); assert.ok(!t.legal(t.turns()[0]).some((a) => a.id.includes('allein')), 'ohne Partner kein Alleingang'); assert.equal(table({ ziel: 5 }).goal, 5);
});

test('Foul: zwei Punkte für die andere Seite, egal wer Trumpf bestimmt hat', () => {
  for (const [maker, points] of [[1, [2, 0, 2, 0]], [0, [2, 0, 2, 0]]]) { const t = lage(['HA C9', 'DJ D9', 'HK S9', 'HJ CT'], { maker }); go(t, 'HA'); t.setHelp(1, 'faul'); t.attempt(1, '?D9.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, points); assert.deepEqual(t.result.winners, [0, 2]); }
});

test('Erfolge: abgewehrt, durchmarsch, allein', () => {
  const f = (r) => r.feats; assert.deepEqual(f(ende([1, 2, 1, 1])), [[], ['abgewehrt'], [], ['abgewehrt']]); assert.deepEqual(f(ende([3, 0, 2, 0])), [['durchmarsch'], [], ['durchmarsch'], []]); assert.deepEqual(f(ende([5, 0, 0, 0], { allein: true })), [['durchmarsch', 'allein', 'vier'], [], [], []]); assert.equal(f(ende([2, 1, 1, 1])), undefined);
  assert.deepEqual(f(ende([1, 4, 0, 0])), [[], ['abgewehrt', 'vier', 'blamage'], [], ['abgewehrt', 'blamage']]);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(5);
  for (const [players, options] of [[4, {}], [4, { benny: 'joker', unten: true, beste: true, gegenallein: true, ohne: 'beide' }], [3, { blatt: 32 }], [6, { sechser: 'paare' }], [2, { neugeben: 'ohnebild' }]]) for (let seed = 1; seed < 12; seed++) {
    const t = table(options, { players, seed }); let k = 0;
    while (!t.roundOver) {
      if (k++ % 2 === 0) for (let s = -1; s < players; s++) {
        const x = game.determinize(t.state, s, rng); assert.deepEqual(game.view(x, s), game.view(t.state, s)); const all = (y) => [...y.hands.flat(), ...y.kitty.map((o) => o.card)].sort(); assert.deepEqual(all(x), all(t.state)); x.hands.forEach((h, i) => { assert.equal(h.length, t.state.hands[i].length); if (i !== s) for (const c of h) assert.ok(!t.state.lim[i][game.group(t.state.mode, c)]); });
        const { genommen, dealer, mode } = t.state; if (genommen && s >= 0 && s !== dealer && !t.state.lim[dealer][mode] && t.state.hands[dealer].some((c) => t.state.known[dealer][c] !== s)) assert.ok(x.hands[dealer].includes(genommen), 'die aufgenommene Karte hat der Geber');
      }
      if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); t.act(s, rng.pick(t.legal(s)).id);
    }
  }
});

test('KI: rechnet mit denselben Regeln wie das Spiel', () => {
  const rng = makeRng(3); let seen = 0; for (let k = 0; k < 120; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value])); const t = table(options, { players: [2, 3, 4, 6][k % 4], seed: k });
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const l = t.legal(s); if (t.state.phase === 'spiel') { const w = lab.world(game.determinize(t.state, s, rng), s, game); const g = lab.fresh(w.n); lab.load(w, g); lab.moves(g); assert.deepEqual(w.name.filter((_, c) => lab.L[(c / lab.W) | 0] >> c % lab.W & 1).sort(), l.map((a) => a.card).sort()); seen++; } t.act(s, rng.pick(l).id); }
    const pts = t.result.points; assert.equal(pts.length, t.players);
  } assert.ok(seen > 600);
});

test('KI: spielt auf allen Stufen erlaubte Züge bis zum Ende', () => {
  for (const [players, options] of [[4, { gegenallein: true, beste: true, benny: 'joker', ohne: 'beide', alle: 'geber' }], [2, {}], [3, { dritt: 'minus', unten: true }], [6, { neugeben: 'ohnebild' }]]) for (let seed = 1; seed < 5; seed++) { const t = table(options, { players, seed }); const rng = makeRng(seed); let k = 0; while (!t.roundOver) { assert.ok(k++ < 300, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); t.act(s, think(t, s, brain, ((s + seed) % 3) + 1, rng)); } assert.equal(t.result.points.length, players); }
});

Object.assign(lab.PROFI, { ms: 1e9, most: 80, rounds: 60, bids: 60 });   // Profi rechnet hier mit fester Zahl von Verteilungen, nicht nach der Uhr
test('Profi: spielt jede Spielart mit Erlaubtem zu Ende, bewertet nur, was der Sitz sieht, und hält die Zeit ein', () => {
  for (const [players, options] of [[4, {}], [4, { benny: 'joker', ohne: 'beide', gegenallein: true }], [2, {}], [3, { dritt: 'minus' }], [6, {}], [6, { sechser: 'paare' }]]) {
    const t = table(options, { players, seed: 9 }); const rng = makeRng(3); let steps = 0; let k = 0;
    while (!t.roundOver) {
      assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; }
    const s = t.turns()[0]; if (t.state.phase === 'spiel' && t.legal(s).length > 1 && k++ % 3 === 0) { const [a, b] = [1, 2].map((n) => { const w = lab.world(game.determinize(t.state, s, makeRng(n)), s, game); const g = lab.fresh(w.n); lab.load(w, g); const m = lab.gauge(g); return JSON.stringify([...lab.CC.slice(0, m), ...lab.CV.slice(0, m)]); }); assert.equal(a, b, 'die Bewertung einer Karte hängt nur an dem, was der Sitz sieht'); }
      t.act(s, think(t, s, brain, 4, rng));
    } assert.equal(t.result.points.length, players);
  }
  const old = { ...lab.PROFI }; Object.assign(lab.PROFI, { ms: 0, most: 1e9, rounds: 1e9, bids: 1e9 }); try { const x = table({}, { seed: 3 }); while (x.auto()) x.runAuto(); const at = performance.now(); think(x, x.turns()[0], brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - at < 1500, 'die Uhr begrenzt das Rechnen'); } finally { Object.assign(lab.PROFI, old); }
});

test('KI: nimmt ein starkes Blatt auf, spielt das beste allein, passt mit nichts und legt klug ab', () => {
  const rng = makeRng(1); const ask = (t, level = 3) => think(t, t.turns()[0], brain, level, rng);
  for (const level of [2, 3, 4]) {
    let t = blatt(['CA C9 S9 ST D9', 'DK DT CT SK S9', 'DQ SA SQ CQ CJ', 'HA HT DJ C9 DA'], 'HK'); act(t, 'passen', 'passen', 'passen'); assert.match(ask(t, level), /^nehmen/, 'vier Trümpfe'); t = blatt(['C9 CT S9 D9 SQ', 'DK DT CJ SK ST', 'DQ SA SJ CQ CK', 'HA HT DJ C9 DA'], 'HK'); assert.equal(ask(t, level), 'passen', 'gar nichts');
    t = blatt(['HJ DJ HA HQ CA', 'DK DT CJ SK ST', 'DQ SA SJ CQ CK', 'HT H9 C9 D9 DA'], 'HK'); assert.equal(ask(t, level), 'nehmen:allein');
  }
  const t = blatt(['CA C9 S9 ST D9', 'DK DT CT SK SJ', 'DQ SA SQ CQ CJ', 'HA HT DJ C9 DA'], 'HK'); act(t, 'passen', 'passen', 'passen', 'nehmen'); assert.equal(ask(t), 'leg:C9.0', 'die einzige Kreuz-Karte');
  const p = lage(['HA C9', 'CT SK', 'SA HQ', 'S9 DA'], { maker: 1, turn: 1, count: 3, tricks: [1, 1, 0, 1] }); go(p, 'SK SA S9'); for (const level of [3, 4]) assert.equal(ask(p, level), 'play:C9.0', 'der Partner gewinnt schon, der Trumpf bleibt');
});
