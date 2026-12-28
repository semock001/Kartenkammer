/* Poker mit Hausregeln: andere Spielweisen, Joker, Hoch und Tief, zweimal aufdecken, Kopfgeld, freiwilliger Straddle, Bedenkzeit. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, think, makeRng, clone, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/texas-holdem/game.js';
import makeBrain from '../packs/games/texas-holdem/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/texas-holdem/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit); const { makeJudge, kind, habit, code } = game.poker;
const DECK = kit.buildDeck(manifest.deck); const ORDER = '23456789TJQKA'; const cards = (text) => text.split(' ').filter(Boolean).map((f) => `${f}.0`); const short = (list) => list.map((c) => c.slice(0, 2)).join(' ');
const newTable = (players, options = {}, extra = {}) => new Table({ game, manifest, players, seed: 3, dealer: 0, options: cleanOptions(manifest, options), ...extra });
const ids = (t, seat) => t.legal(seat).map((a) => a.id); const raises = (t, seat) => ids(t, seat).filter((id) => id.startsWith('rauf:')).map((id) => Number(id.slice(5)));
/** Legt Blätter, die nächsten Karten vom Stapel und die Münzen vor dem Blatt fest. */
function rig(t, hands, next = '', coins = null) {
  const s = t.state; const own = hands.map(cards); const mid = cards(next); const used = new Set([...own.flat(), ...mid]); const rest = game.poker.deckOf(s).filter((c) => !used.has(c)); assert.equal(used.size, own.flat().length + mid.length, 'Karte doppelt');
  s.hands = own.map((h, i) => (h.length ? h : rest.splice(0, s.hands[i].length))); s.stock = [...mid, ...rest]; if (coins) coins.forEach((c, i) => { s.coins[i] = c - s.put[i]; s.before[i] = c; }); return t;
}
const settle = (t, until) => { const seen = []; while (t.auto() && t.state.phase !== until) seen.push(...t.runAuto()); return seen; };
function run(t, moves) {
  for (const id of moves.split(' ').filter(Boolean)) {
    settle(t); const s = t.turns()[0]; if (id.startsWith('rauf:') && !ids(t, s).includes(id)) { const r = raises(t, s); const to = Number(id.slice(5)); assert.ok(r.length && to >= Math.min(...r) && to <= Math.max(...r), `${id}: ${r}`); game.apply(t.state, s, id, { rng: t.rng, options: t.options, manifest, emit() {} }); continue; }
    assert.ok(ids(t, s).includes(id), `${id} geht nicht für Sitz ${s} in ${t.state.phase}: ${ids(t, s).join(' ')}`); t.act(s, id);
  }
  return t;
}
const owned = (s) => kit.sum(s.coins) + kit.sum(s.heads || []) + (['fertig', 'still', 'ende'].includes(s.phase) ? 0 : kit.sum(s.put) + s.dead - kit.sum(s.pots.slice(0, s.at), (p) => p.n));
/** Spielt höchstens most Schritte, sonst bis zum Schluss. */
function play(t, pick, watch = () => {}, most = 1e9) { for (let guard = 0; !t.over && guard < most; guard++) { assert.ok(guard < 9000, 'die Partie endet nicht'); if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, pick(t, s)); } watch(t); } return t; }

/* ------------------------------------------------------------------ */
/* Zweiter Handvergleich, bewusst einfach: sortieren, zählen, probieren */
/* ------------------------------------------------------------------ */
const choose = (list, k) => (k ? list.flatMap((x, i) => choose(list.slice(i + 1), k - 1).map((r) => [x, ...r])) : [[]]);
/** Art (0 bis 9), dann die Ränge. order: Rang der Arten, wenn sie anders gereiht sind. small: kurzes Blatt, Ass Sechs bis Neun ist eine Straße. */
function slow5(hand, { small = false, order = null } = {}) {
  const r = hand.map((c) => ORDER.indexOf(c[1])).sort((a, b) => b - a); const count = {}; for (const x of r) count[x] = (count[x] || 0) + 1; const groups = Object.entries(count).map(([x, n]) => [n, Number(x)]).sort((a, b) => b[0] - a[0] || b[1] - a[1]); const shape = groups.map(([n]) => n).join('');
  const flush = hand.every((c) => c[0] === hand[0][0]); let high = groups.length === 5 && r[0] - r[4] === 4 ? r[0] : -1; if (r.join() === (small ? '12,7,6,5,4' : '12,3,2,1,0')) high = small ? 7 : 3;
  const type = shape === '5' ? 9 : high >= 0 && flush ? 8 : shape === '41' ? 7 : shape === '32' ? 6 : flush ? 5 : high >= 0 ? 4 : shape === '311' ? 3 : shape === '221' ? 2 : shape === '2111' ? 1 : 0; return [order ? order[type] : type, ...(high >= 0 ? [high] : groups.map(([, x]) => x))];
}
const compare = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? -1) !== (b[i] ?? -1)) return (a[i] ?? -1) - (b[i] ?? -1); return 0; };
const top = (list, rule = slow5) => list.reduce((best, h) => { const v = rule(h); return v && (!best || compare(v, best) > 0) ? v : best; }, null);
/** Das tiefste Blatt, als Liste, bei der größer besser heißt. eight: nur fünf verschiedene bis zur Acht zählen. */
function slowLow(hand, eight) {
  const r = hand.map((c) => (ORDER.indexOf(c[1]) + 1) % 13); const count = {}; for (const x of r) count[x] = (count[x] || 0) + 1; const groups = Object.entries(count).map(([x, n]) => [n, Number(x)]).sort((a, b) => b[0] - a[0] || b[1] - a[1]); if (eight && (groups.length < 5 || Math.max(...r) > 7)) return null;
  return [['2111', '221', '311', '32', '41'].indexOf(groups.map(([n]) => n).join('')) * -1 - 1 + (groups.length === 5 ? 1 : 0), ...groups.map(([, x]) => 20 - x)];
}
const omaha = (hand, board) => choose(hand, 2).flatMap((a) => choose(board, 3).map((b) => [...a, ...b]));
/** Vergleicht das Spiel mit dem einfachen Vergleich auf vielen zufälligen Paaren von Blättern. */
function agree(judge, slow, own, rounds, seed, { deck = DECK, low = false, board = 5 } = {}) {
  const rng = makeRng(seed); const seen = new Set();
  for (let n = 0; n < rounds; n++) {
    const d = kit.shuffle(deck, rng); const mid = d.slice(0, board); const a = d.slice(board, board + own); const b = d.slice(board + own, board + 2 * own); const fast = (h) => (low ? judge.lowValue(h, mid) : judge.value(h, mid)); const [x, y] = [slow(a, mid), slow(b, mid)]; const want = !x && !y ? 0 : !x ? -1 : !y ? 1 : Math.sign(compare(x, y));
    assert.equal(Math.sign(fast(a) - fast(b)), want, `${short(a)} gegen ${short(b)} auf ${short(mid)}`); if (low) assert.equal(!!fast(a), !!x); else assert.equal(kind(fast(a)), x.kind ?? x[0], short([...a, ...mid])); seen.add(low ? !!x : kind(fast(a)));
    const five = judge.five(a, mid, low); if (x) { assert.equal(five.length, 5); assert.equal(compare(slow(five.filter((c) => a.includes(c)), five.filter((c) => mid.includes(c)), true) || [], x), 0, 'die gezeigten fünf Karten sind genauso viel wert'); }
  }
  return seen;
}

