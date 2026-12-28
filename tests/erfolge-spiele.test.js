/*
 * Besondere Erfolge der Spiele: "feats" im paket.json und im Ergebnis der Runde.
 * Jeder Erfolg wird mindestens einmal erreicht: an gestellten Endständen oder in kurzen Partien der KI.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Table, kit, think, fallbackBrain, defaultOptions, makeRng } from '../core/runtime.js';

const root = new URL('../packs/games/', import.meta.url); const packs = {};
for (const id of readdirSync(root)) {
  const manifest = JSON.parse(readFileSync(new URL(`${id}/paket.json`, root))); const load = async (f) => (await import(new URL(`${id}/${f}`, root))).default(kit);
  packs[id] = { manifest, game: await load(manifest.entry), brain: manifest.ai ? await load(manifest.ai) : fallbackBrain, seen: new Set() };
}
/** Merkt sich, was erreicht wurde, und prüft jede Liste. */
function note(id, result, players) {
  const { feats } = result; if (!feats) return [];
  assert.equal(feats.length, players, `${id}: eine Liste je Sitz`); assert.ok(feats.some((f) => f.length), `${id}: leere Listen weglassen`);
  for (const f of feats) { assert.equal(new Set(f).size, f.length, `${id}: nichts doppelt`); for (const x of f) { assert.ok(packs[id].manifest.feats.some((e) => e.id === x), `${id}: ${x} steht nicht im paket.json`); packs[id].seen.add(x); } }
  return feats;
}
/** Endstand stellen: Partie beginnen, Zustand ändern, abrechnen. */
function end(id, players, change, options = {}, more = {}) {
  const { game, manifest } = packs[id]; const t = new Table({ game, manifest, players, options, seed: 3, dealer: 0, ...more }); change(t.state);
  const r = game.result(t.state); assert.ok(r, `${id}: Runde ist zu Ende`); return note(id, r, players);
}
/** Kurze Partien der KI, bis alles aus ids einmal da war. */
function search(id, players, ids, { options = {}, rounds = 1, most = 1500, level = 1 } = {}) {
  const { game, manifest, brain, seen } = packs[id]; const left = new Set(ids);
  for (let seed = 1; seed <= most && left.size; seed++) {
    const t = new Table({ game, manifest, players, options, rounds, seed });
    for (let k = 0; k < 6000; k++) {
      if (t.roundOver) { for (const x of note(id, t.result, players).flat()) left.delete(x); if (t.over) break; t.nextRound(); } else if (t.auto()) t.runAuto();
      else { const [s] = t.turns(); const legal = t.legal(s); t.act(s, legal.length === 1 ? legal[0].id : think(t, s, brain, level)); }
    }
  }
  assert.deepEqual([...left], [], `${id}: in ${most} Partien nicht erreicht`); assert.ok(seen.size);
}
const at = (feats, seat, ...ids) => assert.deepEqual((feats[seat] || []).slice().sort(), ids.sort());

test('paket.json: drei bis fünf Erfolge je Spiel, kurze Namen, beide Sprachen', () => {
  for (const [id, { manifest }] of Object.entries(packs)) {
    const list = manifest.feats; assert.ok(list?.length >= 3 && list.length <= 5, id); assert.equal(new Set(list.map((f) => f.id)).size, list.length, id);
    for (const f of list) { assert.match(f.id, /^[a-z0-9]+$/); for (const lang of ['de', 'en']) { assert.ok(f.name[lang].length <= 22, `${id}/${f.id}: Name zu lang`); assert.match(f.text[lang], /^[A-ZÄÖÜ].*\.$/, `${id}/${f.id}`); assert.ok(!/ [–—-] /.test(f.text[lang]), `${id}/${f.id}: Gedankenstrich`); } }
  }
});

test('Skat: nur der Alleinspieler, der gewinnt', () => {
  const over = (game, tricks, eyes, ann = {}) => (s) => Object.assign(s, { phase: 'end', declarer: 1, game, tricks, eyes, skat: ['C7.0', 'S7.0'], hands: [[], [], []], played: [['SJ.0'], ['CJ.0'], ['HJ.0']], bid: { ...s.bid, value: 18 }, ann: { ...s.ann, ...ann } });
  at(end('skat', 3, over('G', [2, 6, 2], [20, 80, 20])), 1, 'grand'); at(end('skat', 3, over('G', [0, 10, 0], [0, 120, 0])), 1, 'grand', 'schwarz', 'schneider');
  at(end('skat', 3, over('H', [2, 7, 1], [20, 90, 10])), 1, 'schneider'); assert.deepEqual(end('skat', 3, over('H', [2, 7, 1], [21, 89, 10])), []); at(end('skat', 3, (s) => { over('H', [2, 6, 2], [20, 80, 20])(s); s.hand = true; }), 1, 'hand'); assert.deepEqual(end('skat', 3, (s) => { over('H', [5, 5, 0], [70, 50, 0])(s); s.hand = true; }), [], 'verloren');
  at(end('skat', 3, over('N', [5, 0, 5], [60, 0, 60], { ouvert: true })), 1, 'ouvert'); assert.deepEqual(end('skat', 3, over('N', [5, 0, 5], [60, 0, 60])), []);
  assert.deepEqual(end('skat', 3, over('G', [5, 5, 0], [70, 50, 0])), []); assert.deepEqual(end('skat', 3, (s) => { over('G', [2, 6, 2], [20, 80, 20])(s); s.foul = 0; }), []);
});

