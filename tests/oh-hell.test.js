/* Regeln von Oh Hell: Kartenzahl je Runde, Trumpf, Haken, Ansagen, Abrechnung, jede Hausregel, gedachte Verteilungen, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/oh-hell/game.js';
import makeBrain from '../packs/games/oh-hell/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/oh-hell/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit); const lab = brain._lab; const base = defaultOptions(manifest);
Object.assign(lab.SKILL[2], { ms: 1e6, bidMs: 1e6 }); Object.assign(lab.SKILL[3], { rounds: 1200, ms: 1e6, bid: 120, bidMs: 1e6 });   // feste Zahl von Durchgängen: Auch auf einem vollen Rechner kommt dasselbe heraus
const table = (options = {}, { players = 4, seed = 1, dealer = players - 1, round = 1, totals, carry } = {}) => { const t = new Table({ game, manifest, players, options: { ...base, ...options }, seed, dealer }); if (round > 1 || totals || carry) { t.round = round - 1; t.totals = totals || t.totals; t.carry = carry || null; t._startRound(); } return t; };
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const short = (list) => list.map((a) => (a.card || a.id).replace('.0', '')).join(' ');
/** Mitten im Spiel: vorgegebene Blätter, Trumpf und Ansagen. */
function lage(hands, { options = {}, trump = 'H', bids, tricks, turn = 0, count = 0, broken = false, k } = {}) {
  const t = table({ verlauf: 'runter', ...options }, { players: hands.length }); const s = t.state; const own = hands.map(ids); const used = own.flat();
  Object.assign(s, { phase: 'spiel', hands: own, k: k ?? own[0].length + count, trump, up: null, rest: kit.buildDeck(manifest.deck).filter((c) => c[0] !== 'X' && !used.includes(c)).slice(0, 9), turn, trick: [], count, broken, bids: bids || hands.map(() => 1), tricks: tricks || hands.map(() => 0), lim: hands.map(() => ({})), played: hands.map(() => []), seen: true }); return t;
}
const go = (t, text) => { for (const c of ids(text)) t.act(t.turns()[0], `play:${c}`); while (!t.roundOver && t.auto()) t.runAuto(); };
const can = (t) => short(t.legal(t.turns()[0]));
const bid = (t, ...list) => list.forEach((x) => t.act(t.turns()[0], `bid:${x}`));
const zahlen = (o, n = 4) => game.plan(n, { ...base, ...o }).map((r) => r.k).join(' ');
const pay = (o, b, t, k = 5) => game.points({ ...base, ...o }, b, t, k);

test('Kartenzahl: rauf und runter, runter und rauf, eine Richtung, immer gleich', () => {
  assert.equal(zahlen({}), '1 2 3 4 5 6 7 6 5 4 3 2 1'); assert.equal(zahlen({ verlauf: 'runterhoch', meist: 5 }), '5 4 3 2 1 2 3 4 5'); assert.equal(zahlen({ verlauf: 'hoch', meist: 5 }), '1 2 3 4 5'); assert.equal(zahlen({ verlauf: 'runter', meist: 5 }), '5 4 3 2 1'); assert.equal(zahlen({ verlauf: 'gleich', meist: 5 }, 3), '5 5 5 5 5 5');
  assert.equal(zahlen({ meist: 5, wende: 'zweimal' }), '1 2 3 4 5 5 4 3 2 1'); assert.equal(zahlen({ meist: 5, wende: 'jeder', verlauf: 'runterhoch' }, 3), '5 4 3 2 1 1 1 2 3 4 5'); assert.equal(zahlen({ verlauf: 'hoch', meist: 10 }, 7), '1 2 3 4 5 6 7', 'mehr gibt das Blatt nicht her'); assert.equal(game.plan(4, { ...base, verlauf: 'runter', meist: 0 })[0].k, 13); assert.equal(game.plan(7, { ...base, verlauf: 'runter', blatt: 32 })[0].k, 4);
});