test('Omaha: genau zwei eigene und drei vom Tisch, gegen einen zweiten Vergleich geprüft', () => {
  const j = makeJudge('omaha', {}); for (const [own, rounds] of [[4, 500], [5, 200], [6, 120]]) agree(j, (h, b, final) => (final ? slow5([...h, ...b]) : top(omaha(h, b))), own, rounds, own);
  const v = (h, b) => kind(j.value(cards(h), cards(b))); assert.equal(v('SA HK D7 C2', 'S2 S5 S9 SJ H8'), 1, 'vier Pik auf dem Tisch und nur ein eigenes: kein Flush'); assert.equal(v('SA S3 D7 C2', 'S2 S5 S9 HJ H8'), 5);
  assert.equal(v('HA DA CA SA', 'C5 D9 HK S2 C7'), 1, 'vier Asse auf der Hand sind nur ein Paar'); assert.equal(v('H9 D8 C2 S3', 'CT DJ HQ SK CA'), 4, 'die Straße liegt auf dem Tisch, zählt aber nur mit zwei eigenen'); assert.equal(v('H2 D2 C2 S3', 'CT DJ HQ SK CA'), 1);
});

test('Kurzes Blatt: alle 376.992 Blätter gezählt, der Flush schlägt das Full House, Ass Sechs bis Neun ist eine Straße', () => {
  const deck = DECK.filter((c) => ORDER.indexOf(c[1]) >= 4); assert.equal(deck.length, 36); const j = makeJudge('kurz', {}); const n = new Array(10).fill(0); const lo = deck.map((c) => j.CL[code(c)]); const hi = deck.map((c) => j.CH[code(c)]);
  for (let a = 4; a < 36; a++) for (let b = 3; b < a; b++) for (let c = 2; c < b; c++) for (let d = 1; d < c; d++) for (let e = 0; e < d; e++) n[kind(j.one(lo[a] | lo[b] | lo[c] | lo[d] | lo[e], hi[a] | hi[b] | hi[c] | hi[d] | hi[e], 0))] += 1;
  assert.deepEqual(n, [122400, 193536, 36288, 16128, 6120, 480, 1728, 288, 24, 0]);
  const v = (text, x = j) => x.value(cards(text), []); assert.ok(v('C7 C9 CJ CK CA') > v('HA DA CA HK DK'), 'Flush schlägt Full House'); assert.equal(kind(v('HA D6 C7 H8 S9')), 4); assert.ok(v('H6 D7 C8 H9 ST') > v('HA D6 C7 H8 S9'), 'Ass bis Neun ist die kleinste Straße'); assert.ok(v('HA D6 C7 H8 S9') > v('HA DA CA HK DQ'), 'Straße schlägt Drilling');
  const k = makeJudge('kurz', { kurzrang: true }); assert.ok(v('HA D6 C7 H8 S9', k) < v('H6 D6 C6 HK DQ', k), 'mit der Hausregel nicht'); assert.ok(v('HA D6 C7 H8 S9', k) > v('HA DA CK HK DQ', k));
  const rule = (order) => (h, b, final) => { const all = final ? [[...h, ...b]] : choose([...h, ...b], 5); const x = top(all, (c) => slow5(c, { small: true, order })); return Object.assign(x, { kind: order.indexOf(x[0]) }); }; agree(j, rule([0, 1, 2, 3, 4, 6, 5, 7, 8]), 2, 700, 5, { deck }); agree(k, rule([0, 1, 2, 4, 3, 6, 5, 7, 8]), 2, 700, 6, { deck });
});

test('Joker: jede fehlende Karte, fünf Gleiche schlagen alles. Der halbe Joker ist ein Ass oder füllt Straße und Flush', () => {
  /** Probiert für jeden Joker jede Karte, die noch fehlt. Fünf Gleiche gehen als Einziges nur mit einer doppelten Karte. */
  const wild = (isWild, allowed = () => true) => (h, b, final) => {
    let all = [...h, ...b]; const free = all.filter((c) => !isWild(c)); const w = all.length - free.length; if (final && all.length !== 5) return []; let best = null; const see = (v) => { if (!best || compare(v, best) > 0) best = v; };
    for (const r of ORDER) if (w && free.filter((c) => c[1] === r).length + w >= 5 && allowed('five', r)) see([9, ORDER.indexOf(r)]);
    for (const more of choose(DECK.filter((c) => !free.includes(c)), w)) { all = [...free, ...more]; for (const five of choose(all, 5)) { const v = slow5(five); if (!w || allowed(v[0], more, five)) see(v); } }
    return best;
  };
  const joker = (c) => c[0] === 'X'; const one = [...DECK, 'X1.0']; const two = [...one, 'X2.0']; const most = kit.shuffle(DECK, makeRng(4)).slice(0, 22);
  const seen = agree(makeJudge('holdem', { joker: 1 }), wild(joker), 2, 60, 7, { deck: [...most, 'X1.0'] }); assert.ok(seen.has(3) || seen.has(4)); agree(makeJudge('ziehen', { joker: 2 }), wild(joker), 5, 25, 8, { deck: [...most.slice(0, 16), 'X1.0', 'X2.0'], board: 0 });
  agree(makeJudge('ziehen', { joker: 'zweien' }), wild((c) => c[1] === '2'), 5, 25, 9, { deck: [...DECK.filter((c) => 'TJQKA'.includes(c[1])), 'C2.0', 'D2.0'], board: 0 });
  agree(makeJudge('ziehen', { joker: 'bug' }), wild(joker, (type, more, five) => (type === 'five' ? more === 'A' : more[0][1] === 'A' || !five.includes(more[0]) || [4, 5, 8].includes(type))), 5, 120, 10, { deck: [...most.slice(0, 14), 'X1.0'], board: 0 });
  const v = (text, rules) => makeJudge('ziehen', rules).value(cards(text), []); assert.ok(v('X1 H8 D8 C8 S8', { joker: 1 }) > v('HT HJ HQ HK HA', { joker: 1 }), 'fünf Achten schlagen den Royal Flush'); assert.equal(game.nameOf(v('X1 H8 D8 C8 S8', { joker: 1 })).de, 'Fünf Gleiche: Achten');
  assert.equal(kind(v('X1 X2 H8 D3 C5', { joker: 2 })), 3); assert.equal(kind(v('C2 D2 H9 HT S3', { joker: 'zweien' })), 3); assert.equal(kind(v('X1 HK DK C5 S3', { joker: 'bug' })), 1, 'der halbe Joker macht aus einem Paar Könige keinen Drilling'); assert.equal(kind(v('X1 HA DK C5 S3', { joker: 'bug' })), 1); assert.equal(kind(v('X1 H6 D7 C8 S9', { joker: 'bug' })), 4); assert.equal(kind(v('X1 HA DA CA SA', { joker: 'bug' })), 9);
  assert.equal(new Set(two).size, 54); const t = newTable(3, { joker: 2 }); assert.equal([...t.state.hands.flat(), ...t.state.stock].length, 54);
});

