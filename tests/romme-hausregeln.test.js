import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, clone, cleanOptions, defaultOptions, playerCounts } from '../core/runtime.js';
import makeGame from '../packs/games/romme/game.js';
import makeBrain from '../packs/games/romme/ai.js';

const read = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const manifest = await read('../packs/games/romme/paket.json');
const game = makeGame(kit);
const brain = makeBrain(kit);
const { solve, extend, swap, lift, sound, costs, EXACT, RICH, FULL } = game.tools;
const DECK = kit.buildDeck(manifest.deck);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
/** "S7 S8 X" wird zu echten Karten; doppelte Blätter bekommen das zweite Exemplar. */
function cards(text, used = new Set()) {
  return (text ? text.trim().split(/\s+/) : []).map((f) => {
    const id = DECK.find((c) => !used.has(c) && (f === 'X' ? c[0] === 'X' : kit.face(c) === f));
    assert.ok(id, `Karte ${f} gibt es nicht so oft`); used.add(id); return id;
  });
}
const faces = (list) => list.map((c) => (c[0] === 'X' ? 'X' : kit.face(c))).join(' ');
const points = (text, how) => solve(cards(text), EXACT, how)?.points ?? null;
const meld = (text, how) => solve(cards(text), EXACT, how).melds[0];
const ids = (table, seat = table.state.turn) => table.legal(seat).map((a) => a.id);
const verbs = (table, seat) => [...new Set(ids(table, seat).map((x) => x.split(':')[0]))];
const has = (table, verb) => verbs(table).includes(verb);
/** Knopf eines Ziels, z. B. do(t, 'an') für das erste Anlegen */
const act = (table, verb) => { const id = ids(table).find((x) => x === verb || x.startsWith(verb.includes(':') ? verb : `${verb}:`)); assert.ok(id, `${verb} geht gerade nicht: ${verbs(table)}`); return table.act(table.state.turn, id); };
const said = (events) => events.filter((e) => e.type === 'say').map((e) => e.text.de);
/** Tisch mit vorgegebenen Karten, Sitz 0 ist dran. melds sind Texte (Joker am Rand zählen oben). */
function setup({ hands, pile = 'C2', stock = '', melds = [], out = [], options = {}, phase = 'play', turns = 20 }) {
  const table = new Table({ game, manifest, players: hands.length, rounds: 1, seed: 3, dealer: hands.length - 1, options });
  const used = new Set(); const s = table.state;
  s.hands = hands.map((h) => cards(h, used)); s.pile = cards(pile, used);
  s.melds = melds.map((m, i) => ({ id: `m${i + 1}`, ...solve(cards(m, used), EXACT, s.rules).melds[0] })); s.count = melds.length;
  const next = cards(stock, used); s.stock = [...DECK.filter((c) => !used.has(c)), ...next.reverse()];
  s.out = hands.map((_, i) => !!out[i]); s.phase = phase; s.turn = 0; s.fresher = !s.out[0]; s.turns = turns;
  return table;
}
/** Wählt Karten nach Blatt, erst von der Hand, dann vom Tisch. „t:S7“ nimmt gleich die vom Tisch. */
function pick(table, text) {
  for (const word of text.split(' ')) {
    const { hands, turn, pick: old, melds } = table.state; const f = word.replace('t:', ''); const is = (x) => !old.includes(x) && (f === 'X' ? x[0] === 'X' : kit.face(x) === f);
    table.act(turn, `wahl:${(word === f && hands[turn].find(is)) || melds.flatMap((m) => m.cards).find(is)}`);
  }
}
const prompt = (table) => table.view(table.state.turn).prompt.de;
const table0 = (table) => table.state.melds.map((m) => faces(m.cards));
function complete(state, size = 110) {
  const all = [...state.hands.flat(), ...state.stock, ...state.pile, ...state.melds.flatMap((m) => m.cards)];
  assert.equal(all.length, size); assert.equal(new Set(all).size, size);
}
/** Für alle Sitze: Wer nur Verdecktes anders verteilt, ändert weder Ansicht noch Möglichkeiten. */
function secret(table, rng = makeRng(5)) {
  for (let s = 0; s < table.players; s++) {
    const other = game.determinize(clone(table.state), s, rng);
    assert.deepEqual(game.view(other, s), game.view(table.state, s)); assert.deepEqual(game.legal(other, s), game.legal(table.state, s)); complete(other, table.state.rules.jokers + 52 * table.state.rules.decks);
    if (s !== table.state.turn) for (const x of other.swaps) for (const c of x.hand) assert.ok(other.hands[other.turn].includes(c) || other.melds.some((m) => m.cards.includes(c)), 'auch gemerkte Hände sind neu gemischt');
  }
}

/* ------------------------------------------------------------------ */
/* Paket                                                                */
/* ------------------------------------------------------------------ */
test('Alle neuen Regeln sind aus oder stehen auf dem Wert von früher', () => {
  const d = defaultOptions(manifest);
  assert.deepEqual([d.erst, d.ablage, d.tausch, d.klopfen, d.hand], [40, false, true, false, true]);
  assert.deepEqual([d.joker, d.jokerwert, d.ziel, d.klopflimit, d.klopfstrafe], [6, 20, 0, 0, 1]);
  assert.deepEqual([d.karten, d.decks, d.anlegen, d.jokerabwurf, d.stapelleer, d.asswert], [13, 2, 'sofort', 'frei', 'mischen', 'beides']);
  for (const id of ['erstohne', 'runde2', 'ecke', 'schlussabwurf', 'raeuber', 'jokersofort', 'jokerpaar', 'zweien', 'tief', 'vierzehn', 'klopfimmer', 'klopferst', 'minus', 'gleichfarben', 'jokereins', 'ablagesofort', 'nichtsliegt']) assert.equal(d[id], false, id);
  const groups = manifest.options.map((o) => o.group.de); assert.equal(new Set(groups).size, groups.filter((g, i) => g !== groups[i - 1]).length, 'jede Überschrift kommt nur einmal');
  for (const o of manifest.options) for (const lang of ['de', 'en']) { assert.ok(o.label[lang].length <= 40, o.id); assert.ok(o.help[lang].endsWith('.'), o.id); assert.ok(!/ [–—] /.test(o.help[lang]), o.id); }
  assert.equal(cleanOptions(manifest, { klopfimmer: true, klopfstrafe: 2 }).klopfstrafe, 1, 'ohne Klopfen gibt es keine Klopfregeln');
});

/* ------------------------------------------------------------------ */
/* solve() mit Hausregeln                                               */
/* ------------------------------------------------------------------ */
test('Joker nicht nebeneinander', () => {
  const how = { apart: true };
  assert.equal(points('S2 X X S5 S6'), 20); assert.equal(points('S2 X X S5 S6', how), null, 'die Lücke bräuchte beide'); assert.equal(points('S2 X S4 X S6', how), 20);
  assert.equal(faces(meld('S5 S6 S7 X X', how).cards), 'X S5 S6 S7 X');
  assert.equal(faces(extend(meld('S7 S8 S9', how), cards('X X'), how).cards), 'X S7 S8 S9 X');
  assert.equal(extend(meld('S7 S8 S9 X', how), cards('X X', new Set(cards('S7 S8 S9 X'))), how), null);
  assert.equal(faces(extend(meld('S7 S8 S9'), cards('X X')).cards), 'S7 S8 S9 X X', 'ohne die Regel wie immer nach oben');
});

