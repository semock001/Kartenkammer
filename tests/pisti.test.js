/* Regeln von Pişti: Geben, Nehmen, Bube, Pişti, verdeckte Karten, Abrechnung, Bluff, Hausregeln, Teams, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, checkLessons } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/pisti/game.js';
import makeBrain from '../packs/games/pisti/ai.js';

const read = (file) => JSON.parse(readFileSync(new URL(`../packs/games/pisti/${file}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit); const deck = kit.buildDeck(manifest.deck).map((c) => c.slice(0, 2));
const newTable = (players = 2, options = {}, seed = 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer: players - 1 });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
/** Lage bauen. pile von unten nach oben, under: wie viele davon seit dem Geben verdeckt liegen. */
function setup({ hands, pile = '', under = 0, piles, stock = '', options = {}, turn = 0, last = null }) {
  const t = newTable(hands.length, options); const s = t.state; Object.assign(s, { phase: 'spiel', hands: hands.map(ids), pile: ids(pile), stock: ids(stock), turn, last, take: null, claim: null, lastTake: null, miss: s.miss.map(() => '') }); s.under = s.pile.slice(0, under); s.piles = s.piles.map((_, i) => ids(piles?.[i] || '')); return t;
}
const run = (t) => { while (t.auto()) t.runAuto(); return t; };
const act = (t, ...list) => { for (const id of list) { t.act(t.state.turn, id); run(t); } return t; };
const can = (t, seat = t.state.turn) => t.legal(seat).map((a) => a.id);
const all = (s) => [...s.hands.flat(), ...s.stock, ...s.pile, ...s.piles.flat(), ...(s.claim ? [s.claim.card] : []), ...(s.take ? [s.take.card] : [])];
const line = (t, part) => t.result.lines.find((l) => l.label.de.includes(part)); const zone = (t, seat, id) => t.view(seat).zones.find((z) => z.id === id);

test('Geben: 52 Karten, vier für jeden, vier in der Mitte, nur die oberste offen', () => {
  for (const n of [2, 3, 4]) for (let seed = 1; seed < 8; seed++) { const t = newTable(n, {}, seed); const { state: s } = t; assert.equal(new Set(all(s)).size, 52); assert.deepEqual(s.hands.map((h) => h.length), Array(n).fill(4)); assert.equal(s.pile.length, 4); assert.equal(s.stock.length % (n * 4), 0); assert.deepEqual(zone(t, 0, 'stapel').cards.map((c) => c.face === null), [true, true, true, false]); }
});

test('Ein Bube liegt am Anfang nie oben, außer die Hausregel will es', () => {
  let under = 0; let stays = 0; for (let seed = 0; seed < 300; seed++) { assert.notEqual(newTable(2, {}, seed).state.pile[3][1], 'J'); const s = newTable(2, { start: 'unten' }, seed).state; assert.notEqual(s.pile[3][1], 'J'); assert.equal(new Set(all(s)).size, 52); const b = newTable(2, { start: 'bleibt' }, seed).state; if (b.pile[3][1] === 'J') { stays += 1; if (s.pile.includes(b.pile[3])) under += 1; } } assert.ok(stays > 10); assert.equal(under, stays, 'er liegt dann unter den verdeckten Karten');
});

test('Nehmen: gleicher Wert oder Bube, sonst bleibt die Karte liegen', () => {
  let t = act(setup({ hands: ['C7 S2', 'HK HQ'], pile: 'S4 H9 D7' }), 'leg:C7.0'); assert.deepEqual(t.state.pile, []); assert.deepEqual(t.state.piles[0].sort(), ids('C7 D7 H9 S4')); assert.deepEqual(t.state.bonus, [0, 0]); assert.equal(t.state.turn, 1);
  t = act(setup({ hands: ['CJ S2', 'HK HQ'], pile: 'S4 H9 D7' }), 'leg:CJ.0'); assert.equal(t.state.piles[0].length, 4); t = act(setup({ hands: ['C9 S2', 'HK HQ'], pile: 'S4 H9 D7' }), 'leg:C9.0'); assert.equal(t.state.pile.length, 4, 'nur die oberste Karte zählt'); t = act(setup({ hands: ['CJ S2', 'HK HQ'] }), 'leg:CJ.0'); assert.deepEqual(t.state.pile, ids('CJ'), 'auf dem leeren Tisch bleibt auch der Bube liegen');
  t = setup({ hands: ['C7 S2', 'HK HQ'], pile: 'S4 D7' }); t.act(0, 'leg:C7.0'); assert.equal(t.view(0).prompt.de, 'Du nimmst 2 Karten mit der 7'); assert.equal(t.view(1).prompt.de, '{s0} nimmt 2 Karten mit der 7');
});