test('Tief: fünf verschiedene bis zur Acht, das Ass ist die Eins, Straßen und Flushs stören nicht', () => {
  const hold = (eight) => (h, b, final) => (final ? slowLow([...h, ...b], eight) : top(choose([...h, ...b], 5), (c) => slowLow(c, eight))); agree(makeJudge('holdem', { tief: 'acht' }), hold(true), 2, 900, 11, { low: true }); agree(makeJudge('holdem', { tief: 'immer' }), hold(false), 2, 900, 12, { low: true });
  agree(makeJudge('ziehen', { tief: 'nur' }), hold(false), 5, 500, 13, { low: true, board: 0, deck: DECK.filter((c) => 'A2345678'.includes(c[1])).slice(0, 14) }); agree(makeJudge('omaha', { tief: 'acht' }), (h, b, final) => (final ? slowLow([...h, ...b], true) : top(omaha(h, b), (c) => slowLow(c, true))), 4, 400, 14, { low: true });
  const low = (text, tief = 'acht') => makeJudge('ziehen', { tief }).lowValue(cards(text), []); assert.ok(low('HA H2 H3 H4 H5') > low('HA H2 H3 H4 D6'), 'das Rad ist das beste'); assert.ok(low('H8 D5 H4 H3 H2') > low('H8 D6 H4 H3 HA'), 'von oben verglichen'); assert.equal(low('H9 D5 H4 H3 H2'), 0); assert.ok(low('H9 D5 H4 H3 H2', 'immer') > low('H2 D2 H4 H3 HA', 'immer'), 'ein Paar ist schlechter als jede Neun');
  assert.deepEqual(game.poker.lowName(low('H8 D6 H4 H2 HA')), { de: 'Acht, Sechs, Vier, Zwei, Ass', en: 'eight, six, four, two, ace' });
});

/* ------------------------------------------------------------------ */
/* Töpfe teilen                                                         */
/* ------------------------------------------------------------------ */
test('Hoch und Tief: halber Topf für das beste, halber für das tiefste Blatt, die einzelne Münze bleibt oben', () => {
  const t = rig(newTable(3, { tief: 'acht' }), ['SK SQ', 'HA D3', 'C9 D9'], 'S2 S5 S8 DK C4', [200, 200, 200]); t.state.dead = 1;   // Sitz 0 Flush, Sitz 1 Rad, Sitz 2 nichts
  run(t, 'mit mit schieben'); for (let k = 0; k < 3; k++) run(t, 'schieben schieben schieben'); settle(t); assert.deepEqual(t.state.pots.map((p) => [p.half, p.n, p.winners]), [['hoch', 4, [0]], ['tief', 3, [1]]]); assert.deepEqual(t.state.won, [4, 3, 0]); assert.equal(t.view(2).prompt.de, '{s0} bekommt 4, {s1} 3');
  const u = rig(newTable(2, { tief: 'acht' }), ['SK SQ', 'HA D3'], 'S2 S5 ST DK CJ'); run(u, 'mit schieben schieben schieben schieben schieben schieben schieben'); settle(u); assert.deepEqual(u.state.pots.map((p) => [p.half, p.n]), [[undefined, 4]], 'ohne tiefes Blatt geht alles an das hohe');
});

test('Gevierteilt: Zwei teilen sich die tiefe Hälfte, einer davon gewinnt auch die hohe', () => {
  const t = rig(newTable(3, { tief: 'acht', art: 'omaha' }), ['HA H3 SK SQ', 'DA D3 C9 DT', 'CK HK DJ CJ'], 'S2 S5 S8 D7 HT', [100, 100, 100]); run(t, 'rauf:7 mit mit'); run(t, 'rauf:21 mit mit'); run(t, 'rauf:30 mit mit'); run(t, 'schieben schieben schieben'); settle(t);
  assert.equal(kit.sum(t.state.pots, (p) => p.n), 174); assert.deepEqual(t.state.pots.map((p) => [p.half, p.n, p.winners]), [['hoch', 87, [0]], ['tief', 87, [1, 0]]]); assert.deepEqual(t.state.won, [87 + 43, 44, 0]);
});

test('Nur das tiefste Blatt gewinnt', () => {
  const t = rig(newTable(2, { art: 'ziehen', tief: 'nur' }), ['H9 D7 C5 S4 S2', 'SA HA DA CA S3'], ''); run(t, 'mit schieben'); run(t, 'tauschen tauschen schieben schieben'); settle(t); assert.deepEqual(t.state.pots.map((p) => p.winners), [[0]]); assert.equal(t.view(0).prompt.de, 'Du gewinnst 4 mit Neun, Sieben, Fünf, Vier, Zwei!');
});

