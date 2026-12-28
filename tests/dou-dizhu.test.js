/* Regeln von Dou Dizhu: Kombinationen erkennen und vergleichen, Bieten, Zusatzkarten, Spielablauf, Wertung, Hausregeln, zu viert, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, validateManifest, checkLessons, optionOpen } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/dou-dizhu/game.js';
import makeBrain from '../packs/games/dou-dizhu/ai.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../packs/games/dou-dizhu/${name}`, import.meta.url)));
const manifest = load('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 3, options = {}, seed = 1, rounds = 3, more = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds, ...more });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => (c.includes('.') ? c : `${c}.0`));
const faces = (list) => list.map((c) => c.slice(0, 2)).join(' ');
const ORDER = '3456789TJQKA2';
/** Karten nur nach Rang: '3 3 3 x' (x schwarzer, X roter Joker), Farben und Exemplare werden der Reihe nach vergeben. */
function deal(...hands) {
  const used = {}; return hands.map((h) => h.split(' ').filter(Boolean).map((r) => { const k = used[r] = (used[r] ?? -1) + 1; return r === 'x' ? `X2.${k}` : r === 'X' ? `X1.${k}` : `${'CSHD'[k % 4]}${r}.${Math.floor(k / 4)}`; }));
}
const RULES = { decks: 1, drei: 3, vier: 3, gleich: true, beide: false, kette: false, lang: false, weich: [] };
const key = (x) => (x.b ? `b${x.b}` : `${x.g}/${x.m}/${x.a}/${x.r}`);
const read = (text, rules = {}) => game.read({ ...RULES, ...rules }, deal(text)[0]).map(key).sort();
const n = (g, m, a, r) => [`${g}/${m}/${a}/${ORDER.indexOf(r) >= 0 ? ORDER.indexOf(r) : r === 'x' ? 13 : 14}`];
/** Mitten im Spiel: Sitz herr ist Gutsherr, turn ist dran, nichts liegt. */
function setup(hands, options = {}, { herr = 0, turn = herr, wert = 1, weich = '' } = {}) {
  const t = newTable(hands.length, options); const s = t.state; const h = Array.isArray(hands[0]) ? hands : deal(...hands);
  s.regel.weich = weich ? [...weich].map((r) => ORDER.indexOf(r)) : [];
  Object.assign(s, { phase: 'spiel', hands: h.map((x) => x.slice()), herr, turn, wert, hoch: { seat: herr, wert }, top: null, pile: [], weg: [], boni: [], passed: h.map(() => false), zuege: h.map(() => 0), doppel: h.map(() => 1), offen: h.map(() => false), pick: [], idee: -1, kann: true, karte: null, zusatz: [], neu: [], steps: 0 });
  return t;
}
/** Wählt Karten nach Rang aus und legt sie. */
function select(t, seat, text) {
  const s = t.state; const left = text.split(' '); const want = [];
  for (const r of left) want.push(s.hands[seat].find((c) => !want.includes(c) && (r === 'X' ? c.startsWith('X1') : r === 'x' ? c.startsWith('X2') : c[0] !== 'X' && c[1] === r)));
  assert.ok(want.every(Boolean), `${text} ist nicht auf der Hand`); let guard = 0;
  while (guard++ < 60) { const c = s.pick.find((x) => !want.includes(x)) || want.find((x) => !s.pick.includes(x)); if (!c) return; t.act(seat, `wahl:${c}`); }
  assert.fail('Auswahl kommt nicht zustande');
}
const lay = (t, seat, text, how = 'legen') => { select(t, seat, text); return t.act(seat, how); };
const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const can = (t, seat, id) => t.legal(seat).some((a) => a.id === id);
const pass = (t, ...seats) => { for (const s of seats) if (!t.auto() && t.turns()[0] === s) t.act(s, 'passen'); settle(t); };

test('Paket: Manifest und Hausregeln in Ordnung', () => {
  assert.deepEqual(validateManifest(manifest), []); for (const o of manifest.options) assert.ok(o.help?.de && o.help?.en, `${o.id} braucht eine Erklärung`);
});

test('Geben: 17 Karten und drei Zusatzkarten, zu viert 25 und acht aus zwei Spielen', () => {
  const a = newTable(3).state; assert.deepEqual([...a.hands.map((h) => h.length), a.zusatz.length], [17, 17, 17, 3]); assert.equal(new Set([...a.hands.flat(), ...a.zusatz]).size, 54);
  const b = newTable(4).state; assert.deepEqual([...b.hands.map((h) => h.length), b.zusatz.length], [25, 25, 25, 25, 8]); assert.equal(new Set([...b.hands.flat(), ...b.zusatz]).size, 108);
  assert.ok(a.hands[a.karte.seat].includes(a.karte.card)); assert.equal(a.turn, a.karte.seat, 'wer die offene Karte hat, bietet zuerst');
  assert.equal(newTable(3).view(0).zones.filter((z) => z.id === 'zusatz')[0].cards.every((c) => c.face === null), true);
});

test('Kombinationen erkennen', () => {
  assert.deepEqual(read('3'), n(1, 1, 0, '3')); assert.deepEqual(read('X'), n(1, 1, 0, 'X')); assert.deepEqual(read('9 9'), n(2, 1, 0, '9')); assert.deepEqual(read('2 2'), n(2, 1, 0, '2')); assert.deepEqual(read('9 T'), []);
  assert.deepEqual(read('K K K'), n(3, 1, 0, 'K')); assert.deepEqual(read('K K K 3'), n(3, 1, 1, 'K')); assert.deepEqual(read('K K K X'), n(3, 1, 1, 'K')); assert.deepEqual(read('K K K 3 3'), n(3, 1, 2, 'K')); assert.deepEqual(read('K K K 3 4'), []); assert.deepEqual(read('2 2 2 A A'), n(3, 1, 2, '2'));
  assert.deepEqual(read('3 4 5 6 7'), n(1, 5, 0, '3')); assert.deepEqual(read('T J Q K A'), n(1, 5, 0, 'T')); assert.deepEqual(read('3 4 5 6 7 8 9 T J Q K A'), n(1, 12, 0, '3')); assert.deepEqual(read('3 4 5 6'), []); assert.deepEqual(read('J Q K A 2'), []); assert.deepEqual(read('3 4 5 6 8'), []); assert.deepEqual(read('A 2 3 4 5'), []);
  assert.deepEqual(read('4 4 5 5 6 6'), n(2, 3, 0, '4')); assert.deepEqual(read('4 4 5 5'), []); assert.deepEqual(read('Q Q K K A A'), n(2, 3, 0, 'Q')); assert.deepEqual(read('K K A A 2 2'), []); assert.deepEqual(read('4 4 5 5 7 7'), []);
  assert.deepEqual(read('7 7 7 8 8 8'), n(3, 2, 0, '7')); assert.deepEqual(read('7 7 7 8 8 8 3 J'), n(3, 2, 1, '7')); assert.deepEqual(read('7 7 7 8 8 8 3 3'), n(3, 2, 1, '7')); assert.deepEqual(read('7 7 7 8 8 8 3 3 J J'), n(3, 2, 2, '7')); assert.deepEqual(read('7 7 7 8 8 8 3'), []); assert.deepEqual(read('7 7 7 8 8 8 3 3 J'), []); assert.deepEqual(read('A A A 2 2 2'), []); assert.deepEqual(read('7 7 7 9 9 9'), []);
  assert.deepEqual(read('7 7 7 8 8 8 9 9 9 2 X 3'), n(3, 3, 1, '7')); assert.deepEqual(read('3 3 3 4 4 4 5 5 5 6 6 6'), [...n(3, 3, 1, '4'), ...n(3, 4, 0, '3')].sort(), 'vier Drillinge oder drei mit drei Beigaben');
  assert.deepEqual(read('5 5 5 5 9 J'), n(4, 1, 1, '5')); assert.deepEqual(read('5 5 5 5 9 9'), n(4, 1, 1, '5')); assert.deepEqual(read('5 5 5 5 9 9 J J'), n(4, 1, 2, '5')); assert.deepEqual(read('5 5 5 5 9'), []); assert.deepEqual(read('5 5 5 5 9 9 J'), []); assert.deepEqual(read('5 5 5 5 6 6 6 6'), []);
  assert.deepEqual(read('5 5 5 5'), [`b${game.power(4, 1, 2)}`]); assert.deepEqual(read('x X'), [`b${game.ROCKET}`]);
  assert.deepEqual(read('7 7 7 8 8 8 x X'), [], 'beide Joker nie als Beigabe'); assert.deepEqual(read('5 5 5 5 x X'), []); assert.deepEqual(read('7 7 7 8 8 8 x X', { beide: true }), n(3, 2, 1, '7'));
  assert.deepEqual(read('7 7 7 8 8 8 3 3', { gleich: false }), []); assert.deepEqual(read('K K K 3', { drei: 2 }), []); assert.deepEqual(read('K K K 3 3', { drei: 1 }), []); assert.deepEqual(read('5 5 5 5 9 J', { vier: 2 }), []); assert.deepEqual(read('5 5 5 5 9 9 J J', { vier: 1 }), []);
});

