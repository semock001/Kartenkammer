/*
 * KI für Oh Hell. Sie sucht mit vielen gedachten Verteilungen (Monte-Carlo-Baumsuche): Vor jedem Durchgang
 * wandern verdeckte Karten zwischen den anderen und dem Stapel hin und her. Verteilungen, die zu den Ansagen
 * passen, bleiben eher liegen. Den Rest spielt sie nach Faustregeln zu Ende, in denen jeder seine Zahl treffen will.
 * Beim Ansagen spielt sie jede denkbare Zahl in denselben Verteilungen durch.
 *
 * Was eine Karte wert ist, schätzt sie nicht, sie misst es: Vor jeder Runde spielt sie ein paar hundert zufällige
 * Blätter durch und merkt sich, wie oft jede Karte ihren Stich macht (chances). Das passt für jede Spielerzahl und Hausregel.
 *
 * Karten sind Zahlen: Farbe × 20 + Höhe, Farben C S H D und als fünfte die Joker, wenn es keine Trumpffarbe gibt. Eine Hand sind fünf Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CSHDX'; const W = 20; const Q = 5; const K = Q * W; const now = () => performance.now();
  const G = Uint8Array.from({ length: K }, (_, c) => (c / W) | 0); const H = Uint8Array.from({ length: K }, (_, c) => c % W);
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x); const below = (h) => (1 << h) - 1; const above = (h) => ~((2 << h) - 1);

  /* ---------------------------------------------------------- Lage */
  function world(state, me, game) {
    const n = state.hands.length; const num = (id) => SUITS.indexOf(game.group(state, id)) * W + game.height(state, id); const name = []; const base = new Int32Array(n * Q); const all = new Int32Array(Q); const blind = !state.seen && state.art !== '';
    const code = (id) => { const c = num(id); name[c] = id; return c; };
    state.hands.forEach((h, i) => h.forEach((id) => { const c = code(id); base[i * Q + G[c]] |= 1 << H[c]; all[G[c]] |= 1 << H[c]; })); const rest = state.rest.map(code); for (const c of rest) all[G[c]] |= 1 << H[c];
    const range = (i) => [...SUITS].map((g) => { const l = state.lim[i][g]; return !l ? -1 : l[0] > l[1] ? 0 : below(Math.min(l[1], 25) + 1) & ~below(l[0]); });
    const slots = []; for (let i = 0; i < n; i++) if (i === me ? blind : state.art !== 'stirn') slots.push({ i, may: range(i), cards: state.hands[i].map(code) }); if (rest.length) slots.push({ i: -1, may: [-1, -1, -1, -1, -1], cards: rest });
    const T = state.trump ? SUITS.indexOf(state.trump) : -1; const open = state.rules.trumpf === 'ansage' && !state.ohne && ['reizen', 'zeigen', 'trumpf'].includes(state.phase);
    const pay = new Float64Array((state.k + 1) * (state.k + 1)); for (let b = 0; b <= state.k; b++) for (let t = 0; t <= state.k; t++) pay[b * (state.k + 1) + t] = game.points(state.rules, b, t, state.k);
    return { n, me, name, rules: state.rules, k: state.k, base, all, slots, T, open, pay, turn: state.turn, count: state.count, broken: state.broken, bid: state.bids.map((b) => (b === null ? -1 : b)), tricks: state.tricks.slice(), trick: state.trick.map((t) => ({ seat: t.seat, c: num(t.card) })), was: state.played.map((l) => l.map(num)), dealer: state.dealer, worth: null, fit: state.bids.map((b, i) => b !== null && i !== me && state.art === '' && state.rules.trumpf !== 'ansage') };
  }
  /** Passt das Blatt eines anderen zu seiner Ansage? */
  function fit(w, i) { let v = 0; for (let s = 0; s < Q; s++) for (let x = w.base[i * Q + s]; x; x &= x - 1) v += w.worth[s * W + low(x)]; const d = v + w.gone[i] - w.bid[i]; return -0.9 * d * d; }
  /** Lässt verdeckte Karten wandern. Was ein Sitz nicht haben kann, bekommt er nie. */
  function mix(w, steps, rng) {
    const { slots, base } = w; const m = slots.length; if (m < 2) return; const move = (i, c, d) => { if (i >= 0) { base[i * Q + G[c]] ^= 1 << H[c]; base[i * Q + G[d]] ^= 1 << H[d]; } };
    for (let k = 0; k < steps; k++) {
      const a = slots[(rng() * m) | 0]; const b = slots[(rng() * m) | 0]; if (a === b) continue; const p = (rng() * a.cards.length) | 0; const q = (rng() * b.cards.length) | 0; const c = a.cards[p]; const d = b.cards[q]; if (c === undefined || d === undefined) continue;
      if (!(b.may[G[c]] >> H[c] & 1) || !(a.may[G[d]] >> H[d] & 1)) continue; const fa = w.worth && a.i >= 0 && w.fit[a.i]; const fb = w.worth && b.i >= 0 && w.fit[b.i]; const old = (fa ? fit(w, a.i) : 0) + (fb ? fit(w, b.i) : 0); move(a.i, c, d); move(b.i, c, d);
      if (fa || fb) { const v = (fa ? fit(w, a.i) : 0) + (fb ? fit(w, b.i) : 0) - old; if (v < 0 && rng() > Math.exp(v)) { move(a.i, c, d); move(b.i, c, d); continue; } } a.cards[p] = d; b.cards[q] = c;
    }
  }

  /* ---------------------------------------------------------- Durchgang */
  const L = new Int32Array(Q);
  const fresh = (w) => ({ w, n: w.n, hand: new Int32Array(w.n * Q), all: new Int32Array(Q), tricks: new Int32Array(w.n), bid: new Int32Array(w.n), val: new Float64Array(w.n) });
  function load(w, g) {
    g.hand.set(w.base); g.all.set(w.all); g.T = w.T; g.turn = w.turn; g.count = w.count; g.broken = w.broken; g.led = -1; g.played = 0; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; for (let i = 0; i < w.n; i++) { g.tricks[i] = w.tricks[i]; g.bid[i] = w.bid[i]; }
    for (const { seat, c } of w.trick) { if (g.led < 0) g.led = G[c]; if (g.holder < 0 || beat(g, G[c], H[c])) { g.bestG = G[c]; g.bestH = H[c]; g.holder = seat; } g.played += 1; }
  }
  /** Schlägt diese Karte die bisher höchste? Trumpf vor allem anderen, Joker ganz oben. */
  const beat = (g, s, h) => (s === g.bestG ? h > g.bestH : s === 4 || (s === g.T && g.bestG !== 4));
  /** Erlaubte Karten von g.turn, je Farbe ein Bitmuster in L. Dieselben Regeln wie playable() in game.js. */
  function moves(g) {
    const b = g.turn * Q; const { hand, led, T, w } = g; const { rules } = w; for (let s = 0; s < Q; s++) L[s] = hand[b + s]; const isT = (s) => s === 4 || s === T;
    if (led < 0) { if (rules.gesperrt && !g.broken) { let plain = 0; for (let s = 0; s < 4; s++) if (s !== T) plain |= hand[b + s]; if (plain) { L[4] = 0; if (T >= 0) L[T] = 0; } } return; }
    if (hand[b + led]) { for (let s = 0; s < Q; s++) if (s !== led) L[s] = 0; return; }
    if (rules.zwang === 'frei' || isT(led)) return; const t = T >= 0 ? T : 4; if (!hand[b + t]) return; for (let s = 0; s < Q; s++) if (s !== t) L[s] = 0;
    if (rules.zwang === 'ueber') { const over = g.bestG === t ? hand[b + t] & above(g.bestH) : hand[b + t]; if (over) L[t] = over; }
  }
  function play(g, c) {
    const p = g.turn; const s = G[c]; const h = H[c]; g.hand[p * Q + s] &= ~(1 << h); g.all[s] &= ~(1 << h);
    if (g.led < 0) { g.led = s; g.bestG = s; g.bestH = h; g.holder = p; } else if (beat(g, s, h)) { g.bestG = s; g.bestH = h; g.holder = p; }
    if (s === 4 || s === g.T) g.broken = true; g.played += 1; if (g.played < g.n) { g.turn = p + 1 === g.n ? 0 : p + 1; return; }
    g.tricks[g.holder] += 1; g.count += 1; g.played = 0; g.led = -1; g.bestH = -1; g.turn = g.holder; g.holder = -1; if (g.count >= g.w.k) finish(g);
  }
  /** Jeder will vor allem selbst treffen, ein bisschen auch, dass die anderen danebenliegen. */
  function finish(g) {
    g.done = true; const { w, val, n } = g; const m = w.k + 1; let sum = 0; for (let i = 0; i < n; i++) { const b = g.bid[i]; const v = b < 0 ? 0 : w.pay[b * m + g.tricks[i]] - 0.15 * Math.abs(b - g.tricks[i]); val[i] = v; sum += v; }
    for (let i = 0; i < n; i++) val[i] = (val[i] - 0.6 * (sum - val[i]) / (n - 1)) / w.unit;
  }

  /* ---------------------------------------------------------- Faustregeln */
  /** Eine vernünftige Karte für g.turn. free: Jeder nimmt, was er kriegen kann (nur zum Messen). */
  function habit(g, rng, free = false) {
    moves(g); let only = -1; let many = 0; for (let s = 0; s < Q; s++) if (L[s]) { many += count(L[s]); only = s * W + low(L[s]); } if (many === 1) return only;
    const { hand, all, led, w } = g; const p = g.turn; const b = p * Q; const rem = w.k - g.count; const left = free ? 1 : g.bid[p] - g.tricks[p]; const want = free || left > 0 || (left < 0 && rng() < 0.5); const must = !free && left >= rem; const later = g.n - 1 - g.played; const { T } = g;
    if (led < 0) {
      let best = -1; let v = -1e9;
      for (let s = 0; s < Q; s++) for (let x = L[s]; x; x &= x - 1) {
        const h = low(x); if (x & (x - 1) && h !== low(L[s])) continue;                                        // nur die kleinste und die größte je Farbe
        const others = all[s] & ~hand[b + s]; const up = count(others & above(h)); const o = count(others); const trump = s === T || s === 4; const len = count(hand[b + s]); let y = rng() * 1.4;
        if (want) y += up ? -up * 1.1 + (len < 3 && !trump ? 1 : 0) - (trump ? 1 : 0) : trump ? 3 : o >= g.n - 1 ? 3.4 : 1.6; else y += Math.min(up, 6) * 0.9 - (up ? 0 : 5) - (trump ? 1.5 : 0) + (len < 3 ? 0.7 : 0) - (o ? 0 : 3); if (must && !up) y += 3;
        if (y > v) { v = y; best = s * W + h; }
      }
      return best;
    }
    const x = L[led];
    if (x && hand[b + led]) {
      const at = led * W; const mine = beat(g, led, high(x)); const over = !mine ? 0 : g.bestG === led ? x & above(g.bestH) : x; const under = x & ~over; const others = all[led] & ~hand[b + led];
      if (want) { if (!over) return at + low(x); if (!later) return at + low(over); const top = high(over); const up = count(others & above(top)); if (!up || must) return at + top; return at + (rng() < 1 / (1 + up * later * 0.45) ? top : under ? low(under) : low(x)); }
      if (under) return at + high(under); return at + (later ? low(x) : high(x));
    }
    let beaters = 0; let bs = -1; for (const s of [T, 4]) if (s >= 0 && L[s]) { const o = s === g.bestG ? L[s] & above(g.bestH) : beat(g, s, 0) ? L[s] : 0; if (o && bs < 0) { beaters = o; bs = s; } }
    if (want && beaters) return bs * W + (later && rng() < 0.3 ? high(beaters) : low(beaters));
    // abwerfen: Wer noch Stiche braucht, trennt sich von Kleinem, sonst vom Gefährlichsten
    let best = -1; let v = -1e9;
    for (let s = 0; s < Q; s++) { if (!L[s]) continue; const trump = s === T || s === 4; for (let y = L[s]; y; y &= y - 1) { const h = low(y); const wins = beat(g, s, h); const o = all[s] & ~hand[b + s]; const strong = count(o & below(h)) - count(o & above(h)) + (trump ? 9 : 0); let z = rng() * 1.5; if (want) z -= strong * 0.5 + (wins ? 0 : trump ? 3 : 0) + count(hand[b + s]) * 0.3; else z += wins ? -12 : strong * 0.5 + (count(hand[b + s]) === 1 ? 1 : 0); if (z > v) { v = z; best = s * W + h; } } }
    return best;
  }

  /* ---------------------------------------------------------- Messen */
  const memo = new Map();
  /** Wie oft macht jede Karte in so einer Runde ihren Stich, wenn alle nehmen, was sie kriegen? Gemessen an zufälligen Blättern. */
  function chances(w, state, rng, most) {
    const key = [w.n, w.k, w.T, state.up, state.rest.length, w.rules.zwang, w.rules.gesperrt].join(); if (memo.has(key)) return memo.get(key); const win = new Float64Array(K); const had = new Float64Array(K).fill(0.02);
    const deck = []; const every = new Int32Array(Q); w.name.forEach((_, c) => deck.push(c)); for (const l of w.was) for (const c of l) if (!deck.includes(c)) deck.push(c); for (const { c } of w.trick) if (!deck.includes(c)) deck.push(c); for (const c of deck) every[G[c]] |= 1 << H[c];
    const v = { ...w, trick: [], base: new Int32Array(w.n * Q), all: every, count: 0, broken: false, tricks: w.tricks.map(() => 0), turn: 0, unit: 1 }; const g = fresh(v); const need = w.n * w.k; const from = new Int32Array(w.n);
    for (let r = 0; r < most; r++) {
      for (let i = 0; i < need; i++) { const j = i + ((rng() * (deck.length - i)) | 0); const t = deck[i]; deck[i] = deck[j]; deck[j] = t; } v.base.fill(0); for (let i = 0; i < need; i++) v.base[(i % w.n) * Q + G[deck[i]]] |= 1 << H[deck[i]]; load(v, g); if (w.open) g.T = (rng() * 4) | 0;
      while (!g.done) { const c = habit(g, rng, true); from[g.turn] = c; had[c] += 1; const before = g.count; play(g, c); if (g.count > before) win[from[g.turn]] += 1; }
    }
    // Gleiche Farben glätten: Bis auf den Trumpf sind alle gleich viel wert, das macht die Messung ruhiger
    const out = new Float64Array(K); for (let h = 0; h < W; h++) { let a = 0; let b = 0; for (let s = 0; s < 4; s++) if (s !== w.T) { a += win[s * W + h]; b += had[s * W + h]; } for (let s = 0; s < 4; s++) out[s * W + h] = s === w.T ? win[s * W + h] / had[s * W + h] : a / b; out[4 * W + h] = win[4 * W + h] / had[4 * W + h]; }
    // Glatt steigend, damit Zufall keine Neun über eine Zehn stellt
    for (let s = 0; s < Q; s++) { let m = 0; for (let h = 0; h < W; h++) { m = Math.max(m * 0.97, out[s * W + h]); if (every[s] >> h & 1) out[s * W + h] = m; } }
    if (memo.size > 40) memo.clear(); memo.set(key, out); return out;
  }
  function ready(w, state, rng, most = 260) { w.unit = Math.max(8, w.pay[0] - Math.min(0, w.pay[1]) + 2); w.worth = chances(w, state, rng, most); w.gone = w.was.map((l) => l.reduce((a, c) => a + w.worth[c], 0)); }
  const guess = (w, i) => { let v = 0; for (let s = 0; s < Q; s++) for (let x = w.base[i * Q + s]; x; x &= x - 1) v += w.worth[s * W + low(x)]; return v; };
  /** Stärkste Farbe eines Blatts: Darin hätte es am liebsten Trumpf. */
  const longest = (m, at) => { let best = 0; let v = -1; for (let s = 0; s < 4; s++) { const x = m[at + s]; const y = count(x) * 5 + (x ? high(x) : 0) + count(x & 0x1e00) * 2; if (y > v) { v = y; best = s; } } return best; };

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 24000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * K); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * K); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
  /** Von Karten, die gleich viel wert sind (dazwischen liegt nichts Fremdes), bleibt nur die kleinste. */
  function thin(g, s) { const own = g.hand[g.turn * Q + s]; let others = g.all[s] & ~own; if (g.led >= 0 && g.bestG === s) others |= 1 << g.bestH; let out = 0; let last = -1; for (let x = L[s]; x; x &= x - 1) { const h = low(x); if (last < 0 || others & below(h) & above(last)) out |= 1 << h; last = h; } return out; }
  function search(w, rng, { rounds, ms, steps = 7 }) {
    reset(); const g = fresh(w); const path = []; const actor = []; const stop = now() + ms; mix(w, 30, rng);
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && now() > stop) break; mix(w, steps, rng); load(w, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { play(g, habit(g, rng)); continue; } moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0;
        for (let s = 0; s < Q; s++) for (let x = L[s] && thin(g, s); x; x &= x - 1) { const c = s * W + low(x); const k = kids[node * K + c]; let v; if (!k) v = 50 + rng(); else { could[k] += 1; v = won[k] / seen[k] + 0.45 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); } if (v > score) { score = v; best = c; kid = k; } }
        if (!kid) { kid = used++; kids[node * K + best] = kid; could[kid] = 1; grown = true; } path.push(kid); actor.push(p); node = kid; play(g, best);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[actor[i]]; }
    }
    const list = []; for (let c = 0; c < K; c++) { const k = kids[c]; if (k && seen[k]) list.push({ c, n: seen[k], mean: won[k] / seen[k] }); } return list.sort((a, b) => b.n - a.n);
  }

  /* ---------------------------------------------------------- Ansagen */
  /** Spielt jede Zahl aus list (oder jeden Trumpf) in denselben Verteilungen durch. */
  function trial(w, state, list, rng, ms, most, what = 'bid') {
    const g = fresh(w); const { me, n, k: size } = w; const sum = list.map(() => 0); const stop = now() + ms; const order = Array.from({ length: n }, (_, i) => (state.dealer + 1 + i) % n); const secret = state.rules.ansage === 'gleich'; let k = 0; mix(w, 40, rng);
    for (; k < most && (k < 12 || now() < stop); k++) {
      mix(w, 9, rng); const seed = (rng() * 2 ** 31) | 0; const wobble = order.map(() => rng() * 0.8 - 0.55);
      list.forEach((x, j) => {
        const dice = kit.makeRng(seed); load(w, g); if (what === 'bid') g.bid[me] = x;
        order.forEach((i, at) => { if (i === me || (g.bid[i] >= 0 && !secret)) return; g.bid[i] = Math.max(0, Math.min(size, Math.round(guess(w, i) + wobble[at]))); });
        let top = order[0]; for (const i of order) if (g.bid[i] > g.bid[top]) top = i; if (w.open) g.T = what === 'trumpf' ? x : longest(w.base, top * Q); g.turn = w.rules.erster === 'hoch' ? top : w.rules.erster === 'geber' ? state.dealer : order[0]; while (!g.done) play(g, habit(g, dice)); sum[j] += g.val[me];
      });
    }
    return list.map((x, j) => ({ x, v: sum[j] / k })).sort((a, b) => b.v - a.v);
  }

  const SKILL = { 1: { bid: 10, bidMs: 15 }, 2: { rounds: 60, ms: 60, bid: 24, bidMs: 40 }, 3: { rounds: 9000, ms: 110, bid: 1200, bidMs: 110 } };
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id; const state = sample(); const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.85, bidMs: ms * 0.85, rounds: 60000, bid: 9000, deals: 9000 } : SKILL[level] || SKILL[2]; const w = world(state, seat, game); ready(w, state, rng, level > 1 ? 260 : 60); if (level < 3) w.fit.fill(false);   // aus fremden Ansagen auf die Blätter zu schließen, kann nur die stärkste Stufe
      const can = (id) => legal.some((a) => a.id === id);
      if (state.phase === 'trumpf') { const r = trial(w, state, [0, 1, 2, 3, -1], rng, skill.bidMs, skill.bid, 'trumpf')[0].x; return `trumpf:${r < 0 ? 'N' : SUITS[r]}`; }
      if (state.phase === 'reizen') {
        const list = legal.map((a) => Number(a.id.slice(4))); const mine = !state.seen ? state.k / w.n : guess(w, seat) + (w.open ? 0.4 : 0); if (level === 1) { const x = Math.round(mine + (rng() - 0.5) * 2.2); return `bid:${list.reduce((a, y) => (Math.abs(y - x) < Math.abs(a - x) ? y : a))}`; }
        const near = list.filter((x) => Math.abs(x - mine) <= 2.1); return `bid:${trial(w, state, near.length ? near : list, rng, skill.bidMs, skill.bid)[0].x}`;
      }
      const id = (c) => `play:${w.name[c]}`; if (level === 1) { if (rng() < 0.15) return rng.pick(legal).id; const g = fresh(w); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { SKILL, W, world, ready, fresh, load, moves, play, habit, mix, guess, search, trial, L },
  };
};
