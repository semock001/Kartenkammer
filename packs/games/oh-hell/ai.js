/*
 * KI für Oh Hell. Sie sucht mit vielen gedachten Verteilungen (Monte-Carlo-Baumsuche): Vor jedem Durchgang
 * wandern verdeckte Karten zwischen den anderen und dem Stapel hin und her. Verteilungen, die zu den Ansagen
 * passen, bleiben eher liegen. Den Rest spielt sie nach Faustregeln zu Ende, in denen jeder seine Zahl treffen will.
 * Beim Ansagen spielt sie jede denkbare Zahl in denselben Verteilungen durch.
 *
 * Stufe 4 („Profi“) hat eine gelernte Spielweise (gauge): eine Tabelle, die jede Karte nach dem bewertet, was der Sitz sieht. Damit
 * spielen alle in den gedachten Partien, auch beim Ansagen. Damit prüft sie, welche Verteilungen zu Ansagen und gelegten Karten passen
 * (guesses), und sucht weiter (deep): Jede erlaubte Karte bekommt dieselben Verteilungen, das macht den Vergleich ruhig.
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
    return { n, me, name, rules: state.rules, k: state.k, base, all, slots, T, open, pay, turn: state.turn, count: state.count, broken: state.broken, bid: state.bids.map((b) => (b === null ? -1 : b)), tricks: state.tricks.slice(), trick: state.trick.map((t) => ({ seat: t.seat, c: num(t.card) })), was: state.played.map((l) => l.map(num)), dealer: state.dealer, worth: null, log: null, none: Int32Array.from({ length: n }, (_, i) => [...SUITS].reduce((x, g, k) => { const l = state.lim[i][g]; return x | (l && l[0] > l[1] ? 1 << k : 0); }, 0)), fit: state.bids.map((b, i) => b !== null && i !== me && state.art === '' && state.rules.trumpf !== 'ansage') };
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
  const fresh = (w) => ({ w, n: w.n, hand: new Int32Array(w.n * Q), all: new Int32Array(Q), tricks: new Int32Array(w.n), bid: new Int32Array(w.n), val: new Float64Array(w.n), none: new Int32Array(w.n) });
  function load(w, g) {
    g.hand.set(w.base); g.all.set(w.all); g.T = w.T; g.turn = w.turn; g.count = w.count; g.broken = w.broken; g.led = -1; g.played = 0; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; for (let i = 0; i < w.n; i++) { g.tricks[i] = w.tricks[i]; g.bid[i] = w.bid[i]; g.none[i] = w.none[i]; }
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
    if (g.led < 0) { g.led = s; g.bestG = s; g.bestH = h; g.holder = p; } else { if (s !== g.led) g.none[p] |= 1 << g.led; if (beat(g, s, h)) { g.bestG = s; g.bestH = h; g.holder = p; } }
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
  function reset() { if (!kids) { kids = new Int32Array(SIZE * K); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); paid = new Float64Array(SIZE * 8); } paid.fill(0, 0, used * 8); kids.fill(0, 0, used * K); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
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

  /* ---------------------------------------------------------- Gelernte Spielweise (Stufe 4) */
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle: je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend
   * Partien der Suche gegen sich selbst. Damit spielen alle in den gedachten Partien, und damit prüft Stufe 4, ob ein Blatt zu dem passt, was sein Besitzer gelegt hat.
   */
  const GELERNT = [0.058928, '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'];
  let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; };

  const A1 = room(20 * 2 * 6 * 3); const A2 = room(2 * 6 * 6 * 3 * 3); const A3 = room(13 * 2 * 3 * 4); const A4 = room(10 * 4 * 2 * 3 * 2); const A5 = room(3 * 20 * 2 * 3); const A6 = room(3 * 2 * 4 * 3 * 3); const A7 = room(6 * 6 * 3 * 2);
  const F1 = room(4 * 6 * 20); const F2 = room(4 * 6 * 6 * 2 * 3); const F3 = room(13 * 6 * 2 * 3); const F4 = room(13 * 13 * 4 * 3); const F5 = room(6 * 5 * 20); const F6 = room(3 * 6 * 3 * 4); const F7 = room(2 * 6 * 3 * 4);
  const D1 = room(4 * 20 * 4); const D2 = room(4 * 13 * 3 * 4); const D3 = room(4 * 6 * 6 * 3 * 3); const D4 = room(4 * 4 * 3 * 3); const D5 = room(13 * 5 * 3 * 2); const D6 = room(4 * 3 * 20); const D7 = room(4 * 2 * 4 * 3);
  const HINT = room(3 * 20 * 2); const NT = 8;

  let TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP); const CC = new Int32Array(64); const CV = new Float64Array(64); const CI = new Int32Array(64 * NT); let CN = 0;
  const top12 = (h) => (h > 12 ? 12 : h); const half = () => 0.5;
  /** Bewertet alle erlaubten Karten des Sitzes am Zug: CC Karten, CV Werte, CI die benutzten Zeilen. Sieht nur, was dieser Sitz sieht. */
  function gauge(g) {
    const hint = habit(g, half); CN = 0; const { w, hand, all, led, n, none, T } = g; const p = g.turn; const b = p * Q; const rem = w.k - g.count; const left = max0(g.bid[p]) - g.tricks[p]; const lack = left < 0 ? 0 : left === 0 ? 1 : left < 3 ? left + 1 : 4; const spare = rem - max0(left); const want = lack * 4 + (spare < 0 ? 0 : min(spare, 3)); const need = left > 0 ? 2 : left < 0 ? 0 : 1;
    let open = 0; for (let i = 0; i < n; i++) open += max0(g.bid[i] - g.tricks[i]); const mood = open > rem ? 2 : open === rem ? 1 : 0; const later = n - 1 - g.played; const pos = min(later, 3); const isT = (s) => s === 4 || s === T; const own4 = min((T >= 0 ? count(hand[b + T]) : 0) + count(hand[b + 4]), 3); const trumps = (T >= 0 ? count(all[T] & ~hand[b + T]) : 0) + count(all[4] & ~hand[b + 4]);
    if (led < 0) {
      for (let s = 0; s < Q; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = count(own); const l3 = len > 2 ? 2 : len - 1; const o = min(count(others), 9); const sc = isT(s) ? 1 : 0; let bare = 0; for (let i = 0; i < n; i++) if (i !== p && none[i] >> s & 1 && !(T >= 0 && none[i] >> T & 1)) bare++; bare = min(bare, 2);
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const r = top12(h); const i = CN * NT;
          CI[i] = A1 + ((want * 2 + sc) * 6 + up) * 3 + l3; CI[i + 1] = A2 + (((sc * 6 + up) * 6 + dn) * 3 + need) * 3 + l3; CI[i + 2] = A3 + ((r * 2 + sc) * 3 + need) * 4 + min(len, 4) - 1; CI[i + 3] = A4 + (((o * 4 + min(up, 3)) * 2 + sc) * 3 + need) * 2 + (trumps ? 1 : 0); CI[i + 4] = A5 + ((mood * 20 + want) * 2 + sc) * 3 + min(up, 2); CI[i + 5] = A6 + (((bare * 2 + sc) * 4 + min(up, 3)) * 3 + need) * 3 + min(own4, 2); CI[i + 6] = A7 + ((up * 6 + min(n - 2, 5)) * 3 + need) * 2 + sc; CC[CN++] = s * W + h;
        }
      }
    } else {
      const bh = top12(g.bestH);
      if (hand[b + led]) {
        const s = led; const own = hand[b + s]; const others = all[s] & ~own; const len = min(count(own), 5) - 1; const tr = isT(s) ? 1 : 0; const list = thin(g, s); let over = 0; for (let x = list; x; x &= x - 1) if (beat(g, s, low(x))) over |= x & -x; const under = list & ~over; const lo = over ? low(over) : -1; const ho = over ? high(over) : -1; const hu = under ? high(under) : -1; let ruff = 0; if (!tr) for (let k = 1; k <= later; k++) if (none[(p + k) % n] >> s & 1) ruff = 1; const cut = g.bestG !== s;
        for (let x = list; x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const o = over >> h & 1; const kind = o ? (h === lo ? (lo === ho ? 5 : 2) : h === ho ? 3 : 4) : h === hu ? 0 : 1; const r = top12(h); const i = CN * NT;
          CI[i] = F1 + (pos * 6 + kind) * 20 + want; CI[i + 1] = F2 + (((pos * 6 + up) * 6 + dn) * 2 + o) * 3 + need; CI[i + 2] = F3 + ((r * 6 + kind) * 2 + tr) * 3 + need; CI[i + 3] = F4 + (((cut ? 12 : bh) * 13 + r) * 4 + pos) * 3 + need; CI[i + 4] = F5 + (kind * 5 + len) * 20 + want; CI[i + 5] = F6 + ((mood * 6 + kind) * 3 + need) * 4 + pos; CI[i + 6] = F7 + ((ruff * 6 + kind) * 3 + need) * 4 + pos; CC[CN++] = s * W + h;
        }
      } else for (let s = 0; s < Q; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const n0 = count(own); const len = min(n0, 5) - 1; const l3 = n0 > 2 ? 2 : n0 - 1;
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const r = top12(h); const wins = beat(g, s, h); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const type = !isT(s) ? (n0 === 1 ? 1 : 0) : wins ? 2 : 3; const i = CN * NT;
          CI[i] = D1 + (type * 20 + want) * 4 + pos; CI[i + 1] = D2 + ((type * 13 + r) * 3 + need) * 4 + pos; CI[i + 2] = D3 + (((type * 6 + up) * 6 + dn) * 3 + need) * 3 + l3; CI[i + 3] = D4 + ((type * 4 + own4) * 3 + l3) * 3 + need; CI[i + 4] = D5 + ((r * 5 + len) * 3 + need) * 2 + (isT(s) ? 1 : 0); CI[i + 5] = D6 + (type * 3 + mood) * 20 + want; CI[i + 6] = D7 + ((type * 2 + (isT(g.bestG) ? 1 : 0)) * 4 + min(up, 3)) * 3 + need; CC[CN++] = s * W + h;
        }
      }
    }
    { const t = HINT + ((led < 0 ? 0 : hand[b + led] ? 1 : 2) * 20 + want) * 2; let own = -1; for (let i = 0; i < CN; i++) { const c = CC[i]; CI[i * NT + 7] = t; if (G[c] === G[hint] && c <= hint && (own < 0 || c > CC[own])) own = i; } if (own >= 0) CI[own * NT + 7] += 1; }   // was die Faustregel täte
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; CV[i] = v; }
    return CN;
  }

  /** Wer hat in dieser Runde was gelegt, der Reihe nach? Der Tisch kennt die Karten je Sitz, die Reihenfolge ergibt sich aus den Stichen. */
  function story(state, w) {
    const { n, was } = w; if (state.art) return null; if (!w.count) return w.trick.map((t) => [t.seat, t.c]); if (was.some((l) => l.length < w.count) || state.last?.cards?.length !== n) return null;
    for (let k = 0; k < n; k++) {
      let lead = (state.dealer + 1 + k) % n; const log = []; let ok = true;
      for (let t = 0; t < w.count && ok; t++) { let best = lead; const from = lead; for (let i = 0; i < n; i++) { const p = (from + i) % n; const c = was[p][t]; const x = was[best][t]; log.push([p, c]); if (i && (G[c] === G[x] ? c > x : G[c] === 4 || (G[c] === w.T && G[x] !== 4))) best = p; } if (t === w.count - 1 && state.last.cards[0].seat !== from) ok = false; lead = best; }
      if (ok && lead === (w.trick.length ? w.trick[0].seat : w.turn)) { for (const t of w.trick) log.push([t.seat, t.c]); return log; }
    } return null;
  }
  /** Stellt den Anfang der Runde wieder her: die gedachten Hände samt allem, was schon gefallen ist. */
  function dawn(w, g) {
    g.hand.set(w.base); g.all.set(w.all); for (const [p, c] of w.log) { g.hand[p * Q + G[c]] |= 1 << H[c]; g.all[G[c]] |= 1 << H[c]; }
    g.T = w.T; g.turn = w.log.length ? w.log[0][0] : w.turn; g.count = 0; g.broken = false; g.led = -1; g.played = 0; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; g.none.fill(0); for (let i = 0; i < w.n; i++) { g.tricks[i] = 0; g.bid[i] = w.bid[i]; }
  }

  let HEAT = 8; const min = (a, b) => (a < b ? a : b); const max0 = (x) => (x > 0 ? x : 0); const last = { n: 0, ess: 0 };
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Verteilung sieht. */
  function dice(seed) { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /** Würfelt eine Karte nach den gelernten Werten, die besseren viel häufiger. */
  function wise(g, rng) { const n = gauge(g); if (n < 2) return CC[0]; let top = CV[0]; for (let i = 1; i < n; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < n; i++) sum += CV[i] = Math.exp(HEAT * (CV[i] - top)); let x = rng() * sum; for (let i = 0; i < n; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[n - 1]; }

  const PRICE = { heat: 2, floor: 0.05, trust: 0.7 };
  /** Wie gut erklärt diese Verteilung, was die anderen gelegt haben? Spielt die Runde bis hierher nach. Logarithmus der Wahrscheinlichkeit. */
  function likely(w, g) {
    dawn(w, g); let v = 0; const { log } = w;
    for (let i = 0; i < log.length; i++) {
      const [p, c] = log[i]; if (p !== w.me) { const k = gauge(g); if (k > 1) { let top = -1e9; let own = -1; for (let j = 0; j < k; j++) { if (CV[j] > top) top = CV[j]; if (G[CC[j]] === G[c] && CC[j] <= c && (own < 0 || CC[j] > CC[own])) own = j; } if (own < 0) return -1e9; let sum = 0; for (let j = 0; j < k; j++) sum += Math.exp(PRICE.heat * (CV[j] - top)); v += Math.log((1 - PRICE.floor) * Math.exp(PRICE.heat * (CV[own] - top)) / sum + PRICE.floor / k); } }
      play(g, c);
    }
    return v;
  }
  /** Denkt sich viele Verteilungen aus und behält die glaubhaften: Liste von Händen, jede so oft, wie sie gut passt. */
  function guesses(w, rng, { most = 1500, keep = 400, ms = 1e9, steps = 7 } = {}) {
    const g = fresh(w); const stop = now() + ms; const list = []; const val = []; let top = -1e9; mix(w, 60, rng);
    for (let i = 0; i < most; i++) { if ((i & 15) === 15 && i > 60 && now() > stop) break; mix(w, steps, rng); const v = (w.log ? PRICE.trust * likely(w, g) : 0) + (w.said ? w.said(w.base) : 0); list.push(w.base.slice()); val.push(v); if (v > top) top = v; }
    let sum = 0; let two = 0; const p = val.map((v) => { const x = Math.exp(v - top); sum += x; two += x * x; return x; }); last.ess = sum * sum / two; const out = []; const step = sum / keep; let x = rng() * step; let acc = 0; for (let i = 0; i < p.length; i++) { acc += p[i]; while (x < acc && out.length < keep) { out.push(list[i]); x += step; } }
    for (let i = out.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }

  let paid;
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher
   * gut bekommen sind oder die er nach der gelernten Spielweise gern macht. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [[Karte, Durchgänge, Mittel, Vorliebe]], die beste zuerst.
   */
  function deep(w, rng, { rounds = 1e9, ms = 1e9, wide = 0.35, least = 24, cut = 3.2, worlds = null, steps = 7 } = {}) {
    reset(); const g = fresh(w); const stop = now() + ms; const was = w.base.slice(); if (!worlds) mix(w, 40, rng); load(w, g); gauge(g); let arms = []; { let sum = 0; let top = -1e9; for (let i = 0; i < CN; i++) top = Math.max(top, CV[i]); for (let i = 0; i < CN; i++) sum += Math.exp(HEAT * (CV[i] - top)); for (let i = 0; i < CN; i++) arms.push({ c: CC[i], kid: used++, got: [], sum: 0, p: Math.exp(HEAT * (CV[i] - top)) / sum }); }
    const every = arms.slice(); const path = []; let n = 0;
    for (; n < rounds && arms.length > 1; n++) {
      if ((n & 3) === 3 && n > 7 && now() > stop) break; const seed = (rng() * 2 ** 32) | 0; if (worlds) w.base.set(worlds[n % worlds.length]); else mix(w, steps, rng);
      for (const arm of arms) {
        load(w, g); path.length = 0; let node = arm.kid; const me = g.turn; play(g, arm.c); let grown = false; const r = dice(seed);
        while (!g.done) {
          if (grown || used >= SIZE - 2) { play(g, wise(g, r)); continue; }
          const k = gauge(g); let top = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(HEAT * 0.5 * (CV[i] - top)); const root = Math.sqrt(seen[node] + 1); const p = g.turn; let best = -1; let score = -1e9; let kid = 0; const mean = seen[node] ? paid[node * 8 + p] / seen[node] : 0;
          for (let i = 0; i < k; i++) { const q = kids[node * K + CC[i]]; const m = q ? seen[q] : 0; const v = (m ? paid[q * 8 + p] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (v > score) { score = v; best = CC[i]; kid = q; } }
          if (!kid) { kid = used++; kids[node * K + best] = kid; grown = true; } path.push(kid); play(g, best); node = kid;
        }
        const v = g.val[me]; arm.got.push(v); arm.sum += v; path.push(arm.kid); const m = g.val.length; for (const q of path) { seen[q] += 1; for (let i = 0; i < m; i++) paid[q * 8 + i] += g.val[i]; }
      }
      if (n + 1 >= least && (n & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (n + 1); for (let i = 0; i <= n; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / n / (n + 1)) || (v === 0 && n < 40); }); }
    }
    if (worlds) w.base.set(was); last.n = n; return every.map((a) => [a.c, a.got.length, a.sum / Math.max(1, a.got.length), a.p]).sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  }

  const PROFI = { ms: 0, most: 2000, rounds: 1e9, bids: 9000 };   // Tests rechnen mit fester Zahl von Verteilungen statt nach der Uhr
  /** Karte der Stufe 4: erst glaubhafte Verteilungen, dann die Suche. */
  function ponder(w, state, rng, ms) {
    if (PROFI.ms) ms = PROFI.ms; const start = now(); const g = fresh(w); load(w, g); if (gauge(g) < 2) return CC[0]; w.log = story(state, w);
    const worlds = guesses(w, rng, { most: PROFI.most, ms: ms * 0.15 }); return deep(w, rng, { worlds, rounds: PROFI.rounds, ms: ms * 0.9 - (now() - start) })[0][0];
  }

  /* ---------------------------------------------------------- Ansagen */
  /** Spielt jede Zahl aus list (oder jeden Trumpf) in denselben Verteilungen durch. */
  function trial(w, state, list, rng, ms, most, what = 'bid', smart = false) {
    const g = fresh(w); const { me, n, k: size } = w; const sum = list.map(() => 0); const stop = now() + ms; const order = Array.from({ length: n }, (_, i) => (state.dealer + 1 + i) % n); const secret = state.rules.ansage === 'gleich'; let k = 0; mix(w, 40, rng);
    for (; k < most && (k < 12 || now() < stop); k++) {
      mix(w, 9, rng); const seed = (rng() * 2 ** 31) | 0; const wobble = order.map(() => rng() * 0.8 - 0.55);
      list.forEach((x, j) => {
        const dice = kit.makeRng(seed); load(w, g); if (what === 'bid') g.bid[me] = x;
        order.forEach((i, at) => { if (i === me || (g.bid[i] >= 0 && !secret)) return; g.bid[i] = Math.max(0, Math.min(size, Math.round(guess(w, i) + wobble[at]))); });
        let top = order[0]; for (const i of order) if (g.bid[i] > g.bid[top]) top = i; if (w.open) g.T = what === 'trumpf' ? x : longest(w.base, top * Q); g.turn = w.rules.erster === 'hoch' ? top : w.rules.erster === 'geber' ? state.dealer : order[0]; while (!g.done) play(g, smart ? wise(g, dice) : habit(g, dice)); sum[j] += g.val[me];
      });
    }
    return list.map((x, j) => ({ x, v: sum[j] / k })).sort((a, b) => b.v - a.v);
  }

  const SKILL = { 1: { bid: 10, bidMs: 15 }, 2: { rounds: 60, ms: 60, bid: 24, bidMs: 40 }, 3: { rounds: 9000, ms: 110, bid: 1200, bidMs: 110 } };
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id; const state = sample(); const skill = level > 3 ? { ...SKILL[3], ms: (PROFI.ms || ms) * 0.85, bidMs: (PROFI.ms || ms) * 0.85, rounds: PROFI.ms ? 500 : 60000, bid: PROFI.bids, deals: PROFI.bids } : SKILL[level] || SKILL[2]; const w = world(state, seat, game); ready(w, state, rng, level > 1 ? 260 : 60); if (level < 3) w.fit.fill(false);   // aus fremden Ansagen auf die Blätter zu schließen, kann nur die stärkste Stufe
      const can = (id) => legal.some((a) => a.id === id);
      if (state.phase === 'trumpf') { const r = trial(w, state, [0, 1, 2, 3, -1], rng, skill.bidMs, skill.bid, 'trumpf', level > 3)[0].x; return `trumpf:${r < 0 ? 'N' : SUITS[r]}`; }
      if (state.phase === 'reizen') {
        const list = legal.map((a) => Number(a.id.slice(4))); const mine = !state.seen ? state.k / w.n : guess(w, seat) + (w.open ? 0.4 : 0); if (level === 1) { const x = Math.round(mine + (rng() - 0.5) * 2.2); return `bid:${list.reduce((a, y) => (Math.abs(y - x) < Math.abs(a - x) ? y : a))}`; }
        const near = list.filter((x) => Math.abs(x - mine) <= 2.1); return `bid:${trial(w, state, near.length ? near : list, rng, skill.bidMs, skill.bid, 'bid', level > 3)[0].x}`;
      }
      const id = (c) => `play:${w.name[c]}`; if (level === 1) { if (rng() < 0.15) return rng.pick(legal).id; const g = fresh(w); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      if (level > 3) { const x = id(ponder(w, state, rng, ms)); if (can(x)) return x; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { PROFI, ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, W, world, ready, fresh, load, moves, play, habit, mix, guess, search, trial, L },
  };
};