test('Vergleichen: gleiche Art, gleiche Anzahl, höherer Rang, Bomben und Rakete darüber', () => {
  const one = (text, rules = {}) => game.read({ ...RULES, ...rules }, deal(text)[0])[0]; const beats = (a, b, rules) => game.beats(one(a, rules), one(b, rules));
  assert.ok(beats('4', '3') && beats('2', 'A') && beats('x', '2') && beats('X', 'x') && !beats('x', 'X') && !beats('3', '3'));
  assert.ok(beats('4 4', '3 3') && !beats('4 4', '3') && !beats('4', '3 3')); assert.ok(beats('4 5 6 7 8', '3 4 5 6 7') && !beats('4 5 6 7 8 9', '3 4 5 6 7'), 'gleiche Länge');
  assert.ok(beats('4 4 4 3', '3 3 3 A'), 'die Beigabe zählt nicht'); assert.ok(!beats('4 4 4 3', '3 3 3') && !beats('4 4 4 5 5', '3 3 3 A'));
  assert.ok(beats('8 8 8 9 9 9 3 4', '7 7 7 8 8 8 A 2')); assert.ok(beats('6 6 6 6 3 4', '5 5 5 5 A 2') && !beats('6 6 6 6 3 3 4 4', '5 5 5 5 A 2'));
  for (const x of ['2', '2 2', 'A A A 2', '3 4 5 6 7 8 9 T J Q K A', '9 9 9 T T T', 'A A A A 2 2']) assert.ok(beats('3 3 3 3', x) && beats('x X', x) && !beats(x, '3 3 3 3'), x);
  assert.ok(beats('4 4 4 4', '3 3 3 3') && !beats('3 3 3 3', '4 4 4 4') && beats('x X', '2 2 2 2') && !beats('2 2 2 2', 'x X'));
});

/** Unabhängige Gegenprobe: weiche Karten in jeder Bedeutung einsetzen und stur nachzählen. */
function slow(R, cards) {
  const out = new Map(); const idx = cards.map(game.at); const wild = idx.map((i) => R.weich.includes(i)); const size = cards.length; const own = idx.filter((_, k) => wild[k]); const real = new Set(idx.filter((_, k) => !wild[k]));
  const put = (x) => { const id = `${x.g}/${x.m}/${x.a}`; if (!out.has(id) || out.get(id) < x.r) out.set(id, x.r); };
  const test1 = (list) => {
    const c = Array(15).fill(0); for (const i of list) c[i] += 1; const has = c.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    for (let g = 1; g <= 4; g++) for (let m = 1; m <= 12; m++) for (const a of g === 3 ? [0, 1, 2] : g === 4 ? [1, 2] : [0]) {
      if (g < 3 && m > 1 && m < [0, 5, 3][g]) continue; if (g === 4 && m > 1) continue; const wings = a ? (g === 3 ? m : 2) : 0; if (g * m + wings * a !== size) continue;
      if (g === 3 && a && !(R.drei & a)) continue; if (g === 4 && !(R.vier & a)) continue;
      for (const r of has) {
        if (m > 1 && r + m - 1 > 11) continue; if (m === 1 && !real.has(r) && !R.weich.includes(r)) continue; let ok = true; const rest = c.slice(); for (let i = r; i < r + m; i++) { if (rest[i] !== g) ok = false; rest[i] = 0; } if (!ok) continue; const left = rest.map((x, i) => [i, x]).filter(([, x]) => x);
        if (!a && left.length) continue; if (a === 1 && ((!R.gleich && left.some(([, x]) => x > 1)) || (!R.beide && rest[13] && rest[14]))) continue; if (a === 2 && left.some(([, x]) => x !== 2)) continue;
        put({ g, m, a, r });
      }
    }
  };
  const walk = (k, list, moved) => { if (k === size) { if (moved || size) test1(list); return; } if (!wild[k]) { walk(k + 1, [...list, idx[k]], moved); return; } for (let r = 0; r <= 12; r++) walk(k + 1, [...list, r], true); };
  walk(0, [], false); assert.ok(own.length < 5);   // lauter weiche Karten zählen als sie selbst
  return [...out].map(([k, r]) => `${k}/${r}`).sort();
}
test('Kombinationen: Gegenprobe mit stumpfem Durchzählen, auch mit weichen Karten und Hausregeln', () => {
  const rng = makeRng(11); const deck = kit.buildDeck({ copies: 1, jokers: 2 }); let hits = 0;
  for (let k = 0; k < 2600; k++) {
    const R = { ...RULES, drei: rng.int(4), vier: rng.int(4), gleich: rng() < 0.6, beide: rng() < 0.3, weich: k % 3 ? [] : [rng.int(13)] }; const from = rng.int(10); const near = deck.filter((c) => { const i = game.at(c); return R.weich.includes(i) || (i >= from && i < from + 2 + rng.int(4)) || rng() < 0.03; });
    let cards = kit.shuffle(near, rng).slice(0, 1 + rng.int(10)); let w = 0; cards = cards.filter((c) => !R.weich.includes(game.at(c)) || ++w < 4); if (!cards.length) continue;
    const mine = game.read(R, cards).filter((x) => !x.b).map((x) => `${x.g}/${x.m}/${x.a}/${x.r}`).sort(); const other = slow(R, cards);
    if (mine.length) hits += 1; assert.deepEqual(mine, other, `${faces(cards)} ${JSON.stringify(R)}`);
  }
  assert.ok(hits > 250, `nur ${hits} Kombinationen getroffen`);
});

test('moves() findet genau das, was in einer Hand steckt', () => {
  const rng = makeRng(5); const deck = kit.buildDeck({ copies: 1, jokers: 2 });
  for (let k = 0; k < 60; k++) {
    const from = rng.int(9); const hand = kit.shuffle(deck.filter((c) => { const i = game.at(c); return (i >= from && i < from + 5) || i > 12; }), rng).slice(0, 9); const { c, w } = game.tally(RULES, hand); const all = new Map();
    for (let bits = 1; bits < 1 << hand.length; bits++) for (const x of game.read(RULES, hand.filter((_, i) => bits & (1 << i)))) all.set(key(x), x);
    for (const top of [null, ...[...all.values()].filter(() => rng() < 0.15)]) {
      const want = [...all.values()].filter((x) => !top || game.beats(x, top)).map(key).sort(); const list = game.moves(RULES, c, w, top); assert.deepEqual([...new Set(list.map(key))].sort(), want, `${faces(hand)} gegen ${top && key(top)}`);
      for (const x of list) { const cards = game.pickCards(RULES, hand, x); assert.equal(cards.length, x.n); assert.ok(game.read(RULES, cards).some((y) => key(y) === key(x)), `${faces(cards)} soll ${key(x)} sein`); }
    }
  }
});

