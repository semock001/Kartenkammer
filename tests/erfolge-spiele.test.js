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

test('paket.json: ein bis drei Erfolge je Spiel, kurze Namen, beide Sprachen', () => {
  for (const [id, { manifest }] of Object.entries(packs)) {
    const list = manifest.feats; assert.ok(list?.length >= 1 && list.length <= 3, id); assert.equal(new Set(list.map((f) => f.id)).size, list.length, id);
    for (const f of list) { assert.match(f.id, /^[a-z0-9]+$/); for (const lang of ['de', 'en']) { assert.ok(f.name[lang].length <= 22, `${id}/${f.id}: Name zu lang`); assert.match(f.text[lang], /^[A-ZÄÖÜ].*\.$/, `${id}/${f.id}`); assert.ok(!/ [–—-] /.test(f.text[lang]), `${id}/${f.id}: Gedankenstrich`); } }
  }
});

test('Skat: nur der Alleinspieler, der gewinnt', () => {
  const over = (game, tricks, eyes, ann = {}) => (s) => Object.assign(s, { phase: 'end', declarer: 1, game, tricks, eyes, skat: ['C7.0', 'S7.0'], hands: [[], [], []], played: [['SJ.0'], ['CJ.0'], ['HJ.0']], bid: { ...s.bid, value: 18 }, ann: { ...s.ann, ...ann } });
  at(end('skat', 3, over('G', [2, 6, 2], [20, 80, 20])), 1, 'grand'); at(end('skat', 3, over('G', [0, 10, 0], [0, 120, 0])), 1, 'grand', 'schwarz');
  at(end('skat', 3, over('N', [5, 0, 5], [60, 0, 60], { ouvert: true })), 1, 'ouvert'); assert.deepEqual(end('skat', 3, over('N', [5, 0, 5], [60, 0, 60])), []);
  assert.deepEqual(end('skat', 3, over('G', [5, 5, 0], [70, 50, 0])), []); assert.deepEqual(end('skat', 3, (s) => { over('G', [2, 6, 2], [20, 80, 20])(s); s.foul = 0; }), []);
});

test('Doppelkopf, Schafkopf und Bauernskat', () => {
  const dk = (game, bonus = []) => (s) => Object.assign(s, { phase: 'end', game, tricks: [8, 1, 1, 0], eyes: [180, 40, 20, 0], bonus: bonus.map((b) => ({ shown: true, ...b })) });
  at(end('doppelkopf', 4, dk({ type: 'solo', solo: 'D', seat: 0 })), 0, 'solo'); const f = end('doppelkopf', 4, dk({ type: 'solo', solo: 'D', seat: 0 }, [{ type: 'doppelkopf', seat: 1 }, { type: 'karlchen', seat: 2 }])); at(f, 1, 'doppelkopf'); at(f, 2, 'karlchen'); at(f, 3);
  assert.deepEqual(end('doppelkopf', 4, dk({ type: 'solo', solo: 'D', seat: 3 })), []);
  const sk = (type, tricks, eyes) => (s) => Object.assign(s, { phase: 'end', game: { type, suit: type === 'solo' ? 'H' : null, tout: false, seat: 2 }, tricks, eyes });
  at(end('schafkopf', 4, sk('solo', [1, 1, 6, 0], [10, 10, 100, 0])), 2, 'solo'); at(end('schafkopf', 4, sk('wenz', [0, 0, 8, 0], [0, 0, 120, 0])), 2, 'wenz', 'schwarz'); assert.deepEqual(end('schafkopf', 4, sk('wenz', [3, 1, 4, 0], [50, 20, 50, 0])), []);
  const bs = (eyes, kontra = 1) => (s) => Object.assign(s, { phase: 'end', trump: 'H', declarer: 0, eyes, tricks: [8, 8], kontra });
  at(end('offiziersskat', 2, bs([95, 25])), 0, 'schneider'); at(end('offiziersskat', 2, bs([10, 110], 2)), 1, 'schneider', 'kontra', 'hundert'); assert.deepEqual(end('offiziersskat', 2, bs([70, 50], 2)), []);
});