test('Partie: Die Zahl der Runden kommt aus dem Verlauf, danach ist Schluss', () => {
  const t = table({ verlauf: 'hoch', meist: 5 }, { players: 3 }); assert.equal(t.rounds, 5); assert.equal(t.view(0).table.rounds, 5); const rng = makeRng(2); const sizes = [];
  while (!t.over) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } if (sizes.length < t.round) sizes.push(t.state.k); const [s] = t.turns(); t.act(s, rng.pick(t.legal(s)).id); } assert.equal(t.round, 5); assert.deepEqual(sizes, [1, 2, 3, 4, 5]);
  const day = new Table({ game, manifest, players: 4, rounds: 3, single: true, seed: 1 }); assert.equal(day.rounds, 3); assert.equal(day.state.k, 6, 'verkürzte Partie: die mittleren Runden');
});

test('Trumpf: aufgedeckte Karte, sonst reihum, nie, oder keiner, wenn alles verteilt ist', () => {
  const t = table({ verlauf: 'runter' }); assert.equal(t.state.up[0], t.state.trump); assert.equal(t.state.rest.length, 52 - 28 - 1); assert.ok(t.view(0).zones.some((z) => z.id === 'trumpf')); assert.equal(table({ verlauf: 'runter', meist: 0 }).state.trump, null);
  const farben = (trumpf) => [1, 2, 3, 4, 5].map((round) => table({ trumpf }, { round }).state.trump).join(); assert.equal(farben('reihum'), 'C,D,H,S,C'); assert.equal(farben('reihumohne'), 'C,D,H,S,'); assert.equal(farben('ohne'), ',,,,');
  assert.equal(table({ ohnerunde: 'eins' }).state.trump, null); assert.ok(table({ ohnerunde: 'eins' }, { round: 2 }).state.trump); assert.equal(table({ ohnerunde: 'gross' }, { round: 7 }).state.trump, null);
});

test('Die höchste Ansage wählt den Trumpf, bei Gleichstand die erste', () => {
  const t = table({ trumpf: 'ansage', verlauf: 'runter' }); bid(t, 2, 3, 3, 0); assert.equal(t.state.phase, 'trumpf'); assert.deepEqual(t.turns(), [1]); assert.equal(t.legal(1).length, 5); t.act(1, 'trumpf:S'); assert.equal(t.state.trump, 'S'); assert.equal(t.state.phase, 'spiel'); assert.equal(t.state.turn, 0);
  const o = table({ trumpf: 'ansage', verlauf: 'runter' }); bid(o, 2, 3, 3, 0); o.act(1, 'trumpf:N'); assert.equal(o.state.trump, null);
});

test('Bedienen, stechen, abwerfen: Trumpf schlägt alles, sonst die höchste der Farbe', () => {
  const t = lage(['C5 S9', 'C9 H2', 'H3 D4', 'CA D2']); go(t, 'C5'); assert.equal(can(t), 'C9'); assert.match(t.view(1).why['H2.0'].de, /Kreuz bedienen/); go(t, 'C9'); assert.equal(can(t), 'H3 D4'); go(t, 'H3 CA'); assert.equal(t.state.tricks[2], 1); assert.equal(t.state.turn, 2); assert.deepEqual(t.state.lim[2].C, [1, 0]);
  const n = lage(['C5 S9', 'C9 H2', 'H3 D4', 'CA D2'], { trump: null }); go(n, 'C5 C9 H3 CA'); assert.equal(n.state.tricks[3], 1);
});

test('Gesperrter Trumpf und Stechzwang', () => {
  const t = lage(['H5 S9 C3', 'S4 H2 C4', 'D7 D3 C5', 'S8 D2 C6'], { options: { gesperrt: true } }); assert.equal(can(t), 'S9 C3'); assert.match(t.view(0).why['H5.0'].de, /gesperrt/); go(t, 'S9 S4 D7 S8'); assert.equal(can(t), 'C3'); assert.equal(can(lage(['H5 H9', 'S4 H2', 'D7 D3', 'S8 D2'], { options: { gesperrt: true } })), 'H5 H9');
  const x = (zwang) => { const y = lage(['S9 C3', 'H7 S2', 'H5 H9', 'D2 C6'], { options: { zwang } }); go(y, 'S9 S2'); return y; }; assert.equal(can(x('frei')), 'H5 H9'); const z = lage(['S9 C3', 'H7 C4', 'H5 H9 D4', 'D2 C6'], { options: { zwang: 'stechen' }, k: 2 }); go(z, 'S9'); assert.equal(can(z), 'H7'); go(z, 'H7'); assert.equal(can(z), 'H5 H9');
  const u = lage(['S9 C3', 'H7 C4', 'H5 H9 D4', 'D2 C6'], { options: { zwang: 'ueber' }, k: 2 }); go(u, 'S9 H7'); assert.equal(can(u), 'H9'); assert.match(u.view(2).why['H5.0'].de, /höher trumpfen/); assert.match(u.view(2).why['D4.0'].de, /stechen/);
});