test('plan(): zerlegt vollständig und braucht wenige Züge', () => {
  const rng = makeRng(8); const deck = kit.buildDeck({ copies: 1, jokers: 2 });
  for (let k = 0; k < 200; k++) {
    const { c } = game.tally(RULES, kit.shuffle(deck, rng).slice(0, 20)); const { groups } = game.plan(RULES, c); const sum = Array(15).fill(0);
    for (const x of groups) { if (!x.g) { sum[13] += 1; sum[14] += 1; continue; } for (let i = x.r; i < x.r + x.m; i++) sum[i] += x.b ? x.n : x.g; for (const j of x.x || []) sum[j] += x.a; } assert.deepEqual(sum, c); assert.equal(kit.sum(groups, (x) => x.n), 20);
  }
  const turns = (text) => game.plan(RULES, game.tally(RULES, deal(text)[0]).c).groups.length;
  assert.equal(turns('3 4 5 6 7'), 1); assert.equal(turns('3 3 3 9 4 4 4 K'), 1); assert.equal(turns('3 4 5 6 7 7 7 7'), 2, 'Folge und Drilling statt Bombe und vier einzelne'); assert.equal(turns('3 3 4 4 5 5 9 9 9 7 7 x X'), 3); assert.equal(turns('9 9 9 2 2'), 2, 'Zweien sind als Beigabe zu schade');
});

test('Bieten: jeder einmal, höher oder passen, 3 beendet sofort', () => {
  const open = () => { const t = newTable(3, { anfang: 'reihum' }, 3, 3, { dealer: 2 }); assert.equal(t.state.turn, 0); return t; };
  let t = open(); assert.deepEqual(t.legal(0).map((a) => a.id), ['passen', 'bieten:1', 'bieten:2', 'bieten:3']); t.act(0, 'bieten:1'); assert.deepEqual(t.legal(1).map((a) => a.id), ['passen', 'bieten:2', 'bieten:3']); t.act(1, 'passen'); t.act(2, 'bieten:2'); assert.equal(t.state.phase, 'nehmen', 'nach einer Runde ist Schluss');
  const extra = t.state.zusatz.slice(); assert.deepEqual(t.view(0).zones.find((z) => z.id === 'zusatz').cards.map((c) => c.face), extra.map((c) => c.slice(0, 2)), 'alle sehen die Zusatzkarten');
  settle(t); assert.equal(t.state.herr, 2); assert.equal(t.state.wert, 2); assert.equal(t.state.hands[2].length, 20); assert.ok(extra.every((c) => t.state.hands[2].includes(c))); assert.equal(t.state.turn, 2, 'der Gutsherr beginnt'); assert.ok(!can(t, 2, 'passen'));
  t = open(); t.act(0, 'bieten:3'); assert.equal(t.state.herr, 0); assert.equal(t.view(1).score.total, 3);
  t = open(); for (const s of [0, 1, 2]) t.act(s, 'passen'); const old = t.state.hands[0].join(); assert.equal(t.auto().id, 'geben'); t.runAuto(); assert.equal(t.state.phase, 'bieten'); assert.notEqual(t.state.hands[0].join(), old, 'es wird neu gegeben');
  t = newTable(3, { anfang: 'reihum', niemand: 'muss' }, 3, 3, { dealer: 2 }); for (const s of [0, 1, 2]) t.act(s, 'passen'); assert.deepEqual([t.state.herr, t.state.wert], [0, 1], 'der Erste muss');
});

test('Wer zuerst bietet: offene Karte, Herz-Drei, letzter Gewinner, reihum', () => {
  for (let seed = 1; seed < 12; seed++) {
    const a = newTable(3, { anfang: 'karte' }, seed).state; assert.equal(a.turn, a.karte.seat); const b = newTable(3, { anfang: 'herzdrei' }, seed, 3, { dealer: 1 }).state; const seat = b.hands.findIndex((h) => h.includes('H3.0')); assert.equal(b.turn, seat < 0 ? 2 : seat);
    assert.equal(newTable(3, { anfang: 'gewinner' }, seed, 3, { carry: { sieger: 1 } }).state.turn, 1); assert.equal(newTable(3, { anfang: 'reihum' }, seed, 3, { dealer: 0 }).state.turn, 1);
  }
});

test('Pflicht: Beide Joker oder alle Zweien müssen bieten', () => {
  const t = newTable(3, { anfang: 'reihum', pflicht: true }, 1, 3, { dealer: 2 }); const s = t.state; const swap = (cards) => { const all = [...s.hands.flat(), ...s.zusatz].filter((c) => !cards.includes(c)); s.hands[0] = [...cards, ...all.filter((c) => c[0] !== 'X' && c[1] !== '2').slice(0, 17 - cards.length)]; for (const c of s.hands[0]) if (all.includes(c)) all.splice(all.indexOf(c), 1); s.hands[1] = all.splice(0, 17); s.hands[2] = all.splice(0, 17); s.zusatz = all; };
  swap(['X1.0', 'X2.0']); assert.ok(!can(t, 0, 'passen')); assert.match(game.tempting(s, 0)[0].why.de, /musst du bieten/); swap(ids('C2 S2 H2 D2')); assert.ok(!can(t, 0, 'passen')); s.hoch = { seat: 2, wert: 1 }; assert.ok(can(t, 0, 'passen'), 'hat schon jemand geboten, darf man passen'); s.hoch = null; swap(ids('C2 S2 H2 X1')); assert.ok(can(t, 0, 'passen'));
});

test('Rufen und Rauben: jeder Raub verdoppelt, der Rufer darf zuletzt noch einmal', () => {
  const open = () => newTable(3, { bieten: 'rauben', anfang: 'reihum' }, 3, 3, { dealer: 2 });
  let t = open(); t.act(0, 'rufen'); t.act(1, 'rauben'); assert.equal(t.view(0).seats[1].badges[0].text.de, 'will Gutsherr sein'); t.act(2, 'passen'); assert.equal(t.state.turn, 0, 'der Rufer darf zurückrauben'); t.act(0, 'rauben'); assert.equal(t.state.herr, 0); assert.equal(game.factor(t.state), 4); assert.equal(t.view(0).score.total, 4);
  t = open(); t.act(0, 'passen'); t.act(1, 'rufen'); t.act(2, 'passen'); assert.deepEqual([t.state.herr, game.factor(t.state)], [1, 1], 'wer vorher gepasst hat, darf nicht rauben');
  t = open(); t.act(0, 'rufen'); t.act(1, 'rauben'); t.act(2, 'rauben'); t.act(0, 'passen'); assert.deepEqual([t.state.herr, game.factor(t.state)], [2, 4]);
  t = open(); for (const s of [0, 1, 2]) t.act(s, 'passen'); assert.equal(t.state.phase, 'neu');
  const k = newTable(3, { bieten: 'karte' }, 5); assert.equal(k.state.phase, 'nehmen'); assert.equal(k.state.herr, k.state.karte.seat); assert.equal(k.state.wert, 1);
});

test('Ablauf: bedienen, passen, wieder mitlegen, abräumen, von selbst passen', () => {
  const t = setup(['3 3 9 J K', '4 4 T Q 5', '5 5 6 7 A 8']); lay(t, 0, '9'); assert.ok(!can(t, 1, 'legen')); lay(t, 1, 'T'); t.act(2, 'passen'); lay(t, 0, 'J'); lay(t, 1, 'Q'); lay(t, 2, 'A'); assert.equal(t.auto().id, 'passen', 'wer nicht kann, passt von selbst'); settle(t);
  assert.equal(t.state.turn, 2); assert.equal(t.state.top, null); assert.ok(!can(t, 2, 'passen'), 'wer beginnt, muss legen'); lay(t, 2, '5 5'); settle(t); assert.equal(t.state.turn, 2, 'niemand hat ein höheres Paar');
  const u = setup(['4 4 4 4 x 3', '5 X 6', '9 9 9 8']); lay(u, 0, 'x'); assert.ok(can(u, 1, 'passen')); lay(u, 1, 'X'); assert.equal(u.auto().id, 'passen'); settle(u); assert.equal(u.state.turn, 0, 'die Bombe schlägt auch den roten Joker'); lay(u, 0, '4 4 4 4'); settle(u); assert.equal(u.state.turn, 0);
  const r = setup(['x X 3 5', '4 4 4 4 6', '7 8 9']); lay(r, 0, 'x X'); assert.equal(r.state.phase, 'raeumen', 'die Rakete räumt sofort ab'); settle(r); assert.equal(r.state.turn, 0);
});