test('Doppelkopf, Schafkopf und Bauernskat', () => {
  const dk = (game, bonus = []) => (s) => Object.assign(s, { phase: 'end', game, tricks: [8, 1, 1, 0], eyes: [180, 40, 20, 0], bonus: bonus.map((b) => ({ shown: true, ...b })) });
  at(end('doppelkopf', 4, dk({ type: 'solo', solo: 'D', seat: 0 })), 0, 'solo'); const f = end('doppelkopf', 4, dk({ type: 'solo', solo: 'D', seat: 0 }, [{ type: 'doppelkopf', seat: 1 }, { type: 'karlchen', seat: 2 }])); at(f, 1, 'doppelkopf'); at(f, 2, 'karlchen'); at(f, 3);
  const allein = end('doppelkopf', 4, dk({ type: 'solo', solo: 'D', seat: 3 })); at(allein, 0, 'keine60'); at(allein, 3);
  const dp = (eyes, bonus = []) => {   // gewöhnliches Spiel mit gestellten Augen. Die Parteien stehen erst mit den Karten fest
    const { game, manifest } = packs.doppelkopf; const t = new Table({ game, manifest, players: 4, seed: 3, dealer: 0 }); const re = t.state.hands.map((h) => h.some((c) => c.startsWith('CQ'))); const r1 = re.indexOf(true); const k1 = re.indexOf(false); const r2 = re.lastIndexOf(true); const k2 = re.lastIndexOf(false); assert.notEqual(r1, r2);
    Object.assign(t.state, { phase: 'end', game: { type: 'normal' }, tricks: [3, 3, 2, 2], eyes: re.map((x, s) => (s === r1 ? eyes : s === k1 ? 240 - eyes : 0)), bonus: bonus.map(([a, b]) => ({ type: 'fuchs', shown: true, seat: a === 're' ? r1 : k1, from: b === 're' ? r2 : k2 })) }); return { feats: note('doppelkopf', game.result(t.state), 4), r1, k1, r2 };
  };
  let x = dp(181); at(x.feats, x.r1, 'keine60'); at(x.feats, x.r2, 'keine60'); at(x.feats, x.k1); assert.deepEqual(dp(180).feats, [], '60 Augen genügen den Gegnern'); x = dp(130, [['re', 'kontra']]); at(x.feats, x.r1, 'fuchs'); assert.deepEqual(dp(130, [['re', 're']]).feats, [], 'der eigene Fuchs zählt nicht');
  const sk = (type, tricks, eyes) => (s) => Object.assign(s, { phase: 'end', game: { type, suit: type === 'solo' ? 'H' : null, tout: false, seat: 2 }, tricks, eyes });
  at(end('schafkopf', 4, sk('solo', [1, 1, 6, 0], [20, 10, 90, 0])), 2, 'solo'); at(end('schafkopf', 4, sk('solo', [1, 1, 6, 0], [20, 9, 91, 0])), 2, 'solo', 'schneider'); at(end('schafkopf', 4, sk('wenz', [0, 0, 8, 0], [0, 0, 120, 0])), 2, 'wenz', 'schwarz', 'schneider');
  const ruf = (eyes, more = {}) => (s) => Object.assign(s, { phase: 'end', game: { type: 'ruf', suit: 'C', seat: 2, mate: 0 }, tricks: [2, 2, 2, 2], eyes, ...more }); const good = end('schafkopf', 4, ruf([30, 20, 40, 30])); at(good, 2, 'ruf'); at(good, 0); at(end('schafkopf', 4, ruf([41, 20, 50, 9])), 2, 'ruf', 'schneider'); assert.deepEqual(end('schafkopf', 4, ruf([20, 30, 40, 30])), []); assert.deepEqual(end('schafkopf', 4, ruf([41, 20, 50, 9], { foul: 1 })), [], 'durch ein Foul zählt nicht'); assert.deepEqual(end('schafkopf', 4, sk('wenz', [3, 1, 4, 0], [50, 20, 50, 0])), []);
  const bs = (eyes, kontra = 1) => (s) => Object.assign(s, { phase: 'end', trump: 'H', declarer: 0, eyes, tricks: [8, 8], kontra });
  at(end('offiziersskat', 2, bs([95, 25])), 0, 'schneider'); at(end('offiziersskat', 2, bs([10, 110], 2)), 1, 'schneider', 'kontra', 'hundert'); assert.deepEqual(end('offiziersskat', 2, bs([70, 50], 2)), []);
  const gr = (eyes, trump = 'G') => end('offiziersskat', 2, (s) => { bs(eyes)(s); s.trump = trump; }); at(gr([61, 59]), 0, 'grand', 'knapp'); at(gr([59, 61]), 1, 'knapp'); assert.deepEqual(gr([62, 58], 'H'), []);
});