test('Um die Ecke: König, Ass, Zwei', () => {
  const how = { corner: true };
  assert.equal(points('SK SA S2'), null); assert.equal(points('SK SA S2', how), 23, 'das Ass zählt elf');
  assert.equal(points('SQ SK SA S2 S3', how), 36); assert.equal(points('SA S2 S3', how), 6, 'unten bleibt das Ass eine Eins');
  assert.equal(points('SK X S2', how), 23); assert.equal(points('SK HA S2', how), null);
  assert.equal(points('S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SQ SK SA SA', how), 96);
  const m = meld('SK SA S2', how); assert.equal(m.from, 13);
  assert.equal(faces(extend(m, cards('S3 SQ'), how).cards), 'SQ SK SA S2 S3');
  assert.equal(faces(extend(meld('SA S2 S3', how), cards('SK'), how).cards), 'SK SA S2 S3'); assert.equal(extend(meld('SA S2 S3'), cards('SK')), null);
  assert.equal(faces(extend(meld('SQ SK SA', how), cards('S2'), how).cards), 'SQ SK SA S2');
  assert.equal(faces(swap(meld('SK X S2', how), cards('SA')[0], how).meld.cards), 'SK SA S2');
  const parts = lift([{ id: 'm1', ...meld('SQ SK SA S2 S3 S4', how) }], cards('S2'), how); assert.equal(parts, null, 'S3 und S4 blieben allein');
  const two = lift([{ id: 'm1', ...meld('SJ SQ SK SA S2 S3 S4', how) }], cards('SA'), how); assert.deepEqual(two.map((x) => [x.id, x.from, faces(x.cards)]), [['m1', 11, 'SJ SQ SK'], [undefined, 2, 'S2 S3 S4']]);
  const t = setup({ hands: ['HK HA H2 D4', 'C3'], out: [true], options: { ecke: true } });
  pick(t, 'HK HA H2'); t.act(0, 'auslegen'); pick(t, 'D4');
  assert.deepEqual(table0(t), ['HK HA H2']);
});

test('Zweien als Joker: Auslegen, Tauschen, Kosten', () => {
  const how = { twos: true };
  assert.equal(points('S7 H2 S9'), null); assert.equal(points('S7 H2 S9', how), 24); assert.equal(points('S7 H7 D2', how), 21);
  assert.equal(points('S2 S3 S4', how), 9, 'an ihrem Platz ist die Pik-Zwei echt und steht nicht für die Fünf'); assert.equal(points('S2 S3 S4 X X', how), 20); assert.equal(points('S2 H2 D2', how), 6);
  assert.equal(points('S2 S2 H2', how), 6, 'die doppelte Pik-Zwei steht für eine andere Farbe');
  assert.equal(points('S2 S2 S4', how), 9, 'eine Zwei ist echt, die andere steht für die Drei');
  assert.equal(points('H2 S3 S4 X', how), null, 'zwei Joker und zwei echte Karten');
  const m = meld('S7 H2 S9', how);
  assert.equal(faces(swap(m, cards('S8')[0], how).meld.cards), 'S7 S8 S9'); assert.equal(kit.face(swap(m, cards('S8')[0], how).joker), 'H2');
  assert.equal(swap(meld('S2 S3 S4', how), cards('S2', new Set(cards('S2')))[0], how), null, 'eine echte Zwei holt niemand');
  assert.equal(faces(extend(meld('S7 S8 S9', how), cards('H2'), how).cards), 'S7 S8 S9 H2'); assert.equal(extend(meld('S7 S8 S9'), cards('H2')), null);
  assert.equal(costs(cards('H2 X S5'), { twos: true, price: 25 }), 55); assert.equal(costs(cards('H2 X S5')), 27);

  const t = setup({ hands: ['S7 H2 S9 D4', 'C3 D2'], out: [true], options: { zweien: true, jokerwert: 40 } });
  pick(t, 'S7 H2 S9'); t.act(0, 'auslegen');
  const z = t.view(1).zones.find((x) => x.id === t.state.melds[0].id); assert.deepEqual(z.cards.map((c) => c.mark ?? null), [null, '8', null], 'auf der Zwei steht, wofür sie liegt');
  assert.equal(t.view(1).facts.find((f) => f.label.de === 'Handpunkte').value, '43');
  pick(t, 'D4'); t.act(0, 'abwerfen'); assert.deepEqual(t.result.points, [43, -43]);
  // Fehlen der ersten Auslage Punkte, steht die Zwei doch für die höhere Karte
  const e = setup({ hands: ['S2 S3 S4 HK HQ HJ D4', 'C3'], options: { zweien: true, erst: 40 } }); pick(e, 'S2 S3 S4 HK HQ HJ'); assert.match(prompt(e), /42 Punkte/); e.act(0, 'auslegen'); assert.ok(table0(e).includes('S3 S4 S2'));
  const f = setup({ hands: ['S2 S3 S4 HK HQ HJ D4', 'C3'], options: { zweien: true, erst: 30 } }); pick(f, 'S2 S3 S4 HK HQ HJ'); f.act(0, 'auslegen'); assert.ok(table0(f).includes('S2 S3 S4'));
});