test('Auswählen: Beim Bedienen kommen passende Karten gleich mit, ein anderer Wert beginnt neu', () => {
  const t = setup(['3 3 5 5 5 7 8 9 T J Q K', '8 8 9', '4 4 6 6 6 7 8 9 T J 2']); lay(t, 0, '3 3'); lay(t, 1, '8 8'); assert.equal(t.auto().id, 'passen'); settle(t); assert.equal(t.state.turn, 1);
  const u = setup(['3 3 4', '9 9 9 J J 5', '8']); lay(u, 0, '3 3'); u.act(1, 'wahl:C9.0'); assert.equal(faces(u.state.pick), 'C9 S9'); assert.ok(can(u, 1, 'legen')); u.act(1, 'wahl:CJ.0'); assert.equal(faces(u.state.pick), 'CJ SJ', 'ein anderer Wert ersetzt die Auswahl'); u.act(1, 'wahl:CJ.0'); assert.equal(faces(u.state.pick), 'SJ', 'wieder abwählen'); assert.match(u.view(1).prompt.de, /gefragt: Ein Paar/i);
  const r = setup(['3 4 5 6 7 K', '4 5 6 7 8 9 9 T J Q', 'K']); lay(r, 0, '3 4 5 6 7'); r.act(1, 'wahl:S6.0'); assert.deepEqual(r.state.pick.map((c) => c[1]).join(''), '6789T', 'die Folge ab der angetippten Karte'); r.act(1, 'wahl:CQ.0'); assert.deepEqual(r.state.pick.map((c) => c[1]).join(''), '89TJQ');
  const blocked = r.legal(1).filter((a) => a.plain).map((a) => a.card); assert.deepEqual(blocked, [], 'jede dieser Karten passt in eine höhere Folge'); const x = setup(['T T K', '4 9 J J 2', '5']); lay(x, 0, 'T T'); assert.deepEqual(x.legal(1).filter((a) => a.plain).map((a) => a.card), ['C4.0', 'C9.0', 'C2.0']); assert.match(x.view(1).why['C4.0'].de, /Zu niedrig/); assert.match(x.view(1).why['C2.0'].de, /geht es nicht auf/);
});

test('Auswählen: Rakete, Bombe und Bombenkette gehen auch gegen eine einzelne Karte', () => {
  const a = setup(['9 K', 'x X 5', '3']); lay(a, 0, '9'); a.act(1, 'wahl:X2.0'); a.act(1, 'wahl:X1.0'); assert.equal(a.state.pick.length, 2, 'der zweite Joker kommt dazu'); a.act(1, 'legen'); assert.equal(a.state.top.b, game.ROCKET);
  const b = setup(['4 K', '5 5 5 5 6 6 6 6 9', '3'], { kette: true }); lay(b, 0, '4'); for (const c of b.state.hands[1].slice(0, 8)) b.act(1, `wahl:${c}`); assert.equal(b.state.pick.length, 8); assert.ok(can(b, 1, 'legen'));
  const c = setup(['4 K', '5 5 5 7 9', '3'], { weich: 'eins' }, { weich: '7' }); lay(c, 0, '4'); select(c, 1, '5 5 5 7'); assert.ok(can(c, 1, 'legen'));
});

test('Vorschlag: blättert durch Gültiges, das Beste zuerst, Bomben zuletzt', () => {
  const t = setup(['7 3', '4 9 9 J 2 5 5 5 5', '6']); lay(t, 0, '7'); const seen = []; for (let i = 0; i < 5; i++) { t.act(1, 'vorschlag'); assert.ok(can(t, 1, 'legen')); seen.push(t.state.pick.map((c) => c[1]).join('')); } assert.deepEqual(seen, ['J', '2', '9', '5555', 'J'], 'erst der einzelne Bube, die Neun erst nach der Zwei, dann von vorn');
  const d = setup(['5 6 6 7 8 9 9 K', '8', 'T']); select(d, 0, '5 6 6 7 8 9 9'); assert.ok(can(d, 0, 'folge')); d.act(0, 'folge'); assert.equal(d.state.pick.map((c) => c[1]).join(''), '56789', 'doppelte Werte fallen weg'); assert.ok(can(d, 0, 'legen') && !can(d, 0, 'folge'));
  const u = setup(['3 4 5 6 7 9 9 K K K 4', '8', 'T']); const list = []; for (let i = 0; i < 4; i++) { u.act(0, 'vorschlag'); list.push(u.state.pick.length); assert.ok(can(u, 0, 'legen')); } assert.equal(list[0], 5, 'die Folge zuerst');
  const w = setup(['3 3 3 4 4', '8', 'T']); w.act(0, 'vorschlag'); assert.equal(w.state.pick.length, 5, 'alles auf einmal gewinnt'); w.act(0, 'leeren'); assert.equal(w.state.pick.length, 0); assert.equal(t.legal(1).find((a) => a.id === 'vorschlag').assist, true);
});

test('Rückmeldung: Warum eine Auswahl nicht geht', () => {
  const say = (hand, text, top, options = {}) => { const t = setup([top || '3 K', hand, '3 K'], options, { herr: 0, turn: top ? 0 : 1 }); if (top) lay(t, 0, top.split('|')[0].trim()); else t.state.top = null; select(t, 1, text); assert.ok(!can(t, 1, 'legen')); const [a] = game.tempting(t.state, 1); assert.equal(a.id, 'legen'); assert.deepEqual(t.view(1).prompt, a.why); return a.why.de; };
  assert.match(say('5 6 9', '5 6'), /kein Paar/); assert.match(say('5 6 7 8 K', '5 6 7 8'), /mindestens fünf/); assert.match(say('5 5 6 6 K', '5 5 6 6'), /drei Paare/); assert.match(say('5 6 7 8 T K', '5 6 7 8 T'), /fehlt etwas: Neun/); assert.match(say('J Q K A 2 9', 'J Q K A 2'), /Zweien und Joker/);
  assert.match(say('5 5 5 6 7 9', '5 5 5 6 7'), /eine Karte oder ein Paar/); assert.match(say('5 5 5 5 7 9', '5 5 5 5 7'), /genau zwei Beigaben/); assert.match(say('x X 7 7 7 8 8 8', '7 7 7 8 8 8 x X'), /nur als Rakete/); assert.match(say('5 5 5 7 7 7 9', '5 5 5 7 7 7'), /nicht hintereinander/); assert.match(say('5 5 5 7 9', '5 5 5 7', null, { drilling: 'nichts' }), /ohne Beigabe/); assert.match(say('5 5 5 7 9', '5 5 5 7', null, { drilling: 'paar' }), /genau ein Paar/); assert.match(say('5 5 5 5 7 8', '5 5 5 5 7 8', null, { vierling: 'nichts' }), /nur allein/); assert.match(say('5 5 5 6 6 6 9 9 K', '5 5 5 6 6 6 9 9', null, { verschieden: true }), /verschieden/); assert.match(say('5 6 7 8 9 9 K', '5 6 7 8 9 9'), /nur einmal/);
});
test('Rückmeldung beim Bedienen', () => {
  const t = setup(['9 9 K K', '5 5 T T J 3 3 3 3 x', '4']); lay(t, 0, '9 9'); select(t, 1, '5 5'); assert.match(t.view(1).prompt.de, /Zu niedrig/); select(t, 1, 'J'); assert.match(t.view(1).prompt.de, /Gefragt: Ein Paar, höher als Neunen/); lay(t, 1, 'T T'); settle(t);
  const u = setup(['4 4 4 4 K', '5 5 T J 3 3 3 3 x X', '4']); lay(u, 0, '4 4 4 4'); select(u, 1, '3 3 3 3'); assert.match(u.view(1).prompt.de, /Bombe ist zu niedrig/); select(u, 1, 'T'); assert.match(u.view(1).prompt.de, /Eine Bombe schlägt nur/);
  const v = setup(['3 4 5 6 7 8 K', '5 6 7 8 9 4 4 4 4 K', '4']); lay(v, 0, '3 4 5 6 7 8'); v.state.hands[1] = v.state.hands[1].filter((c) => c[1] !== '4' || c === 'S4.0'); v.state.hands[1].push('C4.0', 'H4.0', 'D4.0'); select(v, 1, '5 6 7 8 9'); assert.match(v.view(1).prompt.de, /genauso viele Karten sein: 6/);
});