test('Hearts: Durchmarsch in der Runde, wenige Strafpunkte über die ganze Partie', () => {
  const won = (first, rest, sum) => (s) => { const hearts = kit.buildDeck(packs.hearts.manifest.deck).filter((c) => c[0] === 'H'); Object.assign(s, { phase: 'ende', tricks: [4, 4, 3, 2], won: [[...hearts.slice(0, first), ...(first === 13 ? ['SQ.0'] : [])], hearts.slice(first).concat(first === 13 ? [] : 'SQ.0'), rest, []], sum }); };
  at(end('hearts', 4, won(13, [], [20, 0, 0, 0])), 0, 'mond'); const still = (s) => (won(5, [], [30, 90, 70, 60])(s), Object.assign(s, { tricks: [5, 8, 0, 0] })); let f = end('hearts', 4, still); at(f, 2, 'stichlos'); at(f, 3, 'stichlos'); at(f, 1); const moon = end('hearts', 4, (s) => { won(13, [], [20, 0, 0, 0])(s); s.tricks = [13, 0, 0, 0]; }); at(moon, 1); f = end('hearts', 4, (s) => { won(5, [], [30, 90, 70, 60])(s); s.tricks = [4, 4, 3, 2]; });
  at(f, 0, 'unter40'); at(end('hearts', 4, won(5, [], [10, 90, 70, 60])), 0, 'unter40', 'unter20');
  assert.deepEqual(end('hearts', 4, won(5, [], [40, 90, 70, 60])), []); assert.deepEqual(end('hearts', 4, won(5, [], [10, 40, 30, 20])), []); assert.deepEqual(end('hearts', 4, won(5, [], [10, 60, 30, 20]), { ziel: 50 }), []);
});

test('Schnapsen, Sechsundsechzig und Gin Rummy', () => {
  for (const id of ['schnapsen', 'sechsundsechzig']) {
    const over = (pay, more) => (s) => Object.assign(s, { phase: 'ende', end: { winner: 1, why: 'genug', pay }, eyes: [0, 66], tricks: [0, 4], ...more }); const shut = { seat: 1, tricks: [0, 2], points: [0, 40], now: false };
    at(end(id, 2, over(3, { closed: shut })), 1, 'zu', 'stichlos'); const quiet = { tricks: [2, 4] }; at(end(id, 2, over(1, { ...quiet, said: [{ seat: 1, suit: 'H', value: 20 }, { seat: 1, suit: 'C', value: 40 }] })), 1, 'paare', 'vierzig'); at(end(id, 2, over(1, { ...quiet, said: [{ seat: 1, suit: 'C', value: 40 }] })), 1, 'vierzig'); assert.deepEqual(end(id, 2, over(1, { ...quiet, said: [{ seat: 1, suit: 'C', value: 20 }] })), []); at(end(id, 2, over(3)), 1, 'stichlos'); assert.deepEqual(end(id, 2, (s) => { over(2)(s); s.end.why = 'falsch'; }), [], 'wer sich vertut, hat nicht verloren, weil er keinen Stich hat'); at(end(id, 2, over(2, { ...quiet, sum: [0, 5] })), 1, 'zunull');
    at(end(id, 2, over(2, { ...quiet, sum: [1, 5], said: [{ seat: 1, suit: 'H', value: 40 }, { seat: 0, suit: 'C', value: 20 }] })), 1, 'vierzig'); assert.deepEqual(end(id, 2, (s) => { over(3, { closed: shut })(s); s.end.why = 'foul'; }), []);
  }
  const gin = (left, knock = {}, sum = [0, 0]) => (s) => Object.assign(s, { phase: 'ende', knock: { seat: 0, left, melds: [], laid: [], gin: false, big: false, ...knock }, sum });
  at(end('gin-rummy', 2, gin([8, 3])), 1, 'unter'); at(end('gin-rummy', 2, gin([0, 14], { gin: true })), 0, 'gin'); at(end('gin-rummy', 2, gin([0, 15], { gin: true })), 0, 'gin', 'vierzig'); at(end('gin-rummy', 2, gin([2, 30])), 0, 'fast'); assert.deepEqual(end('gin-rummy', 2, gin([3, 30])), []); at(end('gin-rummy', 2, gin([2, 1])), 1, 'unter'); at(end('gin-rummy', 2, gin([5, 30], {}, [80, 0])), 0, 'zunull'); assert.deepEqual(end('gin-rummy', 2, gin([5, 30], {}, [80, 4])), []);
});