test('Zwei Joker: höchste Trümpfe, ohne Trumpffarbe eine eigene Gruppe', () => {
  const t = lage(['HA C2', 'X2 C3', 'X1 C4', 'H5 C5'], { options: { joker: true } }); go(t, 'HA'); assert.equal(can(t), 'X2', 'der Joker ist Trumpf und muss bedienen'); go(t, 'X2 X1 H5'); assert.equal(t.state.tricks[2], 1);
  const n = lage(['CA C2', 'X2 D3', 'CK C4', 'C9 C5'], { trump: null, options: { joker: true } }); go(n, 'CA'); assert.equal(can(n), 'X2 D3'); go(n, 'X2 CK C9'); assert.equal(n.state.tricks[1], 1); let up = null; for (let seed = 1; seed < 400 && !up; seed++) { const x = table({ joker: true, verlauf: 'runter' }, { seed }); if (x.state.up[0] === 'X') up = x; } assert.equal(up.state.trump, null, 'aufgedeckter Joker: keine Trumpffarbe');
});

test('Haken: Die Summe geht nie auf, außer er ist abgeschaltet', () => {
  const t = table({ verlauf: 'runter' }); bid(t, 2, 1, 3); assert.ok(!t.legal(3).some((a) => a.id === 'bid:1')); assert.equal(game.tempting(t.state, 3)[0].id, 'bid:1'); assert.match(game.tempting(t.state, 3)[0].why.de, /nicht genau 7/); const o = table({ verlauf: 'runter', haken: 'nie' }); bid(o, 2, 1, 3); assert.equal(o.legal(3).length, 8);
  const one = table(); bid(one, 0, 1, 0); assert.equal(one.auto().id, 'bleibt', 'eine Karte: Dem Letzten bleibt nur eine Zahl'); one.runAuto(); assert.deepEqual(one.state.bids, [0, 1, 0, 1]); const two = table({ haken: 'mehr' }); bid(two, 0, 1, 0); assert.equal(two.legal(3).length, 2);
});

test('Alle sagen zugleich an: geheim, bis der Letzte gewählt hat', () => {
  const t = table({ ansage: 'gleich', verlauf: 'runter' }); assert.deepEqual(t.turns(), [0, 1, 2, 3]); t.act(2, 'bid:3'); assert.deepEqual(t.turns(), [0, 1, 3]); assert.match(JSON.stringify(t.view(0).seats[2].badges), /hat gewählt/); assert.match(JSON.stringify(t.view(2).seats[2].badges), /angesagt: 3/); for (const [s, x] of [[0, 1], [3, 2], [1, 1]]) t.act(s, `bid:${x}`); assert.equal(t.auto().id, 'zeigen'); t.runAuto(); assert.deepEqual(t.state.bids, [1, 1, 3, 2]); assert.equal(t.state.phase, 'spiel');
});

test('Runden mit einer Karte: an der Stirn oder blind, die Karten fallen von selbst', () => {
  const t = table({ einzeln: 'stirn' }); const v = t.view(0); assert.equal(v.zones[0].cards[0].face, null); assert.ok(v.zones[1].cards[0].face); assert.equal(t.view(-1).zones[1].cards[0].face, null, 'Zuschauer sehen nichts'); bid(t, 1, 0, 0); t.runAuto(); assert.equal(t.auto().id, 'lege'); while (t.auto()) t.runAuto(); assert.ok(t.roundOver);
  const b = table({ einzeln: 'blind' }); assert.equal(b.view(0).zones[0].cards[0].face, null); assert.equal(b.view(0).zones[1].cards[0].face, null); assert.ok(table({ einzeln: 'blind' }, { round: 2 }).view(0).zones[0].cards[0].face, 'nur mit einer Karte');
});