test('Hearts: Durchmarsch in der Runde, wenige Strafpunkte über die ganze Partie', () => {
  const won = (first, rest, sum) => (s) => { const hearts = kit.buildDeck(packs.hearts.manifest.deck).filter((c) => c[0] === 'H'); Object.assign(s, { phase: 'ende', won: [[...hearts.slice(0, first), ...(first === 13 ? ['SQ.0'] : [])], hearts.slice(first).concat(first === 13 ? [] : 'SQ.0'), rest, []], sum }); };
  at(end('hearts', 4, won(13, [], [20, 0, 0, 0])), 0, 'mond'); at(end('hearts', 4, won(5, [], [30, 90, 70, 60])), 0, 'unter40'); at(end('hearts', 4, won(5, [], [10, 90, 70, 60])), 0, 'unter40', 'unter20');
  assert.deepEqual(end('hearts', 4, won(5, [], [40, 90, 70, 60])), []); assert.deepEqual(end('hearts', 4, won(5, [], [10, 40, 30, 20])), []); assert.deepEqual(end('hearts', 4, won(5, [], [10, 60, 30, 20]), { ziel: 50 }), []);
});

test('Schnapsen, Sechsundsechzig und Gin Rummy', () => {
  for (const id of ['schnapsen', 'sechsundsechzig']) {
    const over = (pay, more) => (s) => Object.assign(s, { phase: 'ende', end: { winner: 1, why: 'genug', pay }, eyes: [0, 66], tricks: [0, 4], ...more }); const shut = { seat: 1, tricks: [0, 2], points: [0, 40], now: false };
    at(end(id, 2, over(3, { closed: shut })), 1, 'zu'); at(end(id, 2, over(1, { said: [{ seat: 1, suit: 'H', value: 20 }, { seat: 1, suit: 'C', value: 40 }] })), 1, 'paare'); at(end(id, 2, over(2, { sum: [0, 5] })), 1, 'zunull');
    assert.deepEqual(end(id, 2, over(2, { sum: [1, 5], said: [{ seat: 1, suit: 'H', value: 40 }, { seat: 0, suit: 'C', value: 20 }] })), []); assert.deepEqual(end(id, 2, (s) => { over(3, { closed: shut })(s); s.end.why = 'foul'; }), []);
  }
  const gin = (left, knock = {}, sum = [0, 0]) => (s) => Object.assign(s, { phase: 'ende', knock: { seat: 0, left, melds: [], laid: [], gin: false, big: false, ...knock }, sum });
  at(end('gin-rummy', 2, gin([8, 3])), 1, 'unter'); at(end('gin-rummy', 2, gin([0, 30], { gin: true })), 0, 'gin'); at(end('gin-rummy', 2, gin([5, 30], {}, [80, 0])), 0, 'zunull'); assert.deepEqual(end('gin-rummy', 2, gin([5, 30], {}, [80, 4])), []);
});