test('Rommé und Canasta', () => {
  const pile = 'CK.0 SK.0 HK.0 DK.0 CQ.0 SQ.0 HQ.0 DQ.0 CT.0 ST.0'.split(' '); const over = (hands, more) => (s) => Object.assign(s, { phase: 'end', winner: 0, hands, out: [true, true, true], ...more });
  at(end('romme', 3, over([[], pile, pile.slice(0, 1)])), 0, 'hundert', 'kalt'); assert.deepEqual(end('romme', 3, over([[], pile.slice(0, 9), []])), []); at(end('romme', 3, over([[], pile.slice(0, 1), pile.slice(1, 2)], { out: [true, false, false] })), 0, 'zuerst'); at(end('romme', 3, over([[], pile.slice(0, 1), pile.slice(1, 2)], { grand: true })), 0, 'hand'); assert.deepEqual(end('romme', 3, over([[], pile.slice(0, 1), pile.slice(1, 2)])), []);
  const seven = (r, wild) => ['C', 'S', 'H', 'D'].flatMap((x) => [`${x}${r}.0`, `${x}${r}.1`]).slice(0, wild ? 6 : 7).concat(wild ? `${'CSHD'[wild - 1]}2.0` : []);
  const set = (...list) => Object.fromEntries(list.map(([r, wild]) => [r, seven(r, wild)])); const ca = (melds, more) => (s) => Object.assign(s, { phase: 'ende', winner: 1, melds, hands: s.hands.map(() => []), laid: s.hands.map(() => true), ...more });
  let f = end('canasta', 4, ca([set(['K'], ['Q']), {}])); at(f, 0, 'rein'); at(f, 1, 'schluss'); at(f, 2, 'rein'); f = end('canasta', 4, ca([{}, set(['K', 1])], { hidden: true })); at(f, 1, 'verdeckt', 'schluss'); at(f, 3); const drei = (n) => end('canasta', 4, ca([{}, {}], { winner: null, reds: [[], ['H3.0', 'D3.0', 'H3.1', 'D3.1'].slice(0, n)] })); f = drei(4); at(f, 1, 'dreien'); at(f, 3, 'dreien'); at(f, 0); assert.deepEqual(drei(3), []);
  at(end('canasta', 4, ca([set(['K'], ['Q', 1], ['J', 2], ['T', 3], ['9', 4], ['8']), {}])), 0, 'rein', 'sechs'); at(end('canasta', 4, ca([set(['K'], ['Q', 1], ['J', 2], ['T', 3], ['9', 4], ['8']), {}])), 1, 'schluss');
});

test('Patiencen: gewonnen, und zwar wie', () => {
  const won = (more) => (s) => Object.assign(s, { over: true, won: true, moves: 130, ...(s.passes === 0 ? { passes: 5 } : {}), ...more });
  at(end('solitaer', 1, won()), 0, 'glatt'); at(end('solitaer', 1, won({ back: 2, moves: 100 })), 0, 'flink'); at(end('solitaer', 1, won({ back: 1 }), { ziehen: 3 }), 0, 'drei'); assert.deepEqual(end('solitaer', 1, won({ back: undefined })), [], 'ältere Spielstände'); assert.deepEqual(end('solitaer', 1, won({ won: false })), []); at(end('solitaer', 1, won({ back: 1, passes: 2 })), 0, 'sparsam'); assert.deepEqual(end('solitaer', 1, won({ back: 1, passes: 3 })), []); at(end('solitaer', 1, won({ back: 1, passes: 0 }), { art: 'neun' }), 0, 'fremd');
  at(end('freecell', 1, won({ back: 1 }), { zellen: 3 }), 0, 'drei'); at(end('freecell', 1, won(), { zellen: 2, sicher: false }), 0, 'glatt', 'drei', 'zwei'); assert.deepEqual(end('freecell', 1, won({ back: 1 })), []); at(end('freecell', 1, won({ back: 1, moves: 60 })), 0, 'flink'); assert.deepEqual(end('freecell', 1, won({ back: 1, moves: 61 })), []); at(end('freecell', 1, won({ back: 1 }), { art: 'eightoff' }), 0, 'fremd');
  at(end('spider', 1, won({ back: 1 }), { farben: 2 }), 0, 'zwei'); at(end('spider', 1, won(), { farben: 4 }), 0, 'glatt', 'zwei', 'vier'); assert.deepEqual(end('spider', 1, won({ back: 1 })), []); at(end('spider', 1, won({ back: 1, moves: 125 })), 0, 'flink'); assert.deepEqual(end('spider', 1, won({ back: 1, moves: 126 })), []); assert.deepEqual(end('spider', 1, won({ back: 1, moves: 50 }), { art: 'klein' }), []); at(end('spider', 1, won({ back: 1 }), { art: 'skorpion' }), 0, 'skorpion');
  at(end('pyramide', 1, won({ back: 1, pass: 1 })), 0, 'einmal'); at(end('pyramide', 1, won({ pass: 1 })), 0, 'glatt', 'einmal', 'blind'); at(end('pyramide', 1, won({ pass: 2 })), 0, 'glatt'); at(end('pyramide', 1, won({ back: 1, pass: 2, moves: 60 })), 0, 'flink'); assert.deepEqual(end('pyramide', 1, won({ back: 1, pass: 2, moves: 61 })), []); assert.deepEqual(end('pyramide', 1, won({ back: 1, pass: 2, moves: 20 }), { reihen: 5 }), [], 'kleine Pyramiden zählen nicht'); at(end('pyramide', 1, won({ back: 1, moves: 20 }), { art: 'giza' }), 0, 'giza');
  for (const id of ['solitaer', 'freecell', 'spider', 'pyramide']) for (const back of ['zurueck', 'neu']) {   // Zurücknehmen und Neuanfang werden gezählt
    const { game, manifest } = packs[id]; const t = new Table({ game, manifest, players: 1, seed: 5 }); while (t.auto()) t.runAuto();
    t.act(0, t.legal(0).find((a) => !a.quiet).id); assert.equal(t.state.back, 0, id); while (t.auto()) t.runAuto(); t.act(0, back); assert.equal(t.state.back, 1, `${id}: ${back}`);
  }
});