test('Wertung: Gebot, Bomben, Rakete, Frühling, Gegenfrühling', () => {
  const score = (options, wert, play, hands, herr = 0) => { const t = setup(hands, options, { herr, wert }); play(t); assert.ok(t.roundOver); assert.equal(kit.sum(t.result.points), 0); return t.result; };
  const plain = (t) => { lay(t, 0, '3'); lay(t, 1, '4'); t.act(2, 'passen'); lay(t, 0, 'K'); settle(t); }; const hands = ['3 K', '4 5', '6 7'];
  let r = score({}, 3, plain, hands); assert.deepEqual(r.points, [6, -3, -3]); assert.deepEqual(r.winners, [0]); assert.deepEqual(r.feats, [['gutsherr'], [], []]); assert.equal(r.total, '+6');
  r = score({}, 2, (t) => { lay(t, 0, '3'); lay(t, 1, '4'); lay(t, 2, '6'); lay(t, 0, '9'); pass(t, 1); lay(t, 2, 'J'); }, ['3 9 5', '4 5 T', '6 J']); assert.deepEqual(r.points, [-4, 2, 2]); assert.deepEqual(r.winners, [1, 2]); assert.match(r.title.de, /Bauern gewinnen/);
  const boom = (t) => { lay(t, 0, '3'); lay(t, 1, '4'); lay(t, 2, '5 5 5 5'); lay(t, 0, 'x X'); settle(t); lay(t, 0, '9'); }; const big = ['3 x X 9', '4 6', '5 5 5 5 7'];
  assert.deepEqual(score({}, 2, boom, big).points, [16, -8, -8], '2 × 2 × 2'); assert.deepEqual(score({ bomben: 'rakete4' }, 2, boom, big).points, [32, -16, -16]); assert.deepEqual(score({ bomben: 'plus' }, 2, boom, big).points, [12, -6, -6], '2 × (1 + 2)'); assert.deepEqual(score({ bomben: 'aus' }, 2, boom, big).points, [4, -2, -2]); assert.deepEqual(score({ grenze: 4 }, 3, boom, big).points, [24, -12, -12]); assert.deepEqual(score({}, 2, boom, big).feats, [['gutsherr', 'rakete'], [], []], 'die Bombe des Verlierers zählt nicht'); assert.deepEqual(score({}, 2, (t) => { lay(t, 0, '3'); pass(t, 1); lay(t, 2, '4 4 4 4'); settle(t); lay(t, 2, '9'); }, ['3 K 5', '6 7', '4 4 4 4 9']).feats, [[], ['fruehling'], ['fruehling', 'bauer', 'bombe']]);
  const quick = (t) => { lay(t, 0, '9'); settle(t); lay(t, 0, '2'); }; const slowly = ['9 2', '4 5', '6 7'];
  r = score({}, 3, quick, slowly); assert.deepEqual(r.points, [12, -6, -6], 'Frühling verdoppelt'); assert.deepEqual(r.feats[0], ['gutsherr', 'fruehling']); assert.ok(r.lines.some((l) => /^Frühling/.test(l.label.de))); assert.deepEqual(score({ fruehling: 'aus' }, 3, quick, slowly).points, [6, -3, -3]);
  const once = (t) => { lay(t, 0, '3'); lay(t, 1, '5'); pass(t, 2, 0); lay(t, 1, 'K'); }; const lost = ['3 9 9', '5 K', '6 7'];
  r = score({}, 1, once, lost); assert.deepEqual(r.points, [-4, 2, 2], 'Gegenfrühling verdoppelt'); assert.deepEqual(r.feats, [[], ['fruehling', 'bauer'], ['fruehling']], 'die letzte Karte legt nur einer'); assert.deepEqual(score({ fruehling: 'fruehling' }, 1, once, lost).points, [-2, 1, 1]);
});
test('Eine Bombe als letzter Zug zählt, eine auf der Hand nicht', () => {
  const t = setup(['3 4 4 4 4', '5 6 6 6 6', '7 8'], {}, { wert: 1 }); lay(t, 0, '3'); lay(t, 1, '5'); t.act(2, 'passen'); lay(t, 0, '4 4 4 4'); assert.deepEqual(t.result.points, [4, -2, -2]); assert.ok(t.result.lines.some((l) => l.label.de === 'Eine Bombe' && l.value === '× 2'));
  const u = setup(['4 4 4 4 3', '9 9 9 9', '7 8'], {}, { wert: 1 }); lay(u, 0, '4 4 4 4 3'.slice(0, 7)); lay(u, 1, '9 9 9 9'); assert.deepEqual(u.result.points, [-16, 8, 8], 'zwei Bomben, und der Gutsherr legte nur einmal');
});

test('Foul: Ungültiges legen kostet einen Punkt, die Runde läuft weiter', () => {
  const t = setup(['9 K', '4 5 J', '6 7'], {}, { wert: 1 }); t.setHelp(1, 'faul'); lay(t, 0, '9'); select(t, 1, '4 5'); assert.ok(t.tries(1).some((a) => a.id === '!legen')); const [e] = t.attempt(1, '!legen'); assert.equal(e.type, 'foul'); assert.ok(e.text.de); assert.deepEqual(t.state.top.cards.length, 1);
  lay(t, 1, 'J'); pass(t, 2); lay(t, 0, 'K'); assert.deepEqual(t.result.points, [2, -2, -1], 'der Punkt wird am Ende abgezogen');
});

test('Ansage „Verdoppeln“: Bauern für sich, der Gutsherr hält dagegen oder verdoppelt alle', () => {
  const open = (doppeln) => { const t = newTable(3, { doppeln, anfang: 'reihum' }, 3, 3, { dealer: 2 }); t.act(0, 'bieten:3'); settle(t); assert.equal(t.state.phase, 'doppeln'); assert.equal(t.state.turn, 1); return t; };
  const end = (t) => { t.state.hands[0] = ids('C9'); t.state.zuege = [1, 1, 1]; lay(t, 0, '9'); return t.result.points; };
  let t = open('kontra'); t.act(1, 'doppeln:2'); t.act(2, 'doppeln:1'); assert.equal(t.legal(0)[1].label.de, 'Dagegenhalten'); t.act(0, 'doppeln:2'); assert.equal(t.view(1).score.total, 12); assert.equal(t.view(2).score.total, 3); assert.deepEqual(end(t), [15, -12, -3]);
  t = open('kontra'); t.act(1, 'doppeln:1'); t.act(2, 'doppeln:1'); assert.equal(t.state.phase, 'spiel', 'ohne Kontra gibt es nichts dagegenzuhalten');
  t = open('alle'); t.act(1, 'doppeln:2'); t.act(2, 'doppeln:1'); t.act(0, 'doppeln:2'); assert.deepEqual(end(t), [18, -12, -6]); t = open('super'); t.act(1, 'doppeln:4'); t.act(2, 'doppeln:1'); t.act(0, 'doppeln:1'); assert.deepEqual(end(t), [15, -12, -3]);
  t = newTable(3, { doppeln: 'super', grenze: 8, anfang: 'reihum' }, 3, 3, { dealer: 2 }); t.act(0, 'bieten:3'); settle(t); t.act(1, 'doppeln:4'); t.act(2, 'doppeln:1'); t.act(0, 'doppeln:4'); assert.deepEqual(end(t), [36, -24, -12], '4 × 4 wird bei 8 gekappt'); assert.ok(t.result.lines.some((l) => /^Obergrenze/.test(l.label.de)));
});