/** Rechnet die Auszahlung ohne das Spiel nach: Schicht für Schicht, Reihe für Reihe, hohe und tiefe Hälfte. */
function byHand(state, before) {
  const n = before.put.length; const got = new Array(n).fill(0); const seats = before.put.map((_, i) => i).filter((i) => state.in[i] && !state.folded[i]); const order = seats.map((_, k) => k).length ? Array.from({ length: n }, (_, k) => (state.dealer + 1 + k) % n) : []; const boards = state.boards || [state.board]; let low = 0; let first = true; const { game: mode } = state; const tief = mode === 'kurz' || mode === 'royal' ? 'nein' : state.rules.tief;
  const sets = (s, b) => (mode === 'ziehen' ? [state.hands[s]] : mode === 'omaha' ? omaha(state.hands[s], b) : choose([...state.hands[s], ...b], 5)); const small = mode === 'kurz'; const order5 = small ? (state.rules.kurzrang ? [0, 1, 2, 4, 3, 6, 5, 7, 8] : [0, 1, 2, 3, 4, 6, 5, 7, 8]) : null; const memo = new Map(); const memoOf = (key, fn) => { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };
  const hi = (s, k) => memoOf(`h${s}.${k}`, () => top(sets(s, boards[k]), (c) => slow5(c, { small, order: order5 }))); const lo = (s, k) => memoOf(`l${s}.${k}`, () => top(sets(s, boards[k]), (c) => slowLow(c, tief === 'acht')));
  const give = (sum, list) => { const l = order.filter((s) => list.includes(s)); l.forEach((s, i) => { got[s] += Math.floor(sum / l.length) + (i < sum % l.length ? 1 : 0); }); }; const best = (list, f) => { let b = null; for (const s of list) { const v = f(s); if (v && (!b || compare(v, b) > 0)) b = v; } return list.filter((s) => { const v = f(s); return b && v && compare(v, b) === 0; }); };
  for (const level of [...new Set(seats.map((s) => before.put[s]))].sort((a, b) => a - b)) {
    let sum = before.put.reduce((x, p) => x + Math.max(0, Math.min(p, level) - low), 0) + (first ? before.dead : 0); const list = seats.filter((s) => before.put[s] >= level); low = level; first = false; if (!sum) continue; const all = sum;
    boards.forEach((b, k) => { const part = Math.floor(all / boards.length) + (k < all % boards.length ? 1 : 0); sum -= part; const deep = tief === 'nein' || (list.length < 2 && tief !== 'nur') ? [] : best(list, (s) => lo(s, k)); if (tief === 'nur') { give(part, deep); return; } const half = deep.length ? Math.floor(part / 2) : 0; give(part - half, best(list, (s) => hi(s, k))); if (half) give(half, deep); }); assert.equal(sum, 0);
  }
  return got;
}
test('Auszahlung nachgerechnet: Nebentöpfe, mehrere Reihen und tiefe Hälften gehen in jeder Mischung auf die Münze auf', () => {
  const rng = makeRng(31); const seen = { side: 0, runs: 0, low: 0, all: 0 };
  for (let k = 0; k < 130; k++) {
    const options = { art: rng.pick(['holdem', 'omaha', 'pineapple', 'kurz', 'royal', 'ziehen']), tief: rng.pick(['nein', 'acht', 'immer', 'nur', 'acht']), zweimal: rng.pick([1, 2, 3]), kurzrang: rng() < 0.5, ante: rng.pick(['nein', 'alle', 'bb']), wegwerfen: rng.pick(['vor', 'nach']), blaetter: 20 }; const n = 2 + (k % 5); const t = newTable(n, options, { seed: 200 + k }); t.state.coins = t.state.coins.map((c) => Math.max(0, c - rng.int(180))); t.state.before = t.state.coins.map((c, i) => c + t.state.put[i]);
    for (let hands = 0; hands < 3 && !t.over; hands++) {
      let before = null; let guard = 0; while (!['fertig', 'still'].includes(t.state.phase)) { assert.ok(guard++ < 300); if (t.state.phase === 'zahlen' && !t.state.at) before ||= { put: t.state.put.slice(), dead: t.state.dead }; if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const l = t.legal(s); const big = l.filter((a) => a.scale); t.act(s, (big.length && rng() < 0.4 ? big.at(-1) : rng.pick(l.filter((a) => !a.scale && (a.id !== 'raus' || rng() < 0.3)).concat(l.find((a) => a.id !== 'raus')))).id); }
      if (before) { assert.deepEqual(t.state.won, byHand(t.state, before), JSON.stringify([options, before, t.state.hands, t.state.board, t.state.boards])); const pots = new Set(t.state.pots.map((p) => p.pot)); if (pots.size > 1) seen.side += 1; if (t.state.boards) seen.runs += 1; if (t.state.pots.some((p) => p.half === 'tief')) seen.low += 1; if (pots.size > 1 && t.state.boards && t.state.pots.some((p) => p.half === 'tief')) seen.all += 1; }
      while (['fertig', 'still'].includes(t.state.phase) && !t.over) t.act(t.turns()[0], ids(t, t.turns()[0])[0]);
    }
  }
  assert.ok(seen.side > 25 && seen.runs > 25 && seen.low > 25 && seen.all > 4, JSON.stringify(seen));
});

test('Zweimal aufdecken: Der Rest kommt zweimal, jede Reihe entscheidet über die Hälfte', () => {
  const t = rig(newTable(2, { zweimal: 2 }), ['SA CA', 'HK DK'], 'S9 S4 D2 HJ C3 H9 H4 C2 DJ SK', [101, 101]); run(t, 'rauf:101 mit'); settle(t, 'zahlen'); assert.deepEqual(t.state.boards.map(short), ['S9 S4 D2 HJ C3', 'H9 H4 C2 DJ SK']); assert.equal(t.view(0).zones.filter((z) => z.id.startsWith('tisch')).length, 2);
  t.runAuto(); assert.equal(t.view(0).prompt.de, '1. Reihe: Du gewinnst 101 mit einem Paar!'); t.runAuto(); assert.equal(t.view(0).prompt.de, '2. Reihe: {s1} gewinnt 101 mit einem Drilling'); settle(t); assert.deepEqual(t.state.coins, [101, 101]);
  const u = rig(newTable(2, { zweimal: 3 }), ['SA CA', 'HK DK'], 'S9 S4 D2 HJ C3 H5'); run(u, 'mit schieben schieben rauf:4 mit schieben rauf:194 mit'); settle(u, 'zahlen'); assert.deepEqual(u.state.boards.map(short), ['S9 S4 D2 HJ C3', 'S9 S4 D2 HJ H5', `S9 S4 D2 HJ ${short([u.state.boards[2][4]])}`], 'was schon lag, gilt für alle Reihen');
  const v = newTable(8, { zweimal: 3, art: 'royal' }); assert.equal(v.state.stock.length, 24 - 16); run(v, 'rauf:200 mit raus raus raus raus raus raus'); settle(v, 'zahlen'); assert.equal(v.state.boards, null, 'für eine zweite Reihe reichen die Karten nicht');
});

