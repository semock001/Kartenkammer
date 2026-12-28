/*
 * KI für Spades. Sie sucht mit vielen gedachten Verteilungen (Monte-Carlo-Baumsuche): Vor jedem Durchgang
 * wandern verdeckte Karten zwischen den anderen hin und her. Dabei bleiben Verteilungen, die zu den Ansagen
 * passen, eher liegen. Sie geht den bisher besten Zügen nach und spielt den Rest nach Faustregeln zu Ende.
 * Jeder im Baum denkt an seine eigene Seite, Partner helfen sich also, auch beim Nil.
 * Angesagt wird genauso: Jede denkbare Zahl wird in denselben Verteilungen durchgespielt.
 *
 * Stufe 4 („Profi“) hat eine gelernte Spielweise (gauge): eine Tabelle, die jede Karte nach dem bewertet, was der Sitz sieht. Damit
 * spielen alle in den gedachten Partien, auch beim Ansagen. Damit prüft sie, welche Verteilungen zu Ansagen und gelegten Karten passen
 * (guesses), und sucht weiter (deep): Jede erlaubte Karte bekommt dieselben Verteilungen, das macht den Vergleich ruhig.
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
  const GELERNT = [0.062491, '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CgYOEwT78fUEAPryAAP++AICAPoCBQECAAABAAD//v0B//7+AP///QIAAAADAf/++vwAAAL/AQQCAAACAAD+AQIA/wIEAgIC/v/+/f8A//8AAAEA//8A/wH/AAABAP//9/7+/v8EAwX/AgMF/wEBBQEAAgACAP8AAQIAAP8B/vr/AAMEAQH/BwAAAP0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADBQAAAAIDBwECBQIBAAEBAwH+/f/+AAD/+wfq/f78/v78AQH5/QMFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAECAAD/AQMDAgIBAv8A/wEBAQQE/v0AAAIBAfoDAAX/A/7/AAYB/v///QAAAgAB+f3+AvoA/wYA/v7+/wAAAAAAAAAAAAAAAAAAAAAAAAAAAQMAAAEAAAMAAv3+AgH+Af8BAAgAAAAAAQIBCAIB/wAAAgD+/AEAAgD/AAABAP0A/f8AAP//AQH9/wACAAAAAP0BBfz5/gMA+/4BAP3/AAADAgAA/wAC/gIBBP0AAQX6AAEE/wH+AAACAgAAAwEDAQMBAfwAAgEE//4AAAL/Av4CAv0AAwH///8AAP/+/QAA//4G/QD+/v3+/v0BAP/8A/8BAAAA/wIEAQACAfz+AgQA/wD+AgEAAAAA+gAAAf7//gABAAIAAv//AAAAAgACAgAB/P4BAAEAAAAAAf8AAAD+/wMCAf/8AAL/AgAA/////QIAAAP/Av3+//4AAP///gD+/f/+/wAA/wH7AQAAAwD+AAMC//8AAv8AAAADAwACAgEAAQIB/wICAP4B/wMAAP4B/gIBAf7/AgD+AQIBAP8A/QAAAf37/P0A/gIAAPv/Av4A/f8BAAD/AQAEAAH+AAABAf0B//8BAQAAAP0BAQMCAgAB/gEB//z/AgD//wAAAgH/BAMBA/4BAP8AAgH+/gL/AAD///0BAf/8Af8AAv8A/gIBAQAAAP8A/wIAAQD+/wD9BP//AAH/AQAAAAD/AAEBAP4AAf8BAAABAAEAAAAAAvsAAgEB/gQCAAABAgL/Av0AAP7//gAA//39//8A/QD+/QH/AAAA///+AgEB/QIBAf8AAv8A////AAD/AP0A/wEAAQAB/QEAAAAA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'];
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
        const s = led; const own = hand[b + s]; const others = all[s] & ~own; const len = min(count(own), 6); const tr = s === S ? 1 : 0; const cut = g.bestG !== s; const over = cut ? 0 : L[s] & above(g.bestH); const under = L[s] & ~over; const lo = over ? low(over) : -1; const list = thin(g, s); let ho = -1; for (let x = list & over; x; x &= x - 1) ho = low(x); let hu2 = -1; for (let x = list & under; x; x &= x - 1) hu2 = low(x); const bh = cut ? 0 : top12(g.bestH);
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
      if (legal.length === 1) return legal[0].id; const state = sample(); if (state.hands.length === 2) level = Math.min(level, 3); const skill = level > 3 ? { ...SKILL[3], ms: (PROFI.ms || ms) * 0.85, bidMs: (PROFI.ms || ms) * 0.85, rounds: PROFI.ms ? 500 : 60000, bid: PROFI.bids, deals: PROFI.bids } : SKILL[level] || SKILL[2]; const can = (id) => legal.some((a) => a.id === id); const { rules, phase } = state;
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
        const found = trial(w, state, list, rng, skill.bidMs, skill.bid, false, level > 3)[0].x; return pick(found);
        function pick(x) { return more ? (x === state.bids[seat] && can('bleiben') ? 'bleiben' : `erhoehen:${x}`) : `bid:${x}`; }
      }
      if (level === 1) { if (rng() < 0.18) return rng.pick(legal).id; const g = fresh(w); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : legal[0].id; }
      if (level > 3) { const x = id(ponder(w, state, rng, ms)); if (can(x)) return x; }
      const best = search(w, rng, skill)[0]; const x = best && id(best.c); return can(x) ? x : legal[0].id;
    },
    /** Nur für Tests und Messungen. */
    _lab: { PROFI, ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, world, fresh, load, moves, play, habit, mix, worth, danger, search, trial, L, num: (game, rules) => book(game, rules) },
  };
};