test('Präsident, Lügen und Schwimmen in Partien der KI', () => {
  search('praesident', 4, ['aufstieg', 'dreimal', 'fuenfmal'], { rounds: 12 }); search('luegen', 4, ['frech', 'nie', 'meister'], { rounds: 2 }); search('schwimmen', 3, ['rettung', 'feuer', 'trocken']);
});
test('Blackjack, Siebzehn und Vier in Partien der KI', () => { search('blackjack', 2, ['fuenf', 'teilen', 'sechs'], { rounds: 3 }); search('siebzehn-und-vier', 3, ['feuer', 'fuenf', 'genau'], { rounds: 3 }); });

test('Quartett: Hälfte, zehn Treffer hintereinander, Trumpf', () => {
  search('quartett', 3, ['haelfte', 'serie']); search('quartett', 3, ['herde'], { options: { art: 'trumpf' } });
  const half = (n) => (s) => Object.assign(s, { phase: 'end', laid: [[0, 1, 2, 3, 4], ...Array.from({ length: n - 1 }, (_, i) => (i ? [] : [5, 6, 7]))] }); at(end('quartett', 3, half(3)), 0, 'haelfte'); assert.deepEqual(end('quartett', 2, half(2)), [], 'zu zweit zu leicht');
});

test('Poker: Sieben-Zwei, Vierling, alle Münzen', () => {
  const { game, manifest } = packs['texas-holdem'];
  /** Alle gehen mit, bis aufgedeckt wird. */
  const show = (hand, board) => {
    const t = new Table({ game, manifest, players: 3, options: { blaetter: 5 }, seed: 1, dealer: 0 }); const used = new Set([...hand, ...board]); const rest = t.state.deck.filter((c) => !used.has(c) && '3456'.includes(c[1]));
    while (t.auto()) t.runAuto(); t.state.hands = [hand, [rest[0], rest[5]], [rest[2], rest[7]]]; t.state.stock = [...board, ...t.state.deck.filter((c) => !used.has(c) && !t.state.hands.flat().includes(c))];
    for (let k = 0; k < 80 && !['fertig', 'still'].includes(t.state.phase); k++) { if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const ids = t.legal(s).map((a) => a.id); t.act(s, ids.find((x) => /^(schieben|mitgehen|check|call)/.test(x)) || ids[1]); }
    return t.state;
  };
  const s = show(['S7.0', 'H2.0'], ['C7.0', 'D7.0', 'H7.0', 'C2.0', 'S9.0']); assert.deepEqual(s.feats?.[0].slice().sort(), ['siebenzwei', 'strasse', 'vierling']); assert.deepEqual(s.feats[1], []);
  at(end('texas-holdem', 3, (x) => Object.assign(x, { phase: 'ende', coins: [600, 0, 0], feats: s.feats })), 0, 'siebenzwei', 'vierling', 'strasse', 'alles'); at(end('texas-holdem', 3, (x) => Object.assign(x, { phase: 'ende', coins: [600, 0, 0] })), 0, 'alles'); assert.deepEqual(end('texas-holdem', 3, (x) => Object.assign(x, { phase: 'ende', coins: [500, 100, 0] })), []);
});