test('Zweimal aufdecken auf Nachfrage: Alle müssen wollen', () => {
  for (const [answers, rows] of [[['ja', 'ja'], 2], [['ja', 'nein'], 1]]) { const t = newTable(2, { zweimal: 'fragen' }); run(t, 'rauf:200 mit'); settle(t); assert.equal(t.state.phase, 'frage'); assert.deepEqual(t.turns(), [0, 1]); answers.forEach((a, s) => t.act(s, a)); settle(t, 'zahlen'); assert.equal((t.state.boards || [t.state.board]).length, rows); }
});

/* ------------------------------------------------------------------ */
/* Spielweisen                                                          */
/* ------------------------------------------------------------------ */
test('Omaha, kurzes Blatt und Royal: Kartenzahl und Blatt stimmen für jede Tischgröße', () => {
  for (let n = 2; n <= 8; n++) for (const [options, own, deck] of [[{ art: 'omaha' }, 4, 52], [{ art: 'omaha', omahakarten: 5 }, 5, 52], [{ art: 'omaha', omahakarten: 6 }, n === 8 ? 5 : 6, 52], [{ art: 'pineapple' }, 3, 52], [{ art: 'kurz' }, 2, 36], [{ art: 'royal' }, 2, n === 8 ? 24 : 20], [{ art: 'ziehen' }, 5, 52]]) {
    const { state } = newTable(n, options); assert.deepEqual(state.hands.map((h) => h.length), Array(n).fill(own), JSON.stringify(options)); assert.equal(new Set([...state.hands.flat(), ...state.stock]).size, deck); assert.ok(state.stock.length >= (options.art === 'ziehen' ? 5 : 5));
  }
});

test('Pineapple: Die dritte Karte geht vor oder nach dem Flop weg, oder sie bleibt und höchstens zwei zählen', () => {
  const t = rig(newTable(3, { art: 'pineapple' }), ['SA SK D2', 'HQ HJ H3', 'C9 D9 C4'], 'S2 S5 S8 DK C5'); run(t, 'mit mit schieben'); assert.equal(t.state.phase, 'weg'); assert.deepEqual(t.turns(), [0, 1, 2]); assert.equal(t.state.board.length, 0); t.act(0, 'weg:D2.0'); assert.ok(!JSON.stringify(t.view(1)).includes('D2.0'), 'niemand sonst sieht sie');
  const rng = makeRng(1); for (let k = 0; k < 20; k++) assert.ok(!game.determinize(t.state, 0, rng).hands.flat().includes('D2.0')); t.act(2, 'weg:C4.0'); t.act(1, 'weg:H3.0'); settle(t); assert.equal(t.state.board.length, 3); assert.deepEqual(t.state.hands.map((h) => h.length), [2, 2, 2]);
  const u = rig(newTable(2, { art: 'pineapple', wegwerfen: 'nach' }), ['SA SK D2', 'HQ HJ H3'], 'S2 S5 S8 DK C5'); run(u, 'mit schieben'); settle(u); assert.equal(u.state.board.length, 3); assert.equal(u.state.phase, 'setzen'); run(u, 'schieben schieben'); assert.equal(u.state.phase, 'weg'); assert.equal(u.state.street, 1);
  const w = rig(newTable(2, { art: 'pineapple', wegwerfen: 'nach', zweimal: 2 }), ['SA SK D2', 'HQ HJ H3'], 'S2 S5 S8 DK C5'); run(w, 'rauf:200 mit'); settle(w); assert.equal(w.state.phase, 'weg', 'auch wer all-in ist, legt weg'); w.act(0, 'weg:D2.0'); w.act(1, 'weg:H3.0'); settle(w, 'zahlen'); assert.equal(w.state.boards.length, 2);
  const j = makeJudge('pineapple', { weg: 'nie' }); assert.equal(kind(j.value(cards('SA SK SQ'), cards('S2 S5 D8 DK C5'))), 2, 'drei eigene Pik und zwei auf dem Tisch sind kein Flush'); assert.equal(kind(j.value(cards('SA SK SQ'), cards('S2 S5 S8 DK C5'))), 5);
});

test('Fünf Karten ziehen: setzen, tauschen, noch einmal setzen, aufdecken', () => {
  const t = rig(newTable(3, { art: 'ziehen' }), ['HQ DQ C7 D4 S2', 'HA HK H9 H5 D3', 'C8 D8 S8 HJ CT'], 'H2 SQ C3 D5 C2 D2'); assert.equal(t.state.board.length, 0); assert.ok(!t.view(0).zones.some((z) => z.id === 'tisch')); run(t, 'mit mit schieben'); assert.equal(t.state.phase, 'tausch'); assert.deepEqual(t.turns(), [1], 'links vom Geber zuerst');
  run(t, 'wahl:D3.0 tauschen'); assert.equal(kind(makeJudge('ziehen', {}).value(t.state.hands[1], [])), 5); assert.deepEqual(t.view(1).zones[1].cards.filter((c) => c.mark).map((c) => c.face), ['H2']); assert.ok(JSON.stringify(t.view(0).seats[1].badges).includes('1 neu')); assert.ok(!JSON.stringify(t.view(0)).includes('D3.0'));
  run(t, 'wahl:HJ.0 wahl:CT.0 tauschen'); run(t, 'wahl:C7.0 wahl:D4.0 wahl:S2.0 wahl:S2.0 wahl:S2.0 tauschen'); assert.deepEqual(t.state.drew, [[3], [1], [2]]); assert.equal(t.state.street, 1); assert.deepEqual(t.turns(), [1]); run(t, 'rauf:6 mit mit'); settle(t); assert.deepEqual(t.state.pots.map((p) => [p.n, p.winners]), [[24, [1]]]);
});