test('Extrarunden: ohne Trumpf und blind mit den meisten Karten', () => {
  assert.deepEqual(game.plan(4, { ...base, sonder: true, meist: 5, verlauf: 'hoch' }).slice(-2).map((r) => [r.k, r.art]), [[5, 'ohne'], [5, 'blind']]); const o = { sonder: true, meist: 5, verlauf: 'hoch' }; assert.equal(table(o, { round: 6 }).state.trump, null); const b = table(o, { round: 7 }); assert.ok(b.view(0).zones[0].cards.every((c) => c.face === null)); bid(b, 1, 1, 1, 1); assert.ok(b.view(0).zones[0].cards.every((c) => c.face), 'nach dem Ansagen sieht man sein Blatt');
});

test('Wer zuerst ausspielt: links, höchste Ansage oder Geber, und das 32er Blatt', () => {
  const first = (erster) => { const t = table({ erster, verlauf: 'runter' }); bid(t, 1, 1, 4, 0); return t.state.turn; }; assert.equal(first('links'), 0); assert.equal(first('hoch'), 2); assert.equal(first('geber'), 3);
  const t = table({ blatt: 32, verlauf: 'runter' }); const all = [...t.state.hands.flat(), ...t.state.rest, t.state.up]; assert.equal(all.length, 32); assert.ok(all.every((c) => !'23456'.includes(c[1])));
});

test('Abrechnung: fünf Wertungen für Treffer', () => {
  assert.equal(pay({}, 3, 3), 13); assert.equal(pay({}, 0, 0), 10); assert.equal(pay({ wertung: 'zwanzig' }, 3, 3), 50); assert.equal(pay({ wertung: 'quadrat' }, 3, 3), 19); assert.equal(pay({ wertung: 'mal' }, 3, 3), 30); assert.equal(pay({ wertung: 'mal' }, 0, 0), 10); assert.equal(pay({ wertung: 'fuenf' }, 3, 3), 8);
  assert.equal(pay({ null: 'fuenf' }, 0, 0), 5); assert.equal(pay({ null: 'karten' }, 0, 0, 7), 12); assert.equal(pay({ voll: true }, 5, 5), 25); assert.equal(pay({ voll: true }, 1, 1, 1), 11, 'erst ab zwei Karten');
});
test('Abrechnung: sechs Strafen für Fehlansagen', () => {
  const x = (strafe) => pay({ strafe }, 3, 5); assert.equal(x('nichts'), 0); assert.equal(x('stiche'), 5); assert.equal(x('je1'), -2); assert.equal(x('zehn'), -10); assert.equal(x('je10'), -20); assert.equal(x('gleich'), -13);
  const t = lage(['HA', 'C3', 'S4', 'D5'], { k: 2, count: 1, bids: [2, 0, 1, 0], tricks: [1, 0, 0, 0], options: { strafe: 'je1' } }); go(t, 'HA C3 S4 D5'); assert.deepEqual(t.result.points, [12, 10, -1, 10]); assert.deepEqual(t.result.winners, [0, 1, 3]); assert.equal(t.result.heads[2].de, 'Einer zu wenig'); assert.equal(t.result.title.de, '3 von 4 haben getroffen');
});

