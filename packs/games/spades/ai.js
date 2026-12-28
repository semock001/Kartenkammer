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
      trick: state.trick.map((t) => ({ seat: t.seat, c: num[t.card] })), big: num[game.BIG] ?? -1, bemo: state.bemo, lauf: state.lauf, fit: state.bids.map((b, i) => (b === null || i === me || swapped || (state.blind[i] && b === 0) || state.blind[i] || state.pik[i] !== null ? 0 : 1)),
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
  const fresh = (w) => ({ w, n: w.n, hand: new Int32Array(w.n * 4), all: new Int32Array(4), tricks: new Int32Array(w.n), bid: new Int32Array(w.n), nil: new Int32Array(w.n), need: new Int32Array(w.sides), made: new Int32Array(w.sides), val: new Float64Array(w.n), pts: new Float64Array(w.sides), lauf: 0, laufN: 0 });
  /** Beginnt einen Durchgang mit der gerade gedachten Verteilung. */
  function load(w, g) {
    g.hand.set(w.base); g.all.set(w.all); g.need.fill(0); g.made.fill(0); g.count = w.count; g.broken = w.broken; g.turn = w.turn; g.played = 0; g.led = -1; g.done = false; g.bestG = 0; g.bestH = -1; g.holder = -1; g.first = -1; g.lauf = w.lauf.side; g.laufN = w.lauf.n; g.last = -1;
    for (let i = 0; i < w.n; i++) { g.tricks[i] = w.tricks[i]; g.bid[i] = w.bid[i]; g.nil[i] = w.nil[i]; }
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
    if (g.led < 0) { g.led = s; g.first = c; g.bestG = s; g.bestH = h; g.holder = p; } else if (s === g.bestG ? h > g.bestH : s === S) { g.bestG = s; g.bestH = h; g.holder = p; }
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
  function reset() { if (!kids) { kids = new Int32Array(SIZE * K); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * K); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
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

  /* ---------------------------------------------------------- Ansagen */
  /** Spielt jede Zahl aus list in denselben Verteilungen durch: mittlerer Wert je Ansage. */
  function trial(w, state, list, rng, ms, most, blind = false) {
    const g = fresh(w); const { me, rules, team } = w; const sum = list.map(() => 0); const stop = now() + ms; const first = state.queue.length && state.phase !== 'spiel' ? (state.dealer + 1) % w.n : w.turn; let k = 0; const open = []; for (let i = 0; i < w.n; i++) if (i !== me && state.bids[i] === null && !state.skip[i]) open.push(i);
    mix(w, 40, rng);
    for (; k < most && (k < 12 || now() < stop); k++) {
      mix(w, 9, rng); const seed = (rng() * 2 ** 31) | 0;
      list.forEach((x, j) => {
        const dice = kit.makeRng(seed); load(w, g); g.bid[me] = x; g.nil[me] = x === 0 && rules.nil ? (blind ? 2 : 1) : 0; let said = 0; for (let i = 0; i < w.n; i++) if (g.bid[i] > 0) said += g.bid[i];
        // Wer noch nicht dran war, sagt nach seinem gedachten Blatt an, mit etwas Vorsicht
        for (const i of open) { if (blind && w.mate[me] === i && x) { g.bid[i] = 0; g.nil[i] = 0; continue; } const v = guess(w, i * 4) - 0.35; g.bid[i] = Math.max(1, Math.min(Math.round(v), Math.max(1, w.each - said + 1))); g.nil[i] = 0; said += g.bid[i]; }
        g.turn = first; tally(g); while (!g.done) play(g, habit(g, dice)); sum[j] += g.val[me];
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
        const found = trial(w, state, list, rng, skill.bidMs, skill.bid)[0].x; return pick(found);
        function pick(x) { return more ? (x === state.bids[seat] && can('bleiben') ? 'bleiben' : `erhoehen:${x}`) : `bid:${x}`; }
      }
      if (level === 1) { if (rng() < 0.18) return rng.pick(legal).id; const g = fresh(w); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { SKILL, world, fresh, load, moves, play, habit, mix, worth, danger, search, trial, L, num: (game, rules) => book(game, rules) },
  };
};