test('Pişti: einzelne Karte mit gleichem Wert 10, Bube auf Bube 20, Bube auf anderes nichts', () => {
  const punkte = (hand, pile, options, more = 'S2') => act(setup({ hands: [`${hand} ${more}`, 'HK HQ'], pile, options }), `leg:${hand}.0`).state.bonus[0];
  assert.equal(punkte('C7', 'D7'), 10); assert.equal(punkte('CJ', 'DJ'), 20); assert.equal(punkte('CJ', 'D7'), 0); assert.equal(punkte('C7', 'S2 D7', {}, 'S3'), 0); assert.equal(punkte('C7', 'D7', { wert: 5 }), 5); assert.equal(punkte('CJ', 'DJ', { wert: 5 }), 10); assert.equal(punkte('CJ', 'DJ', { bube: 'einfach' }), 10); assert.equal(punkte('CJ', 'DJ', { bube: 'nein' }), 0);
  const letzte = (options) => act(setup({ hands: ['C7', ''], pile: 'D7', options }), 'leg:C7.0').state.bonus[0]; assert.equal(letzte({}), 10); assert.equal(letzte({ letzte: false }), 0); assert.equal(punkte('C7', 'D7', { letzte: false }), 10);
});

test('Die drei verdeckten Karten sieht nur, wer sie nimmt, sonst je nach Hausregel', () => {
  const lage = (unten) => { const t = setup({ hands: ['C7 S2', 'HK HQ'], pile: 'S4 H9 CA D7', under: 3, stock: 'C3 C4', options: { unten } }); if (unten === 'offen') t.state.seen.fill(true); return t; }; const sieht = (t, seat) => (zone(t, seat, 'unten')?.cards || []).filter((c) => c.face).length; const letzte = (t, seat) => t.view(seat).lastTrick.cards.length;
  for (const [unten, vorher, dabei, danach] of [['nehmer', [0, 0], [3, 0], [5, 2]], ['alle', [0, 0], [3, 3], [5, 5]], ['niemand', [0, 0], [0, 0], [2, 2]], ['offen', [3, 3], [3, 3], [5, 5]]]) {
    const t = lage(unten); assert.deepEqual([sieht(t, 0), sieht(t, 1)], vorher, unten); assert.equal(sieht(t, -1), unten === 'offen' ? 3 : 0); t.act(0, 'leg:C7.0'); assert.deepEqual([sieht(t, 0), sieht(t, 1)], dabei, unten); run(t); assert.deepEqual([letzte(t, 0), letzte(t, 1)], danach, unten);
  }
});

test('Abrechnung: Mehrheit 3, Karo-Zehn 3, Kreuz-Zwei 2, Asse und Buben je 1', () => {
  const mine = 'DT CA SA CJ SJ HJ S3 S4 S5 S6 S7 S8 S9 ST SQ SK H3 H4 H5 H6 H7 H8 H9 HT HQ HK'.split(' '); const theirs = deck.filter((c) => !mine.includes(c));
  let t = act(setup({ hands: ['HK', ''], pile: 'SK', piles: [mine.filter((c) => c !== 'HK' && c !== 'SK').join(' '), theirs.join(' ')], options: { letzte: false } }), 'leg:HK.0');
  assert.deepEqual(t.result.points, [3 + 2 + 3, 2 + 2 + 1]); assert.equal(line(t, 'meisten Karten').value.de, 'niemand', '26 zu 26'); assert.equal(line(t, 'Karo-Zehn').value, '{s0} +3'); assert.equal(line(t, 'Kreuz-Zwei').value, '{s1} +2'); assert.equal(line(t, 'Asse').value, '{s0} +2, {s1} +2'); assert.equal(line(t, 'Buben').label.de, 'Buben: {s0} 3, {s1} 1'); assert.equal(t.result.heads[0].de, '8 Punkte');
  t = act(setup({ hands: ['HK', ''], pile: 'SK', piles: [mine.slice(0, 20).join(' '), 'C3']}), 'leg:HK.0'); assert.equal(line(t, 'meisten Karten').value, '{s0} +3'); assert.equal(line(t, 'Pişti').value, '{s0} +10');
  t = act(setup({ hands: ['HK', ''], pile: 'SK', piles: ['DT CQ CT', 'C2 HQ'], options: { zaehlung: 'xeri', letzte: false } }), 'leg:HK.0'); assert.deepEqual(t.result.points, [3 + 2 + 2 + 2, 1 + 1]); assert.equal(line(t, 'Könige').value, '{s0} +4, {s1} +1');
});