test('Foul: Die Runde ist verloren, die anderen gelten als getroffen', () => {
  const t = lage(['C5 S9', 'C9 H2', 'H3 D4', 'CA D2'], { bids: [1, 1, 0, 1] }); go(t, 'C5'); t.setHelp(1, 'faul'); t.attempt(1, '?H2.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [11, 0, 10, 11]); assert.deepEqual(t.result.winners, [0, 2, 3]);
});

test('Erfolge: dreimal nacheinander, fünf angesagt, makellos', () => {
  const end = (bids, tricks, more = {}) => { const t = table({ verlauf: 'runter' }); Object.assign(t.state, { phase: 'ende', bids, tricks, k: 7, hands: [[], [], [], []], ...more }); return game.result(t.state); }; const f = (r, i) => r.feats?.[i] || [];
  assert.deepEqual(f(end([1, 5, 0, 0], [1, 5, 1, 0], { serie: [2, 0, 6, 1] }), 0), ['dreimal']); assert.deepEqual(f(end([1, 5, 0, 0], [1, 5, 1, 0], { serie: [2, 0, 6, 1] }), 1), ['fuenf']); assert.deepEqual(end([1, 5, 0, 0], [1, 5, 1, 0], { serie: [2, 0, 6, 1] }).carry.serie, [3, 1, 0, 2]); assert.deepEqual(f(end([1, 1, 0, 0], [1, 5, 1, 0], { serie: [6, 0, 0, 0], nr: 7, von: 7 }), 0), ['dreimal', 'makellos']); assert.deepEqual(f(end([1, 1, 0, 0], [1, 5, 1, 0], { serie: [5, 0, 0, 0], nr: 7, von: 7 }), 0), ['dreimal']);
});

test('Erfolge: null angesagt, als Einziger richtig', () => {
  const end = (bids, tricks, k) => { const t = table({ verlauf: 'runter' }); Object.assign(t.state, { phase: 'ende', bids, tricks, k, hands: [[], [], [], []] }); return game.result(t.state).feats || [[], [], [], []]; };
  assert.deepEqual(end([0, 1, 2, 1], [0, 1, 2, 2], 5), [['null'], [], [], []]); assert.deepEqual(end([0, 1, 1, 1], [0, 1, 1, 2], 4), [[], [], [], []], 'mit vier Karten zu leicht'); assert.deepEqual(end([1, 1, 2, 1], [1, 0, 1, 3], 5), [['einzig'], [], [], []]);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(5);
  for (const [players, options, round] of [[4, { verlauf: 'runter' }, 1], [5, { zwang: 'ueber', joker: true, verlauf: 'runter' }, 1], [3, { einzeln: 'stirn' }, 1], [7, { ansage: 'gleich', gesperrt: true, verlauf: 'runter' }, 2], [4, { sonder: true, verlauf: 'hoch', meist: 5 }, 7]]) for (let seed = 1; seed < 6; seed++) {
    const t = table(options, { players, seed, round }); let steps = 0;
    while (!t.roundOver) {
      if (steps++ % 3 === 0) for (let s = -1; s < players; s++) { const x = game.determinize(t.state, s, rng); assert.deepEqual(game.view(x, s), game.view(t.state, s)); assert.deepEqual([...x.hands.flat(), ...x.rest].sort(), [...t.state.hands.flat(), ...t.state.rest].sort()); x.hands.forEach((h, i) => { assert.equal(h.length, t.state.hands[i].length); if (i !== s) for (const c of h) { const l = t.state.lim[i][game.group(t.state, c)]; const v = game.height(t.state, c); assert.ok(!l || (v >= l[0] && v <= l[1])); } }); }
      if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); t.act(s, rng.pick(t.legal(s)).id);
    }
  }
});

test('KI: rechnet mit denselben Regeln wie das Spiel', () => {
  const rng = makeRng(3); let seen = 0;
  for (let k = 0; k < 60; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value])); const t = table(options, { players: 3 + (k % 5), seed: k, round: 1 + rng.int(5) });
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const l = t.legal(s); if (t.state.phase === 'spiel') { const w = lab.world(game.determinize(t.state, s, rng), s, game); const g = lab.fresh(w); lab.load(w, g); lab.moves(g); const mine = w.name.filter((_, c) => lab.L[(c / lab.W) | 0] >> c % lab.W & 1).sort(); assert.deepEqual(mine, l.map((a) => a.card).sort()); seen++; } t.act(s, rng.pick(l).id); }
  }
  assert.ok(seen > 400);
});

test('KI: spielt auf allen Stufen erlaubte Züge bis zum Ende', () => {
  for (const [players, options, round] of [[3, { trumpf: 'ansage', verlauf: 'runter' }, 1], [7, { einzeln: 'stirn' }, 1], [5, { ansage: 'gleich', joker: true, strafe: 'je10', verlauf: 'runter' }, 2], [4, { sonder: true, meist: 5, verlauf: 'hoch', trumpf: 'ansage' }, 7]]) {
    const t = table(options, { players, round, seed: 7 }); const rng = makeRng(3); let steps = 0; while (!t.roundOver) { assert.ok(steps++ < 200, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); t.act(s, think(t, s, brain, (s % 3) + 1, rng)); } assert.equal(t.result.points.length, players);
  }
});

