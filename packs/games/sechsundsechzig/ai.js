/*
 * KI für Schnapsen und Sechsundsechzig (beide Pakete enthalten dieselbe Datei).
 *
 * Sie sucht mit vielen gedachten Verteilungen (Monte-Carlo-Baumsuche): Jede Runde mischt sie die
 * unbekannten Karten neu, geht im gemeinsamen Baum den bisher besten Zügen nach und spielt den Rest
 * nach Faustregeln zu Ende. So lernt sie auch, wann Zudrehen lohnt, ohne je fremde Karten zu sehen.
 * Ist der Talon leer, kennt jeder jede Karte. Dann rechnet sie genau.
 *
 * Karten sind Zahlen: Farbe × 6 + Höhe (Neun 0, Bube 1, Dame 2, König 3, Zehn 4, Ass 5),
 * eine Hand ist ein Bitmuster. Zug 24 heißt zudrehen, Zug 25 nachziehen (nur mit der Hausregel, vorher zudrehen zu dürfen).
 *
 * Für Bauernschnapsen, Talonschnapsen und Kreuz-Sechsundsechzig gibt es unten einen eigenen Teil (tisch).
 */
export default (kit) => {
  /** Uhr für alle Zeitgrenzen. Mit der Stellschraube fix steht sie still: Dann zählen feste Stückzahlen, und gleiche Lagen ergeben gleiche Züge (Tests, Messungen). */
  // TAPE-ANFANG (nur zum Lernen, kommt vor der Übergabe wieder heraus)
  const tape = []; const record = (x) => { tape.push(x); if (tape.length >= 50) { process.getBuiltinModule('fs').writeSync(2, `DATA ${tape.join('|')}\n`); tape.length = 0; } }; const sign = (n) => String.fromCharCode(65 + n);
  // TAPE-ENDE
  let frozen = false; const clock = () => (frozen ? 0 : performance.now());
  function freeze(rng, what) { frozen = true; let h = 2166136261; const text = JSON.stringify(what); for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); rng.state = h; }
  const SUITS = 'CHSD'; const RANKS = '9JQKTA'; const EYES = [0, 2, 3, 4, 10, 11]; const GOAL = 66; const SHUT = 24; const DRAW = 25; const WIDE = 26;
  const num = (id) => SUITS.indexOf(id[0]) * 6 + RANKS.indexOf(id[1]);
  const VAL = Array.from({ length: 24 }, (_, c) => EYES[c % 6]); const SUIT = Array.from({ length: 24 }, (_, c) => (c / 6) | 0);
  const MASK = [0x3f, 0x3f << 6, 0x3f << 12, 0x3f << 18];
  const count = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };
  const above = (c) => MASK[SUIT[c]] & ~((2 << c) - 1);          // höhere Karten derselben Farbe
  const lowest = (x) => 31 - Math.clz32(x & -x);
  const pair = (hand, c) => { const r = c % 6; return (r === 2 && hand & (1 << (c + 1))) || (r === 3 && hand & (1 << (c - 1))); };

  /* ---------------------------------------------------------- Lage */
  function world(state, me) {
    const r = state.rules; const sum = state.who ? state.who.map((x) => state.sum[x]) : state.sum; const mask = (list) => list.reduce((x, id) => x | (1 << num(id)), 0); const you = 1 - me;
    const known = mask(state.hands[you].filter((c) => state.known[you].includes(c)));
    const hidden = [...state.hands[you].filter((c) => !state.known[you].includes(c)), ...state.talon.slice(1)].map(num);
    return {
      me, trump: SUITS.indexOf(state.trump), low: SUITS.indexOf(state.trump) * 6 + (r.low === '9' ? 0 : 1), last: r.last, mehr: r.mehr ?? r.last > 0, late: r.late, needTrick: r.needTrick, fixed: r.fixed, scharf: !!r.scharf, vorher: !!r.vorher, nachtausch: !!r.nachtausch, pause: state.phase === 'vorher',
      hand: [mask(state.hands[0]), mask(state.hands[1])], known, hidden, need: state.hands[you].length - count(known), limit: [...SUITS].map((s) => state.limit[you][s]),
      stock: [], up: state.up ? num(state.up) : -1, lead: state.trick.length ? num(state.trick[0].card) : -1, turn: state.turn,
      eyes: state.eyes.slice(), bonus: state.bonus.slice(), tricks: state.tricks.slice(),
      shut: state.closed ? state.closed.seat : -1, now: !!state.closed?.now, atTricks: state.closed ? state.closed.tricks.slice() : [0, 0], atPoints: state.closed ? state.closed.points.slice() : [0, 0],
      left: sum.map((x) => Math.max(1, state.goal - x)),
      prize: sum.map((_, s) => (state.doppelt && state.bummerl > 1 && !sum[1 - s] ? 1.2 : 0.6)), first: sum.map((x) => (state.doppelt && state.bummerl > 1 && !x ? 0.25 : 0)),   // Schneiderbummerl: Der erste eigene Punkt ist mehr wert
    };
  }
  /** Eine denkbare Verteilung: Der Gegner bekommt nur, was er noch haben kann. */
  function deal(w, rng, out) {
    const a = w.hidden; for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; }
    let hand = w.known; let need = w.need; const stock = out.stock; stock.length = 0; if (w.up >= 0) stock.push(w.up);
    for (const c of a) if (need && c % 6 <= w.limit[SUIT[c]]) { hand |= 1 << c; need--; } else stock.push(c);
    const { me } = w; out.hand[me] = w.hand[me]; out.hand[1 - me] = hand; out.up = w.up; out.lead = w.lead; out.turn = w.turn; out.shut = w.shut; out.now = w.now; out.pause = w.pause;
    for (let s = 0; s < 2; s++) { out.eyes[s] = w.eyes[s]; out.bonus[s] = w.bonus[s]; out.tricks[s] = w.tricks[s]; out.atTricks[s] = w.atTricks[s]; out.atPoints[s] = w.atPoints[s]; }
    out.value = 0; out.done = false;
  }
  const fresh = (w) => ({ ...w, hand: [0, 0], stock: [], eyes: [0, 0], bonus: [0, 0], tricks: [0, 0], atTricks: [0, 0], atPoints: [0, 0], value: 0, done: false });

  const points = (g, s) => (g.tricks[s] ? g.eyes[s] + g.bonus[s] : 0);
  const strict = (g) => g.shut >= 0 || !g.stock.length;
  /** Ergebnis aus Sicht von Sitz 0, gedeckelt auf das, was bis zum Ziel noch fehlt. */
  function end(g, winner, pay) { g.done = true; const p = Math.min(pay, g.left[winner]) + (pay >= g.left[winner] ? g.prize[winner] : 0) + g.first[winner]; g.value = winner === 0 ? p : -p; }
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
  const mayShut = (g) => g.lead < 0 && !strict(g) && (!g.scharf || (g.tricks[g.turn] > 0 && g.stock.length > 2));
  const mayPair = (g) => (g.late || !strict(g) || g.now) && (!g.scharf || g.tricks[g.turn] > 0);
  const swap = (g) => { const s = g.turn; if (!g.pause && g.lead < 0 && !strict(g) && g.hand[s] & (1 << g.low) && (!g.needTrick || g.tricks[s])) { g.hand[s] = (g.hand[s] & ~(1 << g.low)) | (1 << g.up); g.up = g.low; g.stock[0] = g.low; } };
  const beats = (g, c, lead) => (SUIT[c] === SUIT[lead] ? c > lead : SUIT[c] === g.trump);

  function play(g, c) {
    const s = g.turn;
    if (c === DRAW) { g.pause = false; refill(g, s); return; }
    if (c === SHUT) {
      g.shut = s; g.now = true; g.pause = false; for (let k = 0; k < 2; k++) { g.atTricks[k] = g.tricks[k]; g.atPoints[k] = points(g, k); }
      const o = 1 - s; const low = 1 << g.low; if (g.nachtausch && g.hand[o] & low && (!g.needTrick || g.tricks[o])) { g.hand[o] = (g.hand[o] & ~low) | (1 << g.up); g.up = g.low; g.stock[0] = g.low; }
      return;
    }
    if (g.lead < 0) {
      if (mayPair(g) && pair(g.hand[s], c) && (!g.scharf || c % 6 === 3)) { g.bonus[s] += SUIT[c] === g.trump ? 40 : 20; if (points(g, s) >= GOAL) { win(g, s); return; } }
      g.hand[s] &= ~(1 << c); g.lead = c; g.turn = 1 - s; g.now = false; return;
    }
    const w = beats(g, c, g.lead) ? s : 1 - s; g.hand[s] &= ~(1 << c); g.eyes[w] += VAL[c] + VAL[g.lead]; g.tricks[w] += 1; g.lead = -1; g.turn = w;
    const out = !g.hand[0] && !g.hand[1]; if (out && g.shut < 0) g.eyes[w] += g.last;
    if (points(g, w) >= GOAL) { win(g, w); return; }
    if (out) { if (g.shut >= 0) end(g, 1 - g.shut, g.atTricks[1 - g.shut] ? 2 : 3); else if (!g.mehr) end(g, w, 1); else { const d = points(g, 0) - points(g, 1); if (d) win(g, d > 0 ? 0 : 1); else { g.done = true; g.value = 0; } } return; }
    if (strict(g)) return;
    if (g.vorher && mayShut(g)) g.pause = true; else refill(g, w);
  }
  function refill(g, w) { g.hand[w] |= 1 << g.stock.pop(); g.hand[1 - w] |= 1 << g.stock.pop(); if (!g.stock.length) g.up = -1; }

  /* ---------------------------------------------------------- Faustregeln */
  function habit(g, rng) {
    if (g.pause) return DRAW;
    const s = g.turn; const h = g.hand[s]; const m = moves(g); const T = MASK[g.trump];
    if (!(m & (m - 1))) return lowest(m);
    if (rng() < 0.12) { let k = (rng() * count(m)) | 0; let x = m; while (k--) x &= x - 1; return lowest(x); }
    if (g.lead < 0) {
      if (mayPair(g)) { const one = g.scharf ? 1 : 0; if ((h >> (g.trump * 6 + 2) & 3) === 3) return g.trump * 6 + 2 + one; for (let q = 2; q < 24; q += 6) if ((h >> q & 3) === 3) return q + one; }   // Paare sofort ansagen, 40 vor 20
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
  /** Vor dem Nachziehen zudrehen lohnt nur mit einem Blatt, das die 66 beinahe allein schafft: Punkte, sichere Stiche und Paare zusammengezählt. */
  function ripe(g) {
    const s = g.turn; const h = g.hand[s]; let sum = points(g, s);
    for (let k = 0; k < 4; k++) for (let c = k * 6 + 5; c >= k * 6 && h >> c & 1; c--) sum += VAL[c] + 3;
    for (let q = 2; q < 24; q += 6) if ((h >> q & 3) === 3) sum += q === g.trump * 6 + 2 ? 40 : 20;
    return sum >= GOAL - 6;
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

  /* ---------------------------------------------------------- Den anderen lesen (Profi) */
  /*
   * Stufe 4 merkt sich die Stiche dieser Runde und fragt bei jeder denkbaren Hand: Hätte der andere damit so gespielt? Wer meine Zehn
   * liegen lässt, hat selten das Ass oder einen Trumpf, wer ausspielt, ohne zu tauschen oder ein Paar anzusagen, hat beides nicht.
   * Wann er welche Karte gezogen hat, weiß niemand, deshalb wird das ausgewürfelt.
   */
  let memory = [];
  /** Trägt den letzten Stich nach. Liefert die Züge des anderen, der älteste zuerst, oder null, wenn etwas fehlt. */
  function story(state, w, seat) {
    const n = state.tricks[0] + state.tricks[1]; const id = `${seat}|${state.trump}|${state.dealer}`; if (n && !state.last) return null; const cards = (n ? state.last.cards : []).map((x) => num(x.card)); let m = null;
    if (!n) { m = { id, list: [], gone: 0 }; memory = [m, ...memory.slice(0, 39)]; } else {
      // Mehrere Tische können dieselbe KI fragen: Das richtige Gedächtnis ist das, in dem genau die gefallenen Karten stehen.
      let left = w.hand[w.me] | w.known; for (const c of w.hidden) left |= 1 << c; if (w.up >= 0) left |= 1 << w.up; if (w.lead >= 0) left |= 1 << w.lead;
      const gone = (w.low % 6 ? 0xfbefbe : 0xffffff) & ~left; const now = 1 << cards[0] | 1 << cards[1];
      m = memory.find((x) => x.id === id && ((x.list.length === n - 1 && (x.gone | now) === gone) || (x.list.length === n && x.gone === gone))); if (!m) return null;
      if (m.list.length < n) { const led = state.last.cards[0].seat !== w.me; m.list.push({ ...m.now, c: led ? cards[0] : cards[1], lead: led ? -1 : cards[0] }); m.gone = gone; }
    }
    // So steht es, während dieser Stich läuft: ob nachgezogen wird, ob der andere tauschen und ansagen durfte
    const free = !state.closed && state.talon.length > 0; m.now = { free, drew: n > 0 && m.list[n - 1].free, swap: free && (!state.rules.needTrick || state.tricks[1 - w.me] > 0), pair: state.rules.late || free, scharf: !!state.rules.scharf };
    return w.lead >= 0 ? m.list.concat({ ...m.now, c: w.lead, lead: -1 }) : m.list;
  }
  const READ = { doubt: 0.06, hush: 0.08 };
  /**
   * Chance, dass jemand mit Blatt h in dieser Lage die Karte x.c legt. Die Gewichte stammen aus knapp 2000 Zügen starker Gegner:
   * Beim Ausspielen verrät fast nur das Paar etwas, beim Nachspielen, ob sich ein fetter Stich nehmen ließ.
   */
  function chanceOf(h, x, trump, low, P) {
    let v = 1; let sum = 0; let own = 0; let n = 0; const T = MASK[trump]; const L = x.lead; let can = h;
    if (L < 0) { if (x.swap && h & 1 << low && x.c !== low) v *= P.hush; } else if (!x.free) { const same = h & MASK[SUIT[L]]; can = same ? same & above(L) || same : h & T || h; }
    for (let m = can; m; m &= m - 1) {
      const c = lowest(m); const t = SUIT[c] === trump ? 1 : 0; const two = pair(h, c) ? 1 : 0; let u = 0;
      if (L < 0) { const mates = count(h & MASK[SUIT[c]]); const ace = c % 6 === 5 ? 1 : 0; u = x.free ? -0.03 * VAL[c] - t - 0.2 * ace + 0.2 * mates + (x.pair && !x.scharf ? 2.4 * two : 0) : 0.04 * VAL[c] + 0.3 * ace + 0.27 * mates + (x.pair ? 0.9 * two : 0); } else if (x.free) { const wins = SUIT[c] === SUIT[L] ? c > L : t; u = (wins ? 0.13 : -0.13) * (VAL[c] + VAL[L]) - 2.5 * t - 1.6 * two + (wins ? 0.9 : 0); }
      const e = Math.exp(u); sum += e; n++; if (c === x.c) own = e;
    }
    return n > 1 ? v * ((1 - P.doubt) * own / sum + P.doubt / n) : v;
  }
  /** Mögliche Hände des anderen mit Gewicht, als aufsteigende Summe. */
  function readHands(w, list, rng, P) {
    const seen_ = new Map(); const o = fresh(w); const you = 1 - w.me; const tries = Math.min(1600, 40 * 2 ** Math.min(6, w.hidden.length));
    for (let k = 0; k < tries; k++) {
      deal(w, rng, o); const hand = o.hand[you]; let h = hand; let x = 1;
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i]; h |= 1 << e.c; x *= chanceOf(h, e, w.trump, w.low, P);
        if (e.drew) { const loose = h & ~w.known || h; let j = (rng() * count(loose)) | 0; let m = loose; while (j--) m &= m - 1; h &= ~(m & -m); }
      }
      seen_.set(hand, (seen_.get(hand) || 0) + x);
    }
    const hands = [...seen_.keys()]; const upto = new Float64Array(hands.length); let sum = 0; hands.forEach((h, i) => { upto[i] = sum += seen_.get(h); }); return { hands, upto, sum };
  }
  function dealRead(w, rng, out) {
    const { hands, upto, sum } = w.read; const r = rng() * sum; let a = 0; let b = hands.length - 1; while (a < b) { const m = (a + b) >> 1; if (upto[m] > r) b = m; else a = m + 1; } const hand = hands[a];
    const { stock } = out; stock.length = 0; if (w.up >= 0) stock.push(w.up); for (const c of w.hidden) if (!(hand >> c & 1)) { stock.push(c); const j = (w.up >= 0 ? 1 : 0) + ((rng() * (stock.length - (w.up >= 0 ? 1 : 0))) | 0); stock[stock.length - 1] = stock[j]; stock[j] = c; }
    const { me } = w; out.hand[me] = w.hand[me]; out.hand[1 - me] = hand; out.up = w.up; out.lead = w.lead; out.turn = w.turn; out.shut = w.shut; out.now = w.now; out.pause = w.pause;
    for (let s = 0; s < 2; s++) { out.eyes[s] = w.eyes[s]; out.bonus[s] = w.bonus[s]; out.tricks[s] = w.tricks[s]; out.atTricks[s] = w.atTricks[s]; out.atPoints[s] = w.atPoints[s]; }
    out.value = 0; out.done = false;
  }

  /* ---------------------------------------------------------- Gelernte Spielweise (Profi) */
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle: je Blickwinkel (Trumpf oder nicht, wie hoch steht sie, was fehlt beiden
   * noch zu 66, wie viel liegt im Talon …) eine Zeile. Auch Zudrehen ist so ein Zug. Die Tabelle stammt aus Zehntausenden Lagen, die die Suche
   * bewertet hat. Damit spielen in den gedachten Partien beide, jeder nur mit dem, was er sehen kann.
   */
  const GELERNT = [0.017813, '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'];
  const NT = 6; let TOP = 0; const room_ = (n) => { const o = TOP; TOP += n; return o; };
  const L1 = room_(12 * 3 * 4 * 4); const L2 = room_(12 * 4 * 4 * 4); const L3 = room_(12 * 5 * 5 * 2); const L4 = room_(2 * 4 * 4 * 4 * 4); const L5 = room_(12 * 5 * 4 * 2); const L6 = room_(3 * 2 * 5 * 5 * 4);
  const F1 = room_(2 * 12 * 12 * 4); const F2 = room_(2 * 6 * 5 * 5 * 2); const F3 = room_(2 * 2 * 5 * 4 * 6); const F4 = room_(2 * 2 * 12 * 4 * 2); const F5 = room_(12 * 4 * 2 * 5); const F6 = room_(2 * 4 * 6 * 4 * 2);
  const S1 = room_(5 * 5 * 5); const S2 = room_(4 * 5 * 5); const S3 = room_(12 * 4); const S4 = room_(5 * 4 * 3); const S5 = room_(12 * 5); const S6 = room_(6 * 5 * 2);
  const TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP);
  const pickC = new Uint8Array(8); const rows = new Int32Array(8 * NT); const taste = new Float64Array(8); const needOf = (x) => (x <= 11 ? 0 : x <= 22 ? 1 : x <= 35 ? 2 : x <= 50 ? 3 : 4); const few = (n) => (n > 4 ? 3 : n > 2 ? 2 : n ? 1 : 0); let lay_ = 0;
  /** Alle Züge des Sitzes am Zug mit der Neigung dazu. all: Karten, die noch im Spiel sind. shut: Steht auch Zudrehen zur Wahl? Liefert die Anzahl. */
  function gauge(g, all, shut) {
    const s = g.turn; const h = g.hand[s]; const m = moves(g); let n = 0; for (let x = m; x; x &= x - 1) pickC[n++] = lowest(x); if (shut) pickC[n++] = SHUT; if (n < 2) { taste[0] = 0; return n; }
    const T = MASK[g.trump]; const other = all & ~h & ~(g.up >= 0 ? 1 << g.up : 0); const time = g.shut >= 0 ? (g.shut === s ? 2 : 3) : g.stock.length ? 0 : 1; const st = g.stock.length > 7 ? 3 : g.stock.length > 5 ? 2 : g.stock.length > 3 ? 1 : 0; const a = needOf(GOAL - points(g, s)); const b = needOf(GOAL - points(g, 1 - s)); const ot = count(h & T); const own = ot > 4 ? 4 : ot; const ut = few(count(other & T)); const call = mayPair(g) ? 1 : 0; const zero = g.tricks[1 - s] ? 1 : 0;
    if (g.lead < 0) {
      lay_ = 0; for (let i = 0; i < n; i++) {
        const c = pickC[i]; const k = i * NT;
        if (c === SHUT) {
          let sum = points(g, s); let aces = 0; let sure = 0; for (let q = 0; q < 4; q++) { for (let x = q * 6 + 5; x >= q * 6 && !(other >> x & 1 && !(h >> x & 1)); x--) if (h >> x & 1) { sum += VAL[x] + 3; sure++; } if (h >> (q * 6 + 5) & 1) aces++; } let two = 0; for (let q = 2; q < 24; q += 6) if ((h >> q & 3) === 3) { two = q === g.trump * 6 + 2 ? 2 : Math.max(two, 1); sum += two === 2 ? 40 : 20; } const near = sum > 90 ? 11 : sum < 25 ? 0 : Math.floor((sum - 25) / 6);
          rows[k] = S1 + (own * 5 + aces) * 5 + a; rows[k + 1] = S2 + (st * 5 + b) * 5 + a; rows[k + 2] = S3 + near * 4 + ut; rows[k + 3] = S4 + (own * 4 + st) * 3 + two; rows[k + 4] = S5 + near * 5 + b; rows[k + 5] = S6 + ((sure > 5 ? 5 : sure) * 5 + own) * 2 + zero; continue;
        }
        const t = SUIT[c] === g.trump ? 1 : 0; const cl = t * 6 + c % 6; const S = MASK[SUIT[c]]; const hb = few(count(other & above(c))); const len = Math.min(3, count(h & S) - 1); const us = few(count(other & S)); const pr = pair(h, c) ? (call ? 2 : 1) : 0;
        rows[k] = L1 + ((cl * 3 + pr) * 4 + time) * 4 + st; rows[k + 1] = L2 + ((cl * 4 + hb) * 4 + time) * 4 + ut; rows[k + 2] = L3 + ((cl * 5 + a) * 5 + b) * 2 + zero; rows[k + 3] = L4 + (((t * 4 + hb) * 4 + len) * 4 + us) * 4 + time; rows[k + 4] = L5 + ((cl * 5 + own) * 4 + time) * 2 + (pr ? 1 : 0); rows[k + 5] = L6 + (((pr * 2 + t) * 5 + a) * 5 + b) * 4 + time;
      }
    } else {
      lay_ = 1; const L = g.lead; const le = L % 6; const lc = (SUIT[L] === g.trump ? 6 : 0) + le;
      for (let i = 0; i < n; i++) {
        const c = pickC[i]; const k = i * NT; const t = SUIT[c] === g.trump ? 1 : 0; const cl = t * 6 + c % 6; const w = beats(g, c, L) ? 1 : 0; const hb = few(count(other & above(c))); const pr = pair(h, c) ? 1 : 0; const mine = needOf(GOAL - points(g, s) - (w ? VAL[c] + VAL[L] : 0)); const his = needOf(GOAL - points(g, 1 - s) - (w ? 0 : VAL[c] + VAL[L]));
        rows[k] = F1 + ((w * 12 + lc) * 12 + cl) * 4 + time; rows[k + 1] = F2 + (((w * 6 + le) * 5 + mine) * 5 + his) * 2 + t; rows[k + 2] = F3 + (((w * 2 + t) * 5 + own) * 4 + st) * 6 + le; rows[k + 3] = F4 + (((pr * 2 + w) * 12 + cl) * 4 + time) * 2 + zero; rows[k + 4] = F5 + ((cl * 4 + st) * 2 + w) * 5 + mine; rows[k + 5] = F6 + (((w * 4 + hb) * 6 + le) * 4 + ut) * 2 + t;
      }
    }
    for (let i = 0, k = 0; i < n; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[rows[k++]]; taste[i] = v; } return n;
  }
  /** Karten, die noch niemand gespielt hat. */
  const alive = (g) => { let x = g.hand[0] | g.hand[1]; for (const c of g.stock) x |= 1 << c; if (g.lead >= 0) x &= ~(1 << g.lead); return x; };
  let seed_ = 1; const roll = () => { seed_ = (Math.imul(seed_, 1664525) + 1013904223) | 0; return (seed_ >>> 0) / 4294967296; };
  function wise(g, luck) {
    const n = gauge(g, alive(g), g.turn !== g.shut && mayShut(g)); if (n < 2) return pickC[0]; let high = taste[0]; for (let i = 1; i < n; i++) if (taste[i] > high) high = taste[i]; let all = 0; for (let i = 0; i < n; i++) all += taste[i] = Math.exp((taste[i] - high) / luck); let x = roll() * all; for (let i = 0; i < n; i++) { x -= taste[i]; if (x < 0) return pickC[i]; } return pickC[0];
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 60000; const LARGE = 240000; let kids; let seen; let won; let could; let used = 1;
  function reset(room = SIZE) { if (!kids || seen.length < room) { kids = new Int32Array(room * WIDE); used = 1;  seen = new Int32Array(room); won = new Float64Array(room); could = new Int32Array(room); } kids.fill(0, 0, used * WIDE); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }

  function search(w, rng, { rounds, ms, exact = 4, room = SIZE, curious = 1.5, closed = 0, learned = false, luck = 0.7, warm = 1.5, c: wide = 1, novel = 0.1 }) {
    reset(room); const g = fresh(w); const path = []; const stop = clock() + ms; let n = 0; const smart = learned && GELERNT.length > 0; if (smart) seed_ = (rng() * 2 ** 32) | 0;
    for (; n < rounds; n++) {
      if ((n & 63) === 63 && clock() > stop) break;
      if (w.read) dealRead(w, rng, g); else deal(w, rng, g); path.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (g.pause && !ripe(g)) { play(g, DRAW); continue; }
        swap(g); const legal = g.pause ? 1 << DRAW : moves(g); const shut = mayShut(g);
        if (g.lead < 0 && (g.shut < 0 ? !g.stock.length && count(g.hand[0]) <= exact : closed && count(g.hand[0]) <= closed)) { g.value = solve(g, -9, 9); g.done = true; break; }
        if (grown || used >= room - 2) { play(g, smart && !g.pause ? wise(g, luck) : habit(g, rng)); continue; }
        if (smart && !g.pause) {
          // Profi: Die gelernte Neigung lenkt, was der Baum zuerst prüft
          const k = gauge(g, alive(g), shut); let pick = 0; const sign = g.turn === 0 ? 1 : -1;
          if (k > 1) {
            let high = taste[0]; for (let i = 1; i < k; i++) if (taste[i] > high) high = taste[i]; let sum = 0; let visits = 0; for (let i = 0; i < k; i++) { sum += taste[i] = Math.exp((taste[i] - high) / warm); const q = kids[node * WIDE + pickC[i]]; if (q) visits += seen[q]; }
            const root = Math.sqrt(visits + 1); const mean = sign * won[node] / Math.max(1, seen[node]) - novel; let score = -1e9; for (let i = 0; i < k; i++) { const q = kids[node * WIDE + pickC[i]]; const m = q ? seen[q] : 0; const v = (m ? sign * won[q] / m : mean) + wide * (0.9 * taste[i] / sum + 0.1 / k) * root / (1 + m); if (v > score) { score = v; pick = i; } }
          }
          const c = pickC[pick]; let q = kids[node * WIDE + c]; if (!q) { q = kids[node * WIDE + c] = used++; grown = true; } path.push(q); node = q; play(g, c); continue;
        }
        // Auswahl: unbekannte Züge zuerst, sonst der beste Mix aus Ergebnis und Neugier
        let best = -1; let score = -1e9; let kid = 0; const sign = g.turn === 0 ? 1 : -1;
        for (let x = legal | (shut ? 1 << SHUT : 0); x; x &= x - 1) {
          const c = lowest(x); const k = kids[node * WIDE + c]; let v;
          if (!k) v = 50 + rng() - (c === SHUT ? 5 : 0); else { could[k] += 1; v = sign * won[k] / seen[k] + curious * Math.sqrt(Math.log(could[k] + 1) / seen[k]); }
          if (v > score) { score = v; best = c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * WIDE + best] = kid; could[kid] = 1; grown = true; }
        path.push(kid); node = kid; play(g, best);
      }
      for (const k of path) { seen[k] += 1; won[k] += g.value; } if (smart) { seen[0] += 1; won[0] += g.value; }
    }
    globalThis.PROBE?.(w.stock.length + w.hidden.length, n);
    return n;
  }

  /* ================================================================ */
  /* Ohne Nachziehen: Bauernschnapsen, Talonschnapsen, Kreuz-66         */
  /* ================================================================ */
  /*
   * Hier sind die meisten Karten verborgen, dafür gibt es wenige Stiche. Die KI verteilt das Unbekannte viele Male neu
   * (sample, dazu gewichtet nach dem, was Rufen und Ansagen verraten) und rechnet jede Verteilung aus: genau, sobald höchstens
   * fünf Stiche übrig sind, vorher mit Faustregeln (habit) bis zum genauen Ende. Trumpfwahl, Weglegen, Ansagen und Kontra
   * bewertet sie genauso, in Punkten der Partie.
   *
   * Eine Karte ist Farbe × 8 + Stärke (7 8 9 B D K 10 A). Partei 0 ist die, der das Spiel gehört, also Rufer oder Ansager.
   */
  const tisch = (() => {
    const POW = '789JQKTA'; const WORTH = Array.from({ length: 32 }, (_, c) => [0, 0, 0, 2, 3, 4, 10, 11][c & 7]); const CODE = {}; const CARD = [];
    for (let c = 0; c < 32; c++) { CARD[c] = `${SUITS[c >> 3]}${POW[c & 7]}.0`; CODE[CARD[c]] = c; }
    const GROUP = [0xff, 0xff00, 0xff0000, 0xff000000 | 0]; const OVER = Int32Array.from({ length: 32 }, (_, i) => GROUP[i >> 3] & (i === 31 ? 0 : -1 << (i + 1)));
    const maskOf = (list) => { let x = 0; for (const c of list) x |= 1 << CODE[c]; return x; }; const top = (x) => 31 - Math.clz32(x); const low = (x) => top(x & -x); const now = () => clock();

    /* ---------------------------------------------------------- Laufende Welt */
    const PLAIN = 0; const THREE = 1; const ALL = 2; const NONE = 3; const KIND = { schnapser: THREE, kontraschnapser: THREE, land: ALL, bauernschnapser: ALL, kontrabauer: ALL, bettler: NONE };
    let n = 4; let trump = -1; let kind = PLAIN; let pairs = true; let whole = false; let last = 0; let byEyes = false; let stake = 1; let weight = 1; const left = [99, 99]; let bonus = 1.5;
    const hand = new Int32Array(4); const side = new Uint8Array(4); const wants = new Uint8Array(4);      // wants: Will dieser Sitz, dass Partei 0 gewinnt?
    let e0 = 0; let e1 = 0; let b0 = 0; let b1 = 0; let t0 = 0; let t1 = 0; let laid = 0; let tn = 0; let turn = 0; let lead = 0; let best = 0; let who = 0; let pot = 0; let done = false; let value = 0; let gone = 0; let absent = 0;      // absent: Karten, die es in diesem Blatt nicht gibt

    const pts = (k) => (k ? (t1 ? e1 + b1 : 0) : t0 ? e0 + b0 + laid : 0);
    function end(k, pay) { const p = Math.min(pay * stake, left[k]) + (pay * stake >= left[k] ? bonus : 0); value = k ? -p : p; done = true; }
    function win(k) { end(k, (k ? t0 : t1) === 0 ? 3 : whole ? (pts(k) >= 100 ? 2 : 1) : pts(1 - k) < 33 ? 2 : 1); }

    /** Regeln und Parteien festlegen. id: Spiel, owner: wem es gehört (null: Kreuz-66). */
    function contract(game, state, id, owner, kontra = 1) {
      const { opt } = state; n = state.n; absent = state.art !== 'kreuz' ? 0x07070707 : opt.klein ? 0x03030303 : 0; kind = KIND[id] || PLAIN; trump = kind === PLAIN || kind === THREE || id !== 'land' && id !== 'bettler' ? SUITS.indexOf(state.trump) : -1; pairs = opt.paare && kind < ALL; whole = opt.ganz; last = kind === PLAIN ? opt.last : 0; byEyes = opt.mehr;
      stake = kontra; weight = kind ? game.tisch.value(state, id) : 1; const team = state.art !== 'talon'; const base = owner ?? 0;
      for (let s = 0; s < 4; s++) { wants[s] = s === base || (team && (s & 1) === (base & 1)) ? 1 : 0; side[s] = (kind ? s === owner : wants[s]) ? 0 : 1; }
      const goal = state.goal || 99; const need = [99, 99]; for (let s = 0; s < n; s++) { const k = wants[s] ? 0 : 1; need[k] = Math.min(need[k], Math.max(1, goal - state.sum[s])); } left[0] = need[0]; left[1] = need[1]; bonus = state.art === 'kreuz' ? 0.6 : 1.5;
    }
    function begin(hands, first, away) { for (let s = 0; s < 4; s++) hand[s] = s < n ? hands[s] : 0; e0 = e1 = b0 = b1 = t0 = t1 = 0; laid = kind === PLAIN ? away : 0; tn = 0; turn = first; pot = 0; done = false; value = 0; gone = absent; }

    const beats = (a, b) => (a >> 3 === b >> 3 ? a > b : a >> 3 === trump);
    function legalOf(p) {
      const h = hand[p]; if (tn === 0) return h; const same = h & GROUP[lead >> 3];
      if (same) return best >> 3 === lead >> 3 ? same & OVER[best] || same : same;
      const t = trump >= 0 ? h & GROUP[trump] : 0; if (!t) return h; return best >> 3 === trump ? t & OVER[best] || t : t;
    }
    const pairAt = (h, i) => { const r = i & 7; return r === 4 ? h >>> (i + 1) & 1 : r === 5 ? h >>> (i - 1) & 1 : 0; };
    function play(p, i) {
      const k = side[p];
      if (tn === 0) {
        if (pairs && pairAt(hand[p], i)) { const v = i >> 3 === trump ? 40 : 20; if (k) b1 += v; else b0 += v; if (pts(k) >= GOAL) { if (kind) end(0, weight); else win(k); hand[p] &= ~(1 << i); return; } }
        lead = best = i; who = p; pot = WORTH[i];
      } else { pot += WORTH[i]; if (beats(i, best)) { best = i; who = p; } }
      hand[p] &= ~(1 << i); gone |= 1 << i; tn++; turn = (p + 1) % n; if (tn === n) collect();
    }
    function collect() {
      const k = side[who]; const out = hand[who] === 0; tn = 0; turn = who; if (k) { e1 += pot; t1++; } else { e0 += pot; t0++; }
      if (kind === NONE) { if (!k) end(1, weight); else if (out) end(0, weight); return; }
      if (kind) { if (k) end(1, weight); else if (kind === THREE) { if (pts(0) >= GOAL) end(0, weight); else if (t0 === 3) end(1, weight); } else if (out) end(0, weight); return; }
      if (out) { if (k) e1 += last; else e0 += last; }
      if (!whole && pts(k) >= GOAL) { win(k); return; } if (!out) return;
      if (!byEyes) { end(k, 1); return; } const d = pts(0) - pts(1); if (d) win(d > 0 ? 0 : 1); else { done = true; value = 0; }
    }

    /* ---------------------------------------------------------- Genau rechnen */
    /** Ergebnis aus Sicht von Partei 0, wenn alle alle Karten sehen. */
    function solve(alpha, beta) {
      if (done) return value; const p = turn; const max = wants[p] === 1; let out = max ? -99 : 99; let l = legalOf(p); const h = hand[p]; const flat = kind > THREE; let prev = -1;
      const s0 = e0; const s1 = e1; const s2 = b0; const s3 = b1; const s4 = t0; const s5 = t1; const s6 = tn; const s7 = lead; const s8 = best; const s9 = who; const s10 = pot; const s11 = gone;
      while (l) {
        const i = top(l); l ^= 1 << i;
        if (prev >= 0 && prev >> 3 === i >> 3 && (flat || (WORTH[i] === 0 && WORTH[prev] === 0)) && !(OVER[i] & ~OVER[prev] & ~(1 << prev) & ~h & ~s11)) { prev = i; continue; }   // gleichwertig zur eben geprüften Karte
        prev = i; play(p, i); const v = solve(alpha, beta);
        hand[p] = h; e0 = s0; e1 = s1; b0 = s2; b1 = s3; t0 = s4; t1 = s5; tn = s6; turn = p; lead = s7; best = s8; who = s9; pot = s10; gone = s11; done = false;
        if (max) { if (v > out) out = v; if (v > alpha) alpha = v; } else { if (v < out) out = v; if (v < beta) beta = v; }
        if (alpha >= beta) break;
      }
      return out;
    }

    /* ---------------------------------------------------------- Faustregeln */
    /** Welche Karte läge p, ohne fremde Karten zu kennen? */
    function habit(p) {
      const h = hand[p]; const l = legalOf(p); if (!(l & (l - 1))) return top(l); const T = trump >= 0 ? GROUP[trump] : 0; const hidden = ~gone & ~h; const own = wants[p] === 1;
      if (tn === 0) {
        if (kind === NONE) return own ? low(l) : low(l);
        let pick = -1; if (pairs) for (let q = 4; q < 32; q += 8) if ((h >>> q & 3) === 3 && (pick < 0 || q >> 3 === trump)) pick = q;
        if (pick >= 0 && (side[p] ? t1 : t0) && pts(side[p]) + (pick >> 3 === trump ? 40 : 20) >= GOAL) return pick;      // sonst erst die sicheren Stiche, dann das Paar
        const t = h & T; if (t && !(OVER[top(t)] & hidden) && (own || kind) && hidden & T) return top(t);
        let sure = -1; for (let x = l & ~T; x;) { const c = top(x); x &= ~GROUP[c >> 3]; if (!(OVER[c] & hidden) && (sure < 0 || WORTH[c] >= WORTH[sure])) sure = c; } if (sure >= 0) return sure;
        return pick >= 0 ? pick : cheap(l, h, T);
      }
      const mine = side[who] === side[p]; const w = l & (OVER[best] | (best >> 3 === trump ? 0 : T)); const end = tn === n - 1;
      if (w) { if (w & T && best >> 3 !== trump) return low(w & T); const hi = top(w); return end || !(OVER[hi] & hidden) ? hi : low(w); }
      if (mine && (end || !(OVER[best] & hidden))) { let c = -1; for (let x = l & ~T || l; x; x &= x - 1) { const i = low(x); if (c < 0 || WORTH[i] > WORTH[c]) c = i; } return c; }
      return cheap(l, h, T);
    }
    function cheap(l, h, T) { let b = -1; let cost = 1e9; for (let x = l; x; x &= x - 1) { const i = low(x); const v = WORTH[i] + (1 << i & T ? 7 : 0) + (pairs && pairAt(h, i) ? 9 : 0) + (i & 7) * 0.1; if (v < cost) { cost = v; b = i; } } return b; }
    /** Spielt nach Faustregeln weiter, bis nur noch exact Karten je Hand übrig sind, und rechnet dann genau. */
    function finish(exact) { while (!done) { if (tn === 0 && bits(hand[turn]) <= exact) return solve(-99, 99); play(turn, habit(turn)); } return value; }
    const bits = (x) => { let k = 0; while (x) { x &= x - 1; k++; } return k; };

    /* ---------------------------------------------------------- Verteilungen */
    /** Karten, die für dieses Spiel keine sicheren Stiche sind (Bettler: die gefährlich hoch sind). */
    function doubts(h, id, m) {
      let k = 0; const none = id === 'bettler'; const plain = none || id === 'land';
      for (let g = 0; g < 4; g++) { let hole = 0; for (let r = 7; r >= 3; r--) { if (h >>> (g * 8 + r) & 1) { if (none) { if (r > 4) k += r > 5 ? 1 : 0.5; } else if (hole && (g === m || plain || r < 6)) k += g === m ? 0.5 : 1; } else hole++; } }
      return k;
    }
    /** Wie gut passt eine Verteilung zu dem, was gerufen und angesagt wurde? */
    function likely(state, hands, seat) {
      let w = 1; const m = SUITS.indexOf(state.trump); const { caller, spiel } = state; if (state.art === 'kreuz') return 1; const was = (s) => hands[s] | played[s];
      if (caller !== seat && !state.up) w *= [0.15, 0.6, 1, 1.1, 1.1, 1.1, 1.1][bits(was(caller) & GROUP[m])];
      if (spiel.id !== 'normal' && spiel.seat !== seat) w *= 0.25 ** doubts(was(spiel.seat), spiel.id, m);
      return w;
    }
    const played = new Int32Array(4);
    /** Zieht count Verteilungen und behält sie nach Gewicht. */
    function worlds(state, sample, seat, count, rng, until) {
      played.fill(0); for (const x of state.log) played[x.seat] |= 1 << CODE[x.card];
      const list = []; let most = 0; const tries = state.phase === 'rufen' || state.phase === 'ablegen' ? count : count * 2;
      for (let k = 0; k < tries; k++) { const x = k ? sample() : state; const hands = x.hands.map(maskOf); let away = maskOf(x.weg);
        if (away && seat !== x.caller) { const all = hands[x.caller] | away; const [rest] = shed(all, SUITS.indexOf(x.trump)); const lim = x.limit[x.caller]; let ok = true; for (let y = rest; y; y &= y - 1) if ((low(y) & 7) > lim[SUITS[low(y) >> 3]]) ok = false; if (ok) { hands[x.caller] = rest; away = all & ~rest; } }   // der Rufer legt nicht irgendetwas weg, sondern das Schwächste
        const w = likely(state, hands, seat); most = Math.max(most, w); list.push({ hands, w, away: state.opt.abgelegt === 'rufer' ? worth(away) : 0 }); if (k > 6 && (k & 7) === 7 && now() > until) break; }
      const out = list.filter((x) => x.w >= most * rng()); return out.slice(0, count);
    }
    const worth = (x) => { let v = 0; for (; x; x &= x - 1) v += WORTH[low(x)]; return v; };

    /** Mittleres Ergebnis eines Spiels über alle Verteilungen, aus Sicht von seat. exact: so viele Karten je Hand rechnet sie genau. */
    function outlook(game, state, list, seat, id, owner, kontra, exact, until) {
      contract(game, state, id, owner, kontra); let v = 0; let k = 0;
      for (const x of list) { begin(x.hands, owner, x.away); v += finish(exact); k++; if ((k & 3) === 3 && now() > until) break; }
      return (wants[seat] ? 1 : -1) * v / k;
    }

    /* ---------------------------------------------------------- Entscheidungen */
    const LEVEL = { 1: { worlds: 4, ms: 25, exact: 3, noise: 3 }, 2: { worlds: 6, ms: 60, exact: 3, noise: 1.4 }, 3: { worlds: 240, ms: 130, exact: 5, noise: 0 } };
    const wobble = (rng, x) => (x ? (rng() + rng() - 1) * x : 0);

    /** Trumpf rufen: Jede Farbe und das Aufschlagen in denselben Verteilungen zu Ende spielen. */
    function call(at, state, L, until) {
      const { seat, game, legal, rng, sample } = at; const size = state.art === 'talon' ? 6 : 5; const suits = [...new Set(state.hands[seat].map((c) => c[0]))]; const score = {}; for (const m of suits) score[m] = 0; score.auf = 0; let k = 0;
      for (; k < L.worlds * 2; k++) {
        const x = k ? sample() : state; const rest = x.rest.slice(); const hands = x.hands.map((h) => h.slice()); for (let i = 0; i < state.n; i++) { const s = (seat + i) % state.n; hands[s].push(...rest.splice(0, size - hands[s].length)); }
        const flip = (x.rest[0] || '')[0]; const done1 = {};
        for (const m of suits.concat(flip && !suits.includes(flip) ? flip : [])) { const y = { ...x, trump: m, weg: [] }; const full = hands.map(maskOf); let w = 0; if (state.art === 'talon') [full[seat], w] = shed(full[seat] | maskOf(x.talon), SUITS.indexOf(m)); contract(game, y, 'normal', seat); begin(full, seat, w); done1[m] = finish(Math.min(4, L.exact)); if (m in score) score[m] += done1[m]; }
        if (flip) score.auf += done1[flip]; if (now() > until) { k++; break; }
      }
      let pick = null; let most = -1e9; for (const a of legal) { const m = a.id === 'auf' ? 'auf' : a.id.slice(4); if (!(m in score)) continue; const v = score[m] / k + wobble(rng, L.noise * 0.4); if (v > most) { most = v; pick = a.id; } }
      return pick;
    }
    /** Wie sehr hängt man an Karte i im Blatt x, wenn m Trumpf ist? */
    const cling = (i, x, m) => (i >> 3 === m ? 30 + (i & 7) : 0) + ((i & 7) === 7 ? 25 : 0) + (pairAt(x, i) ? (i >> 3 === m ? 30 : 16) : 0) + ((i & 7) === 6 && x >>> (i + 1) & 1 ? 14 : 0) - ((i & 7) === 6 && !(x >>> (i + 1) & 1) ? 4 : 0) + (i & 7) * 0.2 + bits(x & GROUP[i >> 3]);
    /** Zwei Karten nach Faustregel weglegen: [Rest, Augen]. */
    function shed(h, m) {
      let w = 0; for (let k = 0; k < 2; k++) { let b = -1; let c = 1e9; for (let x = h; x; x &= x - 1) { const i = low(x); const v = cling(i, h, m); if (v < c) { c = v; b = i; } } h &= ~(1 << b); w += WORTH[b]; } return [h, w];
    }
    let plan = null;
    /** Zu dritt: welche zwei der acht Karten gehen weg? */
    function lay(at, state, L, until) {
      const { seat, game, legal, rng, sample } = at; const key = state.hands[seat].slice().sort().join();
      if (plan?.key !== key) {
        const h = maskOf(state.hands[seat]); const m = SUITS.indexOf(state.trump); const cards = []; for (let x = h; x; x &= x - 1) cards.push(low(x)); let list = [];
        if (L === LEVEL[1]) { const [r] = shed(h, m); list = [{ rest: r }]; } else {
          for (let a = 0; a < cards.length; a++) for (let b = a + 1; b < cards.length; b++) if (cards[a] >> 3 !== m || cards[b] >> 3 !== m) list.push({ rest: h & ~(1 << cards[a]) & ~(1 << cards[b]), w: WORTH[cards[a]] + WORTH[cards[b]], v: 0, hang: (cling(cards[a], h, m) + cling(cards[b], h, m)) * 0.004 });
          contract(game, state, 'normal', seat);
          for (let k = 0; k < L.worlds; k++) { const x = k ? sample() : state; const hands = x.hands.map(maskOf); for (const o of list) { hands[seat] = o.rest; begin(hands, seat, o.w); o.v += finish(3) - o.hang; } if (k > 2 && list.length > 8 && k % 4 === 3) list = list.sort((a, b) => b.v - a.v).slice(0, Math.max(8, list.length >> 1)); if (now() > until) break; }
          list.sort((a, b) => b.v - a.v);
        }
        plan = { key, rest: list[0].rest };
      }
      const drop = state.hands[seat].filter((c) => !(plan.rest >>> CODE[c] & 1)); const wrong = state.wahl.find((c) => !drop.includes(c)); if (wrong) return `wahl:${wrong}`;
      const next = drop.find((c) => !state.wahl.includes(c)); return next ? `wahl:${next}` : legal.some((a) => a.id === 'weglegen') ? 'weglegen' : rng.pick(legal).id;
    }
    /** Ansagen, überbieten, Kontra oder nichts. */
    function talk(at, state, L, until) {
      const { seat, game, legal, rng, sample } = at; const show = legal.find((a) => a.id === 'ansage:herrenschnapser') || legal.find((a) => a.id === 'ansage:farbenringerl'); if (show) return show.id;
      const list = worlds(state, sample, seat, L.worlds, rng, now() + (until - now()) * 0.3); const m = SUITS.indexOf(state.trump); const h = maskOf(state.hands[seat]);
      const solo = state.spiel.id !== 'normal' && state.spiel.seat !== seat; const full = state.kontra * (state.spiel.id === 'normal' ? 1 : game.tisch.value(state, state.spiel.id));
      let base = outlook(game, state, list, seat, state.spiel.id, state.spiel.seat, state.kontra, L.exact, now() + (until - now()) * 0.45);
      if (solo) { const sign = wants[seat] ? 1 : -1; const v = sign * base; base = sign * Math.min(full, v < 0 ? v * 0.4 + full * 0.1 : v + full * 0.1); }   // wer etwas ansagt, sieht seine Karten: Seinem Urteil ist mehr zu trauen als der eigenen Rechnung
      let pick = 'passe'; let most = base;
      for (const a of legal) {
        if (!a.id.startsWith('ansage:')) continue; const id = a.id.slice(7); if (doubts(h, id, m) > (id === 'bettler' ? 1.5 : KIND[id] === THREE ? 3 : 2)) continue;
        const v = outlook(game, state, list, seat, id, seat, 1, 6, until) + wobble(rng, L.noise * 1.5) - 0.4; if (v > most) { most = v; pick = a.id; }
      }
      if (pick !== 'passe' || !legal.some((a) => a.id === 'kontra')) return pick;
      return base + wobble(rng, L.noise * 0.6) > full * (state.spiel.id === 'normal' ? 1 : solo ? 0.5 : 0.6) ? 'kontra' : 'passe';
    }

    /** Karte wählen: jede in allen Verteilungen ausprobieren. */
    function card(at, state, L, until) {
      const { seat, game, legal, rng, sample } = at; const plays = legal.filter((a) => a.card); if (plays.length === 1) return plays[0].id;
      const list = worlds(state, sample, seat, L.worlds, rng, now() + (until - now()) * 0.25); contract(game, state, state.spiel.id, state.spiel.seat, state.kontra);
      const E = [0, 0]; const B = [0, 0]; const K = [0, 0]; for (let s = 0; s < n; s++) { E[side[s]] += state.eyes[s]; B[side[s]] += state.bonus[s]; K[side[s]] += state.tricks[s]; }
      let seen = absent; for (let s = 0; s < n; s++) seen |= played[s];
      const place = (x) => {
        begin(x.hands, seat, x.away); e0 = E[0]; e1 = E[1]; b0 = B[0]; b1 = B[1]; t0 = K[0]; t1 = K[1]; gone = seen;
        for (const y of state.trick) { const i = CODE[y.card]; if (tn === 0) { lead = best = i; who = y.seat; pot = WORTH[i]; } else { pot += WORTH[i]; if (beats(i, best)) { best = i; who = y.seat; } } tn++; }
        turn = seat;
      };
      place(list[0]); const hint = habit(seat); if (L === LEVEL[1]) { const x = rng(); if (x < 0.14) return rng.pick(plays).id; if (x < 0.7) return `play:${CARD[hint]}`; }
      const tried = plays.map((a) => ({ a, i: CODE[a.card], v: 0 })); const sign = wants[seat] ? 1 : -1; let k = 0; const exact = Math.min(L.exact, state.hands[seat].length > 6 ? 4 : 5);
      if (L.tree) { grow(tried, list, place, rng, until, L); return tried.reduce((a, b) => (b.v > a.v ? b : a)).a.id; }
      for (const x of list) { for (const o of tried) { place(x); play(seat, o.i); o.v += sign * finish(exact); } k++; if (now() > until) break; }
      let pick = null; let most = -1e9; for (const o of tried) { const v = o.v / k + (o.i === hint ? 0.05 : 0) - WORTH[o.i] * 0.002 + wobble(rng, L.noise * 0.25); if (v > most) { most = v; pick = o.a.id; } }
      return pick;
    }

    /**
     * Profi: Statt jede Verteilung mit offenen Karten auszurechnen, wächst ein gemeinsamer Baum über alle Verteilungen. Ein Knoten ist ein
     * Verlauf, den alle am Tisch sehen. So weiß niemand mehr, als er sehen kann, auch ich nicht bei meinem nächsten Zug. Die Faustregel gibt
     * die Richtung vor, die letzten tail Karten je Hand rechnet sie genau.
     */
    const NODES = 60000; let kid = null; let seen_; let won_; let sum_; let made = 1; const path = new Int32Array(40); const mover = new Uint8Array(40);
    function grow(tried, list, place, rng, until, L) {
      if (!kid) { kid = new Int32Array(NODES * 32); seen_ = new Int32Array(NODES); won_ = new Float64Array(NODES); sum_ = new Float64Array(NODES); } kid.fill(0, 0, made * 32); seen_.fill(0, 0, made); won_.fill(0, 0, made); sum_.fill(0, 0, made); made = 1;
      const upto = new Float64Array(list.length); let all = 0; list.forEach((x, i) => { upto[i] = all += 1; }); let k = 0; const scale = stake * weight;
      for (; ; k++) {
        if (L.fix ? k >= L.fix : (k & 31) === 31 && now() > until) break; place(list[k % list.length]); let node = 0; let depth = 0; let fresh_ = false;
        while (!done && !fresh_ && !(tn === 0 && bits(hand[turn]) <= L.tail)) {
          const p = turn; const l = legalOf(p); let c = -1;
          if (l & (l - 1)) {
            const fav = habit(p); let visits = 0; let m = 0; for (let x = l; x; x &= x - 1) { const i = low(x); m++; const q = kid[node * 32 + i]; if (q) visits += seen_[q]; }
            const root = Math.sqrt(visits + 1); const mean = (wants[p] ? 1 : -1) * sum_[node] / Math.max(1, seen_[node]) - L.shy * scale; let high = -1e9;
            for (let x = l; x; x &= x - 1) { const i = low(x); const q = kid[node * 32 + i]; const v = (q ? won_[q] / seen_[q] : mean) + L.c * scale * ((i === fav ? 0.5 : 0) + 0.5 / m) * root / (1 + (q ? seen_[q] : 0)); if (v > high) { high = v; c = i; } }
          } else c = top(l);
          const at_ = node * 32 + c; let q = kid[at_]; if (!q) { if (made >= NODES - 1) { play(p, c); break; } q = kid[at_] = made++; fresh_ = true; } path[depth] = q; mover[depth++] = p; node = q; play(p, c);
        }
        const v = finish(L.tail); seen_[0]++; sum_[0] += v; for (let d = 0; d < depth; d++) { const q = path[d]; seen_[q]++; sum_[q] += v; won_[q] += wants[mover[d]] ? v : -v; }
      }
      globalThis.PROBE?.('baum', k); for (const o of tried) { const q = kid[o.i]; o.v = q ? seen_[q] : 0; } return Math.max(1, k);
    }
    function choose(at, state) {
      const { legal, seat, game, level = 2 } = at; const L = level > 3 ? { ...LEVEL[3], worlds: 1200, tree: false, tail: 2, c: 1.5, shy: 0.2, ms: (at.ms ?? 400) * 0.95, ...at.options?.probe?.[level] } : LEVEL[level] || LEVEL[2]; const until = now() + L.ms; const has = (id) => legal.some((a) => a.id === id);
      if (has('melden') && game.points(state, seat) >= GOAL) return 'melden'; if (has('weiter')) return 'weiter';
      if (state.phase === 'rufen') return call(at, state, L, until); if (state.phase === 'ablegen') return lay(at, state, L, until); if (state.phase === 'ansage') return talk(at, state, L, until);
      const wins = !state.self && legal.find((a) => a.card && state.tricks[seat] && game.pairValue(state, seat, a.card) && game.points(state, seat) + game.pairValue(state, seat, a.card) >= GOAL); if (wins) return wins.id;
      return card(at, state, L, until);
    }
    return { choose };
  })();

  const PRO = { rounds: 1e6, room: LARGE, read: true, learned: true, curious: 3 };
  return {
    top: 4,
    choose(at) {
      const { level = 2, rng, legal, sample, game } = at; const has = (id) => legal.some((a) => a.id === id); const state = sample();
      if (state.art && state.art !== 'klassisch') { frozen = false; if (level > 3 && at.options?.probe?.[level]?.fix) freeze(rng, [at.seat, legal.map((a) => a.id), state.hands[at.seat], state.log, state.spiel]); return tisch.choose(at, frozen ? sample() : state); }
      if (state.phase === 'nachtausch') return level > 1 || rng() < 0.8 ? 'tauschen' : 'weiter';
      const seat = state.who ? state.who.indexOf(at.seat) : at.seat;
      if (has('melden') && game.points(state, at.seat) >= GOAL) return 'melden';
      if (has('weiter')) return 'weiter';
      // Bringt ein Paar die 66, ist die Runde sofort gewonnen
      const wins = !state.self && state.tricks[seat] && legal.find((a) => a.card && game.points(state, at.seat) + game.pairValue(state, at.seat, a.card) >= GOAL && game.pairValue(state, at.seat, a.card)); if (wins) return wins.id;
      if (has('tauschen') && (level > 1 || rng() < 0.7)) return 'tauschen';
      if (state.phase === 'vorher' && (level === 1 || !ripe({ ...world(state, seat), turn: seat }))) return 'nachziehen';
      const plays = legal.filter((a) => a.card); if (plays.length === 1 && !has('zu')) return plays[0].id;
      const P = level > 3 ? { ...PRO, ms: at.ms ?? 400, ...at.options?.probe?.[level] } : null; frozen = false; if (P?.fix) { P.rounds = P.fix; freeze(rng, [seat, legal.map((a) => a.id), state.hands[seat], state.trick, state.eyes, state.last]); }
      const w = world(state, seat); if (frozen) w.hidden.sort((a, b) => a - b); const past = P?.read ? story(state, w, at.seat) : null; const idOf = (c) => (c === SHUT ? 'zu' : `play:${SUITS[(c / 6) | 0]}${RANKS[c % 6]}.0`);
      if (level === 1) {
        const g = fresh(w); deal(w, rng, g); if (rng() < 0.2) return rng.pick(plays).id;
        const id = idOf(habit(g, rng)); return has(id) ? id : plays[0].id;
      }
      if (!state.talon.length) {                                                                  // alles bekannt: genau rechnen
        const g = fresh(w); deal(w, rng, g); let best = null; let top = -99;
        for (const a of plays) { const n = copy(g); play(n, num(a.card)); const v = (seat === 0 ? 1 : -1) * solve(n, -9, 9) - VAL[num(a.card)] * 0.001; if (v > top) { top = v; best = a.id; } }
        return best;
      }
      globalThis.PAST?.(past); if (past?.length) w.read = readHands(w, past, rng, { ...READ, ...P });
      search(w, rng, level === 2 ? { rounds: 130, ms: 110 } : level === 3 ? { rounds: 9000, ms: 260 } : P);
      if (P?.tape) { const list = []; for (let c = 0; c < WIDE; c++) { const k = kids[c]; if (k && seen[k]) list.push(`${c}:${Math.round(1000 * (seat === 0 ? 1 : -1) * won[k] / seen[k])}:${seen[k]}`); } record(`${[w.hand[seat], w.trump, w.up, state.talon.length, w.lead, w.eyes[seat], w.eyes[1 - seat], w.bonus[seat], w.bonus[1 - seat], w.tricks[seat], w.tricks[1 - seat], w.shut < 0 ? 0 : w.shut === seat ? 1 : -1, w.known, w.now ? 1 : 0, w.hidden.reduce((m, c) => m | 1 << c, 0), w.low % 6].join()};${list.join()}`); }
      let best = null; let most = -1;
      for (const a of legal) { const c = a.id === 'zu' ? SHUT : a.id === 'nachziehen' ? DRAW : a.card ? num(a.card) : -1; if (c < 0) continue; const k = kids[c]; if (k && seen[k] > most) { most = seen[k]; best = a.id; } }
      return best || (plays[0] || legal[0]).id;
    },
  };
};
