/*
 * KI für Spades. Sie sucht mit vielen gedachten Verteilungen (Monte-Carlo-Baumsuche): Vor jedem Durchgang
 * wandern verdeckte Karten zwischen den anderen hin und her. Dabei bleiben Verteilungen, die zu den Ansagen
 * passen, eher liegen. Sie geht den bisher besten Zügen nach und spielt den Rest nach Faustregeln zu Ende.
 * Jeder im Baum denkt an seine eigene Seite, Partner helfen sich also, auch beim Nil.
 * Angesagt wird genauso: Jede denkbare Zahl wird in denselben Verteilungen durchgespielt.
 *
 * Karten sind Zahlen: Farbe × 20 + Höhe, Farben C S H D, Trumpf ist immer S. Eine Hand sind vier Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const S = 1; const W = 20; const now = () => performance.now();
  const G = Uint8Array.from({ length: 4 * W }, (_, c) => (c / W) | 0); const H = Uint8Array.from({ length: 4 * W }, (_, c) => c % W);
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x); const below = (h) => (1 << h) - 1; const above = (h) => ~((2 << h) - 1);

  /** Kartennamen und Nummern. Welche Karten als Pik zählen, hängt von den Hausregeln ab. */
  const books = {};
  function book(game, rules) {
    if (books[rules.karten]) return books[rules.karten]; const num = {}; const name = [];
    for (const c of kit.buildDeck({ jokers: 2 })) { const g = SUITS.indexOf(game.group(rules, c)); if (g < 0) continue; const x = g * W + game.height(rules, c); num[c] = x; name[x] = c; }
    return (books[rules.karten] = { num, name });
  }

  /* ---------------------------------------------------------- Lage */
  function world(state, me, game) {
    const n = state.hands.length; const { rules } = state; const { num, name } = book(game, rules); const base = new Int32Array(n * 4); const was = new Int32Array(n * 4); const all = new Int32Array(4);
    const into = (m, at, c) => { m[at * 4 + G[c]] |= 1 << H[c]; };
    state.hands.forEach((h, i) => h.forEach((id) => { into(base, i, num[id]); into(all, 0, num[id]); })); state.played.forEach((h, i) => h.forEach((id) => into(was, i, num[id])));
    const range = (i) => [0, 1, 2, 3].map((g) => { const l = state.lim[i][SUITS[g]]; return !l ? -1 : l[0] > l[1] ? 0 : below(Math.min(l[1], 25) + 1) & ~below(l[0]); });
    const slots = []; for (let i = 0; i < n; i++) if (i !== me) slots.push({ i, may: range(i), pik: state.pik[i] !== null, cards: state.hands[i].filter((c) => state.known[i][c] !== me).map((c) => num[c]) });
    const out = state.out.filter((x) => x.by !== me).map((x) => num[x.card]); for (const c of out) into(all, 0, c); if (out.length) slots.push({ i: -1, may: [-1, -1, -1, -1], pik: false, cards: out });
    const sides = Math.max(...state.team) + 1; const swapped = state.duo && (rules.niltausch > 0 || rules.weitergeben !== 'nie');
    const sum = Array.from({ length: sides }, (_, t) => state.sum[state.team.indexOf(t)]);
    return {
      n, me, name, num, rules, base, was, all, slots: slots.filter((x) => x.cards.length), team: state.team, sides, mate: state.hands.map((_, i) => (state.duo ? state.team.findIndex((t, k) => k !== i && t === state.team[i]) : -1)), each: state.each, frei: state.frei, sum, goal: state.goal, bags: state.sacke,
      bid: state.bids.map((b) => (b === null ? -1 : b)), nil: state.hands.map((_, i) => (game.isNil(state, i) ? (state.blind[i] ? 2 : 1) : 0)), blind: Array.from({ length: sides }, (_, t) => state.team.some((x, i) => x === t && state.blind[i] && state.bids[i] > 0)), tricks: state.tricks.slice(), count: state.count, broken: state.broken, turn: state.turn,
      none: Int32Array.from({ length: n }, (_, i) => [0, 1, 2, 3].reduce((x, g) => { const l = state.lim[i][SUITS[g]]; return x | (l && l[0] > l[1] ? 1 << g : 0); }, 0)), log: null, trick: state.trick.map((t) => ({ seat: t.seat, c: num[t.card] })), big: num[game.BIG] ?? -1, bemo: state.bemo, lauf: state.lauf, fit: state.bids.map((b, i) => (b === null || i === me || swapped || (state.blind[i] && b === 0) || state.blind[i] || state.pik[i] !== null ? 0 : 1)),
      line: n === 4 ? [num[game.BIG] ? -0.3 : 0.2, 1] : n === 3 ? [1.3, 1.05] : state.out.length === 26 && state.out[0].by !== null ? [1.6, 0.92] : [4, 0.86],
    };
  }

  /** Wert eines Blatts, ungefähr in Stichen zu viert. guess() rechnet auf die Spielerzahl um, die Gerade stammt aus vielen Testspielen. */
  function worth(m, at, was) {
    const o = was ? 1 : 0; const sp = m[at + S] | (o && was[at + S]); const ns = count(sp); let v = 0;
    for (let s = 0; s < 4; s++) {
      if (s === S) continue; const x = m[at + s] | (o && was[at + s]); const len = count(x);
      if (x >> 12 & 1) v += len > 5 ? 0.7 : 0.94; if (x >> 11 & 1) v += len === 1 ? 0.3 : len > 4 ? 0.5 : 0.68; if (x >> 10 & 1 && len > 2) v += x >> 11 & 3 ? 0.38 : 0.2;
      if (len === 0) v += ns > 2 ? 0.95 : ns * 0.4; else if (len === 1) v += ns > 2 ? 0.6 : ns * 0.25; else if (len === 2 && ns > 2) v += 0.18;
    }
    let k = 0; for (let x = sp; x; x &= ~(1 << high(x))) { const h = high(x); k++; v += h >= 12 ? 0.98 : h === 11 ? (ns > 1 ? 0.88 : 0.55) : h === 10 ? (ns > 2 ? 0.72 : 0.35) : h === 9 && ns > 3 ? 0.5 : k > 4 ? 0.72 : k > 3 ? 0.4 : 0.1; }
    return v;
  }
  const guess = (w, at, was) => w.line[0] + w.line[1] * worth(w.base, at, was);
  /** Wie gefährlich ist ein Blatt für ein Nil? 0 heißt harmlos. */
  function danger(m, at, was) {
    const o = was ? 1 : 0; let v = 0; const sp = m[at + S] | (o && was[at + S]); const ns = count(sp);
    for (let x = sp; x; x &= ~(1 << high(x))) { const h = high(x); v += h >= 12 ? 5 : h === 11 ? 2.4 : h === 10 ? 1.3 : h === 9 ? 0.7 : h === 8 ? 0.4 : 0.1; } if (ns > 3) v += (ns - 3) * 0.9;
    for (let s = 0; s < 4; s++) { if (s === S) continue; const x = m[at + s] | (o && was[at + s]); const len = count(x); const tiny = count(x & 0x3f); if (!len) continue; const top = high(x); v += Math.max(0, top - 6) * 0.17 * (tiny > 2 ? 0.25 : tiny > 1 ? 0.55 : tiny ? 1 : 1.7); }
    return v;
  }
  /** Passt das Blatt eines anderen zu seiner Ansage? */
  function fit(w, i) { const at = i * 4; if (w.nil[i]) return -1.1 * danger(w.base, at, w.was); const d = guess(w, at, w.was) - w.bid[i] - 0.3; return -0.55 * d * d; }

  /** Lässt verdeckte Karten wandern. Was ein Sitz nicht haben kann, bekommt er nie. */
  function mix(w, steps, rng) {
    const { slots, base } = w; const m = slots.length; if (m < 2) return;
    for (let k = 0; k < steps; k++) {
      const a = slots[(rng() * m) | 0]; const b = slots[(rng() * m) | 0]; if (a === b) continue; const p = (rng() * a.cards.length) | 0; const q = (rng() * b.cards.length) | 0; const c = a.cards[p]; const d = b.cards[q]; const gc = G[c]; const gd = G[d]; const x = 1 << H[c]; const y = 1 << H[d];
      if (!(b.may[gc] & x) || !(a.may[gd] & y) || ((a.pik || b.pik) && (gc === S) !== (gd === S))) continue; const fa = a.i >= 0 && w.fit[a.i]; const fb = b.i >= 0 && w.fit[b.i]; const old = (fa ? fit(w, a.i) : 0) + (fb ? fit(w, b.i) : 0);
      if (a.i >= 0) { base[a.i * 4 + gc] ^= x; base[a.i * 4 + gd] ^= y; } if (b.i >= 0) { base[b.i * 4 + gd] ^= y; base[b.i * 4 + gc] ^= x; }
      if (fa || fb) { const d1 = (fa ? fit(w, a.i) : 0) + (fb ? fit(w, b.i) : 0) - old; if (d1 < 0 && rng() > Math.exp(d1)) { if (a.i >= 0) { base[a.i * 4 + gc] ^= x; base[a.i * 4 + gd] ^= y; } if (b.i >= 0) { base[b.i * 4 + gd] ^= y; base[b.i * 4 + gc] ^= x; } continue; } }
      a.cards[p] = d; b.cards[q] = c;
    }
  }

  /* ---------------------------------------------------------- Durchgang */
  const L = new Int32Array(4);
  const fresh = (w) => ({ w, n: w.n, hand: new Int32Array(w.n * 4), all: new Int32Array(4), tricks: new Int32Array(w.n), bid: new Int32Array(w.n), nil: new Int32Array(w.n), need: new Int32Array(w.sides), made: new Int32Array(w.sides), val: new Float64Array(w.n), pts: new Float64Array(w.sides), none: new Int32Array(w.n), lauf: 0, laufN: 0 });
  /** Beginnt einen Durchgang mit der gerade gedachten Verteilung. */
  function load(w, g) {
    g.hand.set(w.base); g.all.set(w.all); g.need.fill(0); g.made.fill(0); g.count = w.count; g.broken = w.broken; g.turn = w.turn; g.played = 0; g.led = -1; g.done = false; g.bestG = 0; g.bestH = -1; g.holder = -1; g.first = -1; g.lauf = w.lauf.side; g.laufN = w.lauf.n; g.last = -1;
    for (let i = 0; i < w.n; i++) { g.tricks[i] = w.tricks[i]; g.bid[i] = w.bid[i]; g.nil[i] = w.nil[i]; g.none[i] = w.none[i]; }
    for (const { seat, c } of w.trick) { if (g.led < 0) { g.led = G[c]; g.first = c; g.bestG = G[c]; g.bestH = H[c]; g.holder = seat; } else if (G[c] === g.bestG ? H[c] > g.bestH : G[c] === S) { g.bestG = G[c]; g.bestH = H[c]; g.holder = seat; } g.played += 1; }
    tally(g);
  }
  function tally(g) { const { w } = g; g.need.fill(0); g.made.fill(0); for (let i = 0; i < g.n; i++) { const t = w.team[i]; if (g.bid[i] > 0) g.need[t] += g.bid[i]; if (!g.nil[i] || w.rules.nilstiche === 'partner') g.made[t] += g.tricks[i]; } }

  const isOpen = (g) => { const p = g.w.rules.pikauf; return g.broken || p === 'immer' || (p === 'erster' && g.count > 0) || (p === 'vierter' && g.count > 2); };
  /** Erlaubte Karten von g.turn, je Farbe ein Bitmuster in L. Dieselben Regeln wie playable() in game.js. */
  function moves(g) {
    const b = g.turn * 4; const { hand, led } = g; const { rules } = g.w; const start = g.count === 0; L[0] = L[1] = L[2] = L[3] = 0;
    const plain = () => { L[0] = hand[b]; L[2] = hand[b + 2]; L[3] = hand[b + 3]; if (!(L[0] | L[2] | L[3])) L[1] = hand[b + 1]; };
    if (start && rules.erster === 'kreuz' && (led < 0 || led === 0)) { if (hand[b]) L[0] = hand[b] & -hand[b]; else plain(); return; }
    if (led < 0) { if ((start && rules.pikerster) || !isOpen(g)) plain(); else { L[0] = hand[b]; L[1] = hand[b + 1]; L[2] = hand[b + 2]; L[3] = hand[b + 3]; } return; }
    const same = hand[b + led];
    if (same) { if (rules.fordert && g.first === g.w.big) { L[led] = 1 << high(same); return; } L[led] = same; if (rules.stechzwang) { const o = g.bestG === led ? same & above(g.bestH) : 0; if (o) L[led] = o; } return; }
    if (start && rules.pikerster) { plain(); return; }
    if (rules.stechzwang) { const o = g.bestG === S ? hand[b + 1] & above(g.bestH) : hand[b + 1]; if (o) { L[1] = o; return; } }
    L[0] = hand[b]; L[1] = hand[b + 1]; L[2] = hand[b + 2]; L[3] = hand[b + 3];
  }
  function play(g, c) {
    const p = g.turn; const s = G[c]; const h = H[c]; const { w } = g; g.hand[p * 4 + s] &= ~(1 << h); g.all[s] &= ~(1 << h);
    if (g.led < 0) { g.led = s; g.first = c; g.bestG = s; g.bestH = h; g.holder = p; } else if (s !== g.led && (g.none[p] |= 1 << g.led) && s !== S) { /* abgeworfen */ } else if (s === g.bestG ? h > g.bestH : s === S) { g.bestG = s; g.bestH = h; g.holder = p; }
    if (s === S) g.broken = true; g.played += 1; if (g.played < g.n) { g.turn = p + 1 === g.n ? 0 : p + 1; return; }
    const o = g.holder; const t = w.team[o]; g.tricks[o] += 1; if (!g.nil[o] || w.rules.nilstiche === 'partner') g.made[t] += 1; g.count += 1; if (g.count === 1) { g.lauf = t; g.laufN = 1; } else if (g.lauf === t && g.laufN === g.count - 1) g.laufN = g.count;
    g.played = 0; g.led = -1; g.bestH = -1; g.turn = o; g.last = o; if (g.count >= w.each) finish(g);
  }

  /** Punkte je Seite nach den Regeln am Tisch, vereinfacht dort, wo es fürs Denken nicht zählt. */
  function finish(g) {
    g.done = true; const { w, pts, val } = g; const { rules, sides, team, n } = w; const bagCost = { zehn: -9, fuenf: -9, minus1: -1, minus10: -10, plus: 1, null: 0 }[rules.sacke]; let end = 0; let top = -1e9; let second = -1e9; let lead = -1;
    for (let t = 0; t < sides; t++) {
      let v = 0; let bags = 0; let broke = 0; let nils = 0; let took = 0; for (let i = 0; i < n; i++) if (team[i] === t) { took += g.tricks[i]; if (g.nil[i]) { nils += 1; const x = rules.nil * g.nil[i]; if (g.tricks[i]) { v -= x; broke += 1; if (rules.nilstiche === 'sacke') bags += g.tricks[i]; } else v += x; } }
      if (w.frei) v = 10 * took; else {
        const need = g.need[t]; let clean = 0; let over = 0; let win = false;
        if (took === w.each && rules.boston !== 'aus' && !broke) { v += 200; if (rules.boston === 'sieg') win = true; bags = 0; }
        else if (rules.jeder && w.mate[0] >= 0 && !w.blind[t]) { for (let i = 0; i < n; i++) if (team[i] === t && !g.nil[i]) { const x = part(rules, g.bid[i], g.tricks[i], false, broke); v += x; if (x > 0) over += g.tricks[i] - g.bid[i]; if (g.tricks[i] === g.bid[i]) clean = 1; } }
        else if (need > 0) { const x = part(rules, need, g.made[t], w.blind[t], broke); v += x; if (x > 0) { over = g.made[t] - need; if (!over) clean = 1; } } else over = g.made[t];
        bags += over; v += bags * bagCost; if (rules.genau && clean) v += 10; if (rules.letzter && g.last >= 0 && team[g.last] === t) v += 10; if (w.bemo[t]) v += (g.lauf === t && g.laufN >= w.bemo[t] ? 10 : -10) * w.bemo[t];
        if (nils > 1 && !broke && rules.doppelnil === '500') v = Math.max(v, 500); if (nils > 1 && !broke && rules.doppelnil === 'sieg') win = true; if (win) v += 400;
      }
      pts[t] = v; const after = w.sum[t] + v + (bagCost === -9 && w.bags[t] + bags < 10 ? bags * 10 : 0); if (after > top) { second = top; top = after; lead = t; } else if (after > second) second = after; if (after >= w.goal) end = 1;
    }
    let sum = 0; for (let t = 0; t < sides; t++) { if (end && w.goal && top > second) pts[t] += t === lead ? 90 : -90; sum += pts[t]; }
    for (let i = 0; i < n; i++) { const v = pts[team[i]]; val[i] = (v - (sum - v) / (sides - 1)) / 260; }
  }
  function part(rules, need, made, blind, broke) {
    if (!need) return 0; const over = made - need; const big = need >= 10 && rules.zehn !== 'aus'; const x = (big ? 200 : 10 * need) * (blind ? 2 : 1);
    if (over < 0 || (rules.nilreisst && broke) || (rules.ueber === 'drei' && over > 2) || (rules.ueber === 'doppelt' && over >= need) || (big && rules.zehn === 'genau' && over)) return rules.fehlt === 'null' ? (over < 0 ? over : -1) : rules.fehlt === 'fehlende' && over < 0 ? 10 * over : -x + (over < 0 ? over * 0.5 : 0);
    return x;
  }

  /* ---------------------------------------------------------- Faustregeln */
  /** Eine vernünftige Karte für g.turn. Damit wird jeder Durchgang zu Ende gespielt. */
  function habit(g, rng) {
    moves(g); let only = -1; let many = 0; for (let s = 0; s < 4; s++) if (L[s]) { many += count(L[s]); only = s * W + low(L[s]); } if (many === 1) return only;
    const { w, hand, all, led } = g; const p = g.turn; const b = p * 4; const t = w.team[p]; const pal = w.mate[p]; const rem = w.each - g.count; const nilMe = g.nil[p] && !g.tricks[p]; const nilPal = pal >= 0 && g.nil[pal] && !g.tricks[pal];
    let foes = 0; let foeNil = 0; for (let k = 0; k < w.sides; k++) if (k !== t) foes += Math.max(0, g.need[k] - g.made[k]); for (let i = 0; i < g.n; i++) if (w.team[i] !== t && g.nil[i] && !g.tricks[i]) foeNil |= 1 << i;
    const left = g.need[t] - g.made[t]; const slack = rem - Math.max(0, left) - foes; const want = w.frei || left > 0 || (foes > 0 && slack < 1 + rng() * 0.8) || w.bemo[t] > g.count;
    const later = g.n - 1 - g.played;                                          // so viele spielen nach mir noch
    const done = (i) => led >= 0 && (p - i + g.n) % g.n <= g.played;            // hat i in diesem Stich schon gelegt?
    if (led < 0) return lead(g, rng, { b, want, nilMe, nilPal, foeNil });
    const hunt = foeNil && !nilMe && !nilPal && left < rem - 1; let waits = false; if (hunt) for (let k = 1; k <= later; k++) if (foeNil >> (p + k) % g.n & 1) waits = true;   // ein fremdes Nil zu Fall bringen: drunter bleiben
    const x = L[led];
    if (x) {
      const cut = g.bestG !== led; const over = cut ? 0 : x & above(g.bestH); const under = cut ? x : x & below(g.bestH); const others = all[led] & ~hand[b + led]; const at = led * W;
      if (nilMe) return at + (under ? high(under) : later ? low(x) : high(x));
      if (nilPal && over) { if (g.holder === pal) return at + (later ? high(over) : low(over)); if (!done(pal) && !(under && high(under) < 4 && rng() < 0.3)) return at + high(over); }
      if (hunt) { if (foeNil >> g.holder & 1) return at + (under ? high(under) : low(x)); if (waits && !cut) return at + low(x); }
      const safe = g.holder === pal && (!later || !(others & above(g.bestH)) || cut);
      if (want) {
        if (safe || !over) return at + low(x); if (!later) return at + low(over); const top = high(x); const boss = !(others & above(top));
        if (boss) return at + top; if (g.holder === pal && g.bestH > 8) return at + low(x); const up = count(others & above(top)); return at + (later === 1 || (up < 2 && rng() < 0.6) ? top : low(x));
      }
      if (under) return at + high(under); return at + (later ? low(x) : high(x));
    }
    // nicht bedienen: stechen oder abwerfen
    const sp = L[S]; const beat = g.bestG === S ? sp & above(g.bestH) : sp; const duck = g.bestG === S ? sp & below(g.bestH) : 0;
    if (nilMe) { if (duck && high(duck) > 5) return W + high(duck); const c = shed(g, b, true, rng); return c >= 0 ? c : W + (duck ? high(duck) : low(sp)); }
    if (nilPal && g.holder === pal && beat) return W + low(beat);
    const his = g.holder === pal && !(nilPal); const sure = his && (!later || g.bestG === S || !(all[led] & ~hand[b + led] & above(g.bestH)));
    if (want && beat && !sure && !(hunt && (foeNil >> g.holder & 1 || (waits && g.bestH < 8)))) return W + low(beat);
    const c = shed(g, b, !want, rng); return c >= 0 ? c : W + (duck ? high(duck) : low(sp));
  }
  /** Beste Karte zum Abwerfen, ohne Pik. big: hohe Karten loswerden, sonst wertlose. */
  function shed(g, b, big, rng) {
    let best = -1; let v = -1e9;
    for (let s = 0; s < 4; s++) { if (s === S || !L[s]) continue; const others = g.all[s] & ~g.hand[b + s]; const h = big ? high(L[s]) : low(L[s]); const len = count(g.hand[b + s]); const x = big ? count(others & below(h)) + (len < 3 ? 1.5 : 0) - count(g.hand[b + s] & below(6)) * 0.5 : -h - (count(others & above(h)) ? 0 : 6) - len * 0.8 + (len === 1 && g.hand[b + S] ? 3 : 0); const y = x + rng() * 1.2; if (y > v) { v = y; best = s * W + h; } }
    return best;
  }
  function lead(g, rng, { b, want, nilMe, nilPal, foeNil }) {
    const { hand, all } = g; let best = -1; let v = -1e9; const ns = count(hand[b + S]);
    for (let s = 0; s < 4; s++) {
      if (!L[s]) continue; const others = all[s] & ~hand[b + s]; const o = count(others); const len = count(hand[b + s]); const top = high(L[s]); const bot = low(L[s]);
      for (let k = 0; k < 2; k++) {
        const h = k ? top : bot; if (k && top === bot) break; const up = count(others & above(h)); const down = o - up; let y = rng() * 1.2;
        if (nilMe) y += up * 1.1 - down * 1.4 - (o ? 0 : 9) + (s === S ? -4 : 0); else if (nilPal) y += (up ? -up * 1.3 : 4) + h * 0.2 + (s === S ? 0.5 : 0) - (o ? 0 : 2);
        else if (want) { const cuts = s === S ? 0 : o < g.n - 1 ? 3 : o < 2 * g.n - 3 ? 1.2 : 0; y += up ? (k ? -2.5 : 0) - (up === 1 && len > 1 && k === 0 ? 0.6 : 0) + (s !== S && len < 3 && ns > 1 ? 1.6 : 0) - (s === S ? 1.6 : 0) - h * 0.05 : (s === S ? 1.6 + (ns > 4 ? 1.5 : 0) : 5 - cuts); if (foeNil && !k) y += 1.5 + Math.min(up, 5) * 0.8 - (o < 3 ? 3 : 0); } else y += up * 0.8 - (up ? 0 : 5) - h * 0.1 + (s === S ? -1.5 : 0) + (foeNil && !k ? 1 - (o < 3 ? 3 : 0) : 0);
        if (y > v) { v = y; best = s * W + h; }
      }
    }
    return best;
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 24000; const K = 4 * W; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * K); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); paid = new Float64Array(SIZE * 8); } paid.fill(0, 0, used * 8); kids.fill(0, 0, used * K); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
  /** Von Karten, die gleich viel wert sind (dazwischen liegt nichts Fremdes), bleibt nur die kleinste. */
  function thin(g, s) { const own = g.hand[g.turn * 4 + s]; let others = g.all[s] & ~own; if (g.led >= 0 && g.bestG === s) others |= 1 << g.bestH; let out = 0; let last = -1; for (let x = L[s]; x; x &= x - 1) { const h = low(x); if (last < 0 || others & below(h) & above(last)) out |= 1 << h; last = h; } return out; }

  /** Sucht und liefert die Karten nach Häufigkeit: [{ c, n, mean }]. */
  function search(w, rng, { rounds, ms, steps = 7 }) {
    reset(); const g = fresh(w); const path = []; const actor = []; const stop = now() + ms; mix(w, 30, rng);
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && now() > stop) break; mix(w, steps, rng); load(w, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { play(g, habit(g, rng)); continue; }
        moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0;
        for (let s = 0; s < 4; s++) for (let x = L[s] && thin(g, s); x; x &= x - 1) {
          const c = s * W + low(x); const k = kids[node * K + c]; let v;
          if (!k) v = 50 + rng(); else { could[k] += 1; v = won[k] / seen[k] + 0.3 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); }
          if (v > score) { score = v; best = c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * K + best] = kid; could[kid] = 1; grown = true; }
        path.push(kid); actor.push(p); node = kid; play(g, best);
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
  const GELERNT = [0.042083, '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'];
  let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; };

  const A1 = room(4 * 2 * 6 * 6 * 4); const A2 = room(16 * 2 * 6 * 4); const A3 = room(10 * 4 * 5 * 2 * 2); const A4 = room(2 * 3 * 2 * 4 * 2 * 2 * 2); const A5 = room(13 * 7 * 2 * 4); const A6 = room(7 * 2 * 6 * 4); const A7 = room(16 * 2 * 13);
  const F1 = room(3 * 6 * 3 * 16); const F2 = room(4 * 6 * 3 * 3 * 3); const F3 = room(3 * 6 * 6 * 2 * 3 * 2); const F4 = room(13 * 6 * 2 * 4); const F5 = room(6 * 7 * 16); const F6 = room(13 * 13 * 3 * 2); const F7 = room(3 * 6 * 4 * 3 * 2);
  const D1 = room(4 * 3 * 16 * 4); const D2 = room(4 * 13 * 3 * 4); const D3 = room(4 * 6 * 6 * 5 * 4); const D4 = room(4 * 5 * 5 * 2 * 3); const D5 = room(13 * 7 * 4 * 2); const D6 = room(4 * 7 * 16); const D7 = room(4 * 3 * 3 * 3 * 4);
  const HINT = room(3 * 4 * 16 * 2); const NT = 8;

  let TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP); const CC = new Int32Array(64); const CV = new Float64Array(64); const CI = new Int32Array(64 * NT); let CN = 0;
  const PH = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]; const top12 = (h) => (h > 12 ? 12 : h);
  const half = () => 0.5;
  /** Bewertet alle erlaubten Karten des Sitzes am Zug: CC Karten, CV Werte, CI die benutzten Zeilen. Sieht nur, was dieser Sitz sieht. */
  function gauge(g) {
    const hint = habit(g, half); CN = 0; const { w, hand, all, led, n, none } = g; const p = g.turn; const b = p * 4; const t = w.team[p]; const pal = w.mate[p]; const rem = w.each - g.count; const phase = PH[13 - min(rem, 13)];
    let foes = 0; let foeNil = false; for (let k = 0; k < w.sides; k++) if (k !== t) foes += max0(g.need[k] - g.made[k]); for (let i = 0; i < n; i++) if (w.team[i] !== t && g.nil[i] && !g.tricks[i]) foeNil = true;
    const nil = g.nil[p] && !g.tricks[p] ? 1 : pal >= 0 && g.nil[pal] && !g.tricks[pal] ? 2 : foeNil ? 3 : 0; const left = g.need[t] - g.made[t]; const slack = rem - max0(left) - foes; const want = (left <= 0 ? 0 : left === 1 ? 1 : left === 2 ? 2 : 3) * 4 + (slack < 0 ? 0 : slack === 0 ? 1 : slack < 3 ? 2 : 3); const need = left > 0 ? 1 : 0;
    const later = n - 1 - g.played; const pos = later === 0 ? 2 : later === 1 ? 1 : 0; const ns = min(count(hand[b + S]), 4); const trumps = count(all[S] & ~hand[b + S]);
    if (led < 0) {
      for (let s = 0; s < 4; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = count(own); const o = min(count(others), 9); const sc = s === S ? 1 : 0; const l4 = len > 3 ? 3 : len - 1; let foeOut = 0; for (let i = 0; i < n; i++) if (i !== p && i !== pal && none[i] >> s & 1 && !(none[i] >> S & 1)) foeOut++; foeOut = min(foeOut, 2); const palOut = pal >= 0 && none[pal] >> s & 1 && !(none[pal] >> S & 1) ? 1 : 0;
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const r = top12(h); const i = CN * NT;
          CI[i] = A1 + (((nil * 2 + sc) * 6 + up) * 6 + dn) * 4 + l4; CI[i + 1] = A2 + ((want * 2 + sc) * 6 + up) * 4 + l4; CI[i + 2] = A3 + (((o * 4 + min(up, 3)) * 5 + ns) * 2 + sc) * 2 + need; CI[i + 3] = A4 + (((((palOut * 3 + foeOut) * 2 + sc) * 4 + min(up, 3)) * 2 + (ns ? 1 : 0)) * 2 + (trumps ? 1 : 0)) * 2 + need; CI[i + 4] = A5 + ((r * 7 + min(len, 6)) * 2 + sc) * 4 + nil; CI[i + 5] = A6 + ((phase * 2 + sc) * 6 + up) * 4 + nil; CI[i + 6] = A7 + (want * 2 + sc) * 13 + r; CC[CN++] = s * W + h;
        }
      }
    } else {
      const lit = all[g.bestG] & ~hand[b + g.bestG]; const firm = !later || (!(lit & above(g.bestH)) && (g.bestG === S || !trumps)); const hold = g.holder === pal && pal >= 0 ? (firm ? 2 : 1) : 0; const palLater = pal >= 0 && (pal - p + n) % n <= later ? 1 : 0;
      if (hand[b + led]) {
        const s = led; const own = hand[b + s]; const others = all[s] & ~own; const len = min(count(own), 6); const tr = s === S ? 1 : 0; const cut = g.bestG !== s; const over = cut ? 0 : L[s] & above(g.bestH); const under = L[s] & ~over; const hu = under ? high(under) : -1; const lo = over ? low(over) : -1; const list = thin(g, s); let ho = -1; for (let x = list & over; x; x &= x - 1) ho = low(x); let hu2 = -1; for (let x = list & under; x; x &= x - 1) hu2 = low(x); void hu; const bh = cut ? 0 : top12(g.bestH);
        for (let x = list; x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const o = over >> h & 1; const kind = o ? (h === lo ? (lo === ho ? 5 : 2) : h === ho ? 3 : 4) : h === hu2 ? 0 : 1; const r = top12(h); const i = CN * NT;
          CI[i] = F1 + ((pos * 6 + kind) * 3 + hold) * 16 + want; CI[i + 1] = F2 + (((nil * 6 + kind) * 3 + pos) * 3 + hold) * 3 + min(up, 2); CI[i + 2] = F3 + ((((pos * 6 + up) * 6 + dn) * 2 + o) * 3 + hold) * 2 + tr; CI[i + 3] = F4 + ((r * 6 + kind) * 2 + tr) * 4 + nil; CI[i + 4] = F5 + (kind * 7 + len) * 16 + want; CI[i + 5] = F6 + ((bh * 13 + r) * 3 + pos) * 2 + (hold ? 1 : 0); CI[i + 6] = F7 + (((pos * 6 + kind) * 4 + nil) * 3 + min(up, 2)) * 2 + palLater; CC[CN++] = s * W + h;
        }
      } else for (let s = 0; s < 4; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = min(count(own), 6);
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const r = top12(h); const wins = s === S && (g.bestG !== S || h > g.bestH); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const type = s !== S ? (len === 1 ? 1 : 0) : wins ? 2 : 3; const i = CN * NT;
          CI[i] = D1 + ((type * 3 + hold) * 16 + want) * 4 + nil; CI[i + 1] = D2 + ((type * 13 + r) * 3 + pos) * 4 + nil; CI[i + 2] = D3 + (((type * 6 + up) * 6 + dn) * 5 + min(len, 4)) * 4 + nil; CI[i + 3] = D4 + (((type * 5 + ns) * 5 + min(len, 4)) * 2 + need) * 3 + hold; CI[i + 4] = D5 + ((r * 7 + len) * 4 + nil) * 2 + (s === S ? 1 : 0); CI[i + 5] = D6 + (type * 7 + phase) * 16 + want; CI[i + 6] = D7 + (((type * 3 + hold) * 3 + pos) * 3 + min(up, 2)) * 4 + nil; CC[CN++] = s * W + h;
        }
      }
    }
    { const t = HINT + (((led < 0 ? 0 : hand[b + led] ? 1 : 2) * 4 + nil) * 16 + want) * 2; let own = -1; for (let i = 0; i < CN; i++) { const c = CC[i]; CI[i * NT + 7] = t; if (G[c] === G[hint] && c <= hint && (own < 0 || c > CC[own])) own = i; } if (own >= 0) CI[own * NT + 7] += 1; }   // was die Faustregel täte
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; CV[i] = v; }
    return CN;
  }

  /** Wer hat in dieser Runde was gelegt, der Reihe nach? Der Tisch kennt die Karten je Sitz, die Reihenfolge ergibt sich aus den Stichen. */
  function story(state, w) {
    const { n } = w; const was = state.played.map((l) => l.map((c) => w.num[c])); if (!w.count) return w.trick.map((t) => [t.seat, t.c]); if (was.some((l) => l.length < w.count) || state.last?.cards?.length !== n) return null;
    for (let k = 0; k < n; k++) {
      let lead = (state.dealer + 1 + k) % n; const log = []; let ok = true;
      for (let t = 0; t < w.count && ok; t++) { let best = lead; const from = lead; for (let i = 0; i < n; i++) { const p = (from + i) % n; const c = was[p][t]; log.push([p, c]); if (i && (G[c] === G[was[best][t]] ? c > was[best][t] : G[c] === S)) best = p; } if (t === w.count - 1 && state.last.cards[0].seat !== from) ok = false; lead = best; }
      if (ok && lead === (w.trick.length ? w.trick[0].seat : w.turn)) { for (const t of w.trick) log.push([t.seat, t.c]); return log; }
    } return null;
  }
  /** Stellt den Anfang der Runde wieder her: die gedachten Hände samt allem, was schon gefallen ist. */
  function dawn(w, g) {
    g.hand.set(w.base); g.all.set(w.all); for (const [p, c] of w.log) { g.hand[p * 4 + G[c]] |= 1 << H[c]; g.all[G[c]] |= 1 << H[c]; }
    g.count = 0; g.broken = false; g.turn = w.log.length ? w.log[0][0] : w.turn; g.played = 0; g.led = -1; g.done = false; g.bestG = 0; g.bestH = -1; g.holder = -1; g.first = -1; g.lauf = -1; g.laufN = 0; g.last = -1; g.none.fill(0); for (let i = 0; i < w.n; i++) { g.tricks[i] = 0; g.bid[i] = w.bid[i]; g.nil[i] = w.nil[i]; } tally(g);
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
  /** Spielt jede Zahl aus list in denselben Verteilungen durch: mittlerer Wert je Ansage. */
  function trial(w, state, list, rng, ms, most, blind = false, smart = false) {
    const g = fresh(w); const { me, rules, team } = w; const sum = list.map(() => 0); const stop = now() + ms; const first = state.queue.length && state.phase !== 'spiel' ? (state.dealer + 1) % w.n : w.turn; let k = 0; const open = []; for (let i = 0; i < w.n; i++) if (i !== me && state.bids[i] === null && !state.skip[i]) open.push(i);
    mix(w, 40, rng);
    for (; k < most && (k < 12 || now() < stop); k++) {
      mix(w, 9, rng); const seed = (rng() * 2 ** 31) | 0;
      list.forEach((x, j) => {
        const dice = kit.makeRng(seed); load(w, g); g.bid[me] = x; g.nil[me] = x === 0 && rules.nil ? (blind ? 2 : 1) : 0; let said = 0; for (let i = 0; i < w.n; i++) if (g.bid[i] > 0) said += g.bid[i];
        // Wer noch nicht dran war, sagt nach seinem gedachten Blatt an, mit etwas Vorsicht
        for (const i of open) { if (blind && w.mate[me] === i && x) { g.bid[i] = 0; g.nil[i] = 0; continue; } const v = guess(w, i * 4) - 0.35; g.bid[i] = Math.max(1, Math.min(Math.round(v), Math.max(1, w.each - said + 1))); g.nil[i] = 0; said += g.bid[i]; }
        g.turn = first; tally(g); while (!g.done) play(g, smart ? wise(g, dice) : habit(g, dice)); sum[j] += g.val[me];
      });
    }
    return list.map((x, j) => ({ x, v: sum[j] / k - (x === 0 && rules.nil ? 0.07 : 0.02 * x) })).sort((a, b) => b.v - a.v);   // die Faustregeln verteidigen schwächer als echte Gegner, darum ein kleiner Abschlag
  }

  /* ---------------------------------------------------------- Karten aussuchen */
  /** Wie wenig hilft eine Karte mir selbst? Beim Nil sind hohe Karten im Weg, sonst kleine aus kurzen Farben. */
  function uses(w, nil) {
    const at = w.me * 4; const out = [];
    for (let s = 0; s < 4; s++) { const len = count(w.base[at + s]); for (let x = w.base[at + s]; x; x &= x - 1) { const h = low(x); let v; if (nil) v = s === S ? h * 1.4 + 4 : h - count(w.base[at + s] & below(6)) * 1.3 + (len < 3 ? 1.5 : 0); else v = s === S ? -20 - h : (h > 10 ? -9 : -h * 0.5) + (len < 3 ? 6 : len === 3 ? 2 : 0); out.push({ c: s * W + h, v }); } }
    return out.sort((a, b) => b.v - a.v).map((x) => x.c);
  }
  /** Zu zweit beim Ziehen: Wert einer Karte in Stichen. */
  const price = (c) => (G[c] === S ? 0.45 + H[c] * 0.045 : H[c] === 12 ? 0.9 : H[c] === 11 ? 0.66 : H[c] === 10 ? 0.4 : H[c] === 9 ? 0.22 : 0.08);

  let memo = null;   // die einmal ausgesuchten Karten, bis sie abgegeben sind
  const SKILL = { 1: { bid: 14, bidMs: 15 }, 2: { rounds: 170, ms: 90, bid: 90, bidMs: 60 }, 3: { rounds: 9000, ms: 115, bid: 900, bidMs: 120 } };
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id; const state = sample(); const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.85, bidMs: ms * 0.85, rounds: 60000, bid: 9000, deals: 9000 } : SKILL[level] || SKILL[2]; const can = (id) => legal.some((a) => a.id === id); const { rules, phase } = state;
      if (phase === 'ziehen') { const { num } = book(game, rules); const rest = [...state.stock, ...state.hands[1 - seat]]; const mean = kit.sum(rest, (c) => price(num[c])) / Math.max(1, rest.length); return price(num[state.offen]) + (level === 1 ? (rng() - 0.5) * 0.5 : 0) >= mean ? 'behalten' : 'weg'; }
      const w = world(state, seat, game); const id = (c) => `play:${w.name[c]}`;
      if (phase === 'karten') {
        const job = state.task.list.find((x) => x.from === seat && !x.done); const key = `${seat}|${level}|${state.hands[seat].join()}`;
        if (memo?.key !== key) { const nil = game.isNil(state, seat); const back = state.task.kind === 'nil' && !nil; const list = uses(w, nil); if (back) list.sort((a, b) => H[a] + (G[a] === S ? 9 : 0) - H[b] - (G[b] === S ? 9 : 0)); memo = { key, want: list.slice(0, job.k).map((c) => w.name[c]) }; }
        const have = state.wahl[seat]; const wrong = have.find((c) => !memo.want.includes(c)); if (wrong) return `wahl:${wrong}`; const more = have.length < job.k && memo.want.find((c) => !have.includes(c)); return more ? `wahl:${more}` : 'geben';
      }
      if (phase === 'blind') {
        const far = Math.max(...w.sum.filter((_, t) => t !== w.team[seat])) - w.sum[w.team[seat]]; const top = Math.max(...w.sum); if (level === 1 || far < 150 || !w.goal || w.goal - top > 110) return 'sehen';   // nur wenn sonst fast alles verloren ist
        const six = legal.find((a) => a.id.startsWith('blind:') && a.id !== 'blind:0'); return far > 220 && can('blind:0') ? 'blind:0' : six && far < 260 ? six.id : can('blind:0') && far > 260 ? 'blind:0' : 'sehen';
      }
      if (phase === 'reizen' || phase === 'nachlegen') {
        const more = phase === 'nachlegen'; const mine = guess(w, seat * 4); if (can('neu') && mine < 0.45 * w.each / w.n && danger(w.base, seat * 4) > 1.5) return 'neu';
        let list = legal.map((a) => /^(?:bid|erhoehen):(\d+)$/.exec(a.id)).filter(Boolean).map((m) => Number(m[1])); if (can('bleiben')) list.push(state.bids[seat]);
        const near = list.filter((x) => (x === 0 && rules.nil) || Math.abs(x - mine) <= (level > 2 ? 2.1 : 1.6)); if (near.length) list = near; else list = [list.reduce((a, x) => (Math.abs(x - mine) < Math.abs(a - mine) ? x : a))];
        if (rules.nil && danger(w.base, seat * 4) > (level === 1 ? 2 : 4.5) && list.length > 1) list = list.filter((x) => x > 0); if (level === 1 && rng() < 0.5) { const o = list.filter((x) => x > 0); if (o.length) return pick(rng.pick(o)); }
        const found = trial(w, state, list, rng, skill.bidMs, skill.bid, false, level === 4)[0].x; return pick(found);
        function pick(x) { return more ? (x === state.bids[seat] && can('bleiben') ? 'bleiben' : `erhoehen:${x}`) : `bid:${x}`; }
      }
      if (level === 1) { if (rng() < 0.18) return rng.pick(legal).id; const g = fresh(w); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      if (level > 3 && level !== 6) { const x = id(ponder(w, state, rng, ms)); if (can(x)) return x; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, world, fresh, load, moves, play, habit, mix, worth, danger, search, trial, L, num: (game, rules) => book(game, rules) },
  };
};