test('Offenes Blatt: der Gutsherr verdoppelt, vor dem Bieten verdreifacht es', () => {
  const t = newTable(3, { offen: 'gutsherr', anfang: 'reihum' }, 3, 3, { dealer: 2 }); t.act(0, 'bieten:2'); t.act(1, 'passen'); t.act(2, 'passen'); settle(t); assert.equal(t.state.phase, 'offen'); t.act(0, 'offen'); assert.equal(t.state.phase, 'spiel'); assert.equal(t.view(1).score.total, 4); assert.ok(t.view(1).zones.find((z) => z.id === 'hand0').cards.every((c) => c.face)); assert.ok(t.view(0).zones.find((z) => z.id === 'hand1').cards.every((c) => !c.face));
  const other = game.determinize(clone(t.state), 1, makeRng(4)); assert.deepEqual(other.hands[0], t.state.hands[0], 'ein offenes Blatt kennt jeder');
  const u = newTable(3, { offen: 'frueh' }, 3); assert.deepEqual(u.turns(), [0, 1, 2]); u.act(1, 'offen'); u.act(0, 'verdeckt'); u.act(2, 'offen'); assert.equal(u.state.phase, 'bieten'); assert.equal(game.factor(u.state), 3, 'nur einmal dreifach'); assert.ok(u.view(0).zones.find((z) => z.id === 'hand1').cards.every((c) => c.face)); const flat = (x, s) => x.view(s).zones.filter((z) => z.open).map((z) => z.id); assert.deepEqual([flat(t, 1), flat(t, 0), flat(u, 0), flat(u, 1)], [['hand0'], [], [], ['hand2']], 'über die ganze Breite passt nur ein offenes Blatt');
});

test('Glückliche Zusatzkarten', () => {
  const f = (cards) => { const t = newTable(3, { zusatz: true, anfang: 'reihum' }, 3, 3, { dealer: 2 }); const s = t.state; const want = ids(cards); const all = [...s.hands.flat(), ...s.zusatz].filter((c) => !want.includes(c)); s.zusatz = want; s.hands = [0, 1, 2].map((i) => all.slice(i * 17, i * 17 + 17)); t.act(0, 'bieten:3'); return game.factor(t.state); };
  assert.deepEqual(['C3 D5 H9', 'C3 D3 H9', 'C3 D5 X1', 'C3 C5 C9', 'C3 D4 H5', 'C3 C4 C5', 'C3 D3 H3', 'C3 X1 X2', 'DK HA C2', 'C3 D9 H9'].map(f), [1, 2, 2, 3, 3, 4, 4, 4, 1, 2]);
});

test('Beigaben nach Hausregel', () => {
  const list = (hand, options) => { const t = setup([hand, '3', '4'], options); const { regel, hands } = t.state; const { c, w } = game.tally(regel, hands[0]); return [...new Set(game.moves(regel, c, w, null).filter((x) => x.g > 2 && !x.b).map((x) => `${x.g}${x.a}`))].sort().join(' '); };
  const hand = '7 7 7 9 9 T T 5 5 5 5'; assert.equal(list(hand, {}), '30 31 32 41 42'); assert.equal(list(hand, { drilling: 'karte', vierling: 'karten' }), '30 31 41'); assert.equal(list(hand, { drilling: 'paar', vierling: 'paare' }), '30 32 42'); assert.equal(list(hand, { drilling: 'nichts', vierling: 'nichts' }), '30');
  const t = setup(['7 7 7 8 8 8 9 9', '3', '4'], { verschieden: true }); select(t, 0, '7 7 7 8 8 8 9 9'); assert.ok(!can(t, 0, 'legen')); const u = setup(['7 7 7 8 8 8 x X 3', '3', '4'], { jokerpaar: true }); select(u, 0, '7 7 7 8 8 8 x X'); assert.ok(can(u, 0, 'legen'));
});

test('Mehrdeutig: vier Drillinge oder drei mit Beigaben, der Knopf entscheidet', () => {
  const t = setup(['3 3 3 4 4 4 5 5 5 6 6 6 K', '7', '8']); select(t, 0, '3 3 3 4 4 4 5 5 5 6 6 6'); const ways = t.legal(0).filter((a) => a.id.startsWith('legen')); assert.deepEqual(ways.map((a) => a.label.de), ['Flugzeug 3 bis 6', 'Flugzeug 4 bis 6 mit 3 Karten']); t.act(0, ways[1].id); assert.deepEqual([t.state.top.m, t.state.top.a, t.state.top.r], [3, 1, 1]);
});

test('Mehrdeutig mit weichen Karten: jede Lesart hat ihren eigenen Knopf und wird auch so gelegt', () => {
  const open = (hand, options = {}) => setup([[...ids(hand), ...ids('C3')], ids('C4'), ids('S4')], { weich: 'zwei', kette: true, vierling: 'beides', drilling: 'beides', ...options }, { weich: '78' });
  const all = [['C5 S5 C7 S7 H7 D7', ['b', '20', '30', '41']], ['C5 S5 H5 D5 C7 S7 H7 D7', ['b', 'k', '42']], ['C5 S5 C7 S7 H7 D7 C8 S8 H8 D8', ['b', '20', '32']]];
  for (const [hand, kinds] of all) for (const kind of kinds) {
    const t = open(hand); select(t, 0, hand.split(' ').map((c) => c[1]).join(' ')); const ways = t.legal(0).filter((a) => a.id.startsWith('legen')); assert.equal(ways.length, kinds.length, `${hand}: ${ways.map((a) => a.label.de)}`); assert.equal(new Set(t.legal(0).map((a) => a.id)).size, t.legal(0).length, 'keine Kennung doppelt');
    const way = ways[kinds.indexOf(kind)]; assert.equal(way.id, kinds.indexOf(kind) ? `legen:${kind}` : 'legen'); t.act(0, way.id); assert.equal(game.kindOf(t.state.top), kind); assert.deepEqual(game.nameOf(t.state.top), way.label, 'gelegt wird, was auf dem Knopf steht');
  }
  // Die KI meint immer eine Lesart, die es am Tisch auch gibt
  const rng = makeRng(4); let many = 0; for (let k = 0; k < 400; k++) {
    const s = newTable(k % 2 ? 4 : 3, { weich: 'zwei', kette: true, vierling: 'beides', drilling: 'beides', bieten: 'karte' }, k).state; const R = s.regel; const wild = s.hands.flat().filter((c) => R.weich.includes(game.at(c))); const rest = s.hands[0].filter((c) => !wild.includes(c)); const hand = [...kit.shuffle(wild, rng).slice(0, 2 + rng.int(6)), ...kit.shuffle(rest, rng).slice(0, 6)];
    const { c, w } = game.tally(R, hand); for (const x of game.moves(R, c, w, null)) { const ways = game.match(R, game.pickCards(R, hand, x), null).map(game.kindOf); many += ways.length > 3; assert.ok(ways.includes(game.kindOf(x)), `${faces(hand)}: ${game.nameOf(x).de}`); assert.equal(new Set(ways).size, ways.length); }
  }
  assert.ok(many > 20, `nur ${many} Lagen mit mehr als drei Lesarten`);
});