test('Fünf Karten ziehen: höchstens drei, vier nur mit einem Ass. Reicht der Stapel nicht, wird die Ablage gemischt', () => {
  const t = rig(newTable(2, { art: 'ziehen', tausch: 3 }), ['HQ DJ C7 D4 S2', 'HA DK H9 S5 D3'], ''); run(t, 'mit schieben'); run(t, 'wahl:DK.0 wahl:H9.0 wahl:S5.0'); assert.deepEqual(ids(t, 1).filter((x) => x.startsWith('wahl')).length, 4, 'die vierte geht, das Ass nicht'); run(t, 'wahl:D3.0 tauschen'); run(t, 'wahl:DJ.0 wahl:C7.0 wahl:D4.0'); assert.equal(ids(t, 0).filter((x) => x.startsWith('wahl')).length, 3); assert.ok(ids(t, 0).includes('tauschen'));
  const u = newTable(8, { art: 'ziehen', tauschrunden: 3 }); let most = 0; run(u, 'mit mit mit mit mit mit mit schieben'); for (let k = 0; k < 24; k++) { const s = u.turns()[0]; for (const c of u.state.hands[s].slice()) u.act(s, `wahl:${c}`); u.act(s, 'tauschen'); const all = [...u.state.hands.flat(), ...u.state.stock, ...u.state.thrown.flat()]; assert.equal(new Set(all).size, 52); assert.ok(u.state.hands.every((h) => h.length === 5)); most = Math.max(most, u.state.drew[s].length); while (u.state.phase === 'setzen') u.act(u.turns()[0], 'schieben'); } assert.equal(most, 3); settle(u); assert.equal(u.state.phase, 'fertig');
});

test('Fünf Karten ziehen mit festem Limit: Nach dem Tausch gilt das Doppelte', () => { const t = newTable(2, { art: 'ziehen', limit: 'fest' }); assert.deepEqual(raises(t, 0), [4]); run(t, 'mit schieben tauschen tauschen'); assert.deepEqual(raises(t, 1), [4]); const u = newTable(2, { art: 'ziehen', limit: 'fest', tauschrunden: 3 }); run(u, 'mit schieben tauschen tauschen'); assert.deepEqual(raises(u, 1), [2]); });

test('Fünf Karten ziehen, bis einer alles hat: Die Blinds steigen schon ab Blatt 11', () => { const t = newTable(2, { art: 'ziehen', steigen: 0, blaetter: 0 }); const seen = []; for (let k = 1; k <= 19; k++) { seen.push(t.state.big); t.state.coins.fill(300); run(t, 'raus'); settle(t); t.act(t.turns()[0], 'weiter'); } assert.deepEqual([seen[0], seen[9], seen[10], seen[13], seen[14], seen[18]], [2, 2, 4, 4, 6, 10]); });

test('Buben oder besser: Nur wer ein Paar Buben hat, darf eröffnen. Sonst bleibt der Topf, und es gibt neue Karten', () => {
  const t = rig(newTable(3, { art: 'ziehen', oeffnen: 'buben' }), ['HT DT C7 D4 S2', 'HJ DJ H9 S5 D3', 'CA DK C5 S8 H3'], ''); assert.deepEqual(t.state.put, [1, 1, 1], 'alle zahlen, Blinds gibt es nicht'); assert.deepEqual(t.turns(), [1]); assert.ok(raises(t, 1).length); run(t, 'schieben'); assert.deepEqual(ids(t, 2), ['schieben']); assert.match(t.view(2).prompt.de, /Paar Buben/); run(t, 'schieben'); assert.deepEqual(ids(t, 0), ['schieben']); run(t, 'schieben');
  assert.equal(t.state.phase, 'neu'); t.runAuto(); assert.deepEqual(t.state.put, [2, 2, 2]); assert.equal(owned(t.state), 600); assert.deepEqual(t.turns(), [1]);
  const u = rig(newTable(3, { art: 'ziehen', oeffnen: 'buben' }), ['HT DT C7 D4 S2', 'HJ DJ H9 S5 D3', 'CA DK C5 S8 H3'], ''); run(u, 'rauf:4'); assert.deepEqual(ids(u, 2).slice(0, 2), ['raus', 'mit']); assert.ok(raises(u, 2).length, 'danach darf jeder erhöhen');
  let n = 0; const v = newTable(2, { art: 'ziehen', oeffnen: 'buben' }); while (v.state.phase === 'setzen' && n++ < 20) { v.state.hands = [cards('HT DT C7 D4 S2'), cards('C2 D3 H9 S5 D7')]; run(v, 'schieben schieben'); if (v.auto()) v.runAuto(); if (v.state.phase === 'tausch') break; } assert.equal(v.state.tries, 3, 'beim dritten Mal geht es so weiter');
});

test('Der Geber wählt, oder die Spielweisen wechseln reihum', () => {
  const t = newTable(3, { art: 'geber' }); assert.equal(t.state.phase, 'wahl'); assert.deepEqual(t.turns(), [0]); assert.equal(t.legal(0).length, 6); assert.deepEqual(t.state.hands.flat(), []); t.act(0, 'art:omaha'); assert.equal(t.state.hands[1].length, 4); assert.equal(t.view(1).facts[0].value, 'Omaha'); run(t, 'raus raus'); settle(t); t.act(t.turns()[0], 'weiter'); assert.equal(t.state.phase, 'wahl'); assert.deepEqual(t.turns(), [1]);
  const u = newTable(2, { art: 'reihum' }); const seen = []; for (let k = 0; k < 7; k++) { seen.push(u.state.game); run(u, 'raus'); settle(u); u.act(u.turns()[0], 'weiter'); } assert.deepEqual(seen, ['holdem', 'omaha', 'pineapple', 'kurz', 'royal', 'ziehen', 'holdem']);
});

/* ------------------------------------------------------------------ */
/* Einsätze, Kopfgeld, Bedenkzeit                                       */
/* ------------------------------------------------------------------ */
test('Freiwilliger Straddle: gefragt wird vor dem Geben, und der Nächste darf noch einmal verdoppeln', () => {
  const t = newTable(5, { straddle: 'frei' }); assert.equal(t.state.phase, 'blind'); assert.deepEqual(t.turns(), [3]); assert.deepEqual(t.state.hands.flat(), [], 'noch hat niemand Karten'); t.act(3, 'blind:ja'); assert.deepEqual(t.state.bet, [0, 1, 2, 4, 0]); assert.deepEqual(t.turns(), [4]); t.act(4, 'blind:ja'); assert.equal(t.state.level, 8); assert.deepEqual(t.turns(), [0]); t.act(0, 'blind:nein');
  assert.equal(t.state.phase, 'setzen'); assert.ok(t.state.hands.every((h) => h.length === 2)); assert.deepEqual(t.turns(), [0]); assert.equal(Math.min(...raises(t, 0)), 16); run(t, 'mit mit mit mit'); assert.deepEqual(t.turns(), [4], 'wer zuletzt verdoppelt hat, ist als Letzter dran'); assert.equal(ids(t, 4)[0], 'schieben');
  const u = newTable(4, { straddle: 'frei' }); u.act(3, 'blind:nein'); assert.deepEqual(u.state.bet, [0, 1, 2, 0]); assert.deepEqual(u.turns(), [3]); assert.equal(newTable(2, { straddle: 'frei' }).state.phase, 'setzen'); const v = newTable(3, { straddle: 'frei' }); v.act(0, 'blind:ja'); assert.equal(v.state.phase, 'setzen', 'wer schon einen Blind gezahlt hat, wird nicht gefragt'); assert.deepEqual(v.turns(), [1]);
});