test('Zustände am Ende: Blackjack, Baccarat, Jass, Siebzehn und Vier', () => {
  const bj = (...tally) => end('blackjack', 2, (s) => Object.assign(s, { phase: 'end', tally })); at(bj([3, 0, 1], [3, 1, 0]), 0, 'ungeschlagen'); assert.deepEqual(bj([2, 0, 2], [0, 4, 0]), []);
  const bc = (...win) => end('baccarat', win.length, (s) => { s.phase = 'end'; s.coins = s.coins.map((c, i) => c + win[i]); }); at(bc(250, 249), 0, 'plus'); assert.deepEqual(bc(249, -500), []);
  const pf = (zahl, tries) => end('paare-finden', 1, (s) => Object.assign(s, { phase: 'end', grund: 'alle', zahl, versuche: [tries], lauf: [true], gefunden: [Array(zahl / 2).fill('H7.0')] })); at(pf(24, 24), 0, 'lauf', 'auge'); at(pf(32, 25), 0, 'lauf', 'auge', 'elefant'); at(pf(24, 25), 0, 'lauf'); at(pf(16, 14), 0, 'lauf');
});

/* Zuschauen und nachrechnen: Zufällige Züge, und nach jedem prüft ein zweiter, unabhängiger Zähler, was geschehen ist.
   Am Ende jeder Runde muss beides übereinstimmen: gemeldet, wenn es so war, und nur dann. */
function watch(id, players, keys, see, { options = {}, rounds = 1, games = 150, level = 0, every = keys } = {}) {
  const { game, manifest, brain } = packs[id]; const count = Object.fromEntries(keys.map((k) => [k, 0])); const memo = {};
  for (let seed = 1; seed <= games; seed++) {
    const rng = makeRng(seed); const t = new Table({ game, manifest, players, options, rounds, seed, single: true }); let own = {}; const add = (key, seat) => (own[key] ||= new Set()).add(seat); memo.game = {}; memo.round = {};
    for (let k = 0; k < 6000; k++) {
      if (t.roundOver) {
        const feats = note(id, t.result, players); for (const key of keys) for (let s = 0; s < players; s++) { const is = !!own[key]?.has(s); assert.equal((feats[s] || []).includes(key), is, `${id}/${key}: Startwert ${seed}, Runde ${t.round}, Sitz ${s}`); count[key] += is; }
        if (t.over) break; t.nextRound(); own = {}; memo.round = {}; continue;
      }
      const was = kit.clone(t.state); let act = null; let events; if (t.auto()) events = t.runAuto(); else { const seat = rng.pick(t.turns()); const legal = t.legal(seat); act = { seat, id: level && legal.length > 1 ? think(t, seat, brain, level, rng) : rng.pick(legal).id }; events = t.act(seat, act.id); }
      see({ was, now: t.state, act, events, add, t, g: memo.game, m: memo.round, r: t.result });
    }
  }
  for (const key of every) assert.ok(count[key] > 0, `${id}: ${key} kam nie vor`);
}
const said = (events, sound) => events.find((e) => e.type === 'say' && e.sound === sound);