test('Zerlegen mit allen Hausregeln: Vergleich mit stumpfem Ausprobieren', () => {
  const at = (q) => (q > 14 ? q - 13 : q === 1 ? 14 : q); const pos = (c) => kit.RANKS.indexOf(c[1]) + 2; const val = (q, ace) => (q === 1 ? (ace === 'elf' ? 11 : 1) : at(q) === 14 ? (ace === 'eins' ? 1 : 11) : Math.min(10, at(q)));
  // Eigener Richter, der nichts von solve() weiß: alle Karten in eine Kombination, beste Punktzahl oder null
  const judge = (list, how) => {
    const n = list.length; const wild = (c) => c[0] === 'X' || (how.twos && c[1] === '2'); let best = null;
    if (n < 5) for (let r = 2; r <= 14; r++) {
      const real = list.filter((c) => c[0] !== 'X' && pos(c) === r); const rest = list.filter((c) => !real.includes(c)); const twins = how.dupes ? 0 : real.length - new Set(real.map((c) => c[0])).size;
      if (rest.every(wild) && (!twins || (how.twos && r === 2)) && (rest.length + twins) * 2 < n && !(how.single && rest.length + twins > 1)) best = Math.max(best ?? 0, n * val(r, how.ace));
    }
    for (const s of kit.SUITS) for (let from = 1; from <= 13; from++) {
      if (!how.corner && from + n - 1 > 14) continue;
      const go = (i, left, w, gap, pts) => {
        if (i === n) { if (w * 2 < n && !(how.single && w > 1)) best = Math.max(best ?? 0, pts); return; }
        for (const c of left) {
          const rest = left.filter((x) => x !== c);
          if (c[0] === s && pos(c) === at(from + i)) go(i + 1, rest, w, false, pts + val(from + i, how.ace)); else if (wild(c) && !(how.apart && gap) && (w + 1) * 2 < n) go(i + 1, rest, w + 1, true, pts + val(from + i, how.ace));
        }
      };
      go(0, list, 0, false, 0);
    }
    return best;
  };
  const rng = makeRng(31); const small = DECK.filter((c) => c[0] === 'X' || ('SH'.includes(c[0]) && '23QKA'.includes(c[1])) || (c[0] === 'D' && '2A'.includes(c[1])));
  for (const how of [{ apart: true }, { corner: true }, { twos: true }, { twos: true, corner: true, apart: true }, { single: true }, { dupes: true }, { ace: 'elf' }, { ace: 'eins', corner: true }, { dupes: true, single: true, twos: true, corner: true, ace: 'elf' }]) for (let n = 0; n < 14; n++) {
    const hand = kit.shuffle(small, rng).slice(0, 7); const full = (1 << hand.length) - 1; const melds = [];
    for (let m = 1; m <= full; m++) { const list = hand.filter((_, i) => m >> i & 1); const p = list.length > 2 ? judge(list, how) : null; if (p !== null) melds.push([m, p]); }
    const best = (free, all) => { if (!free) return 0; const low = free & -free; let v = all ? -Infinity : best(free & ~low, all); for (const [m, p] of melds) if ((m & free) === m && m & low) v = Math.max(v, p + best(free & ~m, all)); return v; };
    const text = `${JSON.stringify(how)} ${faces(hand)}`; const most = solve(hand, { points: 200 }, how); const rich = solve(hand, RICH, how); const exact = solve(hand, EXACT, how);
    assert.equal(most.points, best(full, false), text); assert.equal(rich ? rich.points : -Infinity, best(full, true), text); assert.equal(!!exact, !!rich, text);
    for (const s of [most, rich, exact]) for (const m of s?.melds || []) { assert.ok(sound(m, how), text); assert.notEqual(judge(m.cards, how), null, text); }
    for (const must of hand) { const s = solve(hand, { points: 200, must }, how); const k = hand.indexOf(must); assert.equal(s ? s.points : -1, Math.max(-1, ...melds.filter(([m]) => m >> k & 1).map(([m, p]) => p + best(full & ~m, false))), `${text}, mit ${must}`); assert.ok(!s || s.cards.includes(must)); }
  }
});

test('Zerlegen bleibt schnell: 20 Karten, viele Joker, alle Regeln', () => {
  const rng = makeRng(8); const jokers = DECK.filter((c) => c[0] === 'X'); const rest = DECK.filter((c) => c[0] !== 'X'); const start = performance.now(); let n = 0;
  for (const how of [{}, { apart: true }, { corner: true }, { twos: true, corner: true }]) for (let i = 0; i < 15; i++) for (const goal of [FULL, EXACT]) { solve([...jokers.slice(0, i % 7), ...kit.shuffle(rest, rng).slice(0, 20 - i % 7)], goal, how); n += 1; }
  assert.ok((performance.now() - start) / n < 25, `im Schnitt ${((performance.now() - start) / n).toFixed(1)} ms`);
  assert.ok(solve(kit.shuffle(DECK, rng).slice(0, 70), FULL, { twos: true, corner: true }).cards.length > 30, 'auch mit absurd vielen Karten kommt eine Antwort');
});

/* ------------------------------------------------------------------ */
/* Auslegen                                                             */
/* ------------------------------------------------------------------ */
test('Erste Auslage ohne Joker, danach sind sie erlaubt', () => {
  const t = setup({ hands: ['SK HK DK X S5 S6 C9 CQ', 'C3'], options: { erstohne: true, erst: 30 } });
  pick(t, 'SK HK DK X'); assert.ok(!has(t, 'auslegen')); assert.match(prompt(t), /ohne Joker/);
  t.act(0, 'leeren'); t.act(0, 'fertige'); assert.equal(faces(t.state.pick), 'SK HK DK'); t.act(0, 'auslegen');
  pick(t, 'S5 S6 X'); assert.ok(has(t, 'auslegen'), 'im selben Zug geht es mit Joker weiter');
  const zwei = setup({ hands: ['SK HK D2 C9', 'C3'], options: { erstohne: true, zweien: true, erst: 0 } }); pick(zwei, 'SK HK D2'); assert.ok(!has(zwei, 'auslegen'), 'eine Zwei als Joker zählt auch');
  const echt = setup({ hands: ['D3 D4 D2 C9', 'C3'], options: { erstohne: true, zweien: true, erst: 0 } }); pick(echt, 'D3 D4 D2'); assert.ok(has(echt, 'auslegen'), 'als echte Zwei darf sie liegen');
  const offen = { hands: ['SK HK X D3', 'C3'], pile: 'DK', phase: 'draw' };
  assert.ok(ids(setup({ ...offen, options: { erst: 40 } })).includes('ablage')); assert.ok(!ids(setup({ ...offen, options: { erst: 40, erstohne: true } })).includes('ablage'), '30 Punkte ohne Joker reichen nicht');
});

test('Auslegen erst im zweiten Zug, auch kein Hand-Rommé', () => {
  const lage = { hands: ['SK HK DK CK D3', 'C3 C4'], options: { runde2: true } };
  const t = setup({ ...lage, turns: 0 });
  assert.ok(!has(t, 'fertige')); pick(t, 'SK HK DK CK'); assert.ok(!has(t, 'auslegen')); assert.match(prompt(t), /zweiten Zug/);
  assert.ok(!ids(setup({ ...lage, hands: ['SK HK CK D3', 'C3'], pile: 'DK', phase: 'draw', turns: 1 })).includes('ablage'), 'die offene Karte hilft noch nicht');
  const later = setup({ ...lage, turns: 2 }); pick(later, 'SK HK DK CK'); assert.ok(has(later, 'auslegen'));
});

test('Die letzte Karte wird abgeworfen', () => {
  const options = { schlussabwurf: true };
  let t = setup({ hands: ['S7 S8 S9', 'C3'], out: [true], options });
  assert.ok(!has(t, 'fertige')); pick(t, 'S7 S8 S9'); assert.ok(!has(t, 'auslegen')); assert.match(prompt(t), /zum Abwerfen/);
  t = setup({ hands: ['S7 S8 S9 ST', 'C3'], out: [true], options }); t.act(0, 'fertige'); assert.equal(t.state.pick.length, 3, 'eine bleibt übrig'); t.act(0, 'auslegen');
  assert.equal(t.state.phase, 'play'); act(t, 'wahl'); assert.ok(!has(t, 'an'), 'die letzte darf nicht angelegt werden'); t.act(0, 'abwerfen'); assert.equal(t.state.winner, 0);
  t = setup({ hands: ['ST SJ', 'C3'], melds: ['S7 S8 S9'], out: [true], options }); pick(t, 'ST SJ'); assert.ok(!has(t, 'an')); act(t, 'wahl:SJ'); assert.ok(has(t, 'an'));
  const frei = setup({ hands: ['S7 S8 S9', 'C3'], out: [true] }); t = frei; pick(t, 'S7 S8 S9'); t.act(0, 'auslegen'); assert.equal(t.state.winner, 0, 'ohne die Regel ist damit Schluss');
});