test('Wer bekommt den Rest: der Letzte, der Geber oder niemand', () => {
  const ende = (rest) => act(setup({ hands: ['C7 C3', 'HK HQ'], pile: 'S4 D7', piles: ['', 'H2 H3'], options: { rest } }), 'leg:C7.0', 'leg:HK.0', 'leg:C3.0', 'leg:HQ.0'); let t = ende('nehmer'); assert.equal(t.state.piles[0].length, 6); assert.match(t.result.notes[0].de, /zuletzt genommen hat: \{s0\}/); t = ende('geber'); assert.equal(t.state.piles[1].length, 5); assert.match(t.result.notes[0].de, /Geber: \{s1\}/); t = ende('niemand'); assert.deepEqual(t.state.piles.map((p) => p.length), [3, 2]); assert.match(t.result.notes[0].de, /niemanden gezählt: 3 Karten/);
});

test('Bluff-Pişti: glauben, zweifeln und stimmen, zweifeln und erwischen', () => {
  const lage = (options = {}, hand = 'C7 S2') => setup({ hands: [hand, 'HK HQ'], pile: 'D7', stock: 'H3 H4 H5 H6 H8 H9 HT HJ', options: { bluff: true, ...options } }); let t = lage(); assert.deepEqual(can(t), ['leg:C7.0', 'bluff:C7.0', 'leg:S2.0', 'bluff:S2.0']); assert.deepEqual(can(setup({ hands: ['C7 S2', 'HK HQ'], pile: 'S3 D7', options: { bluff: true } })), ['leg:C7.0', 'leg:S2.0'], 'nur bei einer einzelnen Karte');
  t.act(0, 'bluff:S2.0'); assert.deepEqual(can(t, 1), ['glauben', 'zweifeln']); assert.equal(zone(t, 1, 'karte').cards[0].face, null); assert.equal(zone(t, 0, 'karte').cards[0].face, 'S2'); assert.ok(!JSON.stringify(t.view(1)).includes('S2'));
  t.act(1, 'glauben'); assert.equal(zone(t, 1, 'karte').cards[0].face, null, 'geglaubt heißt: nie gesehen'); run(t); assert.deepEqual(t.state.bonus, [10, 0]); assert.equal(t.state.piles[0].length, 2); assert.equal(t.state.turn, 1); assert.deepEqual(t.view(1).lastTrick.cards.map((c) => c.face), ['D7']); const seen = new Set(); for (let i = 0; i < 40; i++) seen.add(game.determinize(t.state, 1, makeRng(i)).piles[0].at(-1)); assert.ok(seen.size > 5, 'der andere kennt sie auch in Gedanken nicht');
  t = act(lage(), 'bluff:S2.0'); t.act(1, 'zweifeln'); assert.match(t.view(1).prompt.de, /Geblufft! Es ist eine 2/); run(t); assert.deepEqual(t.state.bonus, [0, 20]); assert.equal(t.state.piles[1].length, 2); assert.equal(t.state.turn, 1, 'die Reihenfolge bleibt');
  t = act(lage(), 'bluff:C7.0', 'zweifeln'); assert.deepEqual(t.state.bonus, [20, 0]); t = setup({ hands: ['CJ S2', 'HK HQ'], pile: 'DJ', stock: 'H3 H4', options: { bluff: true } }); act(t, 'bluff:CJ.0', 'zweifeln'); assert.deepEqual(t.state.bonus, [40, 0]); t = setup({ hands: ['CJ S2', 'HK HQ'], pile: 'D7', stock: 'H3 H4', options: { bluff: true } }); act(t, 'bluff:CJ.0', 'zweifeln'); assert.deepEqual(t.state.bonus, [0, 20], 'Bube auf 7 ist kein Pişti');
  assert.deepEqual(can(setup({ hands: ['C7', ''], pile: 'D7', options: { bluff: true, letzte: false } })), ['leg:C7.0'], 'zählt die letzte Karte nicht, gibt es auch nichts zu bluffen');
});