test('Hearts: Die Pik-Dame landet im Stich eines anderen', () => watch('hearts', 4, ['gruss'], ({ was, now, add }) => {
  if (now.count > was.count) { const queen = now.last.cards.find((x) => x.card === 'SQ.0'); if (queen && queen.seat !== now.last.winner) add('gruss', queen.seat); }
}));
test('Mau-Mau: Kette aus Siebenen', () => watch('mau-mau', 3, ['ladung'], ({ was, now, act, m, add }) => {
  if (act?.id === 'take' && was.draw > 5) add('ladung', m.seven); if (act && now.pile.length > was.pile.length && now.pile.at(-1)[1] === '7') m.seven = act.seat;
}, { games: 700 }));
test('Palace: Der nächste muss einen Turm aufnehmen', () => watch('palace', 3, ['turm'], ({ was, now, add }) => {
  now.hands.forEach((h, s) => { if (h.length - was.hands[s].length >= 15 && was.last && was.last.seat !== s) add('turm', was.last.seat); });
}, { games: 60 }));
test('Go Fish: drei Karten auf eine Frage, drei Vierlinge in einem Zug', () => watch('go-fish', 3, ['brocken', 'netz'], ({ was, now, m, add }) => {
  if (was.phase !== 'antwort' && now.phase === 'antwort' && now.gabe.length > 2) add('brocken', now.frage.by); const i = now.abgelegt.findIndex((l, s) => l.length > was.abgelegt[s].length);
  if (i >= 0 && i === was.turn) { m.n = (m.n || 0) + 1; if (m.n > 2) add('netz', i); } if (now.turn !== null && now.turn !== was.turn) m.n = 0;
}, { games: 300 }));
test('Katz und Maus: alle Handkarten in die Mitte', () => watch('katz-und-maus', 2, ['handarbeit'], ({ was, now, act, add }) => {
  if (!act) return; const own = was.hands[act.seat]; if (own.length === 1 && act.id.startsWith(own[0]) && now.mitte.flat().includes(own[0])) add('handarbeit', act.seat);
}, { games: 60, level: 1 }));
test('Krieg: vier Stechen gewonnen, von einem Drittel zum Sieg', () => watch('krieg', 2, ['vier', 'wende'], ({ now, events, g, add, r }) => {
  const has = [0, 1].map((i) => now.hands[i].length + now.beute[i].length); g.wars ||= [0, 0]; g.low ||= [26, 26]; if (!now.tisch.flat().length) has.forEach((n, i) => { g.low[i] = Math.min(g.low[i], n); });
  const war = events.find((e) => e.type === 'bonus' && e.text.de === 'Stechen gewonnen!'); if (war && ++g.wars[war.seat] === 4) add('vier', war.seat); if (r && r.winners.length === 1 && g.low[r.winners[0]] <= 17) add('wende', r.winners[0]);
}, { games: 400 }));
test('Lügen: ehrlich gewonnen, dreimal jemanden erwischt', () => watch('luegen', 3, ['ehrlich', 'spuernase'], ({ was, now, events, m, add, r }) => {
  m.lies ||= [0, 0, 0]; m.caught ||= [0, 0, 0]; if (now.lays > was.lays) { const x = now.pile.at(-1); if (x.cards.some((c) => c[1] !== x.rank)) m.lies[x.seat] += 1; } const hit = said(events, 'lie'); if (hit && ++m.caught[hit.seat] === 3) add('spuernase', hit.seat);
  if (r && now.reason !== 'bremse') for (const s of r.winners) if (!m.lies[s]) add('ehrlich', s);
}, { games: 250, level: 2 }));
test('Paare finden: fünf hintereinander', () => watch('paare-finden', 2, ['fuenfer'], ({ events, m, add }) => {
  const hit = said(events, 'pair'); if (hit) { m.n = m.seat === hit.seat ? m.n + 1 : 1; m.seat = hit.seat; if (m.n === 5) add('fuenfer', hit.seat); } else if (events.some((e) => e.name === 'pass')) m.seat = null;
}, { games: 60, level: 3 }));
test('Präsident: vier Gleiche, haushoch gewonnen', () => watch('praesident', 4, ['vierling', 'vorsprung'], ({ was, now, act, add }) => {
  if (act && now.top && now.top.cards.length > 3 && now.top.cards.join() !== was.top?.cards.join() && new Set(now.top.cards.map((c) => c[1])).size === 1) add('vierling', act.seat);
  if (!was.order.length && now.order.length && now.hands.every((h, s) => s === now.order[0] || h.length > 4)) add('vorsprung', now.order[0]);
}, { games: 120, rounds: 3, level: 1 }));
test('Quartett: fünf Treffer hintereinander, vier Vergleiche hintereinander', () => {
  watch('quartett', 3, ['riecher'], ({ was, now, m, add }) => { if (was.phase !== 'antwort' && now.phase === 'antwort' && now.frage) { const { by } = now.frage; const hit = now.treffer.length > 0; m.n = hit ? (m.seat === by ? m.n + 1 : 1) : 0; m.seat = by; if (m.n === 5) add('riecher', by); } }, { games: 40, level: 2 });
  watch('quartett', 3, ['siegeszug'], ({ was, now, events, m, add }) => { if (!was.sieger || now.sieger) return; const w = events.find((e) => e.type === 'trick')?.seat ?? null; m.n = w === null ? 0 : m.seat === w ? m.n + 1 : 1; m.seat = w; if (m.n === 4) add('siegeszug', w); }, { options: { art: 'trumpf' }, games: 200 });
});
test('Rommé: einen Joker vom Tisch geholt, auch mit Zurücknehmen', () => {
  for (const jokersofort of [false, true]) watch('romme', 3, ['joker'], ({ was, now, events, m, add, r }) => {
    m.stack ||= []; if (said(events, 'swap')) m.stack.push(was.turn); if (said(events, 'undo')) m.stack.length -= was.swaps.length - now.swaps.length; if (r) for (const s of m.stack) add('joker', s);
  }, { options: { jokersofort, erst: 0 }, games: 40, level: 2 });
});
test('Schwimmen: genau 31, drei Gleiche beim Aufdecken', () => watch('schwimmen', 3, ['voll', 'drilling'], ({ was, now, add }) => {
  if (was.phase === 'auf' || now.phase !== 'auf') return; const worth = (c) => ({ A: 11, K: 10, Q: 10, J: 10, T: 10 })[c[1]] || +c[1];
  now.hands.forEach((h, s) => { if (was.lives[s] < 0) return; if (h.every((c) => c[1] === h[0][1]) && h[0][1] !== 'A') add('drilling', s); if (now.reason === 'schnauz' && s === now.hero && h.every((c) => c[0] === h[0][0]) && kit.sum(h, worth) === 31) add('voll', s); });
}, { games: 200 }));
test('Schlafmütze: zweimal hintereinander zuerst, eine ganze Partie ohne Strafpunkt', () => watch('schlafmuetze', 4, ['zweimal', 'wach'], ({ now, g, t, add, r }) => {
  if (!r) return; const first = now.oben[0] ?? null; if (first !== null && first === g.first) add('zweimal', first); g.first = first; g.bad ||= new Set(); now.schlaf.forEach((s) => g.bad.add(s)); if (t.round === 5) for (let s = 0; s < 4; s++) if (!g.bad.has(s)) add('wach', s);
}, { rounds: 5, games: 80, level: 2 }));
test('Blackjack: verdoppelt und gewonnen', () => watch('blackjack', 2, ['doppelt'], ({ now, add }) => now.hands.forEach((list, s) => { if (list.some((h) => h.doubled && h.won > 0)) add('doppelt', s); })));
test('Siebzehn und Vier: genau 21, die Bank gegen alle', () => watch('siebzehn-und-vier', 3, ['treffer', 'bank'], ({ was, now, add }) => {
  if (was.phase === 'fertig' || now.phase !== 'fertig') return; const sum = (h) => kit.sum(h, (c) => ({ A: 11, K: 4, Q: 3, J: 2, T: 10 })[c[1]] || +c[1]); now.delta.forEach((d, s) => { if (d > 0 && sum(now.hands[s]) === 21) { if (s !== now.bank) add('treffer', s); else if (now.delta.every((x, i) => i === s || x < 0)) add('bank', s); } });
}));
test('Baccarat: Gleichstand getroffen', () => watch('baccarat', 2, ['gleich'], ({ now, add }) => now.won.forEach((w, s) => { if (w.gleich > 0) add('gleich', s); }), { games: 60 }));
test('Jass: König und Dame in Trumpf und gewonnen', () => watch('jass', 4, ['stoeck'], ({ now, add, r }) => {
  if (!r) return; for (let s = 0; s < 4; s++) if (['K', 'Q'].every((x) => now.log.some((e) => e.seat === s && e.card === `${now.game.type}${x}.0`)) && r.winners.includes(s)) add('stoeck', s);
}));
test('Poker: mit allen Münzen in der Mitte gewonnen', () => watch('texas-holdem', 4, ['allin'], ({ was, now, m, add }) => {
  if (!now.queue?.length && now.phase === 'zahlen' && was.phase !== 'zahlen') m.zero = now.coins.map((c, s) => !c && !now.folded[s] && now.in[s]); if (was.phase === 'zahlen' && now.phase === 'fertig') now.delta.forEach((d, s) => { if (d > 0 && m.zero[s] && now.won[s]) add('allin', s); });
}, { options: { blaetter: 20 }, games: 60 }));