/* ------------------------------------------------------------------ */
/* Joker                                                                */
/* ------------------------------------------------------------------ */
test('Zahl der Joker', () => {
  for (const joker of [2, 4, 6]) {
    const t = new Table({ game, manifest, players: 3, seed: 9, options: { joker } }); complete(t.state, 104 + joker);
    assert.equal([...t.state.hands.flat(), ...t.state.stock, ...t.state.pile].filter((c) => c[0] === 'X').length, joker); secret(t);
  }
});

test('Joker auf der Hand kosten 25, 40 oder 50 Punkte', () => {
  for (const jokerwert of [20, 25, 40, 50]) {
    const t = setup({ hands: ['D4', 'SK X'], out: [true, true], options: { jokerwert } });
    pick(t, 'D4'); t.act(0, 'abwerfen'); assert.deepEqual(t.result.points, [10 + jokerwert, -10 - jokerwert]);
  }
  const t = setup({ hands: ['X S5', 'C3'], options: { jokerwert: 50 } }); pick(t, 'X'); assert.match(t.view(0).tip.de, /50 Punkte/);
});

test('Ein getauschter Joker muss sofort wieder auf den Tisch, sonst geht der Tausch zurück', () => {
  const options = { jokersofort: true };
  let t = setup({ hands: ['S8 HK HQ D4', 'C3'], melds: ['S7 X S9'], out: [true, true], options });
  pick(t, 'S8'); act(t, 'tausch'); assert.equal(faces(t.state.hands[0]), 'HK HQ D4 X'); secret(t);
  pick(t, 'D4'); assert.ok(!has(t, 'abwerfen'), 'erst der Joker'); t.act(0, 'wahl:' + t.state.pick[0]); assert.match(prompt(t), /Joker muss/);
  t.act(0, 'fertige'); assert.equal(faces(t.state.pick).split(' ').sort().join(' '), 'HK HQ X'); t.act(0, 'auslegen');
  assert.deepEqual(t.state.swaps, []); pick(t, 'D4'); t.act(0, 'abwerfen'); assert.equal(t.state.winner, 0);

  t = setup({ hands: ['S8 HK C5 D4', 'C3', 'H3 H4'], melds: ['S7 X S9'], out: [true, true], options });
  const before = clone(t.state); pick(t, 'S8'); act(t, 'tausch'); secret(t); assert.equal(t.legal(0).find((a) => a.id === 'ruecktausch').undo, true);
  assert.deepEqual(said(act(t, 'ruecktausch')), ['Doch nicht']);
  for (const key of ['hands', 'melds', 'known', 'pile', 'fresher', 'swaps', 'must']) assert.deepEqual(t.state[key], before[key], key);
  pick(t, 'HK'); t.act(0, 'abwerfen'); assert.equal(t.state.turn, 1);

  // Eine zweite Auslage nach dem Tausch verschwindet beim Zurücknehmen wieder
  t = setup({ hands: ['S8 HK HQ HJ D4', 'C3'], melds: ['S7 X S9'], out: [true, true], options }); const start = clone(t.state);
  pick(t, 'S8'); act(t, 'tausch'); pick(t, 'HK HQ HJ'); t.act(0, 'auslegen'); act(t, 'ruecktausch'); assert.deepEqual([t.state.hands, t.state.melds], [start.hands, start.melds]);

  // Liegt schon ein Joker auf der Hand, ist egal, welcher von beiden gelegt wird
  t = setup({ hands: ['X S8 HK HQ D4 C9', 'C3'], melds: ['S7 X S9'], out: [true, true], options }); const [own] = t.state.hands[0];
  pick(t, 'S8'); act(t, 'tausch'); t.act(0, `wahl:${own}`); pick(t, 'HK HQ'); t.act(0, 'auslegen'); pick(t, 'D4'); assert.ok(has(t, 'abwerfen'));

  // Im Satz gibt es beides: anlegen oder den Joker holen
  t = setup({ hands: ['D7 HK D4', 'C3'], melds: ['S7 H7 X'], out: [true, true], options }); pick(t, 'D7'); assert.ok(has(t, 'an') && has(t, 'tausch')); act(t, 'an'); assert.deepEqual(table0(t), ['S7 H7 X D7']);
  const ohne = setup({ hands: ['D7 HK D4', 'C3'], melds: ['S7 H7 X'], out: [true, true] }); pick(ohne, 'D7'); assert.ok(!has(ohne, 'an') && has(ohne, 'tausch'));
});

/* ------------------------------------------------------------------ */
/* Ziehen und Klopfen                                                   */
/* ------------------------------------------------------------------ */
test('Der Erste bekommt 14 Karten und wirft gleich eine ab', () => {
  const t = new Table({ game, manifest, players: 3, seed: 4, dealer: 0, options: { vierzehn: true } });
  assert.deepEqual(t.state.hands.map((h) => h.length), [13, 14, 13]); assert.deepEqual([t.state.phase, t.state.turn, t.state.pile.length], ['play', 1, 0]); complete(t.state); secret(t);
  assert.match(prompt(t), /14 Karten/); t.act(1, ids(t).find((x) => x.startsWith('wahl:'))); t.act(1, 'abwerfen');
  assert.deepEqual([t.state.phase, t.state.turn, t.state.pile.length, t.state.hands[1].length], ['draw', 2, 1, 13]);
});

test('Tief in die Ablage greifen: alles darüber kommt mit, die Karte muss auf den Tisch', () => {
  const lage = { hands: ['S7 S8 HK D4', 'C3 C5'], pile: 'S9 CQ D6 HT', out: [true], phase: 'draw', options: { tief: true } };
  const t = setup(lage); const zone = t.view(1).zones.find((z) => z.id === 'pile'); assert.deepEqual([zone.kind, faces(zone.cards.map((c) => c.id))], ['row', 'S9 CQ D6 HT']);
  assert.deepEqual(ids(t).filter((x) => x.startsWith('tief')).map((x) => x.slice(5, 7)), ['S9'], 'nur die Neun passt sofort'); assert.match(prompt(t), /Ablage/); assert.ok(!verbs(t, 1).includes('tief'));
  assert.deepEqual(said(act(t, 'tief')), ['Ich greife tiefer']); assert.equal(faces(t.state.hands[0]), 'S7 S8 HK D4 S9 CQ D6 HT'); assert.equal(t.state.known[0].length, 4, 'alle haben zugesehen'); secret(t);
  pick(t, 'HK'); assert.ok(!has(t, 'abwerfen'), 'erst die Neun'); assert.match(prompt(t), /Pik-9/);
  act(t, 'zurueck'); assert.equal(faces(t.state.pile), 'S9 CQ D6 HT'); assert.equal(faces(t.state.hands[0]), 'S7 S8 HK D4'); assert.deepEqual([t.state.phase, t.state.known[0]], ['draw', []]);
  act(t, 'tief'); t.act(0, 'fertige'); assert.ok(faces(t.state.pick).includes('S9')); t.act(0, 'auslegen'); pick(t, 'HT'); assert.ok(has(t, 'abwerfen'), 'was mitkam, darf wieder weg');

  const an = setup({ ...lage, hands: ['HK D4', 'C3'], melds: ['S6 S7 S8'] }); act(an, 'tief'); pick(an, 'S9'); act(an, 'an'); assert.deepEqual(table0(an), ['S6 S7 S8 S9']); assert.equal(an.state.must, null);
  const erst = { ...lage, out: [false], hands: ['S7 S8 HK DK CK D4', 'C3'] }; assert.ok(has(setup(erst), 'tief'), '24 und 30 Punkte'); assert.ok(!has(setup({ ...erst, hands: ['S7 S8 HK DK D4', 'C3'] }), 'tief'), '24 Punkte reichen nicht');
  assert.ok(!has(setup({ ...erst, turns: 0, options: { tief: true, runde2: true } }), 'tief')); assert.ok(!has(setup({ ...lage, options: {} }), 'tief'));
  const lang = setup({ ...lage, pile: 'S9 CQ D6 HT C2 HJ D8 C5 DA' }); assert.ok(!has(lang, 'tief'), 'die neunte Karte liegt zu tief'); assert.equal(lang.view(0).zones.find((z) => z.id === 'pile').cards.length, 8);
});