test('Teams: zu viert Paare oder jeder für sich, zu dritt jeder für sich', () => {
  assert.deepEqual(newTable(4).state.team, [0, 1, 0, 1]); assert.deepEqual(newTable(4, { partner: 'einzeln' }).state.team, [0, 1, 2, 3]); assert.deepEqual(newTable(3).state.team, [0, 1, 2]);
  const t = act(setup({ hands: ['', '', 'C7', ''], pile: 'D7', turn: 2 }), 'leg:C7.0'); assert.deepEqual(t.result.points, [13, 0, 13, 0]); assert.deepEqual(t.result.winners, [0, 2]); assert.equal(t.state.mine[2], 1);
});

test('Partie: bis 151 Punkte, 51 oder feste Runden', () => { assert.equal(newTable(2).goal, 151); assert.equal(newTable(2, { ziel: 51 }).goal, 51); assert.equal(newTable(2, { ziel: 0 }).goal, null); });

test('Siegel: zwei Pişti, Bube auf Bube, alle Asse und Buben', () => {
  const feats = (t) => t.result.feats?.[0] || []; assert.deepEqual(feats(act(setup({ hands: ['C7 C8', 'H8 H3'], pile: 'D7' }), 'leg:C7.0', 'leg:H8.0', 'leg:C8.0', 'leg:H3.0')), ['zwei']); assert.deepEqual(feats(act(setup({ hands: ['C7', 'H3'], pile: 'D7' }), 'leg:C7.0', 'leg:H3.0')), []);
  assert.deepEqual(feats(act(setup({ hands: ['CJ', 'H3'], pile: 'DJ' }), 'leg:CJ.0', 'leg:H3.0')), ['bube']); assert.deepEqual(feats(act(setup({ hands: ['CJ', 'H3'], pile: 'D7', piles: ['CA SA HA DA SJ HJ DJ', ''] }), 'leg:CJ.0', 'leg:H3.0')), ['alle']); assert.deepEqual(feats(act(setup({ hands: ['C7', 'H3'], pile: 'H9 D7', piles: ['DT C2', ''] }), 'leg:C7.0', 'leg:H3.0')), ['schatz']); assert.deepEqual(feats(act(setup({ hands: ['C7', 'H3'], pile: 'H9 D7', piles: ['DT', 'C2'] }), 'leg:C7.0', 'leg:H3.0')), []);
  assert.deepEqual(feats(act(setup({ hands: ['C7 C8 C9', 'H8 H9 H3'], pile: 'D7' }), 'leg:C7.0', 'leg:H8.0', 'leg:C8.0', 'leg:H9.0', 'leg:C9.0', 'leg:H3.0')), ['zwei', 'drei']);
});

test('Zufallspartien mit allen Hausregeln: 52 Karten bleiben 52, nichts wird verraten, die KI zählt genauso', () => {
  const rng = makeRng(5); for (let k = 0; k < 60; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); if (k % 2) options.bluff = true; const t = newTable(2 + (k % 3), options, k); let steps = 0;
    while (!t.roundOver) {
      if (t.state.phase !== 'ende') { assert.equal(new Set(all(t.state)).size, 52); if (steps % 3 === 0) for (let s = 0; s < t.players; s++) { const x = game.determinize(t.state, s, rng); assert.deepEqual(game.view(x, s), game.view(t.state, s)); assert.deepEqual(game.legal(x, s), game.legal(t.state, s)); assert.equal(new Set(all(x)).size, 52); } }
      assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.state.turn; t.act(s, rng.pick(t.legal(s)).id);
    }
    const w = brain.engine.world(t.state, 0, game); const top = Math.max(...w.cnt); const mine = w.pts.map((p, i) => p + (w.cnt[i] === top && w.cnt.filter((x) => x === top).length === 1 ? 3 : 0)); assert.deepEqual(mine, game.score(t.state).by);
  }
});

