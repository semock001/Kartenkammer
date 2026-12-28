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
  const GELERNT = [0.052673, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAf8AAQAA/wAAAQAAAAAAAQEA/wAAAP8A/wAAAAAAAP8AAAIAAAD//wD/AAH/AQD/AQH/AAD/AgAAAAAAAgAAAP8AAf8A/wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9QEA9v0A9vkA8fYA9v4ACxUAAQEACAAAAAAAAAEACwAAGP4AAAHwBQP3CgL6DP7/DfwA/+//BP8AAAQACQMAAAf//AQA+f3/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKhkAKhMAJv8ALAIAGv4AC9YA478A39gA0d0A2gAA4g4A5n4ACP8IC/QGEfgLDfb/B/YACPToFOsAB/IA8vsF9A7/9B8C2iL6DfTwDfTzB/zwDPr5CgD+A/74BxL+9A4G8hIG6xME9BME5RH82wsA4QAA6v0A8AUA7/kA9foA/UcABC0AJxwAJvEAG+YAHZoA6SL/8CYC7RP/7xMA+xb+GSQCBu/KAu/d+dnu/PAJ/u8DBfpf+QP/AvoB+wUB+gQCAAUA+/sFCgj2AwL2DvPzCPMCC+4GCO8cA/3+B/r4Agb7BwD6BAL7/gP4DQHxCAP4A/cFD/oHBvEE//ARCeb9/PkABgYD+PsA9fEA3uMA6hJPDRggECIlDhD6BQnlFOyB+f4M9f4H/fX/9wIB9vcBMBT8/P3tAwb9/QXv/f/zAgj8BwMM9fgO9QID9/4B+PgBAwEEAQcK/gYDBPsCBQUIAv0CAQPwAPn/BPz///z++vsD//sB/QMB/AAGAQIGBfwEBAP7Avz/AAUIBfIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAAD+/QMAAQAA9AP7BP8AAAD/AAD2+g4JAAAAAAAAAAAAAAAAAAAAAAAA/wAA/gMCAAAAAQAA+/78/P8AAAAA/f0FBAH+AAAABgL1AQr/AAAA/wAAAQAAAAAAAP8AAAAA/wAA/gAADPwA/gEABfz/AgAAAf8A8gQH+AYCAQD/DP30/gD7AgAAAAAAAP8AAAEA/Pr//wIAAP////8C/f4CAgAA+gEJBwL8/wAAAP39CP4D//8ACP33AP74//8AAQIJAAAAAAAABgoA/gEDAQMA/AMK+/39AQEABf/5/fj8Af8A//T7CAEFAP///Pj4Bf/7AQL/CAwFA/j5AAAA/QYHBPsB/wAAAP4CB/r9AAD//gABCv/9Af8ABPz7Bvr7Af8BA/j1CPz9AAAAAAAA+wAAAAAAAAAAAAADAAAAAAAAAP0AAAAAAAAA9f8AAAAAAAAAAwj3AQAABf8ACw37AAAAAAAABQQEAAAAAAAA/AAAAAAAAAAA/vwAAAAAAgEA+wgFAAAAAAEA/gr6AP8ABgIACv3wAAAAAAAAAP4AAAAAAAAABAIAAAAAAf0AAAT7AAAAAQAA/vATAAAA/wAA+AEFAQAACAUAAgP3AAAAAAAA+AIAAAAABQAA8vgFAAAAAAAABPD8AAAABAEAB/4DAAAA9wMADAwEAP8AAAT/AAT8/wAAAAAAAv4G/wAA+QAA+BL4/wAABgAABvT7AAAABwIABQ4AAQAAAwEA8fz2A/4A/QIABwP+AAAA/v//9AMHAP8AAwQA/fwC/QEACfwA//sG/wEADwD//PsHAQEAAwAB+wL3AgEA9fwABgYAAAD/AAgJAQYA///8/gAAABYC/wD6B/0SAQIBABAPAQEB/PcCAf4AAArwAQD3CAf0AgH/AAsSAwgBAfr8/gEAAAED/wDzCAYgAgEBAQgNBP8CAvwCAgEAAPwAAQD+D/8BAAEAAQAMAwUJB/8AAAAAAP4EAAD9BwH7AQH/APwKAgcFBgkF/gEAAAQEAAD5Af79AAEBAPUF/AgLBwMOAQEAAAgA/wD5AAUC/wD+//D+/QINBwMCAAAAAP3/AAD5/v7v//7/APT68wgNBwH9Af4AAAME/wD9//f3//7+APHx+AMEAAH9/v8AAAEFAAAI/AH/Af4AAPPu/AUG+AD/AwAAAP0GAAACAvoKAP/+AAPl8gP87/IAAP8AAAECAAAF/gH0AAIBABLi4ej56+/7AQAAAAgBAAAT9PT6AAAAAAAAAAAAAPsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD9AAAAAAAAAAAAAAD8AAAA/wABAAAAAAD+AAAAAAAAAAAAAAAAAP8A/gAAAAAAAAD0AP8AAgAAAAAAAAD6AAAA/wAAAAAAAAAHAAIAAAD/AAAAAAD6AAAA8gADAAAAAAACAAAA9AD7AAAAAgAIAP8A/gAIAAAA/wD+AP8AAgABAP8ABgDzAP8AAQAIAAAA/AAEAAAA/gADAAAAAQADAP8AAAABAAAAAQABAAAA+wD7AP8A/AAGAAAA+QAAAAAAAgAHAP4A+QAHAAAACgD+AAEA/QAAAAAA/wD+AAEA+QD6AP8ADgAAAP4A/gALAAEABAAKAAAA+wADAAAA/wADAAEA+wD8AP8ACAACAP8AAgAAAAEACwD4AAIA/AABAAAABAABAAEAAwAAAP8AAAD8AP8AAAD+AP8ABgD/AAAA/wD2AAEAAgACAAAAAgD9AAAA/wD8AAEABgABAAAAAAD7AAAAAQD/AAIA/gD8AAEAAgX9AAAAAgABAAAAAAAAAAAAAAAA+/wD/wAH+/0BAgAEAAAAAAAAAAAAAAAA5OcQBwUX8PMIBQUKAAAAAAAAERUd3Ov1+/v6BAoC7O76GBMBAAAAAAAABAsp2OIO+/sFBAAC+vr4/gwKAAAAAAAA/QMa3P4N/fwH+vcQ/P/1BAQIAAAAAAAAAAAAAAAAAQIAAP/+AQD/AAABAAAAAAAAAAAAAAAA/gT3AQMD/gQCAP/9AAAAAAAAFggK8/LyAgT5BPoDAgDuBAUIBgPcEAQFBP0N+f37AQP3/gAGAQEB/wH9CAbeFRHvAwL+AAL6/wL4AwECAAAAAAAAAAAAAAAAAAAAAAAABAP/AAD5AwH/AAD9AAAAAAAAAAAAAAAAFAjj+gAIAwn4/gD/AAAAAAAAHCAj09r0EgYD9vX6AwUK+/AC4N3WNCwOAhAX7u/5/wAGB/v7Av4FAvYD5O/MNzX2AvYCCgb2//wDCgnvA/sABQH8AP4A7QX/EPoBAAH/+AIF//kCAgD/BAcB8foEAgADIAcG2gAHAAEAAAX/AP0GAAD/AAgEAAMCAAEAAAkDAP0CAAAAABgFAOwDAf8A+AEBFPj9AAAA+wYCEADxAf0A+fr9BQz1AP0AEPP17gUJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/wEA/v4AC/r8/wEA/PQAEQX4AAEAA/f//hX7/gL/+t/19w4KAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/gHnBBQDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADzDAgFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/wD1CwP+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAf/wBwD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/9C/b5AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIKC/f6AAAAAAAAAAAAAAAAAAAAAAAAAAD/AAAAEC4A9Pb5+QcA++kNCgsAAAAAAAASLADq9P3uCAf74RkSCgAAAAAAAAboAPX4Avz5AQQYDwP9AAAA/wAA+uUACwcHBALy/hr88vkAAAAAAAAA6wAAAQAABQL+AP//AwAAAQEAAN7tACIWAhjwBAoE0O/yAAAAAAAABhcA//sC/g4BAfUE/wUAAAABAAAKEQD4+QfyFQYH3QUGBwAAAP8AAPn0AAIA/w3p/fgcAQT/AAAAAQAAB/QA/gEG8+8FCP0GAgcAAAAAAAAA9QAAAAMA/gAAAQUA/AAAAP8AAPD7AAgM8A8H9/gU7PXyAAACAAAAAwEAA/cI8AELC+L6Bw4AAAEAAAAEAAAP+gPvCQcE8/z8/gAA/wIAAPv8APsC/voGAfsUAPwAAAAB/wAABQQABQv5Bvz99hH7APkAAAAAAAAAAQAAAf8AAP/+CgH8/gAA/f8AAPr9AO8BASHz8QP9DQX+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAJAAD2AADwAPn9AAf7AP0LABrsAiAWAAD6AAAFAP8AAPwAAAECAPwAAAEFAfr/AAIJA/MKABL7AhgRAAUBAAAAAAUAAP4GAAAGAP75AAT7Afj9AAz6//4WAQj9/w0KAAkLAAABAAMIAP7zAAX3APsDAAz5/vb8AQj9/vANAAUBAAv8/gP8AAAAAAv8APn7AQEHAPn+AAX6/vkQAP38APr4AQL5AAIHAP75AOj2AvoDAOr+//oAAOYD/fz//+/kAP0MAPf9AAEBAAMBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAH3APYOABn2ANokAAAAAAAAAP8AAAAAAAEAAAD7AgD1//j+AP8GAPX+/wr8/9wPAAEAAAAAAP/8AAACAAn/AAMCAP78APIHAAQAAO38AAcEAewEAP4HAAAA/goAAP8GAQYDAPwNAv0FAAD9AAn5AAD5//oBAf0BAP0GAAD7AAYIAAYAAAwQAAnwAAn1AAYA/wICAP76AAMCAfz1AffvABzxAPf+ABb1AvT//hD8//kEABP4//wHAQb1AAIKAP8FAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPsAAP7///cEAAYF/MYdAAAAAAAAAAAAAAAAAAAAAAAAAAD4APYNAP0BAOgHABf+/9UJAAAAAAAAAAUAAAAAAAD4AAgKAAAAAAEGAP0EAPcBAAgEAPL7AAAAAAAAAATnAAILAfv5AAkFAPr8AOb/AP76AAQKAQb/AAH5AQMFAAP+AAT2AAT6AvwgAAYDAAYE/wL3APgIAQj8AAL/AAj6APXyAB32APn9Ah30//oBABn8APwEABr6AAAF/xH+AAD/AQnvAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABIAAOAaAA0EAOYSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/wv6AO4L/w32APIIABn3AAACAAAAAAAAAAAAAAAAAAAAAAAAAg70AOsJAQ/8AO4IABb8APL4AAAAAAAAAAAAAAAAAAUBAAD9AwfyAAP/AQ33APwB/xXuAAH7AAMBAAAAAP0AAAAAAAgFAAAE/AX7AAT+ABL2AP/8AQT9AP/uAAr8AAH9AAcAAAD9AAv4AAbhAAX8AAQAAA/9AAD+AAECAAD8ABIAAAAAAAb/AAAD//cMAPTwAQb+AAMFARH4AP78APcAAAAFAAn/AAD5AP39AAD8/v8QAA3uAgYBAA8IABUAAAD5/+8GAAAK/wQMAAEAAP8DAAAD//wPABDrAAf+ABL6ABP6AAD+AOoJAAANAP8HAAT+APEEAAD+AOnyAPv5/gcAABHyAAn5AAAFAOUIAAARAPAIAAcHAPMEAAAJ/+ICAQ74AAkDAAn2AAf7AAAAAOANAAATAO0GAAABAPcCAAD9BeINABYQAAX4AAD/AAAAAAAAAAAAAAAAAewFAAEDAAAAAAAA/eIFAAkNAPsCAAAAAAAAAAAAAAAAAAAA/+ACAADuAAAAAAAAANcKAAAJAAAAAAAAAAAAAAAAAP37ABcAAAb+AAAAAP0DAAgJAQj7AAAAAAADAP4JAQH8AAAAAAD9AAf0AAYDAAAAAP/+AP4KAAIDAAAAAAIBAAEEAAj9AAAAAAH/APYG/wT/AAAAAAD/APr3APr9AAAAAAQFAAHyAPwCAAAAAAADAPn/AAMJAAAAAAD5APUBAO8FAAAAAAAEAP////T6AAAAAAcCAQQLAP30AAAAAAAAAAAAAAAAAAAAAPf9AAT3AAX3AAAA//0F/wf6AQsDAAAAAAD6AAMCAAwBAAAAAP4P///6AAMFAAAAAAEJAAL0APn/AAAAAAT+AP8EAAUDAAAAAP72AAH+AP4EAAAAAAIEAPz+AAEIAAAAAPwIAPsKAPT6AAAAAAD0Af0PAPMQAAAAAAX4APj7AP7zAAAAAAACAP36AAX1AAAAAP/sAAMAAAEEAAAAAAAAAAAAAAAAAAAAAPL8/w/zAA38AAAAAP33AQX7AAn8AAAAAAIFAP/9AAcCAAAAAAcEAP4DAAMDAAAAAAABAP38APkAAAAAAP4IAP4JAP38AAAAAP4F/wUKAPwIAAAAAAf6APoMAPcBAAAAAAIKAPwIAP78AAAAAAYEAPr0APMJAAAAAAoaAAolAAgDAAAAAA30AAIB/wT3AAAA/wUJAPYZAAwAAAAAAAAAAAAAAAAAAAAAAPbkAAT2AAQBAAAAAPkLAAL2AAr8AAAAAP8EAAMB/wYDAAAAAPn5AALuAAIAAAAAAPsIAPoAAAL9AAAAAP79AP7xAfcCAAAAAf71APT+APMIAAAAAP8AAAD1AP34AAAAAAUCAAcCAOkHAAAAAAcIAAIEAAQJAAAAAPsPAQv8AfoDAAAAAhwAAPvmAAwLAAAA///7AAIMAPsTAAAAAAAAAAAAAAAAAAAAAPf0AP7zAAX7AAAAAPbxAQgE/wT2AAAA/vr+APsGAfz6AAAAAP35AP8MAPQBAAAAAAMIAAUOAAf8AAAAAfkT/wAOAAL5AAAAAAL+AAH5AP35AAAAAAD4//DyAPv8AAAAAAj8AAXzAPz+AAAAAAj+AAgM/wH+AAAA//wjAAcBAfsAAAAAAgPj/w0G/w/2AAAAAAz9/wX6AP8CAAAAAAAAAAAAAAAAAAAAAPL6//3+AAECAAAA//kbAf0BARQEAAAAAPf9Af8QAO0WAAAAAAXkAPb2AALsAAAA/wAIAv0G//cDAAAAAPr+APb3AP4EAAAAAAIJAPf9AAD8AAAAAP0LAPAD//0EAAAA/wgWAP8BAPoEAAAAAADxAAEBAPkBAAAAAgLvAAD4AP77AAAAAAX2AAb4AP3+AAAAAA0BAPv3APgLAAAAAAAAAAAAAAAAAAAA//gQAAkEAQz8AAAAAPv1AAj9AAX+AAAAAPb/AAL8AP4BAAAAAQUCAAkLAQgBAAAAAAMFAf0MABLwAAAAAPb9APYB//MIAAAAAQD+AP76AAAGAAAAAfzjAP8IAAMDAAAAAAT4APMHAff9AAAAAAIOAPz+AP/0AAAAAAH5AP/2AAECAAAAAAgIAAMSAAb8AAAAAAr6AP34AAT+AAAAAAAAAAAAAAAAAAAA//L8AAz4AQUAAAAA/uwJAPwSAPwRAAAAAP0EAAEFAAkFAAAAAAoWAArz//UBAAAAAAYAAAP4AP7zAAAAAPgBAPb3AAD8AAAA/gAHAAEKAAD5AAAAAPcGAAoAAPwCAAAAAAH7AAwHAPkMAAAA/woGAAj6AP36AAAAAAX9/gQGAP/1AAAAAAH9Awv+AP/5AAAA/wkEAAgBAf8JAAAAAAAAAAAAAAAAAAAAAPYU//IGAP8LAAAABPjgAADqAPr+AAAAAAYKAOoHAAQIAAAAAAH2APgE/xP7AAAAAPT9AATwAAIAAAAAAPUEAfnwAAUEAAAAAAQEAQH+AATqAAAAAAHqAP4AAP4AAAAAAPkAAAUKAPsAAAAAAAcEAfwEAP38AAAAAAL/APgEAAH6AAAAAggKAAH6AAADAAAAAAbyAAr8AAEMAAAAAAAAAAAAAAAAAAAA/v0RAAEJAPv/AAAAAAcI//r2/wH7AAAA///6/wQaAAEVAAAAAPkDAPwCAAIDAAAAAP4CAPsAAP/4AAAAAPf9AP/1AP78AAAAAPsAAgAKAAP+AAAAAAYAAP3/APwCAAAAAP37APzzAQD/AAAA///8//8BAAMDAAAAAAMIAAX6AAEDAAAAAAX3AAEIAAL8AAAAAAT6/wT/AAoJAAAAAAAAAAAAAAAAAAAAAAL6/woRAAT7AAAAAggUAf37//AEAAAA//wBAPYKAP7zAAAAAPsHAPz4APsJAAAAAPT9AP3/APv+AAAAAPsAAP74AP0FAAAA/v4BAP0FAP4EAAAAAAEBAAH+AAEAAAAAAP8IAAABAAIGAAAAAP39AAP4AAL/AAAAAAX1AAcCAP8DAAAAAAkDAAT/AP/5AAAAAAX1AAoCAAoBAAAAAAAAAAAAAAAAAAAAAgwIAP8IAAX8AAAAAPz6APsAAPkJAAAA//gAAAH/AP0GAAAAAAH+AAH/AP0CAAAAAQEGAAAHAAAGAAAAAP8CAAECAAADAAAAAAUCAP/6AAD6AAAAAAMDAAEBAAEDAAAAAAH+AAL8AAP7AAAAAAEDAAMEAAT8AAAAAAP8AP8AAAD5AAAAAP/9AAIDAP/+AAAAAP8BAAD6AAb8AAAAAP4AAPwCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH/AAAZBgD2CwLo+vz/F/4E/AAAAAAAAAAbAADcCQAdDgvO+v8AAAAAAQAAABgAAAAAAAAC/9sSBA0AAAAAAAAADQAAAPcAAAD+AAAKFgAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAH/8A8QUDz/8BA/cSAAMAAAABAAAAGgAA4QcAKBIO1gUCBgAAAAEAAAAdAAAA+wAAAPjlAwcGAAAAAAAAAAgAAAACAAAA/QD/CgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAPr8APIBAAP+AgQLAQQBAAAAAQAAAO4AAPn6AOr9+B8JBAIAAAD/AAAA8AAAAAIAAAD4IAP/+QAAAAAAAAD+AAAAAgAAAAP/A/v/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AAAGBAAO/wD9Av789f/8/wAAAAEAAADwAAAT+wDr+PYpBPoCAAAA/wAAAOwAAAAIAAD+CAn9BvoAAAAAAAAA/gAAAAMAAAACAP36/gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8QAAAgEAAwL+CgP//wAAAAAAAADyAAAA/wAAAP4AAfwCAAAAAAAAAP8AAAABAAAAAAEBAPwAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/gEAAMj7ABnv/EkIA//y7/wBAAAA/gAAAP0AADT6AOPo+wvwAfcAAAAAAAAA/QAAAPsAAAALGOn0+QAAAAAAAADwAAAAAQAAAAAAAPjxBAQEAB8dFwAhFBIAAQIBABgVEQAPAwcA/wECAPP6AgDrAQAA///+AO789AD6APIAAAAAAO31/gAC//sA/fv8APvj4wDp6fkA/f7/AAT89wDwBfoA//8AAAj8+wD7Av0AAP8AAAL8/QAHCvsAAAEBAP4EBgAI/wQAAAAAAAD+AAAAAv8ABAMBAPQKCwAH7gwA///+ABoE9QDZ7+4AAQAAAB4J+ADg9vMAAAAAAPn4+AAfAAwAAAABAPP7DwANAQwAAAAAAP8DAwAGAggAAAIAANz/CQAWGf8AAAEBAD4SAADq9/MAAAEBAD4W/gDq9/sAAAABAO7+CAARCgQA/wAAAN/q/AAPAQYAAAAAAOv1AgAHAgIAAv79AMz6/QAFBQcAAP8AAAALBAAAEQcAAAAAAAAEBgAABPwAAAAAAADv7wAAAQMAAAAAAAARDgAA//wAAAAAAAAA/wAAAAAAAAEAAADy+gAA7P4AAAAAAAAAAAAAAAAAAf8AAAAAAAAAAAAAAAAAAAsC+wAAAAAAAAAAAPT/AgDy+vkAAAAAAAoKAQAHAwEAAfcBAA7s9wD9Cw0A/AsGAAH9AwAAAAAAAAAAAPwCAQAB/wEAAAAAAAAAAAD38vQADQQBAAAAAAAdExcA/AQFAPsE/gD09u4ACB4aAAH4AwD7/PgAzfbuABENDAAF/QAA9fP/AAAAAAAAAAAABf7/AP4B/wAAAAAAAAAAAO0BDADd6gQAAAAAAP7p6QAFCPkAEwwJABUeEgDx5+UABfj8AAoABwArLRsA+PLoAP76+wAIBv4AAAAAAAAAAAD/AAAAAAAAAAAAAAAAAAAAHA0AAAoRAAAAAAAA5AMAAAv1AAAA9gAA9+wAAP3xAAD0DAAA+g0AAPrxAAD69gAAAf4AAAMKAAD/AAAA8/LxAP4BAQAAAP8A9/T0APz+/wD/AAEA/Pz4AAP+/gD/AAAAAQEAAAEAAgAAAAAABQQDAAED/wABAAAACAUFAAAABgAAAQAACAkGAAICAwAB/wAABwcIAAQEBgAAAAAABwYFAAQHBwAAAAAABgMFAAUFCAABAAEAAwMCAAUFBAAAAAAAAP//APr8/QACAP8A+Pv7APLr6gABAAAAAPv4AAH99wAA/wEA/fv7AP0B/QD+Af8A/vz6AAEA/QABAP8A/v79AP4FAwAA/wAA///9AP0HAQD/AAIAAvz8AP0CAgABAf8AAf3/APoIBgAAAQAA/wP/APoCBgAA/gEAAP0DAP8GAAD+AgAAAAQBAPgHCgD/AAEABf4GAAH+BAD//gIAAwcCAAT7AQACAAAABAQHAPv5AwADA/4A8PsGABL28wD//AEA6foLAAz/8AAB/gEA5/8RAAj+9gD+Af8A7PsHABEF9QD/Av8A9QEAAAcC9wAA/wEA9Qj7AAkE/QD8AQAA9wICAA0PBAAAAAAA+wH3AAYPBgAAAAAAGPn2AAoDCAAF//8AEf39AAoNCgACAAAADfwAAP7/BwAAAAAADvj+APn9BAAAAAAA/QYDAO/x+AAAAAAA7/oAABkHAAAAAAAA+gcAAP8GAAAAAAAA+gEAAA8IAAAAAAAAAAAAAPIBAAD/AAAAAwQAAPENAAAAAAAABgwAAAzfAAAAAAAACAQAAPPqAAAAAAAAGv8AAOH9AAAAAAAACwMAAPb5AAAAAAAADAUAAPvuAAAAAAAAAAAAAPwCAAAAAAAAAAAAAPMBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/QAAAAAAAAAA/P8ABAIAAQAABhgA/gUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA/QAAAAAA+QQA+wEAAAAAAQEAAfoAAAAAAwkAAQAAAAAAAQAAAAAAAAAAAAAAAgAAAAAA/P0A/AAAAAAA/AAA/gMA//8A//oAAQIAAAEABAcA/vwAAAAABgEA/gAAAAAABAMA+wEA//8A/v4A/gIAAP8AAvoA/gQAAQAA/QMAAQAAAQAAAwMA/vkAAAAADwQABQAAAAAAAwUAAgUAAAAA/AEAA/8AAAAA/wMA/P8AAAAA+vwA/AAAAQEA/fgAAf0AAAAACwsAAf8A//8AAgQACQQA/gAA/vkAAv4AAAAA+vgABwAAAAEA+PMAA/8AAAAA9/YAAv0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAD1AAABAAD5AAAOAAD+AAAOAAD9AAAAAAAAAAAAAAAAAAD7AAAAAAAAAAD7AAD+AAABAAAAAAD7AAD/AAAGAAACAAABAAAJAAABAAAAAAD/AAD/AAABAAD8AAD6AAAAAADzAAD1AAAAAAABAAD0AAAAAAD7AAAKAAAAAAAPAAALAAAAAAAAAAACAAAAAAD2AAD3AAABAAD1AAAAAAACAAABAAAaAAD+AAABAAAKAAACAAAQAAD7AAAAAAAAAAD6AAD/AAD8AAABAAAAAAD0AAD7AAD/AAD6AAD6AAAAAAACAAD+AAAAAAAMAAAEAAD/AAD+AAABAAAAAAD6AAADAAAAAAD8AAABAAD/AAD8AAADAAD/AAD9AAABAAD/AAAHAAAGAAAAAAAAAAD7AAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAD4CQIAAAAAAAAEDfYAAAAV+gD9+f4AAAAAAAAAAAAAAAAAAAAC+gAAAAAAAAAKC/8AAAAFAAD///4AAAAAAAAD9wcAAAAJAAAD9AIAAAAAAAAAAQAAAAAAAAAVBP4AAAAAAADrAwsBAAAEAAD9Dv8AAAAA/gAF+PMFAAD/+gAD9gYAAAAAAADs/wAAAAACAAACB/8AAAAHAQAACwgAAAD7AQDz9vMBAAACAAD2A/z/AAAV/P/67/kAAAAEAAD1CfkAAAARAQDhDQoAAADwAAAGAQ4AAAD9AAD//vb+AAAFAAD5BwAAAQANBgD3/f4AAQDnAgAaCAL/AADdAAEbBwv/AADl/gAQAAn/AADoAAAXBQX/AADvAwAV/f7+AAD0AQAT9AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAEAAAAAAADyAe0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+wAAAAAAAAAAAQAAAAAAAAD29foAAAAAAAAAAAAAAAAAAAAABQAAAAAAAAAAAAQAAAAAAAD++AAAAAABAAD+AgAAAAAIEAD5+uwAAAAAAAAA/wAAAAAAAAAAAP8AAAAAAAAI/wMAAAACAAD3AAAAAAAAAAAC/wYAAAAOAAAD5PIAAAAAAAD6Bv0AAAAAAQD7BAP/AAAAAAAL+/8AAAAAAAD+/wAAAAAABwAA8fsAAAASAgD2DgAAAAD19QAFAwwAAAD5AAAPFQcAAAD1AwD1CP4AAAD/AQABBfkAAAAQAwD69wAAAAAQAAACAAAAAAAA+Qn/9g8AAAAA+/sCDf8AAAD/Bv0ADfYAAAAAAAYAAPwBEugAAAAAAAAAAAMAAAAAAAD/3AoAAAAAAAAAABkAAAAAAAAAAAAAAAAAAAD/yygAAAAAAAAAAAAC+xYAAAAAAAAAAAAAAA0AAAAAAAAAAAD/LdkAAAAAAAAAAAAAFu0AAAAAAAAAAAAAANcAA/Lg9g//Aer6Av//APAA/goAAPsA/gsAAAEAA/gA+/Tt+xAAAPIBAvP/APEBAf0AAP0A9/oAAAAA/gX+APTu/hQAAPUD/PgAAPcAAQkAAAIAAAMAAAMAAfr///nwBgf/APX9//4AAP0ABQUAAAgAAfcAAAgA/vwA//v9BfYAAPoAAgIAAP4AAQsAAAkAAP0AAAoAAf0BAPoEAvQAAP0GBAEAAAIAAgkAAA0A//kAAAYAAP8B/f3+B/cAAP4JBPwAAAQAAwIAAAwAAQcAAAoAAAEBAAIIAv0AAAIFAfwAAAYABwwAAAsABvcAAAQAAf///wATBgAAAQYDBQgAAAX/BAUAAAUACAEAAAIAAfcAAwQYCPMBAAkEAgYAAAMABQAAAAUAChAAAP4AAQAAAgkKA/gAAAv/AhEBAAAAAv8AAAIACfgAAPwAAQEAAAwFAPz/AA4A/gUBAP0A/P0AAPgA/PEAAPsA/f8CAA8N9wUBABT69/sAAPAA5e8AAPMA8esAAPcA+/0AAAABAAAA9wAA+/gA7/75AB4E/QAAAAAAAAAAAAD5+AAc/AD1BwkAAAAAAAAAABEAAAH1AAsQAPzx/wQAAAQEAADvEQAk9v4ANvTuACAC7QAA/f4AAPT8ABILANgDBQKtAv0AAAD//wAA+wUAEQMA/wcD/wMIAvoAAPz7AADT3gDM5fkA2fgEAML5BwAABQIAABn6APP/Cyvg/f5fAvcAAAABAQAADvMAESIlGwMEDxUMAgUAAAAAAAA/GwAPKhIAAhYVAAAAEAAA/wAAAPMJAPv9/f0BAgD/9QMAAAAAAAAA9/YA3tnm5uvo8uz7/P0CEAkBCfsAAv7//AIABwAAAfn/+P4A8gwBAQgCAQL//QD++QgABvj/BPkB/PkA8hEAD/AADvMD9fz83woA/woAABQDCA79zjkAAAAAAAAAAAAAAAAAAOIAAOIAGd7/KvsAAAAAAAAAAAAAAAD8BAH/AAAC/gH//wH2CgH/AAAB//8BBvr/AQL+AAAAAAAA/wEAAAAA+gb/AQAA7RP7BQAA8w36Bv8BA/31CwX7AAAE/AAAAAAAAAAAAAAAAAL+/wEAAPkH/wEG+uoW+Qf+AwP9+gb+AvwEAv4='];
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
    for (let i = 0; i < most; i++) { if ((i & 15) === 15 && i > 60 && now() > stop) break; mix(w, steps, rng); const v = w.log ? PRICE.trust * likely(w, g) : 0; list.push(w.base.slice()); val.push(v); if (v > top) top = v; }
    let sum = 0; let two = 0; const p = val.map((v) => { const x = Math.exp(v - top); sum += x; two += x * x; return x; }); last.ess = sum * sum / two; const out = []; const step = sum / keep; let x = rng() * step; let acc = 0; for (let i = 0; i < p.length; i++) { acc += p[i]; while (x < acc && out.length < keep) { out.push(list[i]); x += step; } }
    for (let i = out.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }

  let paid;
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher
   * gut bekommen sind oder die er nach der gelernten Spielweise gern macht. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [[Karte, Durchgänge, Mittel, Vorliebe]], die beste zuerst.
   */
  function deep(w, rng, { rounds = 1e9, ms = 1e9, wide = 0.35, least = 24, cut = 2.6, worlds = null, steps = 7 } = {}) {
    reset(); const g = fresh(w); const stop = now() + ms; if (!worlds) mix(w, 40, rng); load(w, g); gauge(g); let arms = []; { let sum = 0; let top = -1e9; for (let i = 0; i < CN; i++) top = Math.max(top, CV[i]); for (let i = 0; i < CN; i++) sum += Math.exp(HEAT * (CV[i] - top)); for (let i = 0; i < CN; i++) arms.push({ c: CC[i], kid: used++, got: [], sum: 0, p: Math.exp(HEAT * (CV[i] - top)) / sum }); }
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
    last.n = n; return every.map((a) => [a.c, a.got.length, a.sum / Math.max(1, a.got.length), a.p]).sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  }

  /** Karte der Stufe 4: erst glaubhafte Verteilungen, dann die Suche. */
  function ponder(w, state, rng, ms) {
    const start = now(); const g = fresh(w); load(w, g); if (gauge(g) < 2) return CC[0]; w.log = story(state, w);
    const worlds = guesses(w, rng, { most: 2000, ms: ms * 0.15 }); return deep(w, rng, { worlds, ms: ms * 0.9 - (now() - start) })[0][0];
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
      if (legal.length === 1) return legal[0].id; const state = sample(); const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.85, bidMs: ms * 0.85, rounds: 60000, bid: 9000, deals: 9000 } : SKILL[level] || SKILL[2]; const w = world(state, seat, game); ready(w, state, rng, level > 1 ? 260 : 60); if (level < 3) w.fit.fill(false);   // aus fremden Ansagen auf die Blätter zu schließen, kann nur die stärkste Stufe
      const can = (id) => legal.some((a) => a.id === id);
      if (state.phase === 'trumpf') { const r = trial(w, state, [0, 1, 2, 3, -1], rng, skill.bidMs, skill.bid, 'trumpf', level === 4)[0].x; return `trumpf:${r < 0 ? 'N' : SUITS[r]}`; }
      if (state.phase === 'reizen') {
        const list = legal.map((a) => Number(a.id.slice(4))); const mine = !state.seen ? state.k / w.n : guess(w, seat) + (w.open ? 0.4 : 0); if (level === 1) { const x = Math.round(mine + (rng() - 0.5) * 2.2); return `bid:${list.reduce((a, y) => (Math.abs(y - x) < Math.abs(a - x) ? y : a))}`; }
        const near = list.filter((x) => Math.abs(x - mine) <= 2.1); return `bid:${trial(w, state, near.length ? near : list, rng, skill.bidMs, skill.bid, 'bid', level === 4)[0].x}`;
      }
      const id = (c) => `play:${w.name[c]}`; if (level === 1) { if (rng() < 0.15) return rng.pick(legal).id; const g = fresh(w); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      if (level > 3 && level !== 6) { const x = id(ponder(w, state, rng, ms)); if (can(x)) return x; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, W, world, ready, fresh, load, moves, play, habit, mix, guess, search, trial, L },
  };
};