const KLOPF = { hands: ['C3 D9 HK', 'S7 S8 DK', 'H9 C9 D2 SK', 'S5 S4 CQ'], pile: 'S6', stock: 'C5 C8 C9 D3', phase: 'draw' };
const knock = (options, out = []) => { const t = setup({ ...KLOPF, out, options: { klopfen: true, ...options } }); t.state.from = 3; return t; };
test('Klopfen: alle werden gefragt oder nur, wer schon ausgelegt hat', () => {
  let t = knock({ klopfimmer: true }); t.act(0, 'stapel'); assert.deepEqual(t.turns(), [1, 2], 'auch Sitz 2, dem die Sechs nichts nützt'); assert.match(t.view(2).tip.de, /nichts Fertiges/); assert.match(t.view(1).tip.de, /passt zu deinen/);
  t = knock({ klopferst: true }); t.act(0, 'stapel'); assert.equal(t.state.phase, 'play', 'niemand hat ausgelegt');
  t = knock({ klopferst: true }, [false, true]); t.act(0, 'stapel'); assert.deepEqual(t.turns(), [1]);
  t = knock({ klopferst: true, klopfimmer: true }, [false, false, true]); t.act(0, 'stapel'); assert.deepEqual(t.turns(), [2]);
});

test('Klopfen: zwei Strafkarten und höchstens dreimal je Runde', () => {
  const t = knock({ klopfstrafe: 2, klopflimit: 3 }); t.state.knocks[1] = 2; t.act(0, 'stapel'); assert.match(prompt({ view: () => t.view(1), state: { turn: 1 } }), /noch 1-mal/); assert.match(t.view(1).tip.de, /zwei Strafkarten/);
  t.act(1, 'klopfen'); assert.equal(faces(t.state.hands[1]), 'S7 S8 DK S6 C5 C8'); assert.equal(t.state.knocks[1], 3); assert.equal(faces(t.state.known[1]), 'S6'); secret(t);
  const marks = t.view(1).zones.flatMap((z) => z.cards).filter((c) => c.mark).map((c) => `${c.face} ${c.mark.de}`).sort(); assert.deepEqual(marks, ['C5 Strafe', 'C8 Strafe', 'S6 neu']);
  const voll = knock({ klopflimit: 3 }); voll.state.knocks[1] = 3; voll.act(0, 'stapel'); assert.equal(voll.state.phase, 'play', 'dreimal ist genug');
});

/* ------------------------------------------------------------------ */
/* Räuber-Rommé                                                         */
/* ------------------------------------------------------------------ */
test('Räuber-Rommé: Karten vom Tisch mitbenutzen, wenn alles gültig bleibt', () => {
  const options = { raeuber: true };
  let t = setup({ hands: ['H8 H9 D4', 'C3'], melds: ['S7 H7 D7 C7', 'SQ SK SA'], out: [true, true], options });
  pick(t, 't:H7'); assert.ok(!has(t, 'abwerfen'), 'Karten vom Tisch kann man nicht abwerfen'); assert.match(prompt(t), /aus deiner Hand/);
  pick(t, 'H8 H9'); assert.match(prompt(t), /geht auf/); assert.deepEqual(said(t.act(0, 'auslegen')), ['Ich baue um']);
  assert.deepEqual(table0(t), ['C7 S7 D7', 'SQ SK SA', 'H7 H8 H9']); assert.equal(faces(t.state.hands[0]), 'D4'); complete(t.state); secret(t);
  assert.equal(t.state.fresher, false);

  t = setup({ hands: ['HK DK D4', 'C3'], melds: ['SQ SK SA'], out: [true, true], options }); pick(t, 't:SK HK DK'); assert.ok(!has(t, 'auslegen')); assert.match(prompt(t), /auf dem Tisch bliebe/);
  t = setup({ hands: ['S6 D4', 'C3'], melds: ['S4 S5 S6 S7 S8'], out: [true, true], options }); pick(t, 'S6 t:S7 t:S8'); t.act(0, 'auslegen'); assert.deepEqual(table0(t), ['S4 S5 S6', 'S6 S7 S8'], 'eine Reihe teilt sich');
  t = setup({ hands: ['S5 D4', 'C3'], melds: ['S2 S3 S4 S5 S6 S7 S8'], out: [true, true], options }); pick(t, 't:S5'); assert.ok(!has(t, 'auslegen'), 'ohne eigene Karte geht es nicht');
  const teil = setup({ hands: ['H5 D5 D4', 'C3'], melds: ['S2 S3 S4 S5 S6 S7 S8'], out: [true, true], options }); pick(teil, 't:S5 H5 D5'); teil.act(0, 'auslegen'); assert.deepEqual(table0(teil), ['S2 S3 S4', 'S6 S7 S8', 'S5 H5 D5']); assert.equal(new Set(teil.state.melds.map((m) => m.id)).size, 3);
  // Karte vom Tisch zusammen mit einer eigenen an eine andere Auslage
  t = setup({ hands: ['H9 D4', 'C3'], melds: ['S8 H8 D8 C8', 'H5 H6 H7'], out: [true, true], options }); pick(t, 't:H8 H9'); act(t, 'an'); assert.deepEqual(table0(t), ['C8 S8 D8', 'H5 H6 H7 H8 H9']);
  // Ganze Auslagen auflösen und mit der Hand neu zusammensetzen
  t = setup({ hands: ['S6 H6 D5 D4', 'C3'], melds: ['S5 H5 C5', 'S7 H7 C7'], out: [true, true], options }); pick(t, 't:S5 S6 t:S7 t:H5 H6 t:H7'); assert.ok(!has(t, 'auslegen'), 'Kreuz-5 und Kreuz-7 blieben allein');
  // Erst nach der eigenen Auslage und nur mit der Regel
  const zu = setup({ hands: ['H8 H9 D4', 'C3'], melds: ['S7 H7 D7 C7'], out: [false, true], options }); assert.ok(!ids(zu).includes(`wahl:${zu.state.melds[0].cards[0]}`));
  const ohne = setup({ hands: ['H8 H9 D4', 'C3'], melds: ['S7 H7 D7 C7'], out: [true, true] }); assert.ok(!ids(ohne).includes(`wahl:${ohne.state.melds[0].cards[0]}`));
});

