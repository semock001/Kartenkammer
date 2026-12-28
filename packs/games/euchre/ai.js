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
  function dealer(state, me, game, rng, smart = false) {
    const n = state.hands.length; const open = [...state.hands.flatMap((h, i) => (i === me ? [] : h)), ...state.kitty.filter((x) => x.by !== me).map((x) => x.card)]; const { num } = book(game, state.farbe); const T = trumpOf(state.farbe); const temp = new Int32Array(Q); const passed = state.said.map((x, i) => i !== me && (x === 'passt' || state.phase === 'farbe'));
    return () => { let hands; for (let k = 0; k < 6; k++) { for (let i = open.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = open[i]; open[i] = open[j]; open[j] = t; } let at = 0; hands = state.hands.map((h, i) => (i === me ? h : open.slice(at, at += h.length))); let bad = false; for (let i = 0; i < n && !bad; i++) if (passed[i]) { temp.fill(0); for (const c of hands[i]) temp[G[num[c]]] |= 1 << H[num[c]]; if (i === state.dealer) temp[G[num[state.up]]] |= 1 << H[num[state.up]]; if (smart ? rng() < chance(SAGT.nehmen[roleOf(state, i)], est(temp, 0, T)) : est(temp, 0, T) > (i === state.dealer || state.team[i] === state.team[state.dealer] ? LIMIT.take : LIMIT.other) + 0.25 && rng() < 0.85) bad = true; } if (!bad) break; } return { hands, rest: open.slice(open.length - 1) }; };
  }
  /** Mittlerer Wert jeder Möglichkeit für me. Eine Möglichkeit ist 'passen' oder { mode, allein }. */
  function trial(state, me, game, list, rng, ms, most, smart = false) {
    const n = state.hands.length; const next = dealer(state, me, game, rng, smart); const g = fresh(n); const base = new Int32Array(n * Q); const all = new Int32Array(Q); const temp = new Int32Array(Q); const sum = list.map(() => 0); const stop = now() + ms; const frames = new Map(); const d = state.dealer; const pick = state.phase === 'nehmen'; const { rules } = state; let k = 0; const order = game.order(state); const left = state.queue.slice(1);
    const run = (hands, maker, mode, allein, take, dice) => {
      const key = `${maker}${allein}`; let f = frames.get(key); if (!f) { f = frame(state, { maker, allein, aus: allein ? game.mates(state, maker) : [], gegen: null }); frames.set(key, f); } const { num } = book(game, mode); const T = trumpOf(mode); base.fill(0); all.fill(0);
      hands.forEach((h, i) => { for (const id of h) { const c = num[id]; base[i * Q + G[c]] |= 1 << H[c]; } }); if (take && !f.aus.includes(d)) { const c = num[state.up]; base[d * Q + G[c]] |= 1 << H[c]; drop(base, d * Q, T); } for (let i = 0; i < n; i++) if (!f.aus.includes(i)) for (let s = 0; s < Q; s++) all[s] |= base[i * Q + s];
      let first = order[0]; if (f.aus.includes(first)) first = f.next[first]; if (allein && rules.aufspiel === 'gegner') first = f.next[maker]; const w = { ...f, T, turn: first, count: 0, tricks: 0, trick: [] }; load(w, g, base, all); while (!g.done) play(g, smart ? wise(g, dice) : habit(g, dice)); return g.val[state.team[me]];
    };
    /** Was sagt Sitz i in Gedanken? Liefert { mode, allein } oder null. */
    const wish = (hands, i, first, must) => { const soll = smart ? SAGT : null; const look = (mode, plus) => { const { num } = book(game, mode); temp.fill(0); for (const id of hands[i]) temp[G[num[id]]] |= 1 << H[num[id]]; if (plus) temp[G[num[state.up]]] |= 1 << H[num[state.up]]; return est(temp, 0, trumpOf(mode)); }; const pal = !rules.partnerallein && game.mates(state, i).length > 0;
      if (first) { const own = i === d; const v = look(state.farbe, own) - (own ? 0.15 : 0); const lim = soll ? soll.nehmen[roleOf(state, i)][0] : own || state.team[i] === state.team[d] ? LIMIT.take : LIMIT.other; return v >= lim ? { mode: state.farbe, allein: pal && v >= LIMIT.alone } : null; }
      let best = null; let v = -1; for (const mode of MODES) if (mode !== state.farbe && ('CSHD'.includes(mode) || (mode === 'N' && rules.ohne !== 'nein') || (mode === 'L' && rules.ohne === 'beide'))) { const x = look(mode, false) - ('NL'.includes(mode) ? 0.35 : 0); if (x > v) { v = x; best = mode; } } return must || v >= (soll ? soll.farbe[roleOf(state, i)][0] : LIMIT.name) ? { mode: best, allein: pal && v >= LIMIT.alone } : null; };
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
  const GELERNT = [0.022637, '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'];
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
  /** Ab welcher Blattstärke (est) sagt jemand an? Gemessen an einigen Tausend Partien: Mitte und Steilheit je Rolle (Geber, sein Partner, Gegner), erste und zweite Runde. */
  const SAGT = { nehmen: [[1.67, 2.5], [1.84, 2.3], [3.05, 2]], farbe: [[1.5, 2], [1.55, 1.7], [1.45, 1.9]], allein: [3.4, 2] };
  const roleOf = (state, i) => (i === state.dealer ? 0 : state.team[i] === state.team[state.dealer] ? 1 : 2); const chance = ([mid, steep], v) => 1 / (1 + Math.exp(-steep * (v - mid)));
  /** Wie gut passen gedachte Hände zu dem, was jeder beim Bestimmen des Trumpfs gesagt hat? Liefert eine Funktion über w.base oder null. */
  function spoken(state, w, game) {
    const { farbe, mode, maker, dealer, up } = state; if (maker === null || !farbe || !'CSHD'.includes(farbe) || !'CSHD'.includes(mode)) return null; const order = game.order(state); const first = mode === farbe; const conv = {}; for (const m of 'CSHD') { const { num } = book(game, m); conv[m] = w.name.map((id) => (id ? num[id] : -1)); } const upNum = w.num[up];
    const past = Array.from({ length: w.n }, () => []); state.played.forEach((l, i) => l.forEach((id) => past[i].push(w.num[id]))); const at = order.indexOf(maker); const jobs = [];
    order.forEach((i, k) => { if (i === w.me) return; const acts = []; if (first) { if (k <= at) acts.push([farbe, k === at, true]); } else { acts.push([farbe, false, true]); if (k < at) acts.push([null, false, false]); else if (k === at) acts.push([mode, true, false]); } if (acts.length) jobs.push({ i, acts }); });
    const m = new Int32Array(Q); const cards = []; const rate = (suit, plus, minus) => { m.fill(0); const c2 = conv[suit]; for (const c of cards) if (c !== minus) { const x = c2[c]; m[G[x]] |= 1 << H[x]; } if (plus >= 0) { const x = c2[plus]; m[G[x]] |= 1 << H[x]; } return est(m, 0, SUITS.indexOf(suit)); };
    return (base) => {
      let v = 0; for (const { i, acts } of jobs) {
        cards.length = 0; for (let s = 0; s < Q; s++) for (let x = base[i * Q + s]; x; x &= x - 1) cards.push(s * W + low(x)); for (const c of past[i]) cards.push(c); const role = roleOf(state, i); const own = i === dealer; const minus = own && first ? upNum : -1;
        for (const [suit, yes, one] of acts) { let e; if (suit) e = rate(suit, one && own && !first ? upNum : one && own ? upNum : -1, minus); else { e = 0; for (const s of 'CSHD') if (s !== farbe) e = Math.max(e, rate(s, -1, -1)); } const p = chance(SAGT[one ? 'nehmen' : 'farbe'][role], e); v += Math.log(0.02 + 0.98 * (yes ? p : 1 - p)); if (yes && !one) for (const s of 'CSHD') if (s !== farbe && s !== suit && rate(s, -1, -1) > e + 0.3) { v -= 1; break; } if (yes && state.allein) v += Math.log(0.05 + 0.95 * chance(SAGT.allein, e)); }
      } return 0.8 * v;
    };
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
  function ponder(w, state, rng, ms, game) {
    const start = now(); const g = fresh(w.n); load(w, g); if (gauge(g) < 2) return CC[0]; w.log = story(state, w); w.lean = false; w.said = spoken(state, w, game);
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
      if (level > 3 && level !== 6) { const x = id(ponder(w, state, rng, ms, game)); if (can(x)) return x; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, LIMIT, W, world, fresh, load, moves, play, habit, mix, est, search, trial, L },
  };
};
