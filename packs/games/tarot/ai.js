/*
 * KI für das französische Tarot.
 *
 * Aufbau
 *  1. Rechenkern auf Zahlen: Je Sitz und Farbe eine Bitmaske, Trümpfe in einer fünften (Bit 0 ist die Excuse, Bit n Trumpf n).
 *     Ein ganzes Spiel zu Ende zu spielen dauert Bruchteile einer Millisekunde.
 *  2. Faustregeln (judge): bewerten eine Karte so, wie ein geübter Spieler denkt. Hält der Stich? Gehört er meiner Seite?
 *     Was ist die Karte später noch wert? Jeder weiß dabei nur, was er am echten Tisch auch wüsste, auch über den geheimen Partner.
 *  3. Mögliche Verteilungen (imagine): Ausgehend von sample() werden verdeckte Karten getauscht. Was gut zu Geboten und
 *     bisherigen Karten passt, zählt mehr.
 *  4. Vorausrechnung (explore): jede erlaubte Karte in vielen Verteilungen zu Ende spielen.
 *  5. Bieten, Rufen und Ablegen rechnen genauso: viele mögliche Hunde und Gegner, jedes Mal zu Ende gespielt.
 *
 * Gerechnet wird in halben Augen wie in game.js. Alles Wissen stammt aus sample(), dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  /* ---------------------------------------------------------------- */
  /* Karten als Bits                                                    */
  /* ---------------------------------------------------------------- */
  const SUITS = 'CSHD'; const RANKS = 'A23456789TJNQK'; const T = 4; const COURT = 10;                 // ab Stelle 10: Bube, Reiter, Dame, König
  const codeOf = (id) => (id[0] === 'T' ? T * 32 + kit.tarock(id) : SUITS.indexOf(id[0]) * 32 + RANKS.indexOf(id[1]));
  const idOf = (c) => (c >> 5 === T ? `T${c & 31}.0` : `${SUITS[c >> 5]}${RANKS[c & 31]}.0`);
  const EYE = new Uint8Array(160).fill(1); for (let g = 0; g < 4; g++) { EYE[g * 32 + 10] = 3; EYE[g * 32 + 11] = 5; EYE[g * 32 + 12] = 7; EYE[g * 32 + 13] = 9; } for (const n of [0, 1, 21]) EYE[T * 32 + n] = 9;
  const isBout = (c) => c === 128 || c === 129 || c === 149;
  const ALL = [0x3fff, 0x3fff, 0x3fff, 0x3fff, 0x3fffff]; const PIPS = 0x3ff; const NEED = [112, 102, 82, 72];
  function count(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; }
  const high = (x) => 31 - Math.clz32(x); const lowest = (x) => 31 - Math.clz32(x & -x);
  const over = (i) => -2 << i;                                                                         // alle Bits über i

  /* ---------------------------------------------------------------- */
  /* Laufende Welt                                                      */
  /* ---------------------------------------------------------------- */
  // Sitze heißen hier 0 bis N-1, ab dem ersten nach dem Geber. decl: Spieler, called: gerufene Karte oder -1, mate: Partner oder -1.
  let N = 4; let SIZE = 18; let decl = 0; let called = -1; let mate = -1; let bid = 2; let secret = false; let entame = true; let rules = { keep: false, petit: 2, slam: 3, f: 2, base: 25, poignee: 0 };
  const H = new Int32Array(25); const gone = new Int32Array(5); const none = new Uint8Array(5); const cap = new Uint8Array(5); const side = new Int8Array(5); const rel = new Int8Array(25); const lean = new Float64Array(5); const runs = new Uint8Array(5);
  const trick = new Uint8Array(5); let tn = 0; let leader = 0; let lg = -1; let best = 0; let topT = 0; let pot = 0; let nr = 0; let safe = -1;   // safe: Sitz mit unfangbarem Petit (Hausregel)
  let eyesD = 0; let boutsD = 0; let tricksD = 0; let petitEnd = 0; let ex = 0; let exWon = 0; let exLast = false;           // ex: Seite, der die Excuse gehört, exWon: 1, wenn sie noch verloren gehen kann

  const SLOT = 72; const slot = () => ({ i: new Int32Array(SLOT), f: new Float64Array(5) });
  function save(s) {
    const { i, f } = s; for (let k = 0; k < 25; k++) i[k] = H[k]; for (let k = 0; k < 5; k++) { i[25 + k] = gone[k]; i[30 + k] = none[k] | cap[k] << 8 | runs[k] << 16; i[35 + k] = trick[k]; f[k] = lean[k]; i[56 + k] = side[k]; }
    i[40] = tn; i[41] = leader; i[42] = lg; i[43] = best; i[44] = topT; i[45] = pot; i[46] = nr; i[47] = eyesD; i[48] = boutsD; i[49] = tricksD; i[50] = petitEnd; i[51] = ex; i[52] = exWon; i[53] = mate; i[54] = secret ? 1 : 0; i[55] = safe;
  }
  function load(s) {
    const { i, f } = s; for (let k = 0; k < 25; k++) H[k] = i[k]; for (let k = 0; k < 5; k++) { gone[k] = i[25 + k]; const x = i[30 + k]; none[k] = x & 255; cap[k] = x >> 8 & 255; runs[k] = x >> 16; trick[k] = i[35 + k]; lean[k] = f[k]; side[k] = i[56 + k]; }
    tn = i[40]; leader = i[41]; lg = i[42]; best = i[43]; topT = i[44]; pot = i[45]; nr = i[46]; eyesD = i[47]; boutsD = i[48]; tricksD = i[49]; petitEnd = i[50]; ex = i[51]; exWon = i[52]; mate = i[53]; secret = i[54] === 1; safe = i[55]; exLast = false; learn();
  }

  /** Neue Welt. H ist gesetzt. aside: Liste abgelegter Karten (oder der Hund), own: Sie zählen für den Spieler. */
  function begin(first, aside, own) {
    gone.fill(0); none.fill(0); cap.fill(21); lean.fill(0); runs.fill(0); tn = 0; leader = first; lg = -1; best = 0; topT = 0; pot = 0; nr = 0; eyesD = 0; boutsD = 0; tricksD = 0; petitEnd = 0; ex = 0; exWon = 0; exLast = false;
    mate = -1; if (called >= 0) for (let p = 0; p < N; p++) if (p !== decl && H[p * 5 + (called >> 5)] >> (called & 31) & 1) mate = p;
    for (let p = 0; p < N; p++) side[p] = p === decl || p === mate ? 1 : -1;
    for (const c of aside) { if (own) { eyesD += EYE[c]; if (isBout(c)) boutsD++; } }
    secret = called >= 0; learn();
  }
  /** Wer weiß was über die Seiten? 1 Freund, -1 Gegner, 0 offen. */
  function learn() {
    const open = secret ? called >> 5 : -1; const hasIt = open >= 0 && H[decl * 5 + open] >> (called & 31) & 1;
    for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) {
      let r = side[p] === side[q] ? 1 : -1;
      if (secret && p !== q && q !== decl && p !== mate && !(p === decl && hasIt)) r = none[q] >> open & 1 ? (p === decl ? -1 : 1) : 0;
      rel[p * 5 + q] = r;
    }
  }

  const allow = new Int32Array(5);
  /** Erlaubte Karten von p als Masken in allow. */
  function legalOf(p) {
    const at = p * 5; for (let g = 0; g < 5; g++) allow[g] = H[at + g];
    if (tn === 0) {
      if (nr === 0 && called >= 0 && entame) { const g = called >> 5; const bit = H[at + g] & 1 << (called & 31); if (allow[g] !== bit) { const rest = allow[0] | allow[1] | allow[2] | allow[3] | allow[4]; allow[g] = bit; if (!(allow[0] | allow[1] | allow[2] | allow[3] | allow[4]) && rest) allow[g] = H[at + g]; } }
      return;
    }
    if (lg < 0) return; const pass = 1 | (safe >= 0 ? 2 : 0); const t = H[at + T];
    if (lg < T && allow[lg]) { for (let g = 0; g < 4; g++) if (g !== lg) allow[g] = 0; allow[T] = t & pass; return; }
    const own = t & ~pass; if (!own) return; const up = own & over(topT); for (let g = 0; g < 4; g++) allow[g] = 0; allow[T] = (up || own) | (t & pass);
  }

  function play(p, c) {
    const g = c >> 5; const i = c & 31; const bit = 1 << i; H[p * 5 + g] &= ~bit; gone[g] |= bit; const pass = g === T && (i === 0 || (i === 1 && safe >= 0));
    if (tn === 0) { leader = p; pot = 0; lg = -1; topT = 0; best = 0; }
    if (secret && p !== decl) suspect(p, c, g, pass);
    if (!pass) {
      if (lg < 0) { lg = g; best = tn; if (g === T) topT = i; runs[g]++; } else {
        if (g !== lg) { if (lg < T) none[p] |= 1 << lg; if (g !== T) cap[p] = 0; }
        if (g === T) { if (i > topT) { topT = i; best = tn; } else if (topT < cap[p]) cap[p] = topT; } else if (topT === 0 && g === lg && i > (trick[best] & 31)) best = tn;
      }
    }
    trick[tn] = c; pot += EYE[c]; tn++;
    if (secret) { if (c === called) { secret = false; learn(); } else if (!pass && g !== lg && lg === called >> 5) learn(); }
    if (tn === N) finish();
  }
  const winnerNow = () => (leader + best) % N;
  function finish() {
    let w = winnerNow(); const last = nr === SIZE - 1; let own = side[w] === 1;
    for (let k = 0; k < N; k++) {
      const c = trick[k]; if (c === 128 || (c === 129 && safe >= 0)) {
        const p = (leader + k) % N; const s = side[p];
        if (c === 128 && last) { if (s === 1 ? tricksD === nr : tricksD === 0) { w = p; own = s === 1; exLast = true; } if (!rules.keep) continue; }
        if (c === 128) { ex = s; exWon = 1; pot -= 9; if (own !== (s === 1)) pot += 1; if (s === 1) { eyesD += own ? 9 : 8; boutsD++; } } else { pot -= 9; if (own !== (s === 1)) pot += 1; if (s === 1) { eyesD += own ? 9 : 8; boutsD++; } }
      } else if (own && isBout(c)) boutsD++;
      if (c === 129 && safe < 0 && (last || (nr === SIZE - 2))) petitEnd = last ? (own ? 2 : -2) : own ? 1 : -1;                // 1: vorletzter Stich, zählt nur beim Chelem
    }
    if (last && !rules.keep) for (let k = 0; k < N; k++) if (trick[k] === 128 && own) boutsD++;
    if (own) { eyesD += pot; tricksD++; } leader = w; tn = 0; pot = 0; nr++; lg = -1; topT = 0; best = 0;
  }
  /** Punkte je Verteidiger aus Sicht der Spielerseite. asideOwn: Hat sie Abgelegtes? */
  function value(asideOwn) {
    let e = eyesD; let b = boutsD;
    if (exWon) { if (ex === 1 && tricksD === 0 && !asideOwn) { e -= 8; b--; } else if (ex === -1 && tricksD === SIZE && asideOwn) { e += 8; b++; } }
    const need = NEED[b]; const won = e >= need; const d = won ? e - need : need - e; let v = (rules.base + (d + 1 >> 1)) * rules.f; if (!won) v = -v;
    const all = tricksD === SIZE; const nil = tricksD === 0; const pe = petitEnd === 2 ? 1 : petitEnd === -2 ? -1 : petitEnd && exLast ? petitEnd : 0;
    v += pe * rules.petit * 10 + (won ? rules.poignee : -rules.poignee);
    if (rules.slam) { if (all) v += rules.told ? 400 : rules.slam > 1 ? 200 : 0; else if (rules.told) v -= 200; if (nil && rules.slam > 2) v -= 200; }
    return v;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln                                                        */
  /* ---------------------------------------------------------------- */
  const POW = [0, 1, 2, 3, 4, 5].map((k) => Float64Array.from({ length: 64 }, (_, n) => (k > 1 ? ((k - 1) / k) ** n : 0)));   // Chance, dass eine von k Händen keine von n Karten hat
  /**
   * Gewichte in halben Augen, durch Selbstspiel eingestellt.
   * later: was jeder Nachfolgende noch in den Stich gibt · king, queen, court, step, again: Aussicht, eine Figur später selbst heimzubringen ·
   * trump, fade, flat: was ein Trumpf später wert ist · petit: Wert der 1 über ihre Augen hinaus · hope, hopeT: Aussicht, sie später zu retten ·
   * excuse, late: Wert der Excuse in der Hand · mate: wie oft ein Freund noch übernimmt · blank: sich freistellen ·
   * leadT, leadTop, leadLong: Trumpf ausspielen · hunt: dabei auf die 1 gehen · suit, again2: Farbe ausspielen, wieder ausspielen ·
   * foeVoid, mateVoid: Gegner oder Freund ist dort frei · trust: Vertrauen in Vermutungen über den Partner
   */
  const NAMES = ['later', 'king', 'queen', 'court', 'step', 'again', 'trump', 'fade', 'flat', 'petit', 'hope', 'hopeT', 'excuse', 'late', 'mate', 'blank', 'leadT', 'leadTop', 'leadLong', 'hunt', 'suit', 'again2', 'foeVoid', 'mateVoid', 'trust', 'called'];
  const START = {
    spieler: [2.71, 0.42, 0.65, 0.78, 0.04, 0.1, 33.55, 0.35, 5.21, 16, 0.4, 0.63, 4.61, 0.29, 0.5, 1, -1.19, 1.86, 0.02, 1.43, 2.12, 0.27, 2, 0.6, 0.5, 0],
    partner: [2, 0.52, 0.5, 0.4, -0.09, 0.1, 12.11, 0.36, 2, 12.53, 0.4, 0.05, 8, 0.4, 0.95, 0.07, 0, 1.11, -0.81, 0, 0.37, 0, -0.71, 2, 0.45, 0.38],
    gegner: [0, 1.04, 0.73, 0.4, -0.32, 0.08, 13.39, 0.58, 2.49, 8.3, 0.78, 0.05, 5.78, 1.02, 0.77, 2.14, -5.85, 7.57, 1.25, 0.14, 1.51, 0, 3.74, 0.73, 0.77, -0.32],
  };
  const pack = (list) => { const w = {}; NAMES.forEach((n, i) => { w[n] = list[i]; }); w.fall = Float64Array.from({ length: 32 }, (_, n) => w.trump * Math.exp(-w.fade * n) + w.flat); return w; };
  const RULES = { spieler: pack(START.spieler), partner: pack(START.partner), gegner: pack(START.gegner) };

  const U = new Int32Array(5); const open = new Uint8Array(5);     // was p nicht sieht, und wie viel davon
  let W = RULES.gegner;
  /** Was der Tisch aus einer Karte über die Seite von p vermutet, bis die gerufene Karte fällt. */
  function suspect(p, c, g, pass) {
    if (pass) return; let d = 0; if (tn === 0) d = g === T ? 0.3 : g === called >> 5 ? -0.35 : 0; else if (winnerNow() === decl) { if (EYE[c] >= 5 && g !== T) d = 0.4; else if (tn === N - 1 && g !== T) d = -0.08; } else if (EYE[c] >= 5 && g !== T && lg !== g) d = -0.25;
    if (d) { const x = lean[p] + d; lean[p] = x > 0.9 ? 0.9 : x < -0.9 ? -0.9 : x; }
  }
  /** Für wie wahrscheinlich hält p, dass q ein Gegner ist, solange die gerufene Karte fehlt? */
  function doubt(p, q) {
    let k = 0; for (let x = 0; x < N; x++) if (x !== p && x !== decl && rel[p * 5 + x] === 0) k++;
    const x = p === decl ? 1 - 1 / k - W.trust * 0.5 * lean[q] : 1 / k + W.trust * 0.5 * lean[q]; return x < 0.05 ? 0.05 : x > 0.95 ? 0.95 : x;
  }
  /** Chance, dass q (noch nicht gespielt) die Karte g/i übernimmt. s: Farbe des Stichs. */
  function takes(q, g, i, s) {
    const P = POW[N - 1]; const m = cap[q];
    if (g === T) { const up = m > i ? count(U[T] & over(i) & ((2 << m) - 1)) : 0; if (!up) return 0; const x = 1 - P[up]; return s === T ? x : (none[q] >> s & 1 ? 1 : P[open[s]]) * x; }
    const free = none[q] >> s & 1 ? 1 : P[open[s]]; const t = m ? count(U[T] & ~1 & ((2 << m) - 1)) : 0; return free * (1 - P[t]) + (1 - free) * (1 - P[count(U[g] & over(i))]);
  }
  /** Aussicht, die Karte g/i später noch auf die eigene Seite zu bringen. */
  function hopeOf(p, g, i) {
    const above = count(U[g] & over(i)); let x = i === 13 ? W.king : i === 12 ? W.queen : W.court; x -= above * W.step + runs[g] * W.again; return x < 0 ? 0 : x > 1 ? 1 : x;
  }
  /** Bewertet Karte c für Sitz p. */
  function judge(p, c) {
    const g = c >> 5; const i = c & 31; const rest = N - 1 - tn; const pass = g === T && (i === 0 || (i === 1 && safe >= 0)); const at = p * 5;
    let bg; let bi; let holder; const s = lg < 0 ? g : lg;
    if (pass) { if (lg < 0) return -2 * W.excuse - 20; bg = trick[best] >> 5; bi = trick[best] & 31; holder = winnerNow(); } else {
      const wins = lg < 0 || (g === T ? i > topT : topT === 0 && g === lg && i > (trick[best] & 31)); if (wins) { bg = g; bi = i; holder = p; } else { bg = trick[best] >> 5; bi = trick[best] & 31; holder = winnerNow(); }
    }
    let ours = holder === p ? 1 : rel[at + holder] === 1 ? 1 : rel[at + holder] === -1 ? 0 : 1 - doubt(p, holder);
    for (let k = 1; k <= rest; k++) {
      const q = (p + k) % N; const r = rel[at + q]; const x = takes(q, bg, bi, s); if (!x) continue;
      if (r === 1) { if (ours < 1) ours += (1 - ours) * x * W.mate; } else if (r === -1) ours *= 1 - x; else ours += (1 - doubt(p, q) - ours) * x;
    }
    const mine = pass ? 0 : c === 129 ? 9 + W.petit : EYE[c]; const all = pot + mine + rest * W.later; let v = all * (2 * ours - 1);
    if (pass) return v - W.excuse * (nr >= SIZE - 3 ? -1 : 1 - W.late * nr / SIZE);
    if (nr < SIZE - 1) {                                                                                // was die Karte später noch wert wäre
      if (g === T) { if (i === 1) { const x = W.hope + W.hopeT * (count(H[at + T]) - open[T] / (N - 1)); v -= mine * (2 * (x < 0 ? 0 : x > 0.95 ? 0.95 : x) - 1); } else v -= W.fall[count(U[T] & over(i))]; } else {
        if (i >= COURT) v -= mine * (2 * hopeOf(p, g, i) - 1); else v -= 0.03 * i;
        if (H[at + g] === 1 << i && H[at + T] & ~1) v += W.blank;
      }
    }
    if (tn === 0) {
      if (g === T) { const top = !(U[T] & over(i)); v += W.leadT + W.leadLong * (count(H[at + T]) - open[T] / (N - 1)) + (top ? W.leadTop : 0); if (U[T] & 2) v += W.hunt; } else {
        v += W.suit * (count(H[at + g]) - open[g] / (N - 1)) + W.again2 * runs[g]; if (secret && g === called >> 5) v += W.called;
        for (let k = 1; k < N; k++) { const q = (p + k) % N; if (none[q] >> g & 1 && cap[q]) v += rel[at + q] === 1 ? W.mateVoid : rel[at + q] === -1 ? W.foeVoid : 0; }
      }
    }
    return v;
  }

  const cands = new Uint8Array(40); const marks = new Float64Array(40);
  /** Karten, die sich lohnen: von gleichwertigen nur eine. Rückgabe: Anzahl. */
  function options(p) {
    legalOf(p); let n = 0;
    for (let g = 0; g < 4; g++) {
      let m = allow[g]; if (!m) continue; const pips = m & PIPS;
      if (pips) { const lo = lowest(pips); cands[n++] = g * 32 + lo; if (tn && g === lg && topT === 0) { const b = trick[best] & 31; const up = b < COURT ? pips & over(b) : 0; if (up) { const x = lowest(up); if (x !== lo) cands[n++] = g * 32 + x; } } }
      m &= ~PIPS; while (m) { const x = lowest(m); m &= m - 1; cands[n++] = g * 32 + x; }
    }
    let t = allow[T]; if (t & 1) { cands[n++] = 128; t &= ~1; } if (t & 2) { cands[n++] = 129; t &= ~2; }
    if (t) { const lo = lowest(t); const hi = high(t); cands[n++] = 128 + lo; if (hi !== lo) { cands[n++] = 128 + hi; const top = U[T] & ~1 ? high(U[T]) : 0; const sure = t & over(top); if (sure) { const x = lowest(sure); if (x !== lo && x !== hi) cands[n++] = 128 + x; } } }
    return n;
  }
  function look(p) { for (let g = 0; g < 5; g++) { U[g] = ALL[g] & ~gone[g] & ~H[p * 5 + g]; open[g] = count(U[g] & (g === T ? ~1 : -1)); } W = p === decl ? RULES.spieler : side[p] === 1 ? RULES.partner : RULES.gegner; }
  function weigh(p) { look(p); const n = options(p); if (n > 1) for (let k = 0; k < n; k++) marks[k] = judge(p, cands[k]); return n; }
  function pick(p) { const n = weigh(p); let b = 0; if (n > 1) for (let k = 1; k < n; k++) if (marks[k] > marks[b]) b = k; return cands[b]; }
  function finishGame() { if (luck) { finishWise(luck); return; } while (nr < SIZE) { const p = (leader + tn) % N; play(p, pick(p)); } }

  /* ---------------------------------------------------------------- */
  /* Ablegen                                                            */
  /* ---------------------------------------------------------------- */
  /**
   * Beste Ablage nach Faustregeln: Für jede Farbe wird jede sinnvolle Teilmenge bewertet, dann die beste Aufteilung gesucht.
   * free: Farbe ganz leer · one, two: nur noch eine oder zwei kleine · q, qk, n, j: Risiko, eine Figur zu behalten (ohne und mit König) · long: je Karte über vier · kbare: blanker König
   */
  const CUT = { free: 26.19, one: -1.2, two: -0.54, q: 4.79, qk: 1.17, n: 1.37, j: 2, long: 0.76, kbare: 0.05, king: 0 };
  const gainB = new Float64Array(9 * 5); const wayB = new Int32Array(9 * 5);
  function holdWorth(m) {
    const n = count(m); if (!n) return CUT.free; let v = 0; const k = m >> 13 & 1; if (n === 1) v += k ? CUT.kbare : CUT.one; else if (n === 2 && !k) v += CUT.two; if (k) v += CUT.king;
    if (m >> 12 & 1) v -= k ? CUT.qk : CUT.q; if (m >> 11 & 1) v -= k ? CUT.n / 2 : CUT.n; if (m >> 10 & 1) v -= k ? CUT.j / 2 : CUT.j; if (n > 4) v += (n - 4) * CUT.long; return v;
  }
  /** hand: fünf Masken an Stelle at in H. Nimmt size Karten heraus und liefert sie als Liste. */
  function cut(at, size, noise = 0, rng = null, banned = -1) {
    const out = []; gainB.fill(-1e9); gainB[0] = 0; let plain = 0; const may = [0, 0, 0, 0];
    for (let g = 0; g < 4; g++) { let m = H[at + g] & ~(1 << 13); if (banned >= 0 && banned >> 5 === g) m &= ~(1 << (banned & 31)); may[g] = m; plain += count(m); }
    if (plain <= size) {                                                                               // Notfall: alles weg und dazu kleine Trümpfe
      for (let g = 0; g < 4; g++) { let m = may[g]; while (m) { const i = lowest(m); m &= m - 1; out.push(g * 32 + i); } H[at + g] &= ~may[g]; }
      let t = H[at + T] & ~(1 | 2 | 1 << 21); while (out.length < size) { const i = lowest(t); t &= t - 1; out.push(128 + i); H[at + T] &= ~(1 << i); } return out;
    }
    for (let g = 0; g < 4; g++) {
      const m = may[g]; const pips = count(m & PIPS); const court = m >> 10; const keep = H[at + g] & ~m;
      for (let sub = court; ; sub = sub - 1 & court) {
        const eyes = (sub & 1 ? 2 : 0) + (sub & 2 ? 4 : 0) + (sub & 4 ? 6 : 0); const nc = count(sub); let low = m & PIPS; let left = keep | m & ~(sub << 10);
        for (let k = 0; k <= pips && k + nc <= size; k++) {
          const v = holdWorth(left) + eyes + (noise ? (rng() - 0.5) * noise : 0); const sel = m & ~left; const n = k + nc;
          for (let b = size - n; b >= 0; b--) { const x = gainB[g * 9 + b] + v; const to = (g + 1) * 9 + b + n; if (x > gainB[to]) { gainB[to] = x; wayB[to] = sel; } }
          if (k < pips) { const i = lowest(low); low &= low - 1; left &= ~(1 << i); }
        }
        if (!sub) break;
      }
    }
    let b = size; for (let g = 3; g >= 0; g--) { let m = wayB[(g + 1) * 9 + b]; H[at + g] &= ~m; b -= count(m); while (m) { const i = lowest(m); m &= m - 1; out.push(g * 32 + i); } }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Vom Spielstand zum Rechenkern                                      */
  /* ---------------------------------------------------------------- */
  const SOCKEL = { petite: 25, pousse: 40, garde: 50, sans: 100, contre: 150 };
  const cur = new Int32Array(30); const was = new Int32Array(30); const may = new Int32Array(30); const fit = new Float64Array(6);   // je Platz fünf Masken, Platz N ist der Hund oder das Abgelegte
  let c0 = null;                                                                                       // was für alle Stichproben dieser Frage gilt
  const put = (list, cards, at) => { for (const id of cards) { const c = codeOf(id); list[at * 5 + (c >> 5)] |= 1 << (c & 31); } };
  function setRules(st, game) {
    const o = st.opt; const bid = st.game?.bid; const plain = o.wertung !== 'sockel'; const f = plain && bid ? game.factor(o, bid) : 1;
    rules = { keep: o.excuse === 'behalten', petit: o.petitbout === 'ohne' ? 0 : o.petitbout === 'fest' ? 1 : f, slam: { alle: 3, spieler: 2, angesagt: 1, ohne: 0 }[o.chelem], told: st.slam, f, base: plain || !bid ? 25 : SOCKEL[bid], poignee: st.poignees.reduce((n, x) => n + (20 + 10 * x.i) * (o.poigneemal ? f : 1), 0) };
  }
  function prepare(st, seat, game) {
    N = st.n; SIZE = st.size; const idx = (s) => st.order.indexOf(s); const me = idx(seat); decl = st.game ? idx(st.game.seat) : me; called = st.called ? codeOf(st.called) : -1; entame = st.opt.entame; safe = -1; setRules(st, game);
    was.fill(0); may.fill(0); cur.fill(0); for (const x of st.log) put(was, [x.card], idx(x.seat));
    const u = game.unknown(st, seat); const at = u.others.map(idx).concat(N); for (const id of u.pool) { const c = codeOf(id); for (let k = 0; k < at.length; k++) if (u.room[k] && u.may(k, id)) may[at[k] * 5 + (c >> 5)] |= 1 << (c & 31); }
    const own = new Int32Array(5); put(own, st.hands[seat], 0); const l = ['petite', 'garde', 'sans', 'contre']; const level = (b) => (b === 'pousse' ? 0.5 : l.indexOf(b));
    // Was jeder geboten hat und welches Gebot er dafür mindestens gebraucht hätte
    let top = -1; const bids = st.order.map((s) => { const b = st.bids[s]; if (!b) return null; if (b === 'pass') return { min: Math.max(top < 0 ? (st.opt.gebote === 'ohne' ? 1 : 0) : Math.floor(top) + 1, 0) }; top = level(b); return { got: top }; });
    const dog = new Int32Array(5); put(dog, st.taken, 0); const down = u.hidden ? null : st.aside.map(codeOf);
    c0 = { me, own, bids, dog, taken: st.taken.length > 0, hidden: u.hidden, down, others: at.filter((p, k) => u.room[k] && p < N), sizes: new Map(at.map((p, k) => [p, u.room[k]])), log: st.log.map((x) => [idx(x.seat), codeOf(x.card)]), first: idx(st.log.length ? st.log[0].seat : st.phase === 'play' ? st.turn : st.first), ownAside: st.game ? st.game.bid !== 'contre' : true, shy: st.opt.petitsec === 'schutz' };
    c0.places = c0.hidden ? c0.others.concat(N) : c0.others;
  }
  function startDeal(st) {
    cur.fill(0); st.order.forEach((s, p) => { if (p !== c0.me) put(cur, st.hands[s], p); }); if (c0.hidden) put(cur, st.game && st.phase !== 'ruf' ? st.aside : st.dog, N); for (const p of c0.others) fit[p] = fitOf(p);
  }
  /** Stärke eines Blatts vor dem Hund, ungefähr nach der in Frankreich üblichen Zählung. */
  const X = new Int32Array(5);
  function strength(m) {
    const t = m[T]; const n = count(t & ~1); let s = (t & 1 ? 8 : 0) + (t >> 21 & 1 ? 10 : 0) + (t & 2 ? (n > 5 ? 9 : n > 4 ? 7 : n > 3 ? 4 : 0) : 0) + n * 2 + count(t & 0x3f0000) * 2;
    for (let g = 0; g < 4; g++) { const x = m[g]; const k = x >> 13 & 1; const q = x >> 12 & 1; s += (k ? (q ? 10 : 6) : q ? 3 : 0) + (x >> 11 & 1) * 2 + (x >> 10 & 1); const c = count(x); s += !c ? 5 : c === 1 ? 3 : c > 4 ? (c - 4) * 4 : 0; } return s;
  }
  /** Ab welcher Stärke meist geboten wird, je Spielerzahl: Petite, Garde, Garde sans, Garde contre. An tausenden eigenen Geboten gemessen. */
  const BAR = { 3: [58, 62.5, 74, 81], 4: [46, 49.5, 64, 70], 5: [29, 34, 47, 51] }; const SOFT = 4.6;
  const odds = (s, level) => { const b = BAR[N]; const x = level > 3 ? 200 : level % 1 ? (b[0] + b[1]) / 2 : b[level]; return 1 / (1 + Math.exp((x - s) / SOFT)); };
  /** Wie gut passt das Blatt eines Sitzes zu dem, was er geboten, gerufen und abgelegt hat? (Logarithmus) */
  function fitOf(p) {
    const b = c0.bids[p]; const at = p * 5; if (!b && p !== decl) return 0; let v = 0;
    for (let g = 0; g < 5; g++) X[g] = cur[at + g] | was[at + g] | (p === decl && c0.taken ? cur[N * 5 + g] : 0);
    if (p === decl) {
      if (c0.taken && c0.hidden) { let e = 0; for (let g = 0; g < 4; g++) { e += holdWorth(cur[at + g] | was[at + g]); const m = cur[N * 5 + g] >> 10; e += (m & 1 ? 2 : 0) + (m & 2 ? 4 : 0) + (m & 4 ? 6 : 0); } v += e * 0.12; }
      if (called >= 0 && X[called >> 5] >> (called & 31) & 1) v -= 3; else if (called >= 0) { const m = X[called >> 5]; if (!m) v -= 0.7; else if (m >> 12 & 1) v += 0.6; }   // gerufen wird gern zur eigenen Dame
      for (let g = 0; g < 5; g++) X[g] &= ~c0.dog[g];
    }
    if (!b) return v; const s = strength(X); return v + Math.log(0.03 + (b.got === undefined ? 1 - odds(s, b.min) : odds(s, b.got) * (1 - odds(s, Math.floor(b.got) + 1))));
  }
  function nth(p, r) { for (let g = 0; g < 5; g++) { let m = cur[p * 5 + g]; const n = count(m); if (r >= n) { r -= n; continue; } while (r--) m &= m - 1; return g * 32 + lowest(m); } return -1; }
  /** Tauscht zufällig verdeckte Karten zwischen zwei Plätzen. Was zu Geboten und Ablage passt, bleibt eher. */
  function shuffleDeal(steps, rng) {
    const { places, sizes } = c0; const n = places.length; if (n < 2) return;
    for (let k = 0; k < steps; k++) {
      const a = places[rng.int(n)]; let b = places[rng.int(n - 1)]; if (b === a) b = places[n - 1]; const x = nth(a, rng.int(sizes.get(a))); const y = nth(b, rng.int(sizes.get(b))); if (x < 0 || y < 0) continue;
      const xg = x >> 5; const yg = y >> 5; const xb = 1 << (x & 31); const yb = 1 << (y & 31); if (!(may[b * 5 + xg] & xb) || !(may[a * 5 + yg] & yb)) continue;
      const swap = () => { cur[a * 5 + xg] ^= xb; cur[b * 5 + xg] ^= xb; cur[a * 5 + yg] ^= yb; cur[b * 5 + yg] ^= yb; }; swap();
      const p = a === N ? decl : a; const q = b === N ? decl : b; const hasP = p !== c0.me; const hasQ = q !== c0.me && q !== p; const fp = hasP ? fitOf(p) : 0; const fq = hasQ ? fitOf(q) : 0; const d = (hasP ? fp - fit[p] : 0) + (hasQ ? fq - fit[q] : 0);
      if (d >= 0 || rng() < Math.exp(d)) { if (hasP) fit[p] = fp; if (hasQ) fit[q] = fq; } else swap();
    }
  }
  const listOf = (m, at) => { const out = []; for (let g = 0; g < 5; g++) { let x = m[at + g]; while (x) { out.push(g * 32 + lowest(x)); x &= x - 1; } } return out; };
  /** Hände zu Beginn der Stiche. */
  function hands() { for (let p = 0; p < N; p++) for (let g = 0; g < 5; g++) H[p * 5 + g] = p === c0.me ? c0.own[g] | was[p * 5 + g] : cur[p * 5 + g] | was[p * 5 + g]; }
  function blankPetit() { safe = -1; if (c0.shy) for (let p = 0; p < N; p++) if ((H[p * 5 + T]) === 2) safe = p; }

  /** heat, secret: So streng lassen Karten der anderen auf ihr Blatt schließen, secret gilt, solange der Partner geheim ist (kleiner ist strenger) · prior, shrink: Gewicht der Faustregeln, groß bei wenigen Stichproben */
  let smart = false; let luck = null;   // Stufe 4 urteilt und spielt mit der gelernten Spielweise voraus
  const BELIEF = { heat: 30, secret: 18, prior: 0.05, shrink: 2 };
  /** Baut die Welt zur aktuellen Verteilung auf und spielt den Verlauf nach. Rückgabe: wie gut die Karten der anderen dazu passen. */
  function replay(judging) {
    hands(); blankPetit(); begin(c0.first, c0.down || listOf(cur, N * 5), c0.ownAside); let sum = 0;
    for (const [p, c] of c0.log) {
      if (judging && smart) { if (p !== c0.me) sum += chanceOf(p, c); } else if (judging && p !== c0.me) { const heat = secret ? BELIEF.secret : BELIEF.heat; const n = weigh(p); if (n > 1) { let hi = -1e9; let all = 0; let own = -1; for (let k = 0; k < n; k++) if (marks[k] > hi) hi = marks[k]; for (let k = 0; k < n; k++) { const v = Math.exp((marks[k] - hi) / heat); all += v; if (cands[k] === c) own = v; } if (own < 0) { own = Math.exp(Math.min(0, judge(p, c) - hi) / heat); all += own; } sum += Math.log(0.85 * own / all + 0.15 / n); } }
      play(p, c);
    }
    return sum;
  }
  const MOST = 900; const pool = []; const heavy = new Float64Array(MOST); const now = () => performance.now();
  /** Zieht mögliche Verteilungen und behält sie danach, wie gut sie zum Verlauf passen. Rückgabe: Nummern in pool. */
  function imagine(sample, tries, keep, rng, until) {
    const fits = []; let hi = -1e9; const judging = tries > keep && c0.log.some(([p]) => p !== c0.me);
    if (!judging) tries = keep;
    for (let k = 0; k < tries; k++) {
      if (k % 60 === 0) { startDeal(sample()); shuffleDeal(80, rng); } else shuffleDeal(18, rng);
      const f = replay(judging); save(pool[k] ||= slot()); fits.push(f); if (f > hi) hi = f; if (k >= 15 && (k & 7) === 7 && now() > until) break;
    }
    if (!judging) { heavy.fill(1, 0, fits.length); return fits.map((_, k) => k); }
    let all = 0; for (let k = 0; k < fits.length; k++) all += fits[k] = Math.exp(fits[k] - hi); const out = []; let x = rng() * all / keep; let c = 0;
    for (let k = 0; k < fits.length; k++) { c += fits[k]; let n = 0; while (x < c) { n++; x += all / keep; } if (n) { heavy[k] = n; out.push(k); } }
    return kit.shuffle(out, rng);
  }

  /** Spielt jede erlaubte Karte in allen Verteilungen aus. Rückgabe: Liste, beste zuerst, mit Gewinnchance wins / w. */
  function explore(worlds, until) {
    const { me } = c0; load(pool[worlds[0]]); look(me); legalOf(me); let list = []; const table = [0, 0, 0, 0, 0]; for (let k = 0; k < tn; k++) table[trick[k] >> 5] |= 1 << (trick[k] & 31);
    for (let g = 0; g < 5; g++) {
      let m = allow[g]; let old = -1; while (m) { const i = lowest(m); m &= m - 1; const flat = g < T ? i < COURT : i > 1 && i < 21; if (flat && old >= 0 && !((U[g] | table[g]) & over(old) & ((1 << i) - 1))) { old = i; continue; } old = flat ? i : -1; list.push({ c: g * 32 + i, sum: 0, w: 0, wins: 0, hint: 0 }); }   // von gleichwertigen Karten nur die niedrigste
    }
    if (list.length === 1) list[0].hint = 0; else for (const o of list) o.hint = judge(me, o.c);
    if (list.length > 6) { list.sort((a, b) => b.hint - a.hint); const top = list[0].hint; list = list.filter((o, k) => k < 6 || top - o.hint < 25).slice(0, 12); }
    const cutAt = Math.max(12, worlds.length >> 2); const f = rules.f;
    for (let k = 0; k < worlds.length; k++) {
      const s = pool[worlds[k]]; const w = heavy[worlds[k]];
      for (const o of list) { load(s); play(me, o.c); finishGame(); const v = side[me] * value(c0.ownAside); o.sum += v * w; o.w += w; if (v > 0) o.wins += w; }
      if (list.length > 2 && (k + 1) % cutAt === 0) { list.sort((a, b) => b.sum / b.w - a.sum / a.w); const lead = list[0].sum / list[0].w; list = list.filter((o, j) => j < 2 || lead - o.sum / o.w < 14 * f * cutAt / (k + 1)); }
      if ((k & 3) === 3 && now() > until) break;
    }
    const trust = f * (BELIEF.prior + BELIEF.shrink / (10 + list[0].w)); const score = (o) => o.sum / o.w + trust * o.hint; return list.sort((a, b) => score(b) - score(a));
  }

  /* ---------------------------------------------------------------- */
  /* Profi: gelernte Spielweise                                         */
  /* ---------------------------------------------------------------- */
  /**
   * heat, soft: wie entschieden in gedachten Runden gespielt wird, mit Tabelle und nach Faustregel · trust, doubt: wie viel eine gespielte Karte über das Blatt verrät und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · broad: Neugier im Baum · cut, least: ab so vielen Durchgängen scheidet aus, wer so viele Standardfehler zurückliegt ·
   * pass: Passen ausrechnen · bias: So viel zu schlecht schätzt die Vorausrechnung den Spieler ein · dare: so viel besser als Passen muss ein Gebot sein ·
   * most, rounds: so viele Verteilungen und Durchgänge höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 0.12, soft: 0.1, trust: 0.8, doubt: 0.1, share: 0.3, broad: 0.35, cut: 2.6, least: 24, table: 1, wise: 1, pass: 1, bias: 0, dare: 2, most: 900, rounds: 1e7 }; const START4 = { ...PROFI };
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle, je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend Runden der Suche
   * gegen sich selbst: Um wie viel war welche Karte besser als die anderen? Damit spielen alle in den gedachten Runden, und damit prüft Stufe 4,
   * ob ein Blatt zu dem passt, was sein Besitzer gelegt hat. Jeder sieht dabei nur, was er am Tisch auch sähe.
   */
  const NT = 8; let TOP = 0; const room4 = (size) => { const o = TOP; TOP += size; return o; }; const min = (a, b) => (a < b ? a : b);
  const A1 = room4(2 * 6 * 6 * 4 * 3); const A2 = room4(13 * 6 * 3 * 3); const A3 = room4(2 * 4 * 5 * 6 * 3); const A4 = room4(2 * 4 * 2 * 3 * 2 * 2 * 3); const A5 = room4(2 * 12 * 4 * 3 * 5); const A6 = room4(13 * 12 * 3 * 2); const A7 = room4(2 * 6 * 5 * 3 * 2 * 2);
  const F1 = room4(6 * 4 * 4 * 4 * 4 * 3); const F2 = room4(6 * 6 * 6 * 4 * 4); const F3 = room4(6 * 13 * 5 * 4 * 3); const F4 = room4(6 * 4 * 4 * 4 * 4); const F5 = room4(6 * 6 * 5 * 4 * 3); const F6 = room4(6 * 13 * 12 * 3); const F7 = room4(6 * 13 * 13 * 4); const HINT = room4(2 * 12 * 2);
  const LEARNED = null;
  let TAB = LEARNED ? Float32Array.from(atob(LEARNED[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * LEARNED[0]) : null; const CC = new Uint8Array(40); const CV = new Float64Array(40); const CI = new Int32Array(40 * NT); let CN = 0;
  const VC = (v) => (v < 3 ? 0 : v < 7 ? 1 : v < 9 ? 2 : 3); const PC = (v) => (v < 5 ? 0 : v < 12 ? 1 : v < 22 ? 2 : 3);
  /** Rang in Klassen: 0 bis 5 kleine Karten bis König, 6 Excuse, 7 Petit, danach die Trümpfe von unten nach oben. */
  const RANK = new Uint8Array(160); for (let c = 0; c < 128; c++) RANK[c] = (c & 31) < 5 ? 0 : (c & 31) < 10 ? 1 : min(5, (c & 31) - 8); for (let r = 0; r < 22; r++) RANK[128 + r] = r < 2 ? 6 + r : r < 8 ? 8 : r < 14 ? 9 : r < 19 ? 10 : r < 21 ? 11 : 12;
  const OWNT = (k) => (k < 3 ? k : k < 5 ? 3 : k < 8 ? 4 : 5); const OUTT = (k) => (k === 0 ? 0 : k < 4 ? 1 : k < 9 ? 2 : k < 15 ? 3 : 4); const gelernt = () => TAB && PROFI.table;
  /** Alle Karten, die für mich in Frage kommen, von gleichwertigen nur die niedrigste, mit der Wertung der Faustregel. */
  function wide(me) {
    look(me); legalOf(me); let n = 0; const table = [0, 0, 0, 0, 0]; for (let k = 0; k < tn; k++) table[trick[k] >> 5] |= 1 << (trick[k] & 31);
    for (let g = 0; g < 5; g++) { let m = allow[g]; let old = -1; while (m) { const i = lowest(m); m &= m - 1; const flat = g < T ? i < COURT : i > 1 && i < 21; if (flat && old >= 0 && !((U[g] | table[g]) & over(old) & ((1 << i) - 1))) { old = i; continue; } old = flat ? i : -1; cands[n++] = g * 32 + i; } }
    if (n > 1) for (let k = 0; k < n; k++) marks[k] = judge(me, cands[k]); return n;
  }
  /** Bewertet die Karten von p: CC Karten, CV Werte, CI die benutzten Zeilen. all: alles Erlaubte statt nur, was sich lohnt. Rückgabe: Anzahl. */
  function gauge(p, all = false) {
    const n = all ? wide(p) : weigh(p); CN = n; let liked = 0; for (let k = 0; k < n; k++) { CC[k] = cands[k]; CV[k] = n > 1 ? marks[k] : 0; if (CV[k] > CV[liked]) liked = k; } if (n === 1 || (!gelernt() && !gauge.rows)) return n;
    const at = p * 5; const role = p === decl ? 0 : side[p] === 1 ? 1 : 2; const ns = OWNT(count(H[at + T] & ~1)); const to = OUTT(open[T]); const ph = Math.floor(nr * 12 / SIZE); const petit = U[T] & 2 ? 1 : 0; const five = N - 3;
    if (lg < 0) {
      for (let k = 0; k < n; k++) {
        const c = CC[k]; const g = c >> 5; const x = c & 31; const tr = g === T ? 1 : 0; const up = min(count(U[g] & over(x)), 5); const dn = min(count(U[g] & ~over(x)), 5); const u4 = min(up, 3); const len = count(H[at + g]); const o = min(open[g], 9) >> 1; let mateOut = 0; let foeOut = 0;
        for (let q = 0; q < N; q++) if (q !== p && none[q] >> g & 1 && cap[q]) { if (rel[at + q] === 1) mateOut = 1; else foeOut++; } foeOut = min(foeOut, 2); const i = k * NT;
        CI[i] = A1 + (((tr * 6 + up) * 6 + dn) * 4 + min(max0(len - 1), 3)) * 3 + role; CI[i + 1] = A2 + ((RANK[c] * 6 + min(max0(len - 1), 5)) * 3 + role) * 3 + five; CI[i + 2] = A3 + (((tr * 4 + u4) * 5 + o) * 6 + ns) * 3 + role; CI[i + 3] = A4 + (((((tr * 4 + u4) * 2 + mateOut) * 3 + foeOut) * 2 + (to ? 1 : 0)) * 2 + (ns ? 1 : 0)) * 3 + role;
        CI[i + 4] = A5 + (((tr * 12 + ph) * 4 + u4) * 3 + role) * 5 + to; CI[i + 5] = A6 + ((RANK[c] * 12 + ph) * 3 + role) * 2 + (secret && g === called >> 5 ? 1 : 0); CI[i + 6] = A7 + ((((tr * 6 + ns) * 5 + to) * 3 + role) * 2 + (up ? 0 : 1)) * 2 + petit; CI[i + 7] = HINT + ph * 2 + (k === liked ? 1 : 0);
      }
    } else {
      const b = trick[best]; const bg = b >> 5; const later = min(N - 1 - tn, 3); const r = rel[at + winnerNow()]; let foeLater = false; for (let q = 1; q <= N - 1 - tn; q++) if (rel[at + (p + q) % N] !== 1) foeLater = true;
      const lit = U[bg] & over(b & 31); const firm = !foeLater || (!lit && (bg === T || !open[T])); const hold = r === 1 ? (firm ? 3 : 2) : r === 0 ? 1 : 0; const pt = PC(pot);
      const beatsNow = (c) => { const g = c >> 5; const x = c & 31; return g === T ? x > topT && x > 0 && !(x === 1 && safe >= 0) : topT === 0 && g === lg && x > (b & 31); };
      for (let k = 0; k < n; k++) {
        const c = CC[k]; const g = c >> 5; const x = c & 31; const wins = beatsNow(c); const type = c === 128 ? 5 : g === lg ? (wins ? 1 : 0) : g === T ? (wins ? 2 : 3) : 4; const up = min(count(U[g] & over(x)), 5); const dn = min(count(U[g] & ~over(x)), 5); const len = min(max0(count(H[at + g]) - 1), 4);
        const same = k + 1 < n && CC[k + 1] >> 5 === g && beatsNow(CC[k + 1]) === wins; const before = k > 0 && CC[k - 1] >> 5 === g && beatsNow(CC[k - 1]) === wins; const kind = same ? (before ? 1 : 2) : before ? 0 : 3; const i = k * NT;
        CI[i] = F1 + ((((type * 4 + later) * 4 + hold) * 4 + pt) * 4 + VC(EYE[c])) * 3 + role; CI[i + 1] = F2 + (((type * 6 + up) * 6 + dn) * 4 + hold) * 4 + later; CI[i + 2] = F3 + (((type * 13 + RANK[c]) * 5 + len) * 4 + hold) * 3 + role; CI[i + 3] = F4 + (((type * 4 + kind) * 4 + later) * 4 + hold) * 4 + pt;
        CI[i + 4] = F5 + (((type * 6 + ns) * 5 + to) * 4 + pt) * 3 + role; CI[i + 5] = F6 + ((type * 13 + RANK[c]) * 12 + ph) * 3 + role; CI[i + 6] = F7 + ((type * 13 + RANK[b]) * 13 + RANK[c]) * 4 + later; CI[i + 7] = HINT + 24 + ph * 2 + (k === liked ? 1 : 0);
      }
    }
    if (gelernt()) for (let k = 0, i = 0; k < n; k++) { let v = 0; for (let x = 0; x < NT; x++) v += TAB[CI[i++]]; CV[k] = v; } return n;
  }
  const max0 = (x) => (x > 0 ? x : 0);
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Runde sieht. */
  const dice = (seed) => { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const warm = () => (gelernt() ? PROFI.heat : PROFI.soft);
  /** Würfelt eine Karte nach diesen Werten, die besseren viel häufiger. */
  function wise(p, r) {
    const k = gauge(p); if (k < 2) return CC[0]; const heat = warm(); let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * (CV[i] - high));
    let x = r() * sum; for (let i = 0; i < k; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[k - 1];
  }
  function finishWise(r) { while (nr < SIZE) { const p = (leader + tn) % N; play(p, wise(p, r)); } }
  /** Logarithmus der Chance, dass p in dieser Lage gerade die Karte c legt. */
  function chanceOf(p, c) {
    const k = gauge(p); if (k < 2) return 0; const heat = warm() * PROFI.trust; let high = CV[0]; let own = -1; for (let i = 0; i < k; i++) { if (CV[i] > high) high = CV[i]; if (CC[i] <= c && CC[i] >> 5 === c >> 5 && EYE[CC[i]] === EYE[c] && (own < 0 || CC[i] > CC[own])) own = i; }   // von gleichwertigen Karten steht nur eine in der Liste
    let all = 0; for (let i = 0; i < k; i++) all += Math.exp(heat * (CV[i] - high)); return Math.log((1 - PROFI.doubt) * (own < 0 ? 0.5 / k : Math.exp(heat * (CV[own] - high)) / all) + PROFI.doubt / k);
  }

  const NODES = 40000; const WIDE = 78; const spot = (c) => (c >> 5 === T ? 56 + (c & 31) : (c >> 5) * 14 + (c & 31)); let kids = null; let seen = null; let paid = null; let used = 1;
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher gut bekommen sind
   * oder die er nach der gelernten Spielweise gern macht, ohne die Karten der anderen zu kennen. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [{ c, n, mean }], die beste Karte zuerst, mean in Punkten beim Faktor 1.
   */
  function deep(worlds, until, rng) {
    if (!kids) { kids = new Int32Array(NODES * WIDE); seen = new Int32Array(NODES); paid = new Float64Array(NODES); } kids.fill(0, 0, used * WIDE); seen.fill(0, 0, used); paid.fill(0, 0, used); used = 1;
    const { me } = c0; const bag = []; for (const k of worlds) for (let i = 0; i < heavy[k] && bag.length < 4000; i++) bag.push(k); kit.shuffle(bag, rng); const path = []; const heat = warm(); const { broad, cut } = PROFI; const scale = 0.01 / rules.f;
    load(pool[bag[0]]); const mine = side[me]; const k0 = gauge(me, true); let arms = []; { let high = -1e9; let all = 0; for (let i = 0; i < k0; i++) high = Math.max(high, CV[i]); for (let i = 0; i < k0; i++) { const p = Math.exp(heat * (CV[i] - high)); all += p; arms.push({ c: CC[i], kid: used++, p, got: [], sum: 0 }); } for (const a of arms) a.p /= all; } const every = arms.slice(); let runs = 0;
    for (; runs < PROFI.rounds && arms.length > 1; runs++) {
      if ((runs & 1) && runs > 5 && now() > until) break; const w = pool[bag[runs % bag.length]]; const seed = rng.int(2 ** 31);
      for (const arm of arms) {
        load(w); const r = dice(seed); path.length = 0; let node = arm.kid; let grown = false; play(me, arm.c);
        while (nr < SIZE) {
          const p = (leader + tn) % N; if (grown || used >= NODES - 2) { play(p, wise(p, r)); continue; } const k = gauge(p); if (k === 1) { play(p, CC[0]); continue; }
          let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * 0.5 * (CV[i] - high)); const root = Math.sqrt(seen[node] + 1); const sign = side[p]; const mean = seen[node] ? sign * paid[node] / seen[node] : 0; let good = 0; let score = -1e9;
          for (let i = 0; i < k; i++) { const q = kids[node * WIDE + spot(CC[i])]; const m = q ? seen[q] : 0; const u = (m ? sign * paid[q] / m : mean - 0.02) + broad * CV[i] / sum * root / (1 + m); if (u > score) { score = u; good = i; } }
          const at = node * WIDE + spot(CC[good]); let kid = kids[at]; if (!kid) { kid = kids[at] = used++; grown = true; } path.push(kid); node = kid; play(p, CC[good]);
        }
        const x = value(c0.ownAside) * scale; arm.got.push(x * mine); arm.sum += x * mine; path.push(arm.kid); for (const q of path) { seen[q]++; paid[q] += x; }
      }
      if (runs + 1 >= PROFI.least && (runs & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (runs + 1); for (let i = 0; i <= runs; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / runs / (runs + 1)) || (v === 0 && runs < 40); }); }
    }
    deep.rounds = runs; deep.worlds = worlds.length; deep.list = every.map((a) => ({ c: a.c, n: a.got.length, mean: 100 * a.sum / Math.max(1, a.got.length), p: a.p })).sort((a, b) => b.n - a.n || b.mean - a.mean || b.p - a.p); return deep.list;
  }

  /* ---------------------------------------------------------------- */
  /* Bieten, Rufen, Ablegen                                             */
  /* ---------------------------------------------------------------- */
  const dogTo = (p) => { for (let g = 0; g < 5; g++) H[p * 5 + g] |= cur[N * 5 + g]; };
  /** Karten, die ich rufen würde, die besten zuerst. */
  function callList(m) {
    const all = (r) => [0, 1, 2, 3].every((g) => m[g] >> r & 1); const r = !all(13) ? 13 : !all(12) ? 12 : 11; const out = [];
    for (let g = 0; g < 4; g++) if (!(m[g] >> r & 1)) { const n = count(m[g]); out.push([g * 32 + r, (n ? 0 : -3) + (m[g] >> r - 1 & 1) * 6 + (m[g] >> r - 2 & 1) * 3 + n * 0.8]); } return out.sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  }
  /** Spielt für mich als Spieler viele mögliche Runden durch: mit Hund, ohne Hund (sans) und gegen ihn (contre). Werte je Verteidiger beim Faktor 1. */
  function forecast(sample, sims, rng, until, closed = true) {
    const { me } = c0; decl = me; const five = N === 5; const seen = { with: [0, 0], sans: [0, 0], contre: [0, 0], n: 0, all: 0 }; const old = rules; rules = { ...rules, f: 1, petit: Math.min(1, rules.petit), base: 25, told: false, poignee: 0 };
    const calls = five ? callList(c0.own).slice(0, 2) : [-1]; const tick = (x, v) => { x[0] += v; if (v > 0) x[1]++; };
    for (let k = 0; k < sims; k++) {
      if (k % 60 === 0) { startDeal(sample()); shuffleDeal(60, rng); } else shuffleDeal(16, rng); called = calls[k % calls.length] ?? -1;
      hands(); const dog = count(cur[N * 5]) + count(cur[N * 5 + 1]) + count(cur[N * 5 + 2]) + count(cur[N * 5 + 3]) + count(cur[N * 5 + 4]); dogTo(me); blankPetit(); const down = cut(me * 5, dog, 0, null, called); begin(0, down, true); const share = (x) => (five && mate < 0 ? x * 2 : x); finishGame(); tick(seen.with, share(value(true))); if (tricksD === SIZE) seen.all++;
      if (closed && (k < 16 || seen.with[0] > 0)) { hands(); blankPetit(); begin(0, listOf(cur, N * 5), true); finishGame(); const v = share(value(true)); tick(seen.sans, v); for (const c of listOf(cur, N * 5)) { eyesD -= EYE[c]; if (isBout(c)) boutsD--; } tick(seen.contre, share(value(false))); } else if (closed) { seen.sans[0] -= 40; seen.contre[0] -= 40; }
      seen.n++; if (k > 11 && (k & 7) === 7 && now() > until) break;
    }
    rules = old; for (const x of [seen.with, seen.sans, seen.contre]) { x[0] /= seen.n; x[1] /= seen.n; } return seen;
  }
  /** Wie viele Punkte ein Spiel erwarten lassen muss (je Verteidiger beim Faktor 1), damit es sich lohnt. */
  const LEAST = { petite: -10, garde: 1.5, sans: 9, contre: 11 };
  /**
   * Profi: Was bringt es, zu passen? In jeder gedachten Verteilung bieten die Nächsten nach der Stärke ihres Blatts, und wer das höchste Gebot hat,
   * spielt. Rückgabe: mittlere Punkte für mich. Passen alle, wird neu gegeben, und das ist null wert.
   */
  function passing(st, sample, sims, rng, until, factor) {
    const { me } = c0; let level = -1; let holder = -1; c0.bids.forEach((b, p) => { if (b?.got !== undefined && b.got > level) { level = b.got; holder = p; } }); const rest = []; for (let p = me + 1; p < N; p++) if (!c0.bids[p]) rest.push(p);
    const old = rules; rules = { ...rules, f: 1, petit: Math.min(1, rules.petit), base: 25, told: false, poignee: 0 }; let sum = 0; let n = 0;
    for (; n < sims; n++) {
      if (n > 11 && (n & 7) === 0 && now() > until) break; if (n % 60 === 0) { startDeal(sample()); shuffleDeal(60, rng); } else shuffleDeal(16, rng);
      let high = level; let who = holder; for (const p of rest) { const x = strength(cur.subarray(p * 5, p * 5 + 5)) + SOFT * Math.log(1 / Math.max(1e-6, rng()) - 1); let b = -1; for (let k = 0; k < 4; k++) if (x > BAR[N][k]) b = k; if (b === 0 && st.opt.gebote === 'ohne') b = -1; if (b > high) { high = b; who = p; } }
      if (who < 0) continue; decl = who; called = N === 5 ? callList(cur.subarray(who * 5, who * 5 + 5))[0] ?? -1 : -1; hands(); const dog = listOf(cur, N * 5); const bid = ['petite', 'garde', 'sans', 'contre'][Math.floor(high)];
      if (high < 2) { dogTo(who); blankPetit(); begin(0, cut(who * 5, dog.length, 0, null, called), true); } else { blankPetit(); begin(0, dog, bid === 'sans'); }
      finishGame(); sum += side[me] * value(bid !== 'contre') * factor[bid];
    }
    rules = old; decl = me; called = -1; return sum / Math.max(1, n);
  }
  function bestBid(st, seat, game, sample, skill, rng, until, can) {
    prepare(st, seat, game); let want = null;
    if (skill.level === 3 && PROFI.pass && skill.deep && st.opt.wertung !== 'sockel') {
      // Jedes Gebot gegen das Passen stellen: Als Spieler bekomme ich von jedem Gegner, sonst zahle ich nur einmal. Ohne Hund rechnet die Faustregel zu günstig, dafür bleibt die Mindestgrenze.
      const factor = { petite: 1, pousse: 2, garde: game.factor(st.opt, 'garde'), sans: 4, contre: 6 }; const begun = now(); const f = forecast(sample, skill.sims, rng, begun + (until - begun) * 0.55, strength(c0.own) > BAR[N][2] - 18); const pass = passing(st, sample, skill.sims, rng, until, factor);
      const shares = N === 5 ? 2 : N - 1; let high = pass + PROFI.dare; for (const bid of ['petite', 'pousse', 'garde', 'sans', 'contre']) { if (!can(bid)) continue; const x = (bid === 'sans' ? f.sans : bid === 'contre' ? f.contre : f.with)[0]; const v = (x + PROFI.bias) * shares * factor[bid]; if (v > high && (factor[bid] < 4 || x > LEAST[bid])) { high = v; want = bid; } } return want;
    }
    if (!skill.sims) { const s = strength(c0.own) + (rng() + rng() - 1) * 14; const b = BAR[N]; want = s > b[3] + 8 ? 'contre' : s > b[2] + 6 ? 'sans' : s > b[1] ? 'garde' : s > b[0] ? 'petite' : null; if (want === 'petite' && !can('petite')) want = null; } else {
      const f = forecast(sample, skill.sims, rng, until, strength(c0.own) > BAR[N][2] - 18); const [a] = f.with; const flat = st.opt.wertung === 'sockel'; const add = flat ? { petite: 0, garde: 25, sans: 75, contre: 125 } : null;
      // Beim festen Sockel wächst nur der Sockel mit dem Gebot, sonst alles
      const worth = (x, bid) => (flat ? x[0] + add[bid] * (2 * x[1] - 1) : x[0] * { petite: 1, garde: 2, sans: 4, contre: 6 }[bid]);
      if (a > LEAST.petite - skill.dare) want = 'petite'; if (a > LEAST.garde - skill.dare / 2) want = 'garde'; const g = worth(f.with, 'garde'); const s = worth(f.sans, 'sans'); const c = worth(f.contre, 'contre');
      if (f.sans[0] > LEAST.sans && s > g) want = 'sans'; if (f.contre[0] > LEAST.contre && c > Math.max(g, s)) want = 'contre'; if (want === 'petite' && !can('petite')) want = can('pousse') && a > -1 ? 'pousse' : a > LEAST.garde - 3 && can('garde') && st.opt.gebote === 'ohne' ? 'garde' : null;
    }
    if (want === 'garde' && !can('garde')) want = null; return want;
  }

  const plans = new Map(); const remember = (key, make) => { if (!plans.has(key)) { if (plans.size > 12) plans.delete(plans.keys().next().value); plans.set(key, make()); } return plans.get(key); };
  /** Was lege ich ab? Mehrere gute Vorschläge treten in vielen Verteilungen gegeneinander an. */
  function planCut(st, seat, game, sample, skill, rng, until) {
    prepare(st, seat, game); const { me } = c0; const size = st.dog.length; const base = Int32Array.from(c0.own); const variants = new Map();
    const once = (noise) => { for (let g = 0; g < 5; g++) H[me * 5 + g] = base[g]; const l = cut(me * 5, size, noise, rng, called); const key = l.slice().sort((a, b) => a - b).join(); if (!variants.has(key)) variants.set(key, { l, own: Int32Array.from(H.subarray(me * 5, me * 5 + 5)), sum: 0, all: 0, n: 0 }); };
    once(skill.level === 1 ? 16 : 0); if (skill.level > 1) for (let k = 0; k < skill.cuts; k++) once(4 + k % 4 * 4); let list = [...variants.values()].slice(0, 14);
    if (skill.level > 1 && (list.length > 1 || skill.level > 2)) for (let k = 0; k < 400; k++) {
      if (k % 60 === 0) { startDeal(sample()); shuffleDeal(60, rng); } else shuffleDeal(16, rng);
      for (const x of list) { hands(); for (let g = 0; g < 5; g++) H[me * 5 + g] = x.own[g]; blankPetit(); begin(0, x.l, true); finishGame(); x.sum += value(true); x.n++; if (tricksD === SIZE) x.all++; }
      if (k % 16 === 15) { list.sort((a, b) => b.sum - a.sum); if (list.length > 3) list = list.slice(0, Math.max(3, Math.ceil(list.length * 0.6))); if (now() > until) break; }
    }
    list.sort((a, b) => b.sum - a.sum); return { cards: list[0].l.map(idOf), slam: list[0].n > 30 && list[0].all / list[0].n > 0.85 };
  }
  function planCall(st, seat, game, sample, skill, rng, until, ids) {
    prepare(st, seat, game); const { me } = c0; const list = ids.map((id) => ({ id, c: codeOf(`${id.slice(4)}.0`), sum: 0 })); const nice = callList(c0.own).map((c) => `ruf:${idOf(c).slice(0, 2)}`).filter((id) => ids.includes(id)); if (skill.level === 1 || !nice.length) return nice[0] || ids[0];
    const size = st.dog.length; const up = game.picksUp(st.game.bid) && !st.taken.length; let use = list.filter((x) => nice.includes(x.id)); if (skill.level > 2) use = list;
    for (let k = 0; k < 300; k++) {
      if (k % 60 === 0) { startDeal(sample()); shuffleDeal(60, rng); } else shuffleDeal(16, rng);
      for (const x of use) { called = x.c; hands(); if (up) dogTo(me); blankPetit(); const down = up || st.taken.length ? cut(me * 5, size, 0, null, called) : listOf(cur, N * 5); begin(0, down, c0.ownAside); finishGame(); x.sum += value(c0.ownAside) * (mate < 0 ? 4 : 2); }
      if (k > 14 && (k & 7) === 7 && now() > until) break;
    }
    called = -1; return use.sort((a, b) => b.sum - a.sum)[0].id;
  }

  /**
   * ms: Zeitgrenze · tries, keep: gezogene und behaltene Verteilungen · sims: Proberunden beim Bieten · cuts: Vorschläge beim Ablegen ·
   * show: nötige Siegchance für die Poignée · dare: So viel wagemutiger wird geboten
   */
  const SKILL = {
    1: { level: 1, ms: 40, show: 2 },
    2: { level: 2, ms: 60, tries: 8, keep: 8, sims: 40, cuts: 2, show: 0.75, dare: 5 },
    3: { level: 3, ms: 125, tries: 600, keep: 200, sims: 400, cuts: 40, show: 0.6, dare: 0 },
  };

  return {
    top: 4,
    choose({ legal, seat, level, rng, sample, game, ms = 1200, options: ask }) {
      const probe = ask?.probe?.[level]; if (level > 3) Object.assign(PROFI, START4, probe); smart = level > 3; luck = level > 3 && PROFI.wise ? rng : null;
      const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.88, tries: 900, keep: 450, sims: Math.min(PROFI.most * 3, Math.round(ms * 3)), deep: true } : SKILL[level] || SKILL[2]; const until = now() + skill.ms; const can = (id) => legal.some((a) => a.id === id); const st = sample();
      if (st.phase === 'sec') return 'neugeben';
      if (st.phase === 'bieten') { const b = bestBid(st, seat, game, sample, skill, rng, until, (x) => can(`biete:${x}`)); if (b && can(`biete:${b}`)) return `biete:${b}`; return can('pass') ? 'pass' : legal[0].id; }
      if (st.phase === 'ruf') return planCall(st, seat, game, sample, skill, rng, until, legal.map((a) => a.id));
      if (st.phase === 'ablegen') {
        const key = `${level}|${st.called}|${st.hands[seat].slice().sort().join()}`; const plan = remember(key, () => planCut(st, seat, game, sample, skill, rng, until)); const wrong = st.chosen.find((c) => !plan.cards.includes(c)); if (wrong) return `weg:${wrong}`;
        const next = plan.cards.find((c) => !st.chosen.includes(c) && can(`weg:${c}`)); if (next) return `weg:${next}`; if (can('chelem') && st.slam !== plan.slam && skill.level > 1) return 'chelem'; return can('ablegen') ? 'ablegen' : legal[0].id;
      }
      if (st.phase === 'ansage') { if (level < 3) return 'los'; prepare(st, seat, game); let all = 0; let n = 0; for (; n < 200 && (n < 16 || now() < until); n++) { if (n % 60 === 0) { startDeal(sample()); shuffleDeal(60, rng); } else shuffleDeal(16, rng); hands(); blankPetit(); begin(0, listOf(cur, N * 5), c0.ownAside); finishGame(); if (tricksD === SIZE) all++; } return all / n > 0.85 ? 'chelem' : 'los'; }
      const extra = legal.filter((a) => !a.card); const gift = extra.find((a) => a.id.startsWith('misere')); if (gift && (level > 1 || rng() < 0.7)) return gift.id;
      const cards = legal.filter((a) => a.card); if (cards.length === 1 && !extra.length) return cards[0].id;
      prepare(st, seat, game); const chosen = (c) => { const id = `karte:${idOf(c)}`; return can(id) ? id : cards[0].id; };
      if (level === 1) {
        startDeal(st); replay(false); if (rng() < 0.1) return rng.pick(cards).id; const n = weigh(c0.me); let b = 0; let hi = -1e9; for (let k = 0; k < n; k++) { const v = (n > 1 ? marks[k] : 0) + (rng() + rng() - 1) * 16; if (v > hi) { hi = v; b = k; } } return chosen(cands[b]);
      }
      const show = extra.filter((a) => a.id.startsWith('poignee')).at(-1); const top = level > 3 && !show;
      const worlds = imagine(sample, top ? Math.min(PROFI.most, skill.tries) : skill.tries, top ? Math.min(PROFI.most, skill.keep) : skill.keep, rng, until - skill.ms * (top ? 1 - PROFI.share : 0.55)); if (top) return chosen(deep(worlds, until, rng)[0].c);
      const found = explore(worlds, until);
      if (show && found[0].wins / found[0].w >= skill.show) return show.id; return chosen(found[0].c);
    },
    /** Nur für die Tests: prüft, dass der Rechenkern wie game.js spielt und abrechnet. */
    _lab: { PROFI, HINT, NT, CC, CI, CV, gauge, TOP: () => TOP, setTable: (t) => { TAB = t; }, deep, prepare, startDeal, replay, H, begin, play, pick, finishGame, value, cut, options, weigh, cands, marks, legalOf, allow, codeOf, idOf, count, RULES, START, NAMES, pack, CUT, SKILL, BELIEF, LEAST, BAR, strength, set(o) { if ('N' in o) N = o.N; if ('SIZE' in o) SIZE = o.SIZE; if ('decl' in o) decl = o.decl; if ('called' in o) called = o.called; if ('rules' in o) rules = { ...rules, ...o.rules }; if ('entame' in o) entame = o.entame; if ('safe' in o) safe = o.safe; }, get: () => ({ N, SIZE, decl, called, mate, tn, leader, nr, eyesD, boutsD, tricksD, petitEnd, secret }) },
  };
};