Object.assign(lab.PROFI, { ms: 1e9, most: 80, rounds: 60, bids: 60 });   // Profi rechnet hier mit fester Zahl von Verteilungen, nicht nach der Uhr
test('Profi: spielt jede Spielart mit Erlaubtem zu Ende, bewertet nur, was der Sitz sieht, und hält die Zeit ein', () => {
  for (const [players, options] of [[4, { verlauf: 'runter' }], [3, { verlauf: 'runter', trumpf: 'ansage' }], [6, { verlauf: 'runter', meist: 5, joker: true, zwang: 'ueber' }], [5, { einzeln: 'blind' }], [4, { verlauf: 'runter', ansage: 'gleich', gesperrt: true, trumpf: 'ohne' }]]) {
    const t = table(options, { players, seed: 9 }); const rng = makeRng(3); let steps = 0; let k = 0;
    while (!t.roundOver) {
      assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; }
    const s = t.turns()[0]; if (t.state.phase === 'spiel' && t.legal(s).length > 1 && k++ % 3 === 0) { const [a, b] = [1, 2].map((n) => { const w = lab.world(game.determinize(t.state, s, makeRng(n)), s, game); lab.ready(w, t.state, makeRng(n)); const g = lab.fresh(w); lab.load(w, g); const m = lab.gauge(g); return JSON.stringify([...lab.CC.slice(0, m), ...lab.CV.slice(0, m)]); }); assert.equal(a, b, 'die Bewertung einer Karte hängt nur an dem, was der Sitz sieht'); }
      t.act(s, think(t, s, brain, 4, rng));
    } assert.equal(t.result.points.length, players);
  }
  const old = { ...lab.PROFI }; Object.assign(lab.PROFI, { ms: 0, most: 1e9, rounds: 1e9, bids: 1e9 }); try { const x = table({}, { seed: 3 }); while (x.auto()) x.runAuto(); const at = performance.now(); think(x, x.turns()[0], brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - at < 1500, 'die Uhr begrenzt das Rechnen'); } finally { Object.assign(lab.PROFI, old); }
});

test('KI: nimmt den nötigen Stich, duckt sich danach und liest die Stirn der anderen', () => {
  const rng = makeRng(1); const ask = (t, level) => think(t, t.turns()[0], brain, level, rng);
  for (const level of [2, 3, 4]) {
    let t = lage(['C5 S9', 'C9 S4', 'C2 D4', 'CA C3'], { count: 3, bids: [2, 1, 1, 1], tricks: [1, 1, 1, 0] }); go(t, 'C5 C9 C2'); assert.equal(ask(t, level), 'play:CA.0', `Stufe ${level}: Stich nehmen`);
    t = lage(['CJ S9', 'C9 S4', 'C2 D4', 'CA C3'], { count: 3, bids: [2, 1, 1, 0], tricks: [1, 1, 1, 0] }); t.state.rest = ids('S5 S6 S7 D5 D6 D7 D8 D9 DT'); go(t, 'CJ C9 C2'); assert.equal(ask(t, level), 'play:C3.0', `Stufe ${level}: ducken`);
    const s = table({ einzeln: 'stirn', haken: 'nie' }); Object.assign(s.state, { trump: 'H', up: 'H3.0', hands: [['D9.0'], ['HA.0'], ['S4.0'], ['C7.0']] }); assert.equal(ask(s, level), 'bid:0', 'das Trumpf-Ass liegt offen'); s.state.hands[1] = ['C2.0']; assert.equal(ask(s, level), 'bid:1', 'niemand hat Trumpf');
  }
  const t = table({ verlauf: 'runter', meist: 5, haken: 'nie' }); t.state.trump = 'H'; t.state.up = 'H2.0'; const want = ids('HA HK HQ HJ SA'); const rest = [...t.state.hands.flat(), ...t.state.rest].filter((c) => !want.includes(c) && c !== 'H2.0'); t.state.hands = [want, rest.slice(0, 5), rest.slice(5, 10), rest.slice(10, 15)]; t.state.rest = rest.slice(15); assert.ok(Number(ask(t, 3).slice(4)) >= 4);
});