test('Rommé und Canasta', () => {
  const pile = 'CK.0 SK.0 HK.0 DK.0 CQ.0 SQ.0 HQ.0 DQ.0 CT.0 ST.0'.split(' '); const over = (hands, more) => (s) => Object.assign(s, { phase: 'end', winner: 0, hands, out: [true, true, true], ...more });
  at(end('romme', 3, over([[], pile, pile.slice(0, 1)])), 0, 'hundert'); at(end('romme', 3, over([[], pile.slice(0, 1), pile.slice(1, 2)], { out: [true, false, false] })), 0, 'zuerst'); at(end('romme', 3, over([[], pile.slice(0, 1), pile.slice(1, 2)], { grand: true })), 0, 'hand'); assert.deepEqual(end('romme', 3, over([[], pile.slice(0, 1), pile.slice(1, 2)])), []);
  const seven = (r, wild) => ['C', 'S', 'H', 'D'].flatMap((x) => [`${x}${r}.0`, `${x}${r}.1`]).slice(0, wild ? 6 : 7).concat(wild ? `${'CSHD'[wild - 1]}2.0` : []);
  const set = (...list) => Object.fromEntries(list.map(([r, wild]) => [r, seven(r, wild)])); const ca = (melds, more) => (s) => Object.assign(s, { phase: 'ende', winner: 1, melds, hands: s.hands.map(() => []), laid: s.hands.map(() => true), ...more });
  let f = end('canasta', 4, ca([set(['K'], ['Q']), {}])); at(f, 0, 'rein'); at(f, 1); at(f, 2, 'rein'); f = end('canasta', 4, ca([{}, set(['K', 1])], { hidden: true })); at(f, 1, 'verdeckt'); at(f, 3);
  at(end('canasta', 4, ca([set(['K'], ['Q', 1], ['J', 2], ['T', 3], ['9', 4], ['8']), {}])), 0, 'rein', 'sechs'); at(end('canasta', 4, ca([set(['K'], ['Q', 1], ['J', 2], ['T', 3], ['9', 4], ['8']), {}])), 1);
});

test('Patiencen: gewonnen, und zwar wie', () => {
  const won = (more) => (s) => Object.assign(s, { over: true, won: true, moves: 130, ...more });
  at(end('solitaer', 1, won()), 0, 'glatt'); at(end('solitaer', 1, won({ back: 2, moves: 100 })), 0, 'flink'); at(end('solitaer', 1, won({ back: 1 }), { ziehen: 3 }), 0, 'drei'); assert.deepEqual(end('solitaer', 1, won({ back: undefined })), [], 'ältere Spielstände'); assert.deepEqual(end('solitaer', 1, won({ won: false })), []);
  at(end('freecell', 1, won({ back: 1 }), { zellen: 3 }), 0, 'drei'); at(end('freecell', 1, won(), { zellen: 2, sicher: false }), 0, 'glatt', 'drei', 'zwei'); assert.deepEqual(end('freecell', 1, won({ back: 1 })), []);
  at(end('spider', 1, won({ back: 1 }), { farben: 2 }), 0, 'zwei'); at(end('spider', 1, won(), { farben: 4 }), 0, 'glatt', 'zwei', 'vier'); assert.deepEqual(end('spider', 1, won({ back: 1 })), []);
  at(end('pyramide', 1, won({ back: 1, pass: 1 })), 0, 'einmal'); at(end('pyramide', 1, won({ pass: 1 })), 0, 'glatt', 'einmal', 'blind'); at(end('pyramide', 1, won({ pass: 2 })), 0, 'glatt');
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
  const s = show(['S7.0', 'H2.0'], ['C7.0', 'D7.0', 'H7.0', 'C2.0', 'S9.0']); assert.deepEqual(s.feats?.[0].slice().sort(), ['siebenzwei', 'vierling']); assert.deepEqual(s.feats[1], []);
  at(end('texas-holdem', 3, (x) => Object.assign(x, { phase: 'ende', coins: [600, 0, 0], feats: s.feats })), 0, 'siebenzwei', 'vierling', 'alles'); at(end('texas-holdem', 3, (x) => Object.assign(x, { phase: 'ende', coins: [600, 0, 0] })), 0, 'alles'); assert.deepEqual(end('texas-holdem', 3, (x) => Object.assign(x, { phase: 'ende', coins: [500, 100, 0] })), []);
});

test('Mau-Mau: nichts gezogen, Kartenberg', () => {
  const { game, manifest } = packs['mau-mau']; const over = (hands, took) => (s) => Object.assign(s, { phase: 'end', winner: 0, hands, took }); const ten = kit.buildDeck(manifest.deck).slice(0, 10);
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
