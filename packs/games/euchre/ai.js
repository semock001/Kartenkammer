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
    return { ...f, me, name, base, all, was, slots: slots.filter((x) => x.cards.length), T: trumpOf(state.mode), turn: state.turn, tricks: f.solo ? state.tricks[f.maker] : state.tricks.reduce((a, t, i) => a + (f.side[i] ? t : 0), 0), count: state.count, trick: state.trick.map((t) => ({ seat: t.seat, c: num[t.card] })), lean: null };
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
  const fresh = (n) => ({ w: null, n, hand: new Int32Array(n * Q), all: new Int32Array(Q), val: null });
  function load(w, g, base = w.base, all = w.all) {
    g.w = w; g.T = w.T; g.hand.set(base); g.all.set(all); g.turn = w.turn; g.count = w.count; g.tricks = w.tricks; g.led = -1; g.played = 0; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false;
    for (const { seat, c } of w.trick) { if (g.led < 0) g.led = G[c]; if (g.holder < 0 || beat(g, G[c], H[c])) { g.bestG = G[c]; g.bestH = H[c]; g.holder = seat; } g.played += 1; }
  }
  const beat = (g, s, h) => (s === g.bestG ? h > g.bestH : s === 4 || (s === g.T && g.bestG !== 4));
  function moves(g) { const b = g.turn * Q; const { hand, led } = g; const same = led >= 0 ? hand[b + led] : 0; for (let s = 0; s < Q; s++) L[s] = same ? (s === led ? same : 0) : hand[b + s]; }
  function play(g, c) {
    const p = g.turn; const s = G[c]; const h = H[c]; const { w } = g; g.hand[p * Q + s] &= ~(1 << h); g.all[s] &= ~(1 << h); if (g.led < 0) { g.led = s; g.bestG = s; g.bestH = h; g.holder = p; } else if (beat(g, s, h)) { g.bestG = s; g.bestH = h; g.holder = p; }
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
  function trial(state, me, game, list, rng, ms, most) {
    const n = state.hands.length; const next = dealer(state, me, game, rng); const g = fresh(n); const base = new Int32Array(n * Q); const all = new Int32Array(Q); const temp = new Int32Array(Q); const sum = list.map(() => 0); const stop = now() + ms; const frames = new Map(); const d = state.dealer; const pick = state.phase === 'nehmen'; const { rules } = state; let k = 0; const order = game.order(state); const left = state.queue.slice(1);
    const run = (hands, maker, mode, allein, take, dice) => {
      const key = `${maker}${allein}`; let f = frames.get(key); if (!f) { f = frame(state, { maker, allein, aus: allein ? game.mates(state, maker) : [], gegen: null }); frames.set(key, f); } const { num } = book(game, mode); const T = trumpOf(mode); base.fill(0); all.fill(0);
      hands.forEach((h, i) => { for (const id of h) { const c = num[id]; base[i * Q + G[c]] |= 1 << H[c]; } }); if (take && !f.aus.includes(d)) { const c = num[state.up]; base[d * Q + G[c]] |= 1 << H[c]; drop(base, d * Q, T); } for (let i = 0; i < n; i++) if (!f.aus.includes(i)) for (let s = 0; s < Q; s++) all[s] |= base[i * Q + s];
      let first = order[0]; if (f.aus.includes(first)) first = f.next[first]; if (allein && rules.aufspiel === 'gegner') first = f.next[maker]; const w = { ...f, T, turn: first, count: 0, tricks: 0, trick: [] }; load(w, g, base, all); while (!g.done) play(g, habit(g, dice)); return g.val[state.team[me]];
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
  function reset() { if (!kids) { kids = new Int32Array(SIZE * K); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * K); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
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
        const all = trial(state, seat, game, list, rng, skill.bidMs, skill.deals); const top = all[0]; return top.x === 'passen' ? 'passen' : top.x.id;
      }
      if (phase === 'gegen') {
        const w = world(state, seat, game); w.trick = []; const alone = { ...w, ...frame(state, { aus: [...state.aus, ...game.mates(state, seat)], gegen: seat }) }; const g = fresh(w.n); const first = (x) => { let i = state.dealer; do i = (i + 1) % w.n; while (x.aus.includes(i)); return state.allein && state.rules.aufspiel === 'gegner' ? x.next[state.maker] : i; }; w.turn = first(w); alone.turn = first(alone); let a = 0; let b = 0; const stop = now() + 60; w.lean = true;
        for (let k = 0; k < 400 && (k < 20 || now() < stop); k++) { mix(w, 8, rng); load(w, g); while (!g.done) play(g, habit(g, rng)); a += g.val[w.team[seat]]; load(alone, g); while (!g.done) play(g, habit(g, rng)); b += g.val[w.team[seat]]; } return b > a + 4 ? 'gegen' : 'weiter';
      }
      const w = world(state, seat, game); w.lean = level > 2; const id = (c) => `play:${w.name[c]}`; if (level === 1) { if (rng() < 0.2) return rng.pick(legal).id; const g = fresh(w.n); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { SKILL, LIMIT, W, world, fresh, load, moves, play, habit, mix, est, search, trial, L },
  };
};