test('Mau-Mau: nichts gezogen, Kartenberg', () => {
  const { game, manifest } = packs['mau-mau']; const over = (hands, took) => (s) => Object.assign(s, { phase: 'end', winner: 0, hands, took }); const ten = kit.buildDeck(manifest.deck).slice(0, 10); const last = (pile, hands) => end('mau-mau', hands.length, (s) => { over(hands, hands.map(() => 3))(s); s.pile = pile; });
  at(last(['S8.0', 'HJ.0'], [[], ten.slice(4)]), 0, 'bube'); assert.deepEqual(last(['HJ.0', 'S8.0'], [[], ten.slice(4)]), []); at(last(['S8.0'], [[], ten.slice(6), ten.slice(5)]), 0, 'weit'); assert.deepEqual(last(['S8.0'], [[], ten.slice(7), ten.slice(5)]), []); assert.deepEqual(last(['S8.0'], [[], ten.slice(3)]), [], 'zu zweit zu leicht');
  at(end('mau-mau', 2, over([[], ten.slice(1)], [0, 4])), 0, 'ohne'); at(end('mau-mau', 2, over([[], ten], [1, 5])), 0, 'berg'); assert.deepEqual(end('mau-mau', 2, over([[], ten.slice(1)], undefined)), []); assert.deepEqual(end('mau-mau', 2, over([ten.slice(8), ten], [0, 4])), [], 'Notbremse');
  const s = game.setup({ players: 2, options: defaultOptions(manifest), dealer: 0, rng: makeRng(2), manifest, emit() {} }); s.phase = 'play'; s.draw = 0; const [seat] = [s.turn]; s.hands[seat] = []; s.stock.push(`${s.suit === 'C' ? 'D' : 'C'}${'789TQKA'.split('').find((r) => r !== s.pile[0][1])}.0`);
  game.apply(s, seat, 'draw', { rng: makeRng(1), emit() {} }); assert.equal(s.took[seat], 1);
});

// Neuere Spiele prüfen ihre Erfolge in der eigenen Testdatei. Dort muss jede Kennung vorkommen.
after(() => {
  for (const [id, { manifest, seen }] of Object.entries(packs)) {
    let own = null;
    for (const f of manifest.feats || []) if (!seen.has(f.id)) { own ??= readFileSync(new URL(`${id}.test.js`, import.meta.url), 'utf8'); if (!own.includes(`'${f.id}'`)) throw new Error(`${id}: ${f.id} wurde nie erreicht`); }
  }
});
