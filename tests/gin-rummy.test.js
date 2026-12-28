/* Regeln von Gin Rommé: Aufteilung, Klopfen, Anlegen, Unterbieten, Gin, Oklahoma, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/gin-rummy/game.js';
import makeBrain from '../packs/games/gin-rummy/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/gin-rummy/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (options = {}, seed = 1) => new Table({ game, manifest, players: 2, options: { ...defaultOptions(manifest), ...options }, seed, dealer: 1 });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.slice(0, 2)).join(' ');
function setup({ options = {}, haende, ablage = 'SK', stapel = 'C2 D9 H9 S9 CK DK', phase = 'ziehen', turn = 0, ...more }) {
  const table = newTable(options); Object.assign(table.state, { hands: haende.map(ids), pile: ids(ablage), stock: ids(stapel), phase, turn, first: false, known: [[], []], refused: [[], []], knock: null, taken: null, limit: 10, double: false, ...more }); return table;
}
const verbs = (table, seat) => table.legal(seat).map((a) => a.id.replace('.0', ''));
const go = (table) => { while (!table.roundOver && table.auto()) table.runAuto(); };

test('Geben: zehn Karten für jeden, eine offen, der andere darf sie zuerst nehmen', () => {
  const t = newTable(); const s = t.state; assert.deepEqual(s.hands.map((h) => h.length), [10, 10]); assert.equal(s.stock.length, 31); assert.equal(new Set([...s.hands.flat(), ...s.stock, ...s.pile]).size, 52);
  assert.deepEqual(verbs(t, 0), ['nehmen', 'passen']); t.act(0, 'passen'); assert.deepEqual(t.turns(), [1]); t.act(1, 'passen');
  assert.deepEqual(verbs(t, 0), ['stapel'], 'wollte sie niemand, geht es nur mit dem Stapel weiter'); t.act(0, 'stapel'); assert.equal(s.hands[0].length, 11);
  const n = newTable(); const [up] = n.state.pile; n.act(0, 'nehmen'); assert.ok(!verbs(n, 0).includes(`ab:${up.slice(0, 2)}`), 'nicht gleich wieder abwerfen'); assert.deepEqual(n.state.known[0], [up]);
});

test('Aufteilung: findet immer den kleinsten Rest, auch wenn Karten doppelt passen', () => {
  const left = (text) => game.leftOf(ids(text));
  assert.equal(left('C5 S5 H5 C6 C7 HK'), 10 + 10, 'die Reihe spart mehr als der Satz'); assert.equal(left('C5 S5 H5 D5 C6 C7 HK'), 10, 'vier Fünfen: eine wandert in die Reihe');
  assert.equal(left('CA C2 C3'), 0); assert.equal(left('CQ CK CA'), 21, 'das Ass ist niedrig'); assert.equal(left('C3 C4 C5 C6 S6 H6'), 0, 'eine Sechs in den Satz, der Rest bleibt eine Reihe') ;
  const rng = makeRng(3); const deck = kit.buildDeck(manifest.deck);
  const slow = (cards) => { const all = game.combos(cards); let best = 999; const walk = (i, rest) => { best = Math.min(best, kit.sum(rest, (c) => Math.min(10, 'A23456789TJQK'.indexOf(c[1]) + 1))); for (let k = i; k < all.length; k++) if (all[k].every((c) => rest.includes(c))) walk(k + 1, rest.filter((c) => !all[k].includes(c))); }; walk(0, cards); return best; };
  for (let n = 0; n < 1500; n++) {
    const cards = kit.shuffle(n % 3 ? deck.filter((c) => 'A2345678'.includes(c[1]) && (n % 2 || c[0] !== 'D')) : deck, rng).slice(0, 11); const a = game.arrange(cards);
    assert.equal(a.left, slow(cards), faces(cards)); assert.equal(game.leftOf(a.rest) >= a.left, true); assert.deepEqual([...a.melds.flat(), ...a.rest].sort(), [...cards].sort());
  }
});

test('Klopfen: erst ab zehn Punkten, mit der besten Ablage, der Unterschied zählt', () => {
  const t = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ H4', 'CA SA H2 D6 C9 SJ DJ CT D2 S3'], stapel: 'C2 D9 H9 S9 CK' }); assert.ok(!verbs(t, 0).includes('klopfen'), 'nur nach dem Ziehen');
  t.act(0, 'stapel'); const knock = t.legal(0).find((a) => a.id === 'klopfen'); assert.equal(knock.label.de, 'Klopfen mit 4'); t.act(0, 'klopfen');
  assert.equal(t.state.pile.at(-1), 'CK.0'); assert.equal(t.state.phase, 'zeigen'); assert.equal(t.view(1).zones.filter((z) => z.kind === 'row').length, 3); go(t);
  assert.deepEqual(t.state.knock.laid.map((x) => x.card), []); assert.deepEqual(t.result.points, [1 + 1 + 2 + 6 + 9 + 10 + 10 + 10 + 2 + 3 - 4, 0]);
  const zu = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ H4 S5', 'CA SA H2 D6 C9 SJ DJ CT D2 S3'], stapel: 'C2 D9 H9 S9 CK' }); zu.act(0, 'stapel'); assert.ok(!verbs(zu, 0).includes('klopfen'));
});

test('Anlegen: das Beste für den Gegner, auch mehrere Karten in Folge', () => {
  const t = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ H4', 'C6 C7 C2 HK CQ H2 D2 S3 DA SA'], stapel: 'SJ D9 H9 S9 CK' }); t.act(0, 'stapel'); t.act(0, 'klopfen'); t.runAuto();
  assert.equal(t.state.phase, 'anlegen'); const laid = faces(t.state.knock.laid.map((x) => x.card)).split(' ').sort().join(' '); assert.equal(laid, 'C6 C7 CQ');
  assert.equal(t.state.knock.melds.find((m) => m.includes('C3.0')).length, 5); assert.ok(t.view(0).zones.some((z) => z.cards.some((c) => c.mark?.de === 'angelegt'))); go(t);
  assert.equal(t.state.knock.left[1], 10 + 3 + 1 + 1, 'die Zweien bilden selbst einen Satz'); assert.deepEqual(t.result.points, [11, 0]);
});

test('Unterboten, Gin und Big Gin', () => {
  const u = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ H9', 'CA C2 S5 S6 S7 HT DT ST DA HK'], stapel: 'C2 D9 H9 S9 CK' }); u.state.hands[1] = ids('SA S2 S3 HT DT CT H5 H6 H7 D9'); u.act(0, 'stapel'); u.act(0, 'klopfen'); go(u);
  assert.deepEqual(u.result.points, [0, 25], 'gleich viel übrig: der andere bekommt die Punkte'); assert.match(u.result.title.de, /^Unterboten: \{s1\}/);
  const g = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ C6', 'C7 C8 CQ HK DK D4 D2 H2 HA SA'], stapel: 'C2 D9 H9 S9 CK' }); g.act(0, 'stapel'); assert.equal(g.legal(0).find((a) => a.id === 'klopfen').label.de, 'Gin!'); g.act(0, 'klopfen'); go(g);
  assert.equal(g.state.knock.laid.length, 0, 'bei Gin wird nichts angelegt'); assert.equal(g.result.points[0], 25 + 7 + 8 + 10 + 10 + 10 + 4 + 2 + 2 + 1 + 1);
  const b = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ C6', 'H7 C8 CJ HK DK D4 D2 H2 HA SA'], stapel: 'C2 D9 H9 S9 C7' }); b.act(0, 'stapel'); assert.ok(verbs(b, 0).includes('gross')); b.act(0, 'gross'); go(b); assert.equal(b.result.lines.find((l) => /Big/.test(l.label.de)).value, '+31');
});

test('Gerade genommene Karte: nicht abwerfbar, zählt richtig bei „Übrig“, mit Begründung', () => {
  const t = setup({ haende: ['H5 S4 HA H3 C4 D5 C3 D3 S5 SA', 'CA C2 D6 C9 SJ DJ CT D2 S3 H9'], ablage: 'CJ' }); t.act(0, 'ablage'); const v = t.view(0); const { taken } = t.state; assert.equal(taken, 'CJ.0');
  const best = Math.min(...t.state.hands[0].filter((c) => c !== taken).map((c) => game.leftOf(t.state.hands[0].filter((x) => x !== c)))); assert.equal(v.facts[0].value, String(best)); assert.ok(best > 10); assert.ok(!verbs(t, 0).includes('klopfen')); assert.match(v.why[taken].de, /Gerade genommen/);
});

test('Stapel fast leer: keine Punkte, derselbe gibt noch einmal', () => {
  const t = setup({ haende: ['C3 C6 C9 S8 H7 D2 HQ DJ SK H4', 'CA SA H2 D6 C8 SJ DT CT D3 S3'], stapel: 'C2 D9 H9' }); t.act(0, 'stapel'); t.act(0, 'ab:SK.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [0, 0]); assert.equal(t.result.nextDealer, 1);
});

test('Oklahoma: Die erste Karte setzt die Grenze, Pik verdoppelt', () => {
  let spade = 0; for (let seed = 1; seed < 60; seed++) { const { state } = newTable({ oklahoma: true }, seed); const [up] = state.pile; assert.equal(state.limit, up[1] === 'A' ? 0 : Math.min(10, 'A23456789TJQK'.indexOf(up[1]) + 1)); assert.equal(state.double, up[0] === 'S'); spade += state.double; } assert.ok(spade > 4);
  const t = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ H4', 'CA SA H2 D6 C9 SJ DJ CT D2 S3'], stapel: 'C2 D9 H9 S9 CK', double: true, limit: 4 }); t.act(0, 'stapel'); t.act(0, 'klopfen'); go(t); assert.equal(t.result.points[0], 100);
  const zu = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ H4', 'CA SA H2 D6 C9 SJ DJ CT D2 S3'], stapel: 'C2 D9 H9 S9 CK', limit: 3 }); zu.act(0, 'stapel'); assert.ok(!verbs(zu, 0).includes('klopfen'));
});

test('Geheim bleibt geheim, aufgenommene Karten bleiben beim Gegner', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const t = newTable({}, seed); const rng = makeRng(seed);
    for (let n = 0; n < 200 && !t.roundOver; n++) {
      if (!t.state.knock) for (const s of [0, 1]) {
        const json = JSON.stringify(t.view(s)); for (const c of [...t.state.hands[1 - s], ...t.state.stock]) assert.ok(!json.includes(`"${c}"`), `Sitz ${s} sieht ${c}`);
        const d = game.determinize(t.state, s, rng); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); for (const c of t.state.known[1 - s]) assert.ok(d.hands[1 - s].includes(c)); assert.equal(new Set([...d.hands.flat(), ...d.stock, ...d.pile]).size, 52);
      }
      if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = n % 3 ? think(t, s, brain, 1 + (n % 3), rng) : rng.pick(t.legal(s)).id; const why = game.explain(t.state, s, id); assert.ok(why.de && why.en); t.act(s, id);
    }
  }
});

test('Ganze Partien bis zum Punktziel, KI greift bei Gin zu', () => {
  for (const ziel of [50, 100]) { const t = newTable({ ziel, oklahoma: ziel === 50 }, ziel); const rng = makeRng(2); for (let n = 0; n < 8000 && !t.over; n++) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 1 + s, rng)); } } assert.ok(t.over); assert.ok(Math.max(...t.totals) >= ziel); }
  const g = setup({ haende: ['C3 C4 C5 S8 H8 D8 HQ DQ SQ C6 HK', 'C7 C8 CQ H9 DK D4 D2 H2 HA SA'], phase: 'abwerfen' }); for (const level of [2, 3]) assert.equal(think(g, 0, brain, level, makeRng(1)), 'klopfen');
});

/* ------------------------------------------------------------ Profi (Stufe 4) */
/** Fragt Profi direkt, mit fester Zahl gedachter Verteilungen statt Uhr. Fehler im Gehirn fallen so auf. */
const fixed = (most) => makeBrain(kit, { most, least: most });
const ask = (t, mind, seed = 1, ms = 20) => { const seat = t.turns()[0]; const legal = t.legal(seat); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat, level: 4, rng, ms, view: t.view(seat), game, options: t.options, sample: () => t.sample(seat, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
/** Lage kurz vor dem Ablegen: rest füllt das fremde Blatt und den Stapel. known hat der Gegner offen genommen. */
function spot(hand, { known = '', stock = 14, draws = 8 } = {}) {
  const mine = ids(hand); const seen = ids(known); const rest = kit.shuffle(kit.buildDeck(manifest.deck).filter((c) => !mine.includes(c) && !seen.includes(c) && c !== 'HK.0'), makeRng(5)); const t = setup({ haende: [hand, ''], ablage: 'HK', phase: 'abwerfen', draws });
  t.state.hands[1] = [...seen, ...rest.splice(0, 10 - seen.length)]; t.state.stock = rest.splice(0, stock); t.state.known[1] = seen; return t;
}
test('Profi: spielt mit allen Hausregeln nur Erlaubtes, auch zu dritt und zu viert', () => {
  const mind = fixed(6); let n = 0;
  for (const more of [{}, { art: 'hollywood', boxen: 25 }, { oklahoma: true }, { klopfen: 0 }, { start: 'elf', ass: 'rund', asswert: 15 }, { start: 'frei', ass: 'oben', gross: 0 }, { klopfen: 5, unter: 10 }]) for (const players of [2, 3, 4]) {
    const t = new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...more }, seed: 40 + n, dealer: n % players }); n += 1; for (let k = 0; !t.roundOver && k < 900; k++) if (t.auto()) t.runAuto(); else t.act(t.turns()[0], ask(t, mind, k)); assert.ok(t.roundOver, JSON.stringify(more));
  }
});
test('Profi: gibt dem Gegner nicht, was er sammelt, und klopft nicht ins offene Messer', () => {
  const mind = fixed(400); for (const seed of [1, 2, 3]) {
    assert.ok(!['ab:H9.0', 'ab:H6.0'].includes(ask(spot('C3 C4 C5 S9 S5 DJ HQ DQ D2 H6 H9', { known: 'H7 H8' }), mind, seed)), 'Herz 7 und 8 hat er offen genommen');
    assert.notEqual(ask(spot('C3 C4 C5 S8 H8 D8 HQ DQ SQ D9 SK', { known: 'H4 H5 H6 CT DT ST D2', draws: 12 }), mind, seed), 'klopfen', 'neun übrig, und er hat zwei fertige Kombinationen und eine Zwei');
    assert.equal(ask(spot('C3 C4 C5 S8 H8 D8 HQ DQ SQ D2 SK', { stock: 4, draws: 16 }), mind, seed), 'klopfen', 'der Stapel ist gleich leer: Zwei übrig genügt');
    assert.equal(ask(spot('C3 C4 C5 S8 H8 D8 C8 HQ DQ SQ SK'), mind, seed), 'klopfen', 'Gin');
  }
});
test('Profi: hält sich an die Uhr', () => { const t = newTable(); const start = performance.now(); ask(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