test('Bombenketten schlagen jede Bombe und verdoppeln für jede', () => {
  const t = setup(['5 5 5 5 6 6 6 6 9', '2 2 2 2 3', '4'], { kette: true }); lay(t, 0, '5 5 5 5 6 6 6 6'); assert.match(game.nameOf(t.state.top).de, /Bombenkette 5 bis 6/); assert.equal(game.factor(t.state), 4); assert.equal(t.auto().id, 'passen', 'auch vier Zweien reichen nicht'); const u = setup(['5 5 5 5 6 6 6 6 9', '3', '4']); select(u, 0, '5 5 5 5 6 6 6 6'); assert.ok(!can(u, 0, 'legen'));
});

test('Weiche Karten: ersetzen jeden Wert, machen Bomben weicher, allein sind sie sie selbst', () => {
  const w = { weich: [ORDER.indexOf('7')] }; assert.deepEqual(read('7', w), n(1, 1, 0, '7')); assert.deepEqual(read('7 7', w), n(2, 1, 0, '7')); assert.deepEqual(read('7 K', w), n(2, 1, 0, 'K')); assert.deepEqual(read('4 5 6 8 7', w), n(1, 5, 0, '4')); assert.deepEqual(read('4 5 6 9 7 7', w), n(1, 6, 0, '4')); assert.deepEqual(read('3 4 5 6 7', w), n(1, 5, 0, '3')); assert.deepEqual(read('4 5 6 8 9 7', w), n(1, 6, 0, '4')); assert.deepEqual(read('T J Q K 7', w), n(1, 5, 0, 'T')); assert.deepEqual(read('7 X', w), [], 'Joker ersetzt niemand');
  assert.deepEqual(read('9 9 T T 7', w), n(3, 1, 2, 'T'), 'die höhere Lesart'); const b = (text) => game.read({ ...RULES, ...w }, deal(text)[0]).find((x) => x.b).b; assert.ok(b('7 7 7 7') > b('2 2 2 2') && b('3 3 3 3') > b('2 2 2 7') && b('2 2 7 7') > b('3 3 3 7'), 'lauter weiche über echt über gemischt');
  const t = newTable(3, { weich: 'eins', anfang: 'reihum' }, 3, 3, { dealer: 2 }); assert.deepEqual(t.state.regel.weich, []); t.act(0, 'bieten:3'); assert.equal(t.state.regel.weich.length, 1); assert.equal(t.view(1).facts.find((f) => f.label.de === 'Weich').label.en, 'Wild'); const u = newTable(3, { weich: 'zwei', anfang: 'reihum' }, 3, 3, { dealer: 2 }); assert.equal(u.state.regel.weich.length, 1, 'eine ist schon beim Bieten bekannt'); u.act(0, 'bieten:3'); assert.equal(new Set(u.state.regel.weich).size, 2);
  const x = setup(['5 5 5 5 7 7 9', '6 6 6 6 3', '4'], { weich: 'zwei' }, { weich: '78' }); lay(x, 0, '5 5 5 5 7 7'); assert.match(game.nameOf(x.state.top).de, /sechs Fünfen/); assert.equal(x.auto().id, 'passen', 'mehr Karten schlagen weniger'); const y = setup(['5 6 8 9 7 3', '4', '4'], { weich: 'eins' }, { weich: '7' }); lay(y, 0, '5 6 7 8 9'); assert.equal(y.state.top.cards.map((c) => c[1]).join(''), '56789', 'die weiche Karte liegt an ihrem Platz');
});

test('Am Tisch steht, welche Zusatzkarten der Gutsherr noch hat', () => {
  const t = setup(['5 K Q', '6 7 8', '9 9 9']); t.state.zusatz = ids('C5 CK'); const fact = (s) => t.view(s).facts.find((f) => f.label.de === 'Gutsherr hat noch')?.value.de; lay(t, 0, '5'); assert.equal(fact(1), 'König'); assert.equal(fact(0), undefined); lay(t, 1, '6'); pass(t, 2); lay(t, 0, 'K'); assert.equal(fact(1), undefined);
});

test('Kaum gemischt: viel mehr Bomben, geheime Zusatzkarten sieht nur der Gutsherr', () => {
  const bombs = (mischen) => { let k = 0; for (let seed = 1; seed <= 60; seed++) for (const h of newTable(3, { mischen }, seed).state.hands) { const { c } = game.tally(RULES, h); k += c.filter((x) => x === 4).length; } return k; }; assert.ok(bombs(true) > 3 * bombs(false), `${bombs(true)} gegen ${bombs(false)}`);
  const t = newTable(3, { geheim: true, anfang: 'reihum' }, 3, 3, { dealer: 2 }); t.act(0, 'bieten:3'); const cards = (s) => t.view(s).zones.find((z) => z.id === 'zusatz').cards.map((c) => c.face); assert.ok(cards(0).every(Boolean) && cards(1).every((x) => x === null)); settle(t); assert.ok(cards(1).every((x) => x === null)); const x = game.determinize(clone(t.state), 1, makeRng(2)); assert.equal(x.hands[0].length, 20); assert.ok(!t.state.zusatz.every((c) => x.hands[0].includes(c)), 'ein Bauer weiß nicht, was dazukam');
});

test('Zu viert: zwei Kartenspiele, nur Paare als Beigabe, lange Bomben, vier Joker', () => {
  const R = { ...RULES, decks: 2, drei: 2, vier: 0, lang: true }; const r = (text) => game.read(R, deal(text)[0]); assert.deepEqual(r('K K K 3'), []); assert.deepEqual(r('K K K 3 3').map(key), n(3, 1, 2, 'K')); assert.deepEqual(r('5 5 5 5 9 J'), []); assert.deepEqual(r('x x').map(key), n(2, 1, 0, 'x')); assert.deepEqual(r('x X'), []); assert.equal(r('x x X X')[0].b, game.ROCKET); assert.deepEqual(r('7 7 7 8 8 8 9 9 J J').map(key), n(3, 2, 2, '7'));
  assert.ok(game.beats(r('3 3 3 3 3')[0], r('2 2 2 2')[0]) && game.beats(r('x x X X')[0], r('2 2 2 2 2 2 2 2')[0]));
  const play = (options, count) => { const t = setup(['3 5 5 5 5 5 5 K'.split(' ').slice(0, 1 + count).join(' ') + ' K', '4 9', '6 9', '8 9'], options, { wert: 2 }); lay(t, 0, '3'); lay(t, 1, '4'); pass(t, 2, 3); lay(t, 0, Array(count).fill('5').join(' ')); settle(t); lay(t, 0, 'K'); return t.result.points; };
  assert.deepEqual(play({}, 5), [6, -2, -2, -2], 'fünf Karten verdoppeln noch nicht'); assert.deepEqual(play({}, 6), [12, -4, -4, -4]); assert.deepEqual(play({ gross: 5 }, 5), [12, -4, -4, -4]); assert.deepEqual(play({ gross: 4 }, 4), [12, -4, -4, -4]);
  const t = newTable(4, { anfang: 'reihum' }, 2, 1, { dealer: 3 }); t.act(0, 'bieten:3'); settle(t); assert.equal(t.state.hands[0].length, 33); assert.equal(setup(['3 3 3 4', '5', '6', '7'], { drilling: 'karte' }).state.regel.drei, 1);
});

test('Gedachte Verteilungen passen zu dem, was der Sitz weiß', () => {
  const rng = makeRng(9); const t = newTable(3, { anfang: 'karte' }, 21); const s0 = t.state; const seat = (s0.karte.seat + 1) % 3;
  for (let k = 0; k < 10; k++) { const x = game.determinize(clone(t.state), seat, rng); assert.deepEqual(x.hands[seat], s0.hands[seat]); assert.ok(x.hands[s0.karte.seat].includes(s0.karte.card), 'die offene Karte bleibt'); assert.equal(new Set([...x.hands.flat(), ...x.zusatz]).size, 54); }
  while (t.state.phase !== 'spiel') { if (t.auto()) t.runAuto(); else { const a = t.turns()[0]; t.act(a, can(t, a, 'bieten:3') ? 'bieten:3' : 'passen'); } } const { herr, zusatz } = t.state; const other = (herr + 1) % 3; const x = game.determinize(clone(t.state), other, rng); assert.ok(zusatz.every((c) => x.hands[herr].includes(c)), 'die Zusatzkarten liegen beim Gutsherrn'); assert.notDeepEqual(x.hands[herr], t.state.hands[herr]); assert.deepEqual(game.view(x, other), game.view(t.state, other));
});