test('KI: spielt auf allen Stufen erlaubt zu Ende und kennt die einfachen Dinge', () => {
  for (const [n, options] of [[2, {}], [3, { zaehlung: 'xeri', rest: 'geber' }], [4, { bluff: true }], [2, { bluff: true, bube: 'nein', letzte: false }]]) { const t = newTable(n, options, 4); const rng = makeRng(2); let steps = 0; while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } assert.ok(steps++ < 200, 'hängt'); const s = t.state.turn; t.act(s, think(t, s, brain, s === 0 && n < 4 ? 3 : (s % 2) + 1, rng)); } }
  const rest = (used) => deck.filter((c) => !used.split(' ').includes(c)).join(' ');
  for (const level of [2, 3]) {
    const zug = (hands, pile, options) => think(setup({ hands, pile, options, stock: rest(`${hands.join(' ')} ${pile}`) }), 0, brain, level, makeRng(3));
    assert.equal(zug(['C7 CJ D3 DT', 'HK HQ C5 C6'], 'S7'), 'leg:C7.0', 'der Pişti geht vor'); assert.notEqual(zug(['C7 CJ D3 DT', 'HK HQ C5 C6'], 'S5'), 'leg:CJ.0', 'kein Bube für eine einzelne Karte'); assert.equal(zug(['C7 CJ D3 D4', 'HK HQ C5 C6'], 'S5 SA HA DA ST CT S6'), 'leg:CJ.0', 'ein großer Stapel ist den Buben wert'); assert.notEqual(zug(['DT D4 D3 C7', 'HK HQ C5 C6'], 'S5'), 'leg:DT.0', 'die Karo-Zehn wird nicht verschenkt');
  }
  // Drei Achten sind weg, also ist die vierte auf dem leeren Tisch sicher
  const t = setup({ hands: ['C8 C4 HK', 'H5 H6 H7'], stock: rest('C8 C4 HK H5 H6 H7 S8 H8 D8 C3 C5 C9'), piles: ['S8 H8 D8 C3', 'C5 C9'] }); assert.equal(think(t, 0, brain, 3, makeRng(1)), 'leg:C8.0');
});

test('KI beim Bluff-Pişti: Unmögliches glaubt sie nie, ehrlich ruft sie oft, geblufft wird selten', () => {
  const b = { bluff: true }; const rest = (used) => deck.filter((c) => !used.split(' ').includes(c)).join(' '); let t = setup({ hands: ['C4 C5', 'H7 H8'], pile: 'S8', piles: ['', 'D8 C8'], options: b, stock: rest('C4 C5 H7 H8 S8 D8 C8') }); t.act(0, 'bluff:C4.0'); for (let i = 0; i < 10; i++) assert.equal(think(t, 1, brain, 3, makeRng(i)), 'zweifeln', 'alle vier Achten sind bekannt');
  const zähl = (hands, pile) => { let n = 0; for (let i = 0; i < 60; i++) if (think(setup({ hands, pile, options: b, stock: rest(`${hands.join(' ')} ${pile}`) }), 0, brain, 2, makeRng(i)).startsWith('bluff')) n += 1; return n; }; assert.ok(zähl(['C7 C4', 'H3 H4'], 'S7') > 40); const n = zähl(['C6 C4', 'H3 H4'], 'S7'); assert.ok(n > 0 && n < 20, `${n} von 60`);
});

test('Lektionen: laufen durch und bleiben kurz', () => {
  const file = read('lektionen.json'); assert.deepEqual(checkLessons(file), []); assert.equal(file.lessons.length, 2); for (const l of file.lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []);
  for (const l of file.lessons) for (const s of l.steps) for (const x of [s.say, s.ask, s.free, s.end].filter(Boolean)) for (const lang of ['de', 'en']) assert.ok(x[lang].length <= 170, `${l.id}: ${x[lang].length} ${x[lang]}`);
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 200, most: 60 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[3, {}], [2, {}], [4, {}], [2, { bluff: true }], [3, { zaehlung: 'xeri', rest: 'geber' }]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 3, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 70) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: zählt mit und hebt Buben und die Karo-Zehn auf', () => {
  const rest = (used) => deck.filter((c) => !used.split(' ').includes(c)).join(' '); const zug = (hands, pile, more = {}) => pro(setup({ hands, pile, stock: rest(`${hands.join(' ')} ${pile} ${more.used || ''}`), piles: more.piles }), 0);
  assert.equal(zug(['C7 CJ D3 DT', 'HK HQ C5 C6'], 'S7'), 'leg:C7.0', 'der Pişti geht vor'); assert.notEqual(zug(['C7 CJ D3 DT', 'HK HQ C5 C6'], 'S5'), 'leg:CJ.0', 'kein Bube für eine einzelne Karte'); assert.equal(zug(['C7 CJ D3 D4', 'HK HQ C5 C6'], 'S5 SA HA DA ST CT S6'), 'leg:CJ.0', 'ein großer Stapel ist den Buben wert');
  assert.equal(zug(['C8 C4 HK', 'H5 H6 H7'], '', { used: 'S8 H8 D8 C3 C5 C9', piles: ['S8 H8 D8 C3', 'C5 C9'] }), 'leg:C8.0', 'drei Achten sind weg, also nimmt sie niemand mehr');
});