test('Kopfgeld: Wer jemandem die letzte Münze abnimmt, bekommt es. Zusammen bleibt alles gleich', () => {
  const t = rig(newTable(3, { kopfgeld: 10 }), ['SA SK', 'HQ DQ', 'C9 D9'], 'SQ SJ ST D4 C3', [180, 60, 100]); assert.deepEqual(t.state.heads, [20, 20, 20]); run(t, 'rauf:100 mit mit'); settle(t); assert.deepEqual(t.state.heads, [20, 0, 0]); assert.deepEqual(t.state.coins, [260 + 80 + 40, 0, 0]); assert.match(t.view(0).tip.de, /Du bekommst 20 Kopfgeld für \{s1\}/);
  t.act(0, 'weiter'); t.act(1, 'weiter'); t.act(2, 'weiter'); assert.ok(t.over); assert.equal(t.result.points[0], 380 + 20 - 200, 'das eigene Kopfgeld kommt zurück');
  const side = rig(newTable(3, { kopfgeld: 25 }), ['SA SK', 'C9 D9', 'HQ DQ'], 'SQ SJ ST D4 C3', [40, 150, 150]); run(side, 'rauf:40 rauf:150 mit'); settle(side); assert.deepEqual(side.state.coins, [120, 0, 220 + 50], 'Sitz 1 hat den Nebentopf an Sitz 2 verloren, also gehört Sitz 2 das Kopfgeld');
  const tie = rig(newTable(3, { kopfgeld: 'steigend' }), ['SA H2', 'DA C2', 'H9 D9'], 'SK DK HQ SJ DT', [150, 150, 150]); run(tie, 'rauf:150 mit mit'); settle(tie); assert.deepEqual(tie.state.coins, [225 + 12, 225 + 13, 0], 'die Hälfte bar, geteilt'); assert.deepEqual(tie.state.heads, [50 + 12, 50 + 13, 0], 'die andere Hälfte auf den eigenen Kopf');
  const buy = rig(newTable(2, { kopfgeld: 10, nachkauf: 1 }), ['SA SK', 'HQ HJ'], 'SQ SJ ST D3 D4'); run(buy, 'rauf:180 mit'); settle(buy); buy.act(1, 'kaufen'); assert.deepEqual([buy.state.coins[1], buy.state.heads[1]], [180, 20]); assert.equal(owned(buy.state), 600);
});

test('Bedenkzeit: Der Tisch schiebt, steigt aus oder tauscht, was gewählt ist', () => {
  const at = (t, s) => game.limit(t.state, s); const t = newTable(2, { zeit: 30 }); assert.deepEqual([at(t, 0).ms, at(t, 0).id, at(t, 1)], [30000, 'raus', null]); const { key } = at(t, 0); run(t, 'mit'); assert.equal(at(t, 1).id, 'schieben'); assert.notEqual(at(t, 1).key, key); assert.equal(at(newTable(2, {}), 0), null);
  const d = newTable(2, { zeit: 15, art: 'ziehen' }); run(d, 'mit schieben'); const before = at(d, 1).key; d.act(1, `wahl:${d.state.hands[1][0]}`); assert.equal(at(d, 1).key, before, 'Auswählen schenkt keine Zeit'); assert.equal(at(d, 1).id, 'tauschen'); const p = newTable(2, { zeit: 15, art: 'pineapple' }); run(p, 'mit schieben'); assert.ok(ids(p, 0).includes(at(p, 0).id)); assert.ok(ids(p, 1).includes(at(p, 1).id));
});

test('Bedenkzeit gegen die KI: Der Zug geschieht von selbst, und im Menü steht die Uhr still', async () => {
  const t = newTable(2, { zeit: 15 }); t.state.zeit = 0.12; const seen = []; let last = 0; const r = new Runner({ table: t, seats: [{ kind: 'human' }, { kind: 'human' }], pace: 0, onUpdate: () => { seen.push([t.state.phase, r.deadline(0)?.ms ?? null]); last = Date.now(); } }); const wait = (ms) => new Promise((f) => { setTimeout(f, ms); });
  const begin = Date.now(); r.start(); assert.equal(r.deadline(0).ms, 120); r.halt(true); await wait(260); assert.equal(t.state.folded[0], false, 'angehalten'); r.halt(false); while (!t.state.folded[0] && Date.now() - begin < 4000) await wait(10); assert.equal(t.state.folded[0], true); assert.ok(last - begin >= 370, `${last - begin} ms`); r.stop(); assert.ok(seen.length > 1);
});

/* ------------------------------------------------------------------ */
/* Alte Spielstände, Mischungen, KI                                     */
/* ------------------------------------------------------------------ */
test('Alte Spielstände ohne die neuen Felder laufen weiter', () => {
  const t = newTable(3); run(t, 'mit mit'); for (const k of ['art', 'game', 'rules', 'zeit', 'kopf', 'boards', 'thrown', 'drew', 'neu', 'wahl', 'hunted', 'jacks', 'tries', 'asked']) delete t.state[k]; for (const k of Object.keys(t.options)) if (!['guthaben', 'blaetter', 'nachkauf', 'limit', 'steigen', 'ante', 'straddle', 'bombe', 'siebenzwei', 'zeigen', 'rest'].includes(k)) delete t.options[k]; t.state.straddle = true; t.state.total = 20;
  const again = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), { game, manifest }); const rng = makeRng(2); play(again, (x, s) => think(x, s, brain, 1 + (s % 3), rng), (x) => { for (let s = -1; s < 3; s++) assert.ok(!/undefined|NaN/.test(JSON.stringify(x.view(s)))); }); assert.equal(kit.sum(again.result.points), 0);
});