/** Lässt die KI ihren Zug ganz ausführen und nennt die Ränge der gelegten Karten, null heißt gepasst. */
function answer(t, seat, level, seed = 3, mind = brain) { const rng = makeRng(seed); for (let k = 0; k < 40; k++) { const id = think(t, seat, mind, level, rng, { ms: 300 }); assert.ok(can(t, seat, id), id); if (id === 'passen') return null; const cards = t.state.pick.slice(); t.act(seat, id); if (id.startsWith('legen')) return cards.map((c) => (c[0] === 'X' ? 'J' : c[1])).sort().join(''); } return assert.fail('kommt nicht zum Zug'); }
test('KI: fertig werden, dem Partner den Vortritt lassen, den Gutsherrn abfangen', () => {
  for (const level of [2, 3]) {
    let t = setup(['7 7 7 3 3', '8 9 T J Q', '4 5 6 8']); assert.equal(answer(t, 0, level), '33777', `Stufe ${level}: alles auf einmal`);
    t = setup(['5 5 7 7 8 T J J Q K K A', 'A 6 6', '2 3 4 4 6 7 9 9 T J'], {}, { herr: 0, turn: 1 }); lay(t, 1, 'A'); assert.equal(answer(t, 2, level), null, `Stufe ${level}: das Ass des Partners bleibt liegen`);
    t = setup(['K', '3 9 9 8 8 8 4 4', '5 6 6 7 J J'], {}, { herr: 0, turn: 1 }); const x = answer(t, 1, level); assert.ok(x.length > 1, `Stufe ${level}: keine einzelne Karte, wenn der Gutsherr nur noch eine hat (${x})`);
    t = setup(['3 4', '5 6 T T J Q', '7 9 4 4 4 4 5 5'], {}, { herr: 0, turn: 0 }); t.state.hands[0] = ids('CA C8'); lay(t, 0, 'A'); settle(t); if (t.turns()[0] === 1) t.act(1, 'passen'); assert.equal(answer(t, 2, level), '4444', `Stufe ${level}: die Bombe hält den Gutsherrn auf`);
  }
  const u = setup(['9 9 9 9 5 7 8', '3 4 6 6 J J Q K', '3 4 T T 5 Q Q K'], {}, { herr: 0, turn: 1 }); lay(u, 1, '3'); u.act(2, 'passen'); assert.notEqual(answer(u, 0, 3), '9999', 'keine Bombe auf eine Drei');
});
test('Profi: fertig werden, dem Partner den Vortritt lassen, den Gutsherrn abfangen', () => {
  const pro = makeBrain(kit, { fix: 500 }); const move = (t, seat) => answer(t, seat, 4, 3, pro);
  let t = setup(['7 7 7 3 3', '8 9 T J Q', '4 5 6 8']); assert.equal(move(t, 0), '33777', 'alles auf einmal');
  t = setup(['5 5 7 7 8 T J J Q K K A', 'A 6 6', '2 3 4 4 6 7 9 9 T J'], {}, { herr: 0, turn: 1 }); lay(t, 1, 'A'); assert.equal(move(t, 2), null, 'das Ass des Partners bleibt liegen');
  t = setup(['K', '3 9 9 8 8 8 4 4', '5 6 6 7 J J'], {}, { herr: 0, turn: 1 }); assert.ok(move(t, 1).length > 1, 'keine einzelne Karte, wenn der Gutsherr nur noch eine hat');
  t = setup(['3 4', '5 6 T T J Q', '7 9 4 4 4 4 5 5'], {}, { herr: 0, turn: 0 }); t.state.hands[0] = ids('CA C8'); lay(t, 0, 'A'); settle(t); if (t.turns()[0] === 1) t.act(1, 'passen'); assert.equal(move(t, 2), '4444', 'die Bombe hält den Gutsherrn auf');
});
test('Profi: mit gewürfelten Hausregeln nur Erlaubtes und in der Zeit', () => {
  const rng = makeRng(29); let slow = 0; const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.join(' ')); const cpu = () => process.cpuUsage().user / 1000;   // eigene Rechenzeit: Was sonst noch läuft, zählt nicht
  try {
    for (let k = 0; k < 10; k++) {
      const options = {}; if (k > 2) for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const t = newTable(k % 4 === 3 ? 4 : 3, options, 350 + k, 1); let guard = 0;
      while (!t.roundOver && guard++ < 900) { if (t.auto()) { assert.notEqual(t.auto().id, 'notbremse'); t.runAuto(); continue; } const [s] = t.turns(); const at = cpu(); const id = think(t, s, brain, 4, rng, { ms: 10 }); slow = Math.max(slow, cpu() - at); assert.ok(can(t, s, id), id); t.act(s, id); } assert.ok(t.roundOver);
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(slow < 900, `${slow.toFixed(0)} ms`);
});
test('KI: bietet mit starkem Blatt, passt mit schwachem', () => {
  for (const level of [1, 2, 3, 4]) {
    const bid = (cards) => { const t = newTable(3, { anfang: 'reihum' }, 3, 3, { dealer: 2 }); const s = t.state; const [hand] = deal(cards); const all = [...s.hands.flat(), ...s.zusatz].filter((c) => !hand.includes(c)); s.hands = [hand, all.slice(0, 17), all.slice(17, 34)]; s.zusatz = all.slice(34); return think(t, 0, brain, level, makeRng(2)); };
    assert.equal(bid('x X 2 2 2 A A A K K 9 9 9 9 5 5 5'), 'bieten:3', `Stufe ${level}`); assert.equal(bid('3 3 4 5 6 6 8 8 9 9 T J J Q 4 7 7'), 'passen', `Stufe ${level}`);
  }
});
test('KI: spielt auf jeder Stufe und mit gewürfelten Hausregeln nur Erlaubtes', () => {
  const rng = makeRng(17);
  for (let k = 0; k < 40; k++) {
    const options = {}; if (k > 3) for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const t = newTable(k % 4 === 3 ? 4 : 3, options, 50 + k, 1); let guard = 0;
    while (!t.roundOver && guard++ < 900) { if (t.auto()) { assert.notEqual(t.auto().id, 'notbremse', `Die KI verheddert sich beim Auswählen: ${JSON.stringify(options)}`); t.runAuto(); continue; } const s = t.turns()[0]; const id = brain.choose({ seat: s, level: s === 0 && k % 5 === 0 ? 3 : 1 + ((s + k) % 2), rng, legal: t.legal(s), view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(can(t, s, id), `${id} in ${JSON.stringify(options)}`); t.act(s, id); } assert.ok(t.roundOver);
  }
});

test('Zufällige Runden mit allen Hausregeln: keine Lecks, kein Absturz', () => { const { errors } = checkGame({ game, manifest }, { rounds: 14, seed: 900 }); assert.deepEqual(errors, []); });

test('Lektionen laufen durch und fassen sich kurz', () => { const file = load('lektionen.json'); assert.deepEqual(checkLessons(file), []); for (const l of file.lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });

test('Voraussetzungen der Hausregeln greifen', () => { const o = (id) => manifest.options.find((x) => x.id === id); assert.ok(!optionOpen(o('anfang'), { bieten: 'karte' }) && optionOpen(o('anfang'), { bieten: 'rauben' })); assert.ok(!optionOpen(o('gross'), { bomben: 'aus' })); });