test('Räuber-Rommé: Joker vom Tisch bleiben auf dem Tisch, und die letzte Karte kann Pflicht sein', () => {
  const t = setup({ hands: ['HK DK D4', 'C3'], melds: ['S5 S6 S7 X'], out: [true, true], options: { raeuber: true, tausch: false } });
  pick(t, 't:X HK DK'); t.act(0, 'auslegen'); assert.deepEqual(table0(t), ['S5 S6 S7', 'HK DK X']);
  const s = setup({ hands: ['H8 H9', 'C3'], melds: ['S7 H7 D7 C7'], out: [true, true], options: { raeuber: true, schlussabwurf: true } }); pick(s, 't:H7 H8 H9'); assert.ok(!has(s, 'auslegen')); assert.match(prompt(s), /zum Abwerfen/);
  const a = setup({ hands: ['H8 H9 X', 'C3'], melds: ['S7 H7 D7 X'], out: [true, true], options: { raeuber: true, jokerpaar: true } }); pick(a, 't:H7 H8 H9'); a.act(0, 'auslegen'); assert.deepEqual(table0(a), ['S7 D7 X', 'H7 H8 H9']);
});

/* ------------------------------------------------------------------ */
/* Abrechnung                                                           */
/* ------------------------------------------------------------------ */
test('Nur Minuspunkte und Punktziel', () => {
  const lage = { hands: ['D4', 'SK HA', 'D2 SJ'], out: [true, true, false] };
  const t = setup({ ...lage, options: { minus: true } }); pick(t, 'D4'); t.act(0, 'abwerfen');
  assert.deepEqual(t.result.points, [0, -21, -12]); assert.equal(t.result.total, undefined); assert.deepEqual(t.result.lines.map((l) => l.value), ['−21', '−12']); assert.deepEqual(t.result.winners, [0]);
  const hand = setup({ hands: ['S7 S8 S9 HK DK CK D4', 'SK'], options: { minus: true } }); hand.act(0, 'fertige'); hand.act(0, 'auslegen'); pick(hand, 'D4'); hand.act(0, 'abwerfen'); assert.deepEqual(hand.result.points, [0, -20], 'Hand-Rommé verdoppelt den Verlust');

  const play = (options, totals) => { const p = new Table({ game, manifest, players: 3, rounds: 1, seed: 3, options }); p.totals = totals; Object.assign(p.state, { hands: lage.hands.map((h) => cards(h)), turn: 0, phase: 'play', out: [true, true, true], fresher: false }); pick(p, 'D4'); p.act(0, 'abwerfen'); return p; };
  assert.equal(play({}, [0, 0, 0]).over, true, 'eine feste Runde'); assert.equal(play({ ziel: 300 }, [0, 0, 0]).over, false);
  assert.equal(play({ ziel: 300 }, [270, -200, -70]).over, true, '303 Punkte'); assert.equal(play({ ziel: 500 }, [270, -200, -70]).over, false);
  const aus = play({ ziel: 300, minus: true }, [-40, -290, -50]); assert.deepEqual(aus.totals, [-40, -311, -62]); assert.equal(aus.over, true, 'einer ist 300 im Minus');
});

/* ------------------------------------------------------------------ */
/* KI und ganze Partien                                                 */
/* ------------------------------------------------------------------ */
test('Nur ein Joker je Kombination, gleiche Farben im Satz, Wert des Asses', () => {
  const one = { single: true };
  assert.equal(points('S5 S6 S7 X X', one), null); assert.equal(points('S5 S6 S7 X X'), 35); assert.equal(points('S5 S6 S7 X', one), 26);
  assert.equal(points('S5 S6 X H9 D9 X', one), 18 + 27, 'zwei Kombinationen mit je einem');
  assert.equal(extend(meld('S7 S8 S9 X', one), cards('X', new Set(cards('S7 S8 S9 X'))), one), null); assert.ok(extend(meld('S7 S8 S9', one), cards('X'), one));
  const two = { dupes: true };
  assert.equal(points('S8 S8 H8'), null); assert.equal(points('S8 S8 H8', two), 24); assert.equal(points('S8 S8 H8 H8', two), 32); assert.equal(points('S8 S8 H8 H8 C8', two), null, 'mehr als vier liegen nie');
  assert.equal(points('S8 S8 X', two), 24); assert.equal(points('S8 S8 S9', two), null);
  const m = meld('S8 H8 C8'); const twin = cards('S8', new Set(cards('S8'))); assert.equal(extend(m, twin), null); assert.equal(faces(extend(m, twin, two).cards), 'C8 S8 H8 S8');
  assert.equal(faces(swap(meld('S8 H8 X', two), twin[0], two).meld.cards.slice().sort()), 'H8 S8 S8', 'auch die zweite Pik-Acht holt den Joker');
  assert.equal(points('SA S2 S3', { ace: 'elf' }), 16); assert.equal(points('SQ SK SA', { ace: 'eins' }), 21); assert.equal(points('SA HA CA', { ace: 'eins' }), 3); assert.equal(points('SA S2 S3', { ace: 'eins' }), 6);
  assert.deepEqual([undefined, 'elf', 'eins'].map((ace) => costs(cards('SA HK'), { ace })), [21, 21, 11]);
  const t = setup({ hands: ['S8 S8 H8 D4', 'C3'], out: [true], options: { gleichfarben: true } }); pick(t, 'S8 S8 H8'); t.act(0, 'auslegen'); assert.deepEqual(table0(t), ['S8 S8 H8']);
});

test('Zahl der Karten und der Kartenspiele', () => {
  const start = (options, players = 3) => { const t = new Table({ game, manifest, players, options: cleanOptions(manifest, options), rounds: 1, seed: 9 }); const s = t.state; return { hands: s.hands.map((h) => h.length), all: s.hands.flat().length + s.stock.length + s.pile.length, ids: [...s.hands.flat(), ...s.stock, ...s.pile] }; };
  assert.deepEqual(start({ karten: 10 }).hands, [10, 10, 10]); assert.deepEqual(start({ karten: 11, vierzehn: true }).hands.sort(), [11, 11, 12]);
  assert.equal(start({}).all, 110); assert.equal(start({ decks: 1, joker: 4 }).all, 56); assert.equal(start({ decks: 3, joker: 2 }).all, 158);
  for (const options of [{ decks: 1, joker: 6 }, { decks: 3, joker: 4 }]) { const { ids: list, all } = start(options); assert.equal(new Set(list).size, all); assert.ok(list.filter((c) => c[0] === 'X').every((c) => ['X1', 'X2', 'X3'].includes(kit.face(c)))); }
  assert.deepEqual(playerCounts(manifest, { decks: 1 }), [2, 3]); assert.deepEqual(playerCounts(manifest, { decks: 3 }), [2, 3, 4, 5, 6]);
  assert.equal(start({ decks: 1 }, 5).all, 110, 'für fünf reicht ein Kartenspiel nicht');
});