test('Gedachte Verteilungen kennen eigene weggelegte Karten und verraten nichts', () => {
  const rng = makeRng(6); for (const art of ['ziehen', 'pineapple', 'omaha']) for (let k = 0; k < 5; k++) { const t = newTable(4, { art, blaetter: 20, tauschrunden: 2, joker: k % 3, tief: 'acht' }, { seed: k + 1 }); let n = 0; play(t, (x, s) => { const l = x.legal(s).filter((a) => a.id !== 'gehen'); const few = l.filter((a) => !a.scale); return rng.pick(few.length && rng() < 0.9 ? few : l).id; }, (x) => {
    assert.equal(owned(x.state), 800); if (n++ % 11) return; for (let s = -1; s < 4; s++) { const o = game.determinize(clone(x.state), s, rng); assert.deepEqual(game.view(o, s), game.view(x.state, s)); if (s >= 0) { assert.deepEqual(game.legal(o, s), game.legal(x.state, s)); for (const c of x.state.thrown[s]) assert.ok(!o.hands.flat().includes(c) && !o.stock.includes(c)); } const v = JSON.stringify(game.view(x.state, s)); x.state.hands.forEach((h, i) => { if (i !== s && !x.state.open[i]) for (const c of h) assert.ok(!v.includes(c)); }); }
  }); }
});

test('KI: tauscht und legt weg, was am wenigsten hilft', () => {
  const j = makeJudge('ziehen', {}); const out = (text, judge = j, most = 5) => habit(judge, cards(text).map(code), most).length; assert.equal(out('HQ DQ C7 D4 S2'), 3); assert.equal(out('HQ DQ C7 D7 S2'), 1); assert.equal(out('HQ DQ CQ D7 S2'), 2); assert.equal(out('H2 H9 H4 HJ HK'), 0); assert.equal(out('H2 H9 H4 HJ SK'), 1); assert.equal(out('H8 D9 CT SJ S2'), 1); assert.equal(out('HA D9 C6 S4 S2'), 4); assert.equal(out('HA D9 C6 S4 S2', j, 3), 3);
  const pick = (options, hand, level) => { const t = newTable(3, { art: 'ziehen', ...options }); rig(t, [hand, '', '']); run(t, 'mit mit schieben'); for (const s of [1, 2]) { for (const c of t.state.hands[s].slice(2)) t.act(s, `wahl:${c}`); t.act(s, 'tauschen'); } const got = []; for (let k = 0; k < 7; k++) { const id = think(t, 0, brain, level, makeRng(1)); if (id === 'tauschen') break; got.push(id.slice(5, 7)); t.act(0, id); } return got.sort().join(' '); };
  for (const level of [2, 3]) { assert.equal(pick({}, 'HQ DQ C7 D4 S2', level), 'C7 D4 S2'); assert.equal(pick({}, 'H2 H9 H4 HJ HK', level), ''); assert.equal(pick({}, 'HQ DQ C7 D7 S2', level), 'S2'); assert.equal(pick({ tief: 'nur' }, 'HA D2 C4 S7 SK', level), 'SK'); assert.equal(pick({ joker: 1 }, 'X1 HQ D7 C4 S2', level).includes('X1'), false); }
  for (const level of [2, 3]) { const t = rig(newTable(2, { art: 'pineapple' }), ['SA HA D7', 'HQ HJ H3']); run(t, 'mit schieben'); assert.equal(think(t, 0, brain, level), 'weg:D7.0'); }
});

test('KI: kennt die Regeln der Spielweise und lässt sich nicht täuschen', () => {
  const bet = (options, own, board, level) => { const t = rig(newTable(2, options), [own, ''], board); run(t, 'mit schieben'); if (t.state.phase === 'weg') { t.act(0, ids(t, 0)[2]); t.act(1, ids(t, 1)[0]); } settle(t); run(t, 'rauf:198'); return think(t, 0, brain, level); };
  for (const level of [2, 3]) {
    assert.equal(bet({ art: 'omaha' }, 'SA H9 D7 C3', 'S2 S5 SJ SK D8', level), 'raus', 'ein einzelnes Pik ist bei Omaha kein Flush'); assert.equal(bet({ art: 'omaha' }, 'SA SQ D7 C3', 'S2 S5 SJ SK D8', level), 'mit');
    assert.equal(bet({ art: 'kurz' }, 'SA SQ', 'S7 S9 SJ D8 C6', level), 'mit'); assert.equal(bet({ tief: 'nur' }, 'HK DK', 'CK H9 S9 D2 C3', level), 'raus', 'hohe Karten sind hier wertlos'); assert.equal(bet({ tief: 'nur' }, 'HA D2', 'C3 H4 S5 DK CK', level), 'mit'); assert.equal(bet({ joker: 1 }, 'X1 DK', 'CK HK S9 D2 C3', level), 'mit');
  }
  for (const seat of [3]) for (let seed = 1; seed < 12; seed++) { const t = newTable(5, { straddle: 'frei' }, { seed }); assert.equal(think(t, seat, brain, 3, makeRng(1)), 'blind:nein', 'Stufe 3 setzt nicht blind'); }
});

test('KI: spielt jede Spielweise auf allen Stufen zu Ende, gleiche Lage ergibt gleichen Zug', () => {
  const rng = makeRng(5); const warn = console.warn; const trouble = []; console.warn = (...a) => trouble.push(a.map(String).join(' ')); const other = makeBrain(kit); let n = 0;
  try {
    for (let k = 0; k < 16; k++) { const options = { blaetter: 20 }; for (const o of manifest.options) if (o.id !== 'blaetter') options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; options.art = ['omaha', 'pineapple', 'kurz', 'royal', 'ziehen', 'geber', 'reihum', 'holdem'][k % 8]; options.steigen = 5;
      play(newTable(2 + (k % 7), options, { seed: 40 + k }), (t, s) => { const level = 1 + ((s + k) % 3); const id = think(t, s, brain, level, rng); if (!['fertig', 'still'].includes(t.state.phase) && n % 5 === 0) { const why = game.explain(clone(t.state), s, id); assert.ok(why?.de && why.en && !/undefined|NaN/.test(why.de + why.en), id); } if (n++ % 23 === 0 && !['fertig', 'still', 'frage'].includes(t.state.phase)) { const x = Object.assign(Object.create(Table.prototype), t, { state: game.determinize(clone(t.state), s, rng) }); assert.equal(think(x, s, other, level, makeRng(99)), id, `${t.state.game} ${t.state.phase}`); } return id; }, () => {}, 90); }
  } finally { console.warn = warn; }
  assert.deepEqual(trouble, []); assert.ok(n > 500, String(n));
});
