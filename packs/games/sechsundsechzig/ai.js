/*
 * KI für Schnapsen und Sechsundsechzig (beide Pakete enthalten dieselbe Datei).
 *
 * Sie sucht mit vielen gedachten Verteilungen (Monte-Carlo-Baumsuche): Jede Runde mischt sie die
 * unbekannten Karten neu, geht im gemeinsamen Baum den bisher besten Zügen nach und spielt den Rest
 * nach Faustregeln zu Ende. So lernt sie auch, wann Zudrehen lohnt, ohne je fremde Karten zu sehen.
 * Ist der Talon leer, kennt jeder jede Karte. Dann rechnet sie genau.
 *
 * Karten sind Zahlen: Farbe × 6 + Höhe (Neun 0, Bube 1, Dame 2, König 3, Zehn 4, Ass 5),
 * eine Hand ist ein Bitmuster. Zug 24 heißt zudrehen.
 */
export default (kit) => {
  const SUITS = 'CHSD'; const RANKS = '9JQKTA'; const EYES = [0, 2, 3, 4, 10, 11]; const GOAL = 66; const SHUT = 24;
  const num = (id) => SUITS.indexOf(id[0]) * 6 + RANKS.indexOf(id[1]);
  const VAL = Array.from({ length: 24 }, (_, c) => EYES[c % 6]); const SUIT = Array.from({ length: 24 }, (_, c) => (c / 6) | 0);
  const MASK = [0x3f, 0x3f << 6, 0x3f << 12, 0x3f << 18];
  const count = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };
  const above = (c) => MASK[SUIT[c]] & ~((2 << c) - 1);          // höhere Karten derselben Farbe
  const lowest = (x) => 31 - Math.clz32(x & -x);
  const pair = (hand, c) => { const r = c % 6; return (r === 2 && hand & (1 << (c + 1))) || (r === 3 && hand & (1 << (c - 1))); };

  /* ---------------------------------------------------------- Lage */
  function world(state, me) {
    const r = state.rules; const mask = (list) => list.reduce((x, id) => x | (1 << num(id)), 0); const you = 1 - me;
    const known = mask(state.hands[you].filter((c) => state.known[you].includes(c)));
    const hidden = [...state.hands[you].filter((c) => !state.known[you].includes(c)), ...state.talon.slice(1)].map(num);
    return {
      me, trump: SUITS.indexOf(state.trump), low: SUITS.indexOf(state.trump) * 6 + (r.low === '9' ? 0 : 1), last: r.last, late: r.late, needTrick: r.needTrick, fixed: r.fixed,
      hand: [mask(state.hands[0]), mask(state.hands[1])], known, hidden, need: state.hands[you].length - count(known), limit: [...SUITS].map((s) => state.limit[you][s]),
      stock: [], up: state.up ? num(state.up) : -1, lead: state.trick.length ? num(state.trick[0].card) : -1, turn: state.turn,
      eyes: state.eyes.slice(), bonus: state.bonus.slice(), tricks: state.tricks.slice(),
      shut: state.closed ? state.closed.seat : -1, now: !!state.closed?.now, atTricks: state.closed ? state.closed.tricks.slice() : [0, 0], atPoints: state.closed ? state.closed.points.slice() : [0, 0],
      left: state.sum.map((x) => Math.max(1, state.goal - x)),
    };
  }
  /** Eine denkbare Verteilung: Der Gegner bekommt nur, was er noch haben kann. */
  function deal(w, rng, out) {
    const a = w.hidden; for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; }
    let hand = w.known; let need = w.need; const stock = out.stock; stock.length = 0; if (w.up >= 0) stock.push(w.up);
    for (const c of a) if (need && c % 6 <= w.limit[SUIT[c]]) { hand |= 1 << c; need--; } else stock.push(c);
    const { me } = w; out.hand[me] = w.hand[me]; out.hand[1 - me] = hand; out.up = w.up; out.lead = w.lead; out.turn = w.turn; out.shut = w.shut; out.now = w.now;
    for (let s = 0; s < 2; s++) { out.eyes[s] = w.eyes[s]; out.bonus[s] = w.bonus[s]; out.tricks[s] = w.tricks[s]; out.atTricks[s] = w.atTricks[s]; out.atPoints[s] = w.atPoints[s]; }
    out.value = 0; out.done = false;
  }
  const fresh = (w) => ({ ...w, hand: [0, 0], stock: [], eyes: [0, 0], bonus: [0, 0], tricks: [0, 0], atTricks: [0, 0], atPoints: [0, 0], value: 0, done: false });

  const points = (g, s) => (g.tricks[s] ? g.eyes[s] + g.bonus[s] : 0);
  const strict = (g) => g.shut >= 0 || !g.stock.length;
  /** Ergebnis aus Sicht von Sitz 0, gedeckelt auf das, was bis zum Ziel noch fehlt. */
  function end(g, winner, pay) { g.done = true; const p = Math.min(pay, g.left[winner]) + (pay >= g.left[winner] ? 0.6 : 0); g.value = winner === 0 ? p : -p; }
  function win(g, s) {
    const o = 1 - s; if (g.shut === o) { end(g, s, g.atTricks[s] ? 2 : 3); return; }
    const f = g.shut === s && g.fixed; const t = f ? g.atTricks[o] : g.tricks[o]; const e = f ? g.atPoints[o] : points(g, o); end(g, s, t === 0 ? 3 : e < 33 ? 2 : 1);
  }

  /** Erlaubte Karten als Bitmuster. */
  function moves(g) {
    const h = g.hand[g.turn]; if (g.lead < 0 || !strict(g)) return h;
    const same = h & MASK[SUIT[g.lead]]; if (same) { const over = same & above(g.lead); return over || same; }
    return h & MASK[g.trump] || h;
  }
  const swap = (g) => { const s = g.turn; if (g.lead < 0 && !strict(g) && g.hand[s] & (1 << g.low) && (!g.needTrick || g.tricks[s])) { g.hand[s] = (g.hand[s] & ~(1 << g.low)) | (1 << g.up); g.up = g.low; g.stock[0] = g.low; } };
  const beats = (g, c, lead) => (SUIT[c] === SUIT[lead] ? c > lead : SUIT[c] === g.trump);

  function play(g, c) {
    const s = g.turn;
    if (c === SHUT) { g.shut = s; g.now = true; for (let k = 0; k < 2; k++) { g.atTricks[k] = g.tricks[k]; g.atPoints[k] = points(g, k); } return; }
    if (g.lead < 0) {
      if ((g.late || !strict(g) || g.now) && pair(g.hand[s], c)) { g.bonus[s] += SUIT[c] === g.trump ? 40 : 20; if (points(g, s) >= GOAL) { win(g, s); return; } }
      g.hand[s] &= ~(1 << c); g.lead = c; g.turn = 1 - s; g.now = false; return;
    }
    const w = beats(g, c, g.lead) ? s : 1 - s; g.hand[s] &= ~(1 << c); g.eyes[w] += VAL[c] + VAL[g.lead]; g.tricks[w] += 1; g.lead = -1; g.turn = w;
    const out = !g.hand[0] && !g.hand[1]; if (out && g.shut < 0) g.eyes[w] += g.last;
    if (points(g, w) >= GOAL) { win(g, w); return; }
    if (out) { if (g.shut >= 0) end(g, 1 - g.shut, g.atTricks[1 - g.shut] ? 2 : 3); else if (!g.last) end(g, w, 1); else { const d = points(g, 0) - points(g, 1); if (d) win(g, d > 0 ? 0 : 1); else { g.done = true; g.value = 0; } } return; }
    if (!strict(g)) { g.hand[w] |= 1 << g.stock.pop(); g.hand[1 - w] |= 1 << g.stock.pop(); if (!g.stock.length) g.up = -1; }
  }

  /* ---------------------------------------------------------- Faustregeln */
  function habit(g, rng) {
    const s = g.turn; const h = g.hand[s]; const m = moves(g); const T = MASK[g.trump];
    if (!(m & (m - 1))) return lowest(m);
    if (rng() < 0.12) { let k = (rng() * count(m)) | 0; let x = m; while (k--) x &= x - 1; return lowest(x); }
    if (g.lead < 0) {
      if (g.late || !strict(g) || g.now) { if ((h >> (g.trump * 6 + 2) & 3) === 3) return g.trump * 6 + 2; for (let q = 2; q < 24; q += 6) if ((h >> q & 3) === 3) return q; }   // Paare sofort ansagen, 40 vor 20
      if (strict(g)) {
        // Sichere Stiche zuerst: höchste noch lebende Trümpfe, dann hohe Karten
        const o = g.hand[1 - s]; const all = h | o; let x = h & T; if (x) { const top = 31 - Math.clz32(x); if (!(above(top) & all & ~h) && (o & T || g.shut === s)) return top; }
        x = h & ~T; let best = -1; while (x) { const c = lowest(x); x &= x - 1; if (c % 6 === 5 && (best < 0 || !(o & MASK[SUIT[c]]))) best = c; } if (best >= 0) return best;
        return cheap(h, g);
      }
      return cheap(h, g);
    }
    const over = m & ((SUIT[g.lead] === g.trump ? 0 : T) | above(g.lead)); const plain = over & MASK[SUIT[g.lead]];
    if (strict(g)) return over ? (over & (over - 1) && SUIT[g.lead] !== g.trump && plain ? 31 - Math.clz32(plain) : lowest(over)) : cheap(m, g);
    if (plain) { const c = 31 - Math.clz32(plain); if (SUIT[c] !== g.trump || VAL[g.lead] >= 4) return c; }
    const sum = points(g, s) + VAL[g.lead];
    if (over & T && (VAL[g.lead] >= 10 || sum + 11 >= GOAL)) return lowest(over & T);
    return cheap(m, g);
  }
  /** Billigste Karte: wenig Augen, kein Trumpf, keine halben Paare zerreißen. */
  function cheap(m, g) {
    const h = g.hand[g.turn]; let best = -1; let cost = 1e9;
    for (let x = m; x; x &= x - 1) { const c = lowest(x); const v = VAL[c] + (SUIT[c] === g.trump ? 7 : 0) + (pair(h, c) ? 9 : 0) + (c % 6 === 2 || c % 6 === 3 ? 0.5 : 0); if (v < cost) { cost = v; best = c; } }
    return best;
  }

  /* ---------------------------------------------------------- Genau rechnen */
  const copy = (g) => ({ ...g, hand: g.hand.slice(), stock: g.stock.slice(), eyes: g.eyes.slice(), bonus: g.bonus.slice(), tricks: g.tricks.slice(), atTricks: g.atTricks.slice(), atPoints: g.atPoints.slice() });
  /** Bestes Ergebnis für Sitz 0, wenn beide alle Karten sehen. */
  function solve(g, alpha, beta) {
    if (g.done) return g.value; const max = g.turn === 0; let best = max ? -9 : 9; let x = moves(g);
    while (x) {
      const c = 31 - Math.clz32(x); x &= ~(1 << c); const n = copy(g); play(n, c); const v = solve(n, alpha, beta);
      if (max) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return best;
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 60000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * 25); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * 25); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }

  function search(w, rng, { rounds, ms, exact = 4 }) {
    reset(); const g = fresh(w); const path = []; const stop = performance.now() + ms; let n = 0;
    for (; n < rounds; n++) {
      if ((n & 63) === 63 && performance.now() > stop) break;
      deal(w, rng, g); path.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        swap(g); const legal = moves(g); const shut = g.lead < 0 && !strict(g);
        if (!shut && g.shut < 0 && !g.stock.length && g.lead < 0 && count(g.hand[0]) <= exact) { g.value = solve(g, -9, 9); g.done = true; break; }
        if (grown || used >= SIZE - 2) { play(g, habit(g, rng)); continue; }
        // Auswahl: unbekannte Züge zuerst, sonst der beste Mix aus Ergebnis und Neugier
        let best = -1; let score = -1e9; let kid = 0; const sign = g.turn === 0 ? 1 : -1;
        for (let x = legal | (shut ? 1 << SHUT : 0); x; x &= x - 1) {
          const c = lowest(x); const k = kids[node * 25 + c]; let v;
          if (!k) v = 50 + rng() - (c === SHUT ? 5 : 0); else { could[k] += 1; v = sign * won[k] / seen[k] + 1.5 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); }
          if (v > score) { score = v; best = c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * 25 + best] = kid; could[kid] = 1; grown = true; }
        path.push(kid); node = kid; play(g, best);
      }
      for (const k of path) { seen[k] += 1; won[k] += g.value; }
    }
    return n;
  }

  return {
    choose({ seat, level = 2, rng, legal, sample, game }) {
      const has = (id) => legal.some((a) => a.id === id); const state = sample();
      if (has('melden') && game.points(state, seat) >= GOAL) return 'melden';
      if (has('weiter')) return 'weiter';
      // Bringt ein Paar die 66, ist die Runde sofort gewonnen
      const wins = !state.self && state.tricks[seat] && legal.find((a) => a.card && game.points(state, seat) + game.pairValue(state, seat, a.card) >= GOAL && game.pairValue(state, seat, a.card)); if (wins) return wins.id;
      if (has('tauschen') && (level > 1 || rng() < 0.7)) return 'tauschen';
      const plays = legal.filter((a) => a.card); if (plays.length === 1 && !has('zu')) return plays[0].id;
      const w = world(state, seat); const idOf = (c) => (c === SHUT ? 'zu' : `play:${SUITS[(c / 6) | 0]}${RANKS[c % 6]}.0`);
      if (level === 1) {
        const g = fresh(w); deal(w, rng, g); if (rng() < 0.2) return rng.pick(plays).id;
        const id = idOf(habit(g, rng)); return has(id) ? id : plays[0].id;
      }
      if (!state.talon.length) {                                                                  // alles bekannt: genau rechnen
        const g = fresh(w); deal(w, rng, g); let best = null; let top = -99;
        for (const a of plays) { const n = copy(g); play(n, num(a.card)); const v = (seat === 0 ? 1 : -1) * solve(n, -9, 9) - VAL[num(a.card)] * 0.001; if (v > top) { top = v; best = a.id; } }
        return best;
      }
      search(w, rng, level === 2 ? { rounds: 130, ms: 110 } : { rounds: 9000, ms: 260 });
      let best = null; let most = -1;
      for (const a of legal) { const c = a.id === 'zu' ? SHUT : a.card ? num(a.card) : -1; if (c < 0) continue; const k = kids[c]; if (k && seen[k] > most) { most = seen[k]; best = a.id; } }
      return best || plays[0].id;
    },
  };
};