test('Anlegen: erst im nächsten Zug, nur an eigene Auslagen oder gar nicht', () => {
  const add = (options, change = {}) => { const t = setup({ hands: ['S6 D4 C9', 'C3 C4'], melds: ['S7 S8 S9'], out: [true, true], options }); Object.assign(t.state, change.state); Object.assign(t.state.melds[0], change.meld); pick(t, 'S6'); return has(t, 'an'); };
  assert.equal(add({}), true); assert.equal(add({ anlegen: 'nie' }), false);
  assert.equal(add({ anlegen: 'eigene' }, { meld: { by: 1 } }), false); assert.equal(add({ anlegen: 'eigene' }, { meld: { by: 0 } }), true);
  assert.equal(add({ anlegen: 'naechste' }, { state: { outAt: [20, 3] } }), false, 'in diesem Zug ausgelegt'); assert.equal(add({ anlegen: 'naechste' }, { state: { outAt: [18, 3] } }), true);
  // Von Anfang an gespielt: auslegen merkt sich den Zug und den Besitzer
  const t = setup({ hands: ['HK HQ HJ HT S6 D4', 'C3 C4'], melds: ['S7 S8 S9'], options: { anlegen: 'naechste' } });
  pick(t, 'HK HQ HJ HT'); t.act(0, 'auslegen'); pick(t, 'S6'); assert.ok(!has(t, 'an')); assert.match(t.view(0).tip.de, /./);
  pick(t, 'D4'); t.act(0, 'abwerfen'); t.act(1, 'stapel'); pick(t, 'C3'); t.act(1, 'abwerfen'); t.act(0, 'stapel'); pick(t, 'S6'); assert.ok(has(t, 'an'), 'einen Zug später');
  const own = setup({ hands: ['HK HQ HJ HT H9 D4', 'C3 C4'], options: { anlegen: 'eigene' } }); pick(own, 'HK HQ HJ HT'); own.act(0, 'auslegen'); assert.equal(own.state.melds[0].by, 0); pick(own, 'H9'); assert.ok(has(own, 'an'));
  // Der Joker lässt sich trotzdem holen
  const swapOnly = setup({ hands: ['S8 D4 C9', 'C3 C4'], melds: ['S7 X S9'], out: [true], options: { anlegen: 'nie' } }); pick(swapOnly, 'S8'); assert.ok(has(swapOnly, 'tausch') && !has(swapOnly, 'an'));
});

test('Die offene Karte muss immer gleich auf den Tisch', () => {
  const draw = (hand, options, melds = ['S7 S8 S9']) => setup({ hands: [hand, 'C3 C4'], pile: 'C2 ST', melds, out: [true], options, phase: 'draw' });
  assert.ok(has(draw('D4 C9', {}), 'ablage')); assert.ok(has(draw('D4 C9', { ablagesofort: true }), 'ablage'), 'sie passt an die Reihe');
  assert.ok(!has(draw('D4 C9', { ablagesofort: true }, ['H7 H8 H9']), 'ablage')); assert.ok(has(draw('D4 HT CT', { ablagesofort: true }, ['H7 H8 H9']), 'ablage'), 'sie ergibt einen Satz');
  assert.ok(!has(draw('D4 C9', { ablagesofort: true, anlegen: 'nie' }), 'ablage'));
  const t = draw('D4 C9', { ablagesofort: true }); t.act(0, 'ablage'); assert.equal(kit.face(t.state.must), 'ST'); pick(t, 'D4'); assert.ok(!has(t, 'abwerfen')); assert.ok(has(t, 'zurueck'));
  pick(t, 'ST'); act(t, 'an'); assert.equal(t.state.must, null); assert.deepEqual(table0(t), ['S7 S8 S9 ST']);
  assert.equal(cleanOptions(manifest, { ablage: true, ablagesofort: true }).ablagesofort, false);
});

test('Joker abwerfen: verboten, nicht zum Schluss oder gesperrt', () => {
  const may = (hand, options) => { const t = setup({ hands: [hand, 'C3 C4'], out: [true, true], options }); pick(t, 'X'); return has(t, 'abwerfen'); };
  assert.deepEqual(['frei', 'schluss', 'verboten', 'sperrt'].map((jokerabwurf) => may('X D4', { jokerabwurf })), [true, true, false, true]);
  assert.deepEqual(['frei', 'schluss', 'verboten', 'sperrt'].map((jokerabwurf) => may('X', { jokerabwurf })), [true, false, false, true]);
  // Nur noch ein Joker und kein Platz dafür: behalten, der Nächste ist dran
  const t = setup({ hands: ['X', 'C3 C4'], out: [true, true], options: { jokerabwurf: 'verboten' } });
  assert.match(prompt(t), /Nur noch Joker/); t.act(0, 'behalten'); assert.deepEqual([t.state.turn, t.state.phase, t.roundOver], [1, 'draw', false]); assert.equal(t.state.hands[0].length, 1);
  assert.ok(!has(setup({ hands: ['X D4', 'C3 C4'], out: [true], options: { jokerabwurf: 'verboten' } }), 'behalten'));
  // Eben genommen und daneben nur ein Joker: Dann darf die genommene Karte doch zurück auf die Ablage
  const stuck = setup({ hands: ['X', 'C3 C4'], pile: 'C2 HK', out: [true, true], phase: 'draw', options: { jokerabwurf: 'verboten', ablage: true } }); stuck.act(0, 'ablage'); pick(stuck, 'HK'); assert.ok(has(stuck, 'abwerfen'));
  // Gesperrt: Niemand nimmt ihn, auch nicht beim tiefen Griff und nicht durch Klopfen
  const top = (jokerabwurf) => setup({ hands: ['S7 S8 D4', 'C3 C4', 'H3 H4'], pile: 'S9 X', out: [true, true, true], phase: 'draw', options: { jokerabwurf, tief: true, klopfen: true } });
  assert.ok(has(top('frei'), 'ablage') && has(top('frei'), 'tief')); assert.ok(!has(top('sperrt'), 'ablage') && !has(top('sperrt'), 'tief'));
  const knock = top('sperrt'); knock.act(0, 'stapel'); assert.equal(knock.state.phase, 'play'); const free = top('frei'); free.act(0, 'stapel'); assert.equal(free.state.phase, 'klopfen');
});

test('Stapel leer beendet die Runde, und wer nichts ausgelegt hat, zahlt doppelt', () => {
  const empty = (options) => { const t = setup({ hands: ['HK D4', 'C3 C5'], pile: 'C6 C7 C8 C9', phase: 'draw', options }); const s = t.state; s.melds = [{ id: 'm1', kind: 'run', suit: 'S', from: 2, cards: s.stock.splice(0, s.stock.length - 1) }]; t.act(0, 'stapel'); pick(t, 'HK'); t.act(0, 'abwerfen'); return t; };
  assert.equal(empty({}).roundOver, false); const over = empty({ stapelleer: 'ende' }); assert.equal(over.roundOver, true); assert.deepEqual(over.result.winners, []);
  const pay = (options, out) => { const t = setup({ hands: ['D4', 'HK C5', 'H9'], out, options }); pick(t, 'D4'); t.act(0, 'abwerfen'); return t.result; };
  assert.deepEqual(pay({}, [true, false, true]).points, [24, -15, -9]);
  const twice = pay({ nichtsliegt: true }, [true, false, true]); assert.deepEqual(twice.points, [39, -30, -9]); assert.match(twice.lines[0].label.de, /nichts ausgelegt × 2/); assert.ok(!/ausgelegt/.test(twice.lines[1].label.de));
  assert.deepEqual(pay({ nichtsliegt: true, minus: true }, [true, false, true]).points, [0, -30, -9]);
  const hand = setup({ hands: ['HK HQ HJ HT D4', 'C5'], options: { nichtsliegt: true } }); pick(hand, 'HK HQ HJ HT'); hand.act(0, 'auslegen'); pick(hand, 'D4'); hand.act(0, 'abwerfen'); assert.deepEqual(hand.result.points, [10, -10], 'Hand-Rommé verdoppelt schon, vierfach gibt es nicht');
});

