/*
 * KI für Euchre.
 *  Trumpf bestimmen: Für jede Möglichkeit (passen, aufnehmen, jede Farbe, mit und ohne Partner) spielt sie viele gedachte
 *  Verteilungen durch und nimmt, was im Schnitt die meisten Punkte bringt. Beim Passen denkt sie weiter: Was sagen die
 *  anderen dann vermutlich (wish)? Wer schon gepasst hat, bekommt in Gedanken kein starkes Blatt.
 *  Karten spielen: Monte-Carlo-Baumsuche. Vor jedem Durchgang wandern verdeckte Karten zwischen den anderen und den
 *  verdeckten Karten hin und her, den Rest spielt sie nach Faustregeln (habit) zu Ende.
 *
 * Karten sind Zahlen: Gruppe × 12 + Höhe, Gruppen C S H D und X (der Benny ohne Trumpf). Welche Zahl eine Karte hat, hängt
 * vom Trumpf ab, denn die beiden Buben wandern (book). Eine Hand sind fünf Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CSHDX'; const W = 12; const Q = 5; const K = Q * W; const now = () => performance.now(); const MODES = ['C', 'S', 'H', 'D', 'N', 'L'];
  const G = Uint8Array.from({ length: K }, (_, c) => (c / W) | 0); const H = Uint8Array.from({ length: K }, (_, c) => c % W);
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x); const below = (h) => (1 << h) - 1; const above = (h) => ~((2 << h) - 1); const trumpOf = (mode) => (mode && mode !== 'N' && mode !== 'L' ? SUITS.indexOf(mode) : -1);

  /** Nummer jeder Karte je Trumpf und zurück. */
  const books = {};
  function book(game, mode) { if (books[mode]) return books[mode]; const num = {}; const name = []; for (const c of [...kit.buildDeck({ ranks: [...'789TJQKA'], jokers: 1 }), 'S2.0']) { const x = SUITS.indexOf(game.group(mode, c)) * W + game.height(mode, c); num[c] = x; if (c[1] !== '2') name[x] = c; } return (books[mode] = { num, name }); }

  /* ---------------------------------------------------------- Lage */
  /** Fester Rahmen eines Spiels: Seiten, wer aussetzt, was es bringt. */
  function frame(state, { maker = state.maker, allein = state.allein, aus = state.aus, gegen = state.gegen } = {}) {
    const n = state.hands.length; const { team } = state; const sides = Math.max(...team) + 1; const { rules } = state; const solo = sides === n; const next = team.map((_, i) => { let k = i; do k = (k + 1) % n; while (aus.includes(k)); return k; });
    const m = team[maker]; const pay = Array.from({ length: 6 }, (_, t) => Array.from({ length: sides }, (_x, s) => { if (t > 2) return s === m ? (t < 5 ? 1 : allein ? rules.alleinwert : solo && n === 3 ? 3 : 2) : 0; const v = gegen !== null || (t === 0 && rules.super) ? 4 : 2; return solo && n === 3 && rules.dritt === 'minus' ? (s === m ? -v : 0) : s === m ? 0 : v; }));
    // Punkte als Wert: Gleich nahe am Ziel zählt das Erreichen mehr als jeder Punkt darüber
    const sum = Array.from({ length: sides }, (_, s) => state.sum[team.indexOf(s)]); const worth = pay.map((row) => { const v = row.map((p, s) => { if (!state.goal) return p; const left = state.goal - sum[s]; return Math.min(p, left) + (p >= left ? 1.5 : 0); }); return v.map((x, s) => (x - (v.reduce((a, b) => a + b, 0) - x) / (sides - 1)) / 4); });
    return { n, team, sides, solo, next, aus, maker, m, side: team.map((t) => t === m), active: n - aus.length, worth, mates: team.map((t, i) => team.map((u, k) => (k !== i && u === t ? k : -1)).filter((k) => k >= 0)) };
  }
  function world(state, me, game) {
    const f = frame(state); const { num } = book(game, state.mode); const name = []; const { n } = f; const base = new Int32Array(n * Q); const all = new Int32Array(Q); const was = new Int32Array(n * Q); const code = (id) => { const c = num[id]; name[c] = id; return c; }; const { genommen, dealer } = state;
    state.hands.forEach((h, i) => h.forEach((id) => { const c = code(id); base[i * Q + G[c]] |= 1 << H[c]; if (!f.aus.includes(i)) all[G[c]] |= 1 << H[c]; })); state.played.forEach((h, i) => h.forEach((id) => { const c = num[id]; was[i * Q + G[c]] |= 1 << H[c]; }));
    const rest = state.kitty.filter((x) => x.by !== me).map((x) => code(x.card)); const slots = []; for (let i = 0; i < n; i++) if (i !== me) slots.push({ i, may: [...SUITS].map((g) => !state.lim[i][g]), cards: state.hands[i].filter((c) => state.known[i][c] !== me && !(c === genommen && i === dealer)).map(code) }); if (rest.length) slots.push({ i: -1, may: [true, true, true, true, true], cards: rest });
    for (const c of rest) all[G[c]] |= 1 << H[c]; for (const i of f.aus) if (i !== me) for (const id of state.hands[i]) { const c = num[id]; all[G[c]] |= 1 << H[c]; }
    return { ...f, me, name, base, all, was, slots: slots.filter((x) => x.cards.length), T: trumpOf(state.mode), turn: state.turn, tricks: f.solo ? state.tricks[f.maker] : state.tricks.reduce((a, t, i) => a + (f.side[i] ? t : 0), 0), count: state.count, trick: state.trick.map((t) => ({ seat: t.seat, c: num[t.card] })), lean: null, log: null, num, none: Int32Array.from({ length: n }, (_, i) => [...SUITS].reduce((x, g, k) => x | (state.lim[i][g] ? 1 << k : 0), 0)) };
  }
  /** Lässt verdeckte Karten wandern. Der Spieler hat eher Trümpfe, denn sonst hätte er nicht angesagt. */
  function mix(w, steps, rng) {
    const { slots, base, T } = w; const m = slots.length; if (m < 2) return; const move = (i, c, d) => { if (i >= 0) { base[i * Q + G[c]] ^= 1 << H[c]; base[i * Q + G[d]] ^= 1 << H[d]; } };
    for (let k = 0; k < steps; k++) {
      const a = slots[(rng() * m) | 0]; const b = slots[(rng() * m) | 0]; if (a === b) continue; const p = (rng() * a.cards.length) | 0; const q = (rng() * b.cards.length) | 0; const c = a.cards[p]; const d = b.cards[q]; if (!b.may[G[c]] || !a.may[G[d]]) continue;
      if (w.lean && T >= 0) { const x = a.i === w.maker ? weight(w, c) - weight(w, d) : b.i === w.maker ? weight(w, d) - weight(w, c) : 0; if (x > 0 && rng() > Math.exp(-x)) continue; } move(a.i, c, d); move(b.i, c, d); a.cards[p] = d; b.cards[q] = c;
    }
  }
  const weight = (w, c) => (G[c] === w.T ? (H[c] >= 8 ? 1.5 : 1) : H[c] === 7 ? 0.4 : 0);

  /* ---------------------------------------------------------- Durchgang */
  const L = new Int32Array(Q);
  const fresh = (n) => ({ w: null, n, hand: new Int32Array(n * Q), all: new Int32Array(Q), none: new Int32Array(n), val: null });
  function load(w, g, base = w.base, all = w.all) {
    g.w = w; g.T = w.T; g.hand.set(base); g.all.set(all); g.turn = w.turn; g.count = w.count; g.tricks = w.tricks; g.led = -1; g.played = 0; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; if (w.none) g.none.set(w.none); else g.none.fill(0);
    for (const { seat, c } of w.trick) { if (g.led < 0) g.led = G[c]; if (g.holder < 0 || beat(g, G[c], H[c])) { g.bestG = G[c]; g.bestH = H[c]; g.holder = seat; } g.played += 1; }
  }
  const beat = (g, s, h) => (s === g.bestG ? h > g.bestH : s === 4 || (s === g.T && g.bestG !== 4));
  function moves(g) { const b = g.turn * Q; const { hand, led } = g; const same = led >= 0 ? hand[b + led] : 0; for (let s = 0; s < Q; s++) L[s] = same ? (s === led ? same : 0) : hand[b + s]; }
  function play(g, c) {
    const p = g.turn; const s = G[c]; const h = H[c]; const { w } = g; g.hand[p * Q + s] &= ~(1 << h); g.all[s] &= ~(1 << h); if (g.led < 0) { g.led = s; g.bestG = s; g.bestH = h; g.holder = p; } else { if (s !== g.led) g.none[p] |= 1 << g.led; if (beat(g, s, h)) { g.bestG = s; g.bestH = h; g.holder = p; } }
    g.played += 1; if (g.played < w.active) { g.turn = w.next[p]; return; } if (w.side[g.holder]) g.tricks += 1; g.count += 1; g.played = 0; g.led = -1; g.bestH = -1; g.turn = g.holder; g.holder = -1; if (g.count === 5) { g.done = true; g.val = w.worth[g.tricks]; }
  }

  /* ---------------------------------------------------------- Faustregeln */
  /** Eine vernünftige Karte für g.turn. Damit wird jeder Durchgang zu Ende gespielt. */
  function habit(g, rng) {
    moves(g); let only = -1; let many = 0; for (let s = 0; s < Q; s++) if (L[s]) { many += count(L[s]); only = s * W + low(L[s]); } if (many === 1) return only;
    const { w, hand, all, led, T } = g; const p = g.turn; const b = p * Q; const ours = w.side[p]; const later = w.active - 1 - g.played; const isT = (s) => s === T || s === 4; const own = T >= 0 ? count(hand[b + T]) : 0;
    if (led < 0) {
      let best = -1; let v = -1e9;
      for (let s = 0; s < Q; s++) { if (!L[s]) continue; const others = all[s] & ~hand[b + s]; const len = count(L[s]); for (let k = 0; k < 2; k++) { const h = k ? high(L[s]) : low(L[s]); if (k && len === 1) break; const up = count(others & above(h)); let y = rng() * 1.1; if (isT(s)) y += ours ? (up ? (own > 2 ? 1.2 : -0.6) : 3.4) - (k ? 0 : 0.6) : up ? -2.2 : 0.8; else y += up ? -up * 0.5 - (k ? 0.2 : 0) + (len === 1 && own ? 0.8 : 0) : 2.7 - (count(others) < 3 ? 1 : 0); if (y > v) { v = y; best = s * W + h; } } } return best;
    }
    const friend = g.holder !== p && w.team[g.holder] === w.team[p] && !w.solo; const allies = friend || (w.solo && !ours && !w.side[g.holder]); const others = all[g.bestG] & ~hand[b + g.bestG]; const firm = !later || (!(others & above(g.bestH)) && (isT(g.bestG) || g.bestG === led)); const x = L[led];
    if (x && hand[b + led]) { const at = led * W; const over = g.bestG === led ? x & above(g.bestH) : 0; if (!over || (allies && (firm || g.bestH > 5))) return at + low(x); if (!later) return at + low(over); const top = high(over); const o = all[led] & ~hand[b + led]; return at + (!(o & above(top)) || rng() < 0.75 ? top : low(x)); }
    let bs = -1; let beaters = 0; for (const s of [T, 4]) if (s >= 0 && L[s] && bs < 0) { const o = s === g.bestG ? L[s] & above(g.bestH) : beat(g, s, 0) ? L[s] : 0; if (o) { beaters = o; bs = s; } }
    if (beaters && !(allies && (firm || rng() < 0.7))) return bs * W + low(beaters);
    let best = -1; let v = -1e9; for (let s = 0; s < Q; s++) { if (!L[s]) continue; const h = low(L[s]); const o = all[s] & ~hand[b + s]; const y = (isT(s) ? -9 : 0) - h * 0.4 - (o & above(h) ? 0 : 3) + (count(L[s]) === 1 && own ? 0.9 : 0) + rng() * 0.6; if (y > v) { v = y; best = s * W + h; } } return best;
  }

  /* ---------------------------------------------------------- Trumpf bestimmen */
  /** Ungefähre Stiche eines Blatts bei diesem Trumpf, ohne den Partner. at: Anfang in m. */
  function est(m, at, T) {
    let v = 0; if (T >= 0) { const x = m[at + T]; const n = count(x); for (let y = x; y; y &= y - 1) { const h = low(y); v += h >= 9 ? 1.05 : h === 8 ? 0.9 : h === 7 ? 0.72 : h === 6 ? 0.6 : 0.45; } for (let s = 0; s < 4; s++) { if (s === T) continue; const y = m[at + s]; if (y >> 7 & 1) v += count(y) > 2 ? 0.45 : 0.6; if (y >> 6 & 1 && count(y) > 1) v += 0.15; if (!y && n) v += 0.25; } return v; }
    if (m[at + 4]) v += 1; for (let s = 0; s < 4; s++) { let y = m[at + s]; let h = 7; while (y >> h & 1) { v += h === 7 ? 0.95 : 0.7; y ^= 1 << h; h--; } if (y >> 6 & 1) v += 0.35; } return v;
  }
  const LIMIT = { take: 1.95, other: 2.35, name: 1.95, alone: 3.55 };   // ab hier sagt in Gedanken jemand an
  /** Legt aus sechs Karten die schwächste weg: möglichst die einzige einer Farbe, nie einen Trumpf. */
  function drop(m, at, T) { let best = -1; let v = -1e9; const n = T >= 0 ? count(m[at + T]) : 0; for (let s = 0; s < Q; s++) { if (!m[at + s]) continue; const h = low(m[at + s]); const len = count(m[at + s]); const y = (s === T || s === 4 ? -30 - h : -h * 1.1 - (h === 7 ? 5 : 0)) + (len === 1 && n && s !== T ? 3 : 0) - (len === 2 && m[at + s] >> 6 & 1 ? 1 : 0); if (y > v) { v = y; best = s * W + h; } } m[at + G[best]] &= ~(1 << H[best]); return best; }

  /** Gedachte Verteilung vor dem Spiel: Karten je Sitz als Namen. */
  function dealer(state, me, game, rng) {
    const n = state.hands.length; const open = [...state.hands.flatMap((h, i) => (i === me ? [] : h)), ...state.kitty.filter((x) => x.by !== me).map((x) => x.card)]; const { num } = book(game, state.farbe); const T = trumpOf(state.farbe); const temp = new Int32Array(Q); const passed = state.said.map((x, i) => i !== me && (x === 'passt' || state.phase === 'farbe'));
    return () => { let hands; for (let k = 0; k < 6; k++) { for (let i = open.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = open[i]; open[i] = open[j]; open[j] = t; } let at = 0; hands = state.hands.map((h, i) => (i === me ? h : open.slice(at, at += h.length))); let bad = false; for (let i = 0; i < n && !bad; i++) if (passed[i]) { temp.fill(0); for (const c of hands[i]) temp[G[num[c]]] |= 1 << H[num[c]]; if (i === state.dealer) temp[G[num[state.up]]] |= 1 << H[num[state.up]]; if (est(temp, 0, T) > (i === state.dealer || state.team[i] === state.team[state.dealer] ? LIMIT.take : LIMIT.other) + 0.25 && rng() < 0.85) bad = true; } if (!bad) break; } return { hands, rest: open.slice(open.length - 1) }; };
  }
  /** Mittlerer Wert jeder Möglichkeit für me. Eine Möglichkeit ist 'passen' oder { mode, allein }. */
  function trial(state, me, game, list, rng, ms, most, smart = false) {
    const n = state.hands.length; const next = dealer(state, me, game, rng); const g = fresh(n); const base = new Int32Array(n * Q); const all = new Int32Array(Q); const temp = new Int32Array(Q); const sum = list.map(() => 0); const stop = now() + ms; const frames = new Map(); const d = state.dealer; const pick = state.phase === 'nehmen'; const { rules } = state; let k = 0; const order = game.order(state); const left = state.queue.slice(1);
    const run = (hands, maker, mode, allein, take, dice) => {
      const key = `${maker}${allein}`; let f = frames.get(key); if (!f) { f = frame(state, { maker, allein, aus: allein ? game.mates(state, maker) : [], gegen: null }); frames.set(key, f); } const { num } = book(game, mode); const T = trumpOf(mode); base.fill(0); all.fill(0);
      hands.forEach((h, i) => { for (const id of h) { const c = num[id]; base[i * Q + G[c]] |= 1 << H[c]; } }); if (take && !f.aus.includes(d)) { const c = num[state.up]; base[d * Q + G[c]] |= 1 << H[c]; drop(base, d * Q, T); } for (let i = 0; i < n; i++) if (!f.aus.includes(i)) for (let s = 0; s < Q; s++) all[s] |= base[i * Q + s];
      let first = order[0]; if (f.aus.includes(first)) first = f.next[first]; if (allein && rules.aufspiel === 'gegner') first = f.next[maker]; const w = { ...f, T, turn: first, count: 0, tricks: 0, trick: [] }; load(w, g, base, all); while (!g.done) play(g, smart ? wise(g, dice) : habit(g, dice)); return g.val[state.team[me]];
    };
    /** Was sagt Sitz i in Gedanken? Liefert { mode, allein } oder null. */
    const wish = (hands, i, first, must) => { const look = (mode, plus) => { const { num } = book(game, mode); temp.fill(0); for (const id of hands[i]) temp[G[num[id]]] |= 1 << H[num[id]]; if (plus) temp[G[num[state.up]]] |= 1 << H[num[state.up]]; return est(temp, 0, trumpOf(mode)); }; const pal = !rules.partnerallein && game.mates(state, i).length > 0;
      if (first) { const own = i === d; const v = look(state.farbe, own) - (own ? 0.15 : 0); const lim = own || state.team[i] === state.team[d] ? LIMIT.take : LIMIT.other; return v >= lim ? { mode: state.farbe, allein: pal && v >= LIMIT.alone } : null; }
      let best = null; let v = -1; for (const mode of MODES) if (mode !== state.farbe && ('CSHD'.includes(mode) || (mode === 'N' && rules.ohne !== 'nein') || (mode === 'L' && rules.ohne === 'beide'))) { const x = look(mode, false) - ('NL'.includes(mode) ? 0.35 : 0); if (x > v) { v = x; best = mode; } } return must || v >= LIMIT.name ? { mode: best, allein: pal && v >= LIMIT.alone } : null; };
    for (; k < most && (k < 16 || now() < stop); k++) {
      const { hands } = next(); const seed = (rng() * 2 ** 31) | 0;
      list.forEach((x, j) => {
        const dice = kit.makeRng(seed); if (x !== 'passen') { sum[j] += run(hands, me, x.mode, x.allein, pick, dice); return; }
        if (pick) for (const i of left) { const v = wish(hands, i, true); if (v) { sum[j] += run(hands, i, v.mode, v.allein, true, dice); return; } }
        for (const i of pick ? order : left) { const v = wish(hands, i, false, rules.alle === 'geber' && i === d); if (v) { sum[j] += run(hands, i, v.mode, v.allein, false, dice); return; } }
      });
    }
    return list.map((x, j) => ({ x, v: sum[j] / k - (x.allein ? 0.1 : 0) })).sort((a, b) => b.v - a.v);   // Alleingänge sehen in Gedanken etwas zu gut aus
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 16000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * K); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); paid = new Float64Array(SIZE * 8); } paid.fill(0, 0, used * 8); kids.fill(0, 0, used * K); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
  function thin(g, s) { const own = g.hand[g.turn * Q + s]; let others = g.all[s] & ~own; if (g.led >= 0 && g.bestG === s) others |= 1 << g.bestH; let out = 0; let last = -1; for (let x = L[s]; x; x &= x - 1) { const h = low(x); if (last < 0 || others & below(h) & above(last)) out |= 1 << h; last = h; } return out; }
  function search(w, rng, { rounds, ms }) {
    reset(); const g = fresh(w.n); const path = []; const actor = []; const stop = now() + ms; mix(w, 25, rng);
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && now() > stop) break; mix(w, 6, rng); load(w, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { play(g, habit(g, rng)); continue; } moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0;
        for (let s = 0; s < Q; s++) for (let x = L[s] && thin(g, s); x; x &= x - 1) { const c = s * W + low(x); const k = kids[node * K + c]; let v; if (!k) v = 50 + rng(); else { could[k] += 1; v = won[k] / seen[k] + 0.35 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); } if (v > score) { score = v; best = c; kid = k; } }
        if (!kid) { kid = used++; kids[node * K + best] = kid; could[kid] = 1; grown = true; } path.push(kid); actor.push(p); node = kid; play(g, best);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[w.team[actor[i]]]; }
    }
    const list = []; for (let c = 0; c < K; c++) { const k = kids[c]; if (k && seen[k]) list.push({ c, n: seen[k], mean: won[k] / seen[k] }); } return list.sort((a, b) => b.n - a.n);
  }

  /* ---------------------------------------------------------- Gelernte Spielweise (Stufe 4) */
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle: je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend
   * Partien der Suche gegen sich selbst. Damit spielen alle in den gedachten Partien, und damit prüft Stufe 4, ob ein Blatt zu dem passt, was sein Besitzer gelegt hat.
   */
  const GELERNT = [0.023969, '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'];
  let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; };

  const A1 = room(3 * 2 * 12 * 4); const A2 = room(15 * 2 * 2 * 4); const A3 = room(2 * 5 * 5 * 3 * 2); const A4 = room(6 * 2 * 4 * 3 * 3); const A5 = room(2 * 2 * 2 * 3 * 2); const A6 = room(12 * 4 * 2 * 5); const A7 = room(2 * 3 * 2 * 4 * 5);
  const F1 = room(3 * 6 * 3 * 2 * 5); const F2 = room(3 * 5 * 5 * 2 * 3); const F3 = room(12 * 6 * 2 * 3); const F4 = room(12 * 12 * 3 * 2); const F5 = room(15 * 2 * 6 * 3); const F6 = room(6 * 4 * 5 * 2); const F7 = room(2 * 6 * 3 * 3);
  const D1 = room(4 * 3 * 3 * 2 * 5); const D2 = room(4 * 12 * 3 * 3); const D3 = room(4 * 5 * 5 * 3 * 2); const D4 = room(4 * 12 * 3 * 2); const D5 = room(12 * 4 * 2 * 4); const D6 = room(15 * 2 * 4 * 3); const D7 = room(4 * 4 * 3 * 3);
  const HINT = room(3 * 3 * 15 * 2); const NT = 8;

  let TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP); const CC = new Int32Array(64); const CV = new Float64Array(64); const CI = new Int32Array(64 * NT); let CN = 0;
  const half = () => 0.5;
  /** Bewertet alle erlaubten Karten des Sitzes am Zug: CC Karten, CV Werte, CI die benutzten Zeilen. Sieht nur, was dieser Sitz sieht. */
  function gauge(g) {
    const hint = habit(g, half); CN = 0; const { w, hand, all, led, none, T } = g; const p = g.turn; const b = p * Q; const ours = w.side[p] ? 1 : 0; const role = !ours ? 2 : p === w.maker ? 0 : 1; const at = min(g.count, 4); const st = (at * (at + 1) / 2 + min(g.tricks, at)) * 2 + ours; const later = w.active - 1 - g.played; const pos = min(later, 2); const isT = (s) => s === T || s === 4; const own = (T >= 0 ? count(hand[b + T]) : 0) + count(hand[b + 4]); const ns = min(own, 3); const trumps = min((T >= 0 ? count(all[T] & ~hand[b + T]) : 0) + count(all[4] & ~hand[b + 4]), 5); const lone = w.active < w.n ? 1 : 0; const friend = (i) => i !== p && (w.solo ? !ours && !w.side[i] : w.team[i] === w.team[p]);
    if (led < 0) {
      for (let s = 0; s < Q; s++) {
        if (!L[s]) continue; const mine = hand[b + s]; const others = all[s] & ~mine; const len = min(count(mine), 4); const sc = isT(s) ? 1 : 0; let foe = 0; let pal = 0; for (let i = 0; i < w.n; i++) if (i !== p && !w.aus.includes(i) && none[i] >> s & 1 && !(T >= 0 && none[i] >> T & 1)) { if (friend(i)) pal = 1; else foe = 1; }
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 4); const dn = min(count(others & below(h)), 4); const i = CN * NT;
          CI[i] = A1 + ((role * 2 + sc) * 12 + h) * 4 + ns; CI[i + 1] = A2 + (st * 2 + sc) * 4 + min(up, 3); CI[i + 2] = A3 + (((sc * 5 + up) * 5 + dn) * 3 + min(len, 3) - 1) * 2 + ours; CI[i + 3] = A4 + (((trumps * 2 + sc) * 4 + min(up, 3)) * 3 + role) * 3 + min(ns, 2); CI[i + 4] = A5 + (((foe * 2 + pal) * 2 + sc) * 3 + min(up, 2)) * 2 + ours; CI[i + 5] = A6 + ((h * 4 + len - 1) * 2 + sc) * 5 + at; CI[i + 6] = A7 + (((lone * 3 + role) * 2 + sc) * 4 + min(up, 3)) * 5 + at; CC[CN++] = s * W + h;
        }
      }
    } else {
      const lit = all[g.bestG] & ~hand[b + g.bestG]; const firm = !later || (!(lit & above(g.bestH)) && (isT(g.bestG) || !trumps)); const hold = friend(g.holder) ? (firm ? 2 : 1) : 0; const bh = g.bestH;
      if (hand[b + led]) {
        const s = led; const mine = hand[b + s]; const others = all[s] & ~mine; const len = min(count(mine), 4) - 1; const tr = isT(s) ? 1 : 0; const cut = g.bestG !== s; const list = thin(g, s); const over = cut ? 0 : list & above(g.bestH); const under = list & ~over; const lo = over ? low(over) : -1; const ho = over ? high(over) : -1; const hu = under ? high(under) : -1;
        for (let x = list; x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 4); const dn = min(count(others & below(h)), 4); const o = over >> h & 1; const kind = o ? (h === lo ? (lo === ho ? 5 : 2) : h === ho ? 3 : 4) : h === hu ? 0 : 1; const i = CN * NT;
          CI[i] = F1 + (((pos * 6 + kind) * 3 + hold) * 2 + ours) * 5 + at; CI[i + 1] = F2 + (((pos * 5 + up) * 5 + dn) * 2 + o) * 3 + hold; CI[i + 2] = F3 + ((h * 6 + kind) * 2 + tr) * 3 + role; CI[i + 3] = F4 + (((cut ? 0 : bh) * 12 + h) * 3 + pos) * 2 + (hold ? 1 : 0); CI[i + 4] = F5 + (st * 6 + kind) * 3 + pos; CI[i + 5] = F6 + ((kind * 4 + len) * 5 + at) * 2 + tr; CI[i + 6] = F7 + ((lone * 6 + kind) * 3 + pos) * 3 + role; CC[CN++] = s * W + h;
        }
      } else for (let s = 0; s < Q; s++) {
        if (!L[s]) continue; const mine = hand[b + s]; const others = all[s] & ~mine; const len = min(count(mine), 4);
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const wins = beat(g, s, h); const up = min(count(others & above(h)), 4); const dn = min(count(others & below(h)), 4); const type = !isT(s) ? (len === 1 ? 1 : 0) : wins ? 2 : 3; const i = CN * NT;
          CI[i] = D1 + (((type * 3 + hold) * 3 + pos) * 2 + ours) * 5 + at; CI[i + 1] = D2 + ((type * 12 + h) * 3 + pos) * 3 + hold; CI[i + 2] = D3 + (((type * 5 + up) * 5 + dn) * 3 + min(len, 3) - 1) * 2 + ours; CI[i + 3] = D4 + ((type * 12 + bh) * 3 + hold) * 2 + (isT(g.bestG) ? 1 : 0); CI[i + 4] = D5 + ((h * 4 + len - 1) * 2 + (isT(s) ? 1 : 0)) * 4 + ns; CI[i + 5] = D6 + (st * 4 + type) * 3 + hold; CI[i + 6] = D7 + ((type * 4 + ns) * 3 + min(len, 3) - 1) * 3 + role; CC[CN++] = s * W + h;
        }
      }
    }
    { const t = HINT + (((led < 0 ? 0 : hand[b + led] ? 1 : 2) * 3 + role) * 15 + (st >> 1)) * 2; let mine = -1; for (let i = 0; i < CN; i++) { const c = CC[i]; CI[i * NT + 7] = t; if (G[c] === G[hint] && c <= hint && (mine < 0 || c > CC[mine])) mine = i; } if (mine >= 0) CI[mine * NT + 7] += 1; }   // was die Faustregel täte
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; CV[i] = v; }
    return CN;
  }

  /** Wer hat in dieser Runde was gelegt, der Reihe nach? Der Tisch kennt die Karten je Sitz, die Reihenfolge ergibt sich aus den Stichen. */
  function story(state, w) {
    const { n } = w; const { num } = w; const was = state.played.map((l) => l.map((c) => num[c])); if (!w.count) return w.trick.map((t) => [t.seat, t.c]); const on = Array.from({ length: n }, (_, i) => i).filter((i) => !w.aus.includes(i)); if (on.some((i) => was[i].length < w.count) || state.last?.cards?.length !== on.length) return null;
    for (let k = 0; k < n; k++) {
      let lead = (state.dealer + 1 + k) % n; if (w.aus.includes(lead)) continue; const log = []; let ok = true;
      for (let t = 0; t < w.count && ok; t++) { let best = lead; const from = lead; let p = from; for (let i = 0; i < on.length; i++) { const c = was[p][t]; const x = was[best][t]; log.push([p, c]); if (i && (G[c] === G[x] ? c > x : G[c] === 4 || (G[c] === w.T && G[x] !== 4))) best = p; p = w.next[p]; } if (t === w.count - 1 && state.last.cards[0].seat !== from) ok = false; lead = best; }
      if (ok && lead === (w.trick.length ? w.trick[0].seat : w.turn)) { for (const t of w.trick) log.push([t.seat, t.c]); return log; }
    } return null;
  }
  /** Stellt den Anfang der Runde wieder her: die gedachten Hände samt allem, was schon gefallen ist. */
  function dawn(w, g) {
    g.w = w; g.T = w.T; g.hand.set(w.base); g.all.set(w.all); for (const [p, c] of w.log) { g.hand[p * Q + G[c]] |= 1 << H[c]; g.all[G[c]] |= 1 << H[c]; }
    g.turn = w.log.length ? w.log[0][0] : w.turn; g.count = 0; g.tricks = 0; g.led = -1; g.played = 0; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; g.none.fill(0);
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
    const g = fresh(w.n); const stop = now() + ms; const list = []; const val = []; let top = -1e9; mix(w, 60, rng);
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
    reset(); const g = fresh(w.n); const stop = now() + ms; if (!worlds) mix(w, 40, rng); load(w, g); gauge(g); let arms = []; { let sum = 0; let top = -1e9; for (let i = 0; i < CN; i++) top = Math.max(top, CV[i]); for (let i = 0; i < CN; i++) sum += Math.exp(HEAT * (CV[i] - top)); for (let i = 0; i < CN; i++) arms.push({ c: CC[i], kid: used++, got: [], sum: 0, p: Math.exp(HEAT * (CV[i] - top)) / sum }); }
    const every = arms.slice(); const path = []; let n = 0;
    for (; n < rounds && arms.length > 1; n++) {
      if ((n & 3) === 3 && n > 7 && now() > stop) break; const seed = (rng() * 2 ** 32) | 0; if (worlds) w.base.set(worlds[n % worlds.length]); else mix(w, steps, rng);
      for (const arm of arms) {
        load(w, g); path.length = 0; let node = arm.kid; const me = g.turn; play(g, arm.c); let grown = false; const r = dice(seed);
        while (!g.done) {
          if (grown || used >= SIZE - 2) { play(g, wise(g, r)); continue; }
          const k = gauge(g); let top = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(HEAT * 0.5 * (CV[i] - top)); const root = Math.sqrt(seen[node] + 1); const p = w.team[g.turn]; let best = -1; let score = -1e9; let kid = 0; const mean = seen[node] ? paid[node * 8 + p] / seen[node] : 0;
          for (let i = 0; i < k; i++) { const q = kids[node * K + CC[i]]; const m = q ? seen[q] : 0; const v = (m ? paid[q * 8 + p] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (v > score) { score = v; best = CC[i]; kid = q; } }
          if (!kid) { kid = used++; kids[node * K + best] = kid; grown = true; } path.push(kid); play(g, best); node = kid;
        }
        const v = g.val[w.team[me]]; arm.got.push(v); arm.sum += v; path.push(arm.kid); const m = g.val.length; for (const q of path) { seen[q] += 1; for (let i = 0; i < m; i++) paid[q * 8 + i] += g.val[i]; }
      }
      if (n + 1 >= least && (n & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (n + 1); for (let i = 0; i <= n; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / n / (n + 1)) || (v === 0 && n < 40); }); }
    }
    last.n = n; return every.map((a) => [a.c, a.got.length, a.sum / Math.max(1, a.got.length), a.p]).sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  }

  /** Karte der Stufe 4: erst glaubhafte Verteilungen, dann die Suche. */
  function ponder(w, state, rng, ms) {
    const start = now(); const g = fresh(w.n); load(w, g); if (gauge(g) < 2) return CC[0]; w.log = story(state, w);
    const worlds = guesses(w, rng, { most: 2000, ms: ms * 0.15 }); return deep(w, rng, { worlds, ms: ms * 0.9 - (now() - start) })[0][0];
  }

  const SKILL = { 1: {}, 2: { rounds: 40, ms: 50, deals: 14, bidMs: 40 }, 3: { rounds: 5000, ms: 100, deals: 900, bidMs: 110 } };
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id; const state = sample(); const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.85, bidMs: ms * 0.85, rounds: 60000, bid: 9000, deals: 9000 } : SKILL[level] || SKILL[2]; const can = (id) => legal.some((a) => a.id === id); const { phase, mode } = state;
      const masks = (hand, m) => { const { num } = book(game, m); const x = new Int32Array(Q); for (const id of hand) x[G[num[id]]] |= 1 << H[num[id]]; return x; };
      if (phase === 'tausch') return can('neu') ? 'neu' : legal.find((a) => a.id.startsWith('unten')).id;
      if (phase === 'ablegen' || (phase === 'beste' && seat === state.maker)) { if (level === 1 && rng() < 0.3) return rng.pick(legal).id; const m = masks(state.hands[seat], mode); const c = drop(m, 0, trumpOf(mode)); const { num } = book(game, mode); return `leg:${state.hands[seat].find((id) => num[id] === c)}`; }
      if (phase === 'beste') { const value = (c) => (game.group(mode, c) === mode ? 20 : 0) + game.height(mode, c); return `gib:${state.hands[seat].slice().sort((a, b) => value(b) - value(a))[0]}`; }
      if (phase === 'nehmen' || phase === 'farbe') {
        /* Allein spielen ist in der zweiten Runde ein Schalter: Er steht hier als eigene Möglichkeit je Farbe, und die KI stellt ihn um, bevor sie nennt. */
        const list = legal.flatMap(({ id }) => { const [verb, a] = id.split(':'); return verb === 'passen' ? ['passen'] : verb === 'nehmen' ? [{ mode: state.farbe, allein: a === 'allein', id }] : verb === 'farbe' ? [{ mode: a, allein: state.will, id }, ...(can('allein') && !state.will ? [{ mode: a, allein: true, id: 'allein' }] : [])] : []; }).filter((x) => x !== 'passen' || !state.will);
        if (level === 1) { const best = list.filter((x) => x !== 'passen').map((x) => { const hand = phase === 'nehmen' && seat === state.dealer ? [...state.hands[seat], state.up] : state.hands[seat]; return { id: x.id, v: est(masks(hand, x.mode), 0, trumpOf(x.mode)) - (x.allein ? 1.6 : 0) + (rng() - 0.5) * 1.6 }; }).sort((a, b) => b.v - a.v)[0]; return best.v > 2.1 || !can('passen') ? best.id : 'passen'; }
        const all = trial(state, seat, game, list, rng, skill.bidMs, skill.deals, level === 4); const top = all[0]; return top.x === 'passen' ? 'passen' : top.x.id;
      }
      if (phase === 'gegen') {
        const w = world(state, seat, game); w.trick = []; const alone = { ...w, ...frame(state, { aus: [...state.aus, ...game.mates(state, seat)], gegen: seat }) }; const g = fresh(w.n); const first = (x) => { let i = state.dealer; do i = (i + 1) % w.n; while (x.aus.includes(i)); return state.allein && state.rules.aufspiel === 'gegner' ? x.next[state.maker] : i; }; w.turn = first(w); alone.turn = first(alone); let a = 0; let b = 0; const stop = now() + 60; w.lean = true;
        for (let k = 0; k < 400 && (k < 20 || now() < stop); k++) { mix(w, 8, rng); load(w, g); while (!g.done) play(g, habit(g, rng)); a += g.val[w.team[seat]]; load(alone, g); while (!g.done) play(g, habit(g, rng)); b += g.val[w.team[seat]]; } return b > a + 4 ? 'gegen' : 'weiter';
      }
      const w = world(state, seat, game); w.lean = level > 2; const id = (c) => `play:${w.name[c]}`; if (level === 1) { if (rng() < 0.2) return rng.pick(legal).id; const g = fresh(w.n); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      if (level > 3 && level !== 6) { const x = id(ponder(w, state, rng, ms)); if (can(x)) return x; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, LIMIT, W, world, fresh, load, moves, play, habit, mix, est, search, trial, L },
  };
};