/** Spielt den Zug von Sitz 0 mit der KI, bis der Nächste dran ist. Liefert die Aktionen ohne das Auswählen. */
function turn(table, level = 3) {
  const list = []; const rng = makeRng(1);
  while (!table.roundOver && table.state.turn === 0 && list.length < 60) { const id = brain.choose({ legal: table.legal(0), seat: 0, level, rng, game, options: table.options, sample: () => table.sample(0, rng) }); assert.ok(ids(table, 0).includes(id), id); assert.ok(game.explain(table.state, 0, id).de); list.push(id.split(':')[0]); table.act(0, id); }
  assert.ok(list.length < 60, 'die KI hängt'); return list.filter((x) => x !== 'wahl');
}
test('KI benutzt die Regeln mit Verstand', () => {
  const out = [true, true];
  let t = setup({ hands: ['H8 H9 D4 CK', 'C3 C4 C9'], melds: ['S7 H7 D7 C7'], out, options: { raeuber: true } }); assert.deepEqual(turn(t), ['auslegen', 'abwerfen']); assert.deepEqual(table0(t), ['C7 S7 D7', 'H7 H8 H9']);
  t = setup({ hands: ['S6 D4 CK', 'C3 C4 C9'], melds: ['S4 S5 S6 S7 S8'], out, options: { raeuber: true } }); turn(t); assert.equal(t.state.melds.length, 2, 'Reihe geteilt');
  t = setup({ hands: ['S8 HK C5 D4', 'C3 C4 C9'], melds: ['S7 X S9'], out, options: { jokersofort: true } }); assert.ok(!turn(t).includes('ruecktausch'), 'sie tauscht nur, wenn der Joker gleich wieder liegen kann'); assert.deepEqual(t.state.swaps, []);
  t = setup({ hands: ['ST SJ SQ', 'C3 C4 C9'], out, options: { schlussabwurf: true } }); assert.deepEqual(turn(t), ['abwerfen']);
  t = setup({ hands: ['ST SJ SQ D4', 'C3 C4 C9'], out, options: { schlussabwurf: true } }); turn(t); assert.equal(t.state.winner, 0);
  t = setup({ hands: ['S7 S8 HK DK', 'C3 C4 C9'], pile: 'S9 CK D6', out, phase: 'draw', options: { tief: true } }); assert.equal(turn(t)[0], 'tief', 'Neun und König passen');
  t = setup({ hands: ['S7 S8 D3', 'C3', 'H3 H4 H5'], pile: 'S9 CQ DJ HT CT HQ', out, phase: 'draw', options: { tief: true } }); assert.notEqual(turn(t)[0], 'tief', 'fünf hohe Karten dafür wären zu teuer');
  // Joker dürfen nicht auf die Ablage: Sie macht mit der echten Karte Schluss und legt den Joker vorher an
  t = setup({ hands: ['X D4', 'C3 C4 C9'], melds: ['S7 S8 S9'], out, options: { jokerabwurf: 'schluss' } }); assert.deepEqual(turn(t), ['an', 'abwerfen']); assert.equal(t.state.winner, 0);
  t = setup({ hands: ['X', 'C3 C4 C9'], out, options: { jokerabwurf: 'verboten' } }); assert.deepEqual(turn(t), ['behalten']);
  t = setup({ hands: ['X D4 HK', 'C3 C4 C9'], out, options: { jokerabwurf: 'verboten' } }); turn(t); assert.equal(kit.face(t.state.pile.at(-1)), 'HK');
  t = setup({ hands: ['S6 D4 CK', 'C3 C4 C9'], melds: ['S7 S8 S9'], out, options: { anlegen: 'nie' } }); assert.deepEqual(turn(t), ['abwerfen']);
  t = setup({ hands: ['D4 CK HQ', 'C3 C4 C9'], pile: 'C2 ST', melds: ['S7 S8 S9'], out, phase: 'draw', options: { ablagesofort: true } }); assert.deepEqual(turn(t), ['ablage', 'an', 'abwerfen'], 'so wird die Hand kleiner statt gleich groß zu bleiben');
});

const randomOptions = (rng) => { const o = {}; for (const x of manifest.options) o[x.id] = x.type === 'toggle' ? rng() < 0.5 : rng.pick(x.choices).value; return o; };
test('KI: Runden mit zufälligen Hausregeln auf allen Stufen', () => {
  let slow = 0;
  for (let n = 0; n < 70; n++) {
    const rng = makeRng(700 + n); const options = cleanOptions(manifest, { ...randomOptions(rng), ziel: 0 }); const players = playerCounts(manifest)[n % 5]; const where = `Lauf ${n}: ${JSON.stringify(options)}`;
    const t = new Table({ game, manifest, players, options, rounds: 1, seed: 700 + n }); let steps = 0;
    while (!t.roundOver) {
      const seat = t.turns()[0]; const legal = t.legal(seat); const start = performance.now();
      const id = brain.choose({ legal, seat, level: 1 + (seat + n) % 3, rng, game, options, sample: () => t.sample(seat, rng) }); slow = Math.max(slow, performance.now() - start);
      assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt, ${where}`); const why = game.explain(t.state, seat, id); assert.ok(why?.de && why.en, `${id} ohne Grund, ${where}`);
      if (steps % 9 === 0) secret(t, rng);
      t.act(seat, id); complete(t.state, 52 * t.state.rules.decks + options.joker); assert.ok(t.state.melds.every((m) => sound(m, t.state.rules)), where); steps += 1; assert.ok(steps < 1300, where);
    }
    assert.equal(t.result.points.length, players); if (!options.minus && t.result.winners.length) assert.equal(kit.sum(t.result.points), 0, where);
  }
  assert.ok(slow < 1500, `längster Zug ${slow.toFixed(0)} ms`);
});

test('Zufällige Züge mit zufälligen Hausregeln: keine Sackgasse, nichts verraten', () => {
  for (let n = 0; n < 24; n++) {
    const rng = makeRng(40 + n); const options = { ...randomOptions(rng), ziel: 0 }; const players = playerCounts(manifest)[n % 5];
    const t = new Table({ game, manifest, players, options, rounds: 1, seed: 40 + n }); let steps = 0;
    while (!t.roundOver) {
      const seat = rng.pick(t.turns()); const legal = t.legal(seat); assert.ok(legal.some((a) => a.id !== 'sortieren'), `Sitz ${seat} kann nichts tun: ${JSON.stringify(options)}`);
      assert.equal(new Set(legal.map((a) => a.id)).size, legal.length); if (steps % 40 === 0) secret(t, rng);
      const go = legal.filter((a) => !a.id.startsWith('wahl') && a.id !== 'sortieren' && a.id !== 'leeren');                 // öfter etwas Echtes tun, sonst passiert nie etwas
      t.act(seat, rng.pick(go.length && rng() < 0.6 ? go : legal).id); complete(t.state, 52 * t.state.rules.decks + options.joker); steps += 1; assert.ok(steps < 4000);
    }
  }
});
