/*
 * KI für Skat.
 *
 * Drei Bausteine:
 *  1. Blattbewertung: aus Buben, Trumpflänge, Assen, Zehnen und Leerfarben wird
 *     eine Gewinnchance je Spielart. Damit reizt, drückt und sagt die KI an.
 *  2. Stichproben: Was verdeckt liegt, wird mit sample() passend zu allem
 *     verteilt, was der Sitz wissen kann.
 *  3. Vorausrechnung: Jede Stichprobe wird auf Bitmasken bis zum letzten Stich
 *     gerechnet (Alpha-Beta mit Stellungsspeicher). In den ersten drei Stichen
 *     nur mit den aussichtsreichsten Zügen (WIDE), ab sechs Karten je Hand ganz
 *     genau. Gespielt wird die Karte mit dem besten Durchschnitt.
 *
 * Die KI liest ausschließlich ihr eigenes Blatt und öffentliche Angaben. Alles
 * andere in einer Stichprobe ist ausgewürfelt.
 */
export default (kit) => {
  const SUITS = ['C', 'S', 'H', 'D'];
  const BASE = { C: 12, S: 11, H: 10, D: 9, G: 24 };
  const EYES = { A: 11, T: 10, K: 4, Q: 3, J: 2 };
  const eyesOf = (list) => { let e = 0; for (const c of list) e += EYES[c[1]] || 0; return e; };
  const sigmoid = (x) => 1 / (1 + Math.exp(-x));
  const top = (m) => 31 - Math.clz32(m);
  const bitCount = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

  /* ================================================================ */
  /* 1. Rechner für Stiche mit offenen Karten                          */
  /* ================================================================ */
  // Karten liegen als Bits nach Farbgruppe und Stärke sortiert: Gruppe 0 ist
  // Trumpf, ein höheres Bit derselben Gruppe sticht das niedrigere.
  const H = new Int32Array(3);          // Blätter der drei Sitze
  const EY = new Uint8Array(32);        // Augen je Bit
  const GR = new Uint8Array(32);        // Gruppe je Bit
  const GM = new Int32Array(5);         // Maske je Gruppe
  const bit = {};                       // "HT" → Bit
  const TT_SIZE = 1 << 18;
  const K0 = new Int32Array(TT_SIZE);
  const K1 = new Int32Array(TT_SIZE);
  const K2 = new Int32Array(TT_SIZE);
  const INFO = new Int32Array(TT_SIZE);
  const MOVES = new Uint8Array(40 * 12);
  const SCORES = new Int32Array(40 * 12);
  const HISTORY = new Int32Array(64);
  const LOW = ['7', '8', '9', 'Q', 'K', 'T', 'A'];
  const LOW_NULL = ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  let solo = 0;                         // Sitz, dessen Augen gezählt werden
  let flip = false;                     // true: solo will wenig Augen (Ramsch)
  let prepared = '';
  let trumpFirst = 0;                   // Zugfolge: im Farbspiel erst Trumpf, im Grand erst Asse
  let near = 1;                         // Augenunterschied, der als gleich gilt
  let nodes = 0;
  let deadline = 0;
  const WIDE = 8;                       // Ab so vielen Karten je Hand nur die aussichtsreichsten Züge prüfen
  const STOP = { stop: true };

  function prepare(game, seat, wantsFew = false, exact = false) {
    const key = `${game}${seat}${wantsFew}${exact}`;
    if (key === prepared) return;
    prepared = key;
    solo = seat;
    flip = wantsFew;
    near = exact ? 0 : 1;
    trumpFirst = game === 'G' || game === 'R' ? -10 : 30;
    for (const k in bit) delete bit[k];
    GM.fill(0);
    INFO.fill(0);
    HISTORY.fill(0);
    let i = 0;
    const add = (card, g) => { bit[card] = i; EY[i] = EYES[card[1]] || 0; GR[i] = g; GM[g] |= 1 << i; i++; };
    if (game === 'N') { SUITS.forEach((s, g) => LOW_NULL.forEach((r) => add(s + r, g))); return; }
    if (BASE[game] && game !== 'G') for (const r of LOW) add(game + r, 0);
    for (const s of ['D', 'H', 'S', 'C']) add(`${s}J`, 0);
    let g = 1;
    for (const s of SUITS) if (s !== game) { for (const r of LOW) add(s + r, g); g++; }
    // Buben liegen beim Grand auf Bit 0, sonst auf Bit 7, danach alle 7 Bits eine Farbe.
    shifts.set(BASE[game] && game !== 'G' ? [7, 0, 11, 18, 25] : [0, 4, 11, 18, 25]);
    keep = ~((15 << shifts[0]) | (7 << shifts[1]) | (7 << shifts[2]) | (7 << shifts[3]) | (7 << shifts[4]));
  }
  const maskOf = (list) => { let m = 0; for (const c of list) m |= 1 << bit[c[0] + c[1]]; return m; };

  const tick = () => { if ((++nodes & 1023) === 0 && Date.now() > deadline) throw STOP; };

  function slotOf(p, h0, h1, h2) {
    let h = Math.imul(h0, 0x9e3779b1) ^ Math.imul(h1, 0x85ebca77) ^ Math.imul(h2, 0xc2b2ae3d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x27d4eb2f) + p * 0x3c6ef372;
    return (h ^ (h >>> 13)) & (TT_SIZE - 1);
  }

  // Fehlende Siebenen, Achten, Neunen und Buben ändern nichts am Verlauf: Solche
  // Stellungen werden auf dieselbe Form zusammengeschoben und nur einmal gerechnet.
  const SQUEEZE = new Uint8Array(256);  // [vorhanden (4 Bit)][eigene (4 Bit)]
  for (let there = 0; there < 16; there++) {
    for (let own = 0; own < 16; own++) {
      let out = 0;
      let k = 0;
      for (let i = 0; i < 4; i++) if (there & (1 << i)) { if (own & (1 << i)) out |= 1 << k; k++; }
      SQUEEZE[there * 16 + own] = out;
    }
  }
  function squeeze(h, all) {
    let out = h & keep;
    for (let i = 0; i < 5; i++) {
      const at = shifts[i];
      const w = i === 0 ? 15 : 7;
      out |= SQUEEZE[(((all >>> at) & w) << 4) | ((h >>> at) & w)] << at;
    }
    return out;
  }
  const shifts = new Uint8Array(5);
  let keep = 0;

  const put = (base, n, card, s) => {
    let j = n;
    while (j > 0 && SCORES[base + j - 1] < s) { SCORES[base + j] = SCORES[base + j - 1]; MOVES[base + j] = MOVES[base + j - 1]; j--; }
    SCORES[base + j] = s;
    MOVES[base + j] = card;
  };

  /**
   * Liegt zwischen zwei eigenen Karten derselben Gruppe keine fremde, sind sie
   * gleichwertig. König und Dame gelten als gleich, das spart die halbe Rechenzeit.
   */
  const twin = (hi, lo, foreign) => hi >= 0 && GR[hi] === GR[lo] && Math.abs(EY[hi] - EY[lo]) <= near && !(foreign & ((1 << hi) - 1) & ~((2 << lo) - 1));

  /**
   * Augen, die solo ab hier noch bekommt. rest = Augen, die noch im Spiel sind.
   * Ergebnis ist innerhalb von (alpha, beta) genau, außerhalb eine Schranke.
   */
  function leadCard(p, rest, alpha, beta, left, ply) {
    if (alpha >= rest) return rest;
    if (beta <= 0) return 0;
    tick();
    if (left === 1) {
      let w = p;
      let c = top(H[p]);
      let q = p === 2 ? 0 : p + 1;
      let x = top(H[q]);
      if (GR[x] === GR[c] ? x > c : GR[x] === 0) { c = x; w = q; }
      q = q === 2 ? 0 : q + 1;
      x = top(H[q]);
      if (GR[x] === GR[c] ? x > c : GR[x] === 0) w = q;
      return w === solo ? rest : 0;
    }
    const all = H[0] | H[1] | H[2];
    const h0 = squeeze(H[0], all); const h1 = squeeze(H[1], all); const h2 = squeeze(H[2], all);
    const slot = slotOf(p, h0, h1, h2);
    let lo = 0;
    let hi = rest;
    let known = -1;
    const info = INFO[slot];
    if (info && K0[slot] === h0 && K1[slot] === h1 && K2[slot] === h2 && ((info >>> 1) & 3) === p) {
      lo = (info >>> 3) & 127;
      hi = (info >>> 10) & 127;
      known = (info >>> 17) & 31;
      if (lo >= beta || lo === hi) return lo;
      if (hi <= alpha) return hi;
      if (lo > alpha) alpha = lo;
      if (hi < beta) beta = hi;
    }
    const mine = p === solo;
    const max = mine !== flip;
    const foreign = all & ~H[p];
    const base = ply * 12;
    const hist = max ? 0 : 32;
    let n = 0;
    let prev = -1;
    for (let m = H[p]; m;) {
      const b = top(m);
      m ^= 1 << b;
      if (twin(prev, b, foreign)) { prev = b; continue; }
      prev = b;
      const g = GR[b];
      const free = !(GM[g] & foreign & ~((2 << b) - 1));
      let s = Math.min(30, HISTORY[hist + b] >> 4);
      if (mine) s += free ? 30 + EY[b] + (g === 0 ? trumpFirst : 0) : -EY[b] * 2;
      else {
        const his = GM[g] & H[solo];
        const mate = GM[g] & foreign & ~H[solo];
        if (!his && g && H[solo] & GM[0]) s -= EY[b] * 2;
        else if (free) s += 30 + EY[b];
        else if (mate >>> 0 > his >>> 0) s += 12 + EY[b];
        else s -= EY[b] * 2;
      }
      if (flip && mine) s = -s;
      if (b === known) s = 10000;
      put(base, n++, b, s);
    }
    let best = max ? -1 : 999;
    let bestMove = 0;
    let a = alpha;
    let z = beta;
    const q = p === 2 ? 0 : p + 1;
    if (left >= WIDE && n > 4) n = 4;
    for (let i = 0; i < n; i++) {
      const c = MOVES[base + i];
      H[p] ^= 1 << c;
      const v = secondCard(q, p, c, rest, a, z, left, ply + 1);
      H[p] ^= 1 << c;
      if (max) { if (v > best) { best = v; bestMove = c; } if (v > a) a = v; } else { if (v < best) { best = v; bestMove = c; } if (v < z) z = v; }
      if (a >= z) { HISTORY[hist + c] += left * left; break; }
    }
    if (best <= alpha) hi = best; else if (best >= beta) lo = best; else lo = hi = best;
    K0[slot] = h0; K1[slot] = h1; K2[slot] = h2;
    INFO[slot] = 1 | (p << 1) | (lo << 3) | (hi << 10) | (bestMove << 17);
    return best;
  }

  function secondCard(p, lp, lc, rest, alpha, beta, left, ply) {
    const max = (p === solo) !== flip;
    const g = GR[lc];
    const m0 = H[p] & GM[g] || H[p];
    const q = p === 2 ? 0 : p + 1;
    const foreign = H[lp] | H[q] | (1 << lc);
    const partner = p !== solo && lp !== solo;
    const mateBeats = (H[q] & GM[g] ? H[q] & GM[g] & ~((2 << lc) - 1) : g && H[q] & GM[0]) !== 0;
    const base = ply * 12;
    let n = 0;
    let prev = -1;
    for (let m = m0; m;) {
      const b = top(m);
      m ^= 1 << b;
      if (twin(prev, b, foreign)) { prev = b; continue; }
      prev = b;
      const beats = GR[b] === g ? b > lc : GR[b] === 0;
      let s;
      if (beats) s = q === solo || p === solo ? (GM[GR[b]] & H[q] & ~((2 << b) - 1) ? 10 - EY[b] : 40 + EY[b]) : 40 + EY[b] - (GR[b] !== g ? 8 : 0);
      else if (partner) s = GM[g] & H[q] & ~((2 << lc) - 1) ? -EY[b] : 20 + EY[b] * 2;
      else s = p !== solo && mateBeats ? 20 + EY[b] * 2 : -EY[b] * 2;
      put(base, n++, b, flip ? -s : s);
    }
    if (left >= WIDE && n > 3) n = 3;
    let best = max ? -1 : 999;
    for (let i = 0; i < n; i++) {
      const c = MOVES[base + i];
      const beats = GR[c] === g ? c > lc : GR[c] === 0;
      H[p] ^= 1 << c;
      const v = thirdCard(q, beats ? p : lp, beats ? c : lc, g, EY[lc] + EY[c], 1 << lc | 1 << c, rest, alpha, beta, left, ply + 1);
      H[p] ^= 1 << c;
      if (max) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return best;
  }

  function thirdCard(p, bp, bc, g, onTable, trick, rest, alpha, beta, left, ply) {
    const max = (p === solo) !== flip;
    const m0 = H[p] & GM[g] || H[p];
    const foreign = ((H[0] | H[1] | H[2]) & ~H[p]) | trick;
    const partner = p !== solo && bp !== solo;
    const base = ply * 12;
    let n = 0;
    let prev = -1;
    for (let m = m0; m;) {
      const b = top(m);
      m ^= 1 << b;
      if (twin(prev, b, foreign)) { prev = b; continue; }
      prev = b;
      const beats = GR[b] === GR[bc] ? b > bc : GR[b] === 0;
      let s = beats ? (partner ? EY[b] * 2 - 3 : 30 + EY[b]) : partner ? EY[b] * 2 : -EY[b] * 2;
      if (GR[b] === 0) s -= 4;
      put(base, n++, b, flip ? -s : s);
    }
    if (left >= WIDE && n > 2) n = 2;
    let best = max ? -1 : 999;
    for (let i = 0; i < n; i++) {
      const c = MOVES[base + i];
      const w = (GR[c] === GR[bc] ? c > bc : GR[c] === 0) ? p : bp;
      const gain = onTable + EY[c];
      const add = w === solo ? gain : 0;
      H[p] ^= 1 << c;
      const v = add + (left === 1 ? (w === solo ? rest - gain : 0) : leadCard(w, rest - gain, alpha - add, beta - add, left - 1, ply + 1));
      H[p] ^= 1 << c;
      if (max) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return best;
  }

  /* ---------------- Null: Muss solo einen Stich nehmen? ---------------- */
  const higher = (a, b) => GR[a] === GR[b] && a > b;

  function nullLead(p, left, ply) {
    if (left === 0) return false;
    tick();
    const h0 = H[0]; const h1 = H[1]; const h2 = H[2];
    const slot = slotOf(p, h0, h1, h2);
    const info = INFO[slot];
    if (info && K0[slot] === h0 && K1[slot] === h1 && K2[slot] === h2 && ((info >>> 1) & 3) === p) return (info & 8) !== 0;
    const mine = p === solo;
    const foreign = (h0 | h1 | h2) & ~H[p];
    const base = ply * 12;
    let n = 0;
    let prev = -1;
    for (let m = H[p]; m;) {
      const b = top(m);
      m ^= 1 << b;
      if (prev >= 0 && GR[prev] === GR[b] && !(foreign & ((1 << prev) - 1) & ~((2 << b) - 1))) { prev = b; continue; }
      prev = b;
      const g = GM[GR[b]];
      const s = mine ? (g & foreign & ~((2 << b) - 1) ? 10 : -10) - (b & 7) : (g & H[solo] & ~((2 << b) - 1) ? 20 : 0) + (g & H[solo] ? 5 : -5) - (b & 7);
      put(base, n++, b, s);
    }
    let loses = mine;
    const q = p === 2 ? 0 : p + 1;
    for (let i = 0; i < n; i++) {
      const c = MOVES[base + i];
      H[p] ^= 1 << c;
      const v = nullFollow(q, p, c, GR[c], 2, left, ply + 1);
      H[p] ^= 1 << c;
      if (v !== mine) { loses = !mine; break; }
    }
    K0[slot] = h0; K1[slot] = h1; K2[slot] = h2;
    INFO[slot] = 1 | (p << 1) | (loses ? 8 : 0);
    return loses;
  }

  function nullFollow(p, bp, bc, g, pos, left, ply) {
    const mine = p === solo;
    const m0 = H[p] & GM[g] || H[p];
    const foreign = ((H[0] | H[1] | H[2]) & ~H[p]) | (1 << bc);
    const base = ply * 12;
    let n = 0;
    let prev = -1;
    for (let m = m0; m;) {
      const b = top(m);
      m ^= 1 << b;
      if (prev >= 0 && GR[prev] === GR[b] && !(foreign & ((1 << prev) - 1) & ~((2 << b) - 1))) { prev = b; continue; }
      prev = b;
      const beats = higher(b, bc);
      put(base, n++, b, mine ? (beats ? -20 : 0) + (b & 7) : (beats ? -10 : 0) + (GR[b] === g ? 0 : b & 7));
    }
    for (let i = 0; i < n; i++) {
      const c = MOVES[base + i];
      const beats = higher(c, bc);
      const w = beats ? p : bp;
      H[p] ^= 1 << c;
      let v;
      if (pos === 3) v = w === solo ? true : nullLead(w, left - 1, ply + 1);
      else v = nullFollow(p === 2 ? 0 : p + 1, w, beats ? c : bc, g, 3, left, ply + 1);
      H[p] ^= 1 << c;
      if (v !== mine) return !mine;
    }
    return mine;
  }

  /* ================================================================ */
  /* 2. Blattbewertung                                                 */
  /* ================================================================ */
  // Gewichte aus einigen tausend durchgerechneten Verteilungen (logistische
  // Regression auf den Anteil gewonnener Spiele).
  const SUIT_W = [-16.26, 1.63, 2.29, 1.58, 0.97, 0.65, 1.16, 0.71, 2.42, 0.94, 0.29, 0.0, 1.13, 0.7, 0.49, -0.89];
  const GRAND_W = [-0.04, 1.85, 0.42, -0.03, -0.12, 0.6, 0.23, -0.98, -1.01, -0.67, -1.32, 0.25, -0.33, 0.58, -0.07, 1.03, 1.21, 2.28, 1.21, -0.18, -0.16];
  const NULL_W = [2.02, -1.12, -0.59, -0.49, 0.01, -0.21, 1.64, -0.39, -0.66, 0.35];
  // Mit verdeckten Karten gewinnt der Alleinspieler etwas anders als in der Rechnung mit offenen.
  const CAL = { suit: [0.95, 0.7], grand: [0.4, 0.9], null: [0.5, 0.4] };

  const RI = { 7: 1, 8: 2, 9: 4, Q: 8, K: 16, T: 32, A: 64 };
  const RN = { 7: 1, 8: 2, 9: 4, T: 8, J: 16, Q: 32, K: 64, A: 128 };
  const SI = { C: 0, S: 1, H: 2, D: 3 };
  const POP = Array.from({ length: 256 }, (_, i) => bitCount(i));
  const dot = (w, f) => { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * f[i]; return s; };

  /** Blatt als fünf kleine Masken: vier Farben ohne Buben, dann die Buben (Kreuz 8, Pik 4, Herz 2, Karo 1). */
  function masks(cards) {
    const m = [0, 0, 0, 0, 0];
    for (const c of cards) if (c[1] === 'J') m[4] |= 8 >> SI[c[0]]; else m[SI[c[0]]] |= RI[c[1]];
    return m;
  }

  /** Merkmale fürs Farbspiel: Trumpflänge, Buben, hohe Trümpfe, Asse, Zehnen, Leerfarben, gedrückte Augen. */
  function suitFeatures(m, t, laid, first) {
    const j = m[4];
    const tr = m[t];
    let aces = 0; let tens = 0; let guarded = 0; let blank = 0; let voids = 0; let open = 0;
    for (let s = 0; s < 4; s++) {
      if (s === t) continue;
      const x = m[s];
      if (!x) { voids++; continue; }
      let safe = 0;
      if (x & 64) { aces++; safe = 1; if (x & 32) { tens++; safe = 2; } } else if (x & 32) { if (POP[x] > 1) guarded++; else blank++; }
      if (POP[x] > safe) open++;
    }
    return [1, POP[j] + POP[tr], j >> 3, (j >> 2) & 1, (j >> 1) & 1, j & 1, tr >> 6, (tr >> 5) & 1, aces, tens, guarded, blank, voids, laid / 10, first ? 1 : 0, open];
  }

  /** Merkmale für den Grand: Buben, Asse, Länge hinter dem Ass, schwache Farben, Ausspiel. */
  function grandFeatures(m, laid, first) {
    const j = m[4];
    const nj = POP[j];
    let aces = 0; let tens = 0; let tailLong = 0; let tail = 0; let weakSuits = 0; let weak = 0; let guarded = 0; let blank = 0; let pair = 0; let voids = 0;
    for (let s = 0; s < 4; s++) {
      const x = m[s];
      if (!x) { voids++; continue; }
      const len = POP[x];
      if (x & 64) { aces++; if (x & 32) { tens++; tailLong += len - 2; } else tail += len - 1; } else {
        weakSuits++; weak += len;
        if (x & 32) { if (len > 1) guarded++; else blank++; if (x & 16) pair++; }
      }
    }
    return [1, j >> 3, (j >> 2) & 1, (j >> 1) & 1, j & 1, aces, tens, tailLong, tail, weakSuits, weak, guarded, blank, pair, voids, laid / 10,
      first ? 1 : 0, nj >= 2 ? 1 : 0, nj >= 3 ? 1 : 0, j >> 2 === 3 ? 1 : 0, first ? nj : 0];
  }

  /**
   * Null: Gefährlich sind Karten, unter denen mehr fremde Karten liegen als
   * eigene. 7-9-Bube ist dicht, eine blanke Neun oder 8-Dame nicht.
   */
  const GAPS = Array.from({ length: 256 }, (_, x) => {
    const e = [0, 0, 0, 0];
    let k = 0;
    for (let r = 0; r < 8; r++) {
      if (!(x & (1 << r))) continue;
      e[Math.min(k, 3)] += Math.max(0, r - 2 * k);
      k++;
    }
    return e;
  });
  function nullFeatures(cards, first) {
    const m = [0, 0, 0, 0];
    for (const c of cards) m[SI[c[0]]] |= RN[c[1]];
    const f = [1, 0, 0, 0, 0, 0, 0, 0, 0, first ? 1 : 0];
    for (const x of m) {
      if (!x) { f[5]++; continue; }
      let worst = 0;
      const e = GAPS[x];
      for (let i = 0; i < 4; i++) { f[1 + i] += e[i]; worst = Math.max(worst, e[i]); }
      if (POP[x] === 1 && x > 2) f[6]++;
      if (worst) f[7]++;
      f[8] = Math.max(f[8], worst);
    }
    return f;
  }

  const calibrated = (x, [a, b]) => sigmoid(a + b * x);
  /** Gewinnchance eines fertigen Zehnerblatts. */
  function chance(cards, game, laid, first) {
    if (game === 'N') return calibrated(dot(NULL_W, nullFeatures(cards, first)), CAL.null);
    const m = masks(cards);
    return game === 'G' ? calibrated(dot(GRAND_W, grandFeatures(m, laid, first)), CAL.grand) : calibrated(dot(SUIT_W, suitFeatures(m, SI[game], laid, first)), CAL.suit);
  }

  /** Spitzen mit oder ohne. */
  function run(cards, game) {
    const has = (c) => cards.some((x) => x[0] === c[0] && x[1] === c[1]);
    const order = ['CJ', 'SJ', 'HJ', 'DJ'];
    if (game !== 'G') for (const r of ['A', 'T', 'K', 'Q', '9', '8', '7']) order.push(game + r);
    const first = has(order[0]);
    let n = 1;
    while (n < order.length && has(order[n]) === first) n++;
    return n;
  }

  /** Erwartete Punkte: Gewinn oder Verlust samt Seeger-Fabian. */
  const expected = (p, value, seeger) => p * (value + (seeger ? 50 : 0)) - (1 - p) * (2 * value + (seeger ? 90 : 0));

  /** Die besten Kombinationen aus Spiel und gedrückten Karten für zwölf Karten. */
  function plans(twelve, bid, first, seeger, keep) {
    const out = [];
    for (const game of GAMES) {
      if (game === 'N' && bid > 46) continue;
      if (game !== 'N' && game !== 'G' && twelve.filter((c) => isTrumpIn(c, game)).length < 5) continue;
      const full = game === 'N' ? 23 : BASE[game] * (run(twelve, game) + 1);
      for (const laid of discards(twelve, game)) {
        const p = chance(twelve.filter((c) => c !== laid[0] && c !== laid[1]), game, eyesOf(laid), first);
        const lost = full < bid;
        const value = !lost ? full : game === 'N' ? 46 : BASE[game] * Math.ceil(bid / BASE[game]);
        out.push({ game, laid, p, value, lost: lost && game !== 'N', ev: outlook({ game, p, value: full }, bid, seeger) });
      }
    }
    return out.sort((a, b) => b.ev - a.ev).slice(0, keep);
  }

  const DECK = SUITS.flatMap((s) => ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].map((r) => `${s}${r}.0`));
  const memo = new Map();
  function remember(key, make) {
    if (memo.has(key)) return memo.get(key);
    if (memo.size > 150) memo.clear();
    const v = make();
    memo.set(key, v);
    return v;
  }

  /**
   * Schaut in viele mögliche Skats: Welche Spiele wären dann drin, mit welcher
   * Gewinnchance und welchem Wert? Das Ergebnis gilt für alle Reizwerte.
   */
  function scout(ten, first, tries, rng) {
    return remember(`scout|${tries}|${first}|${ten.join()}`, () => {
      const rest = kit.shuffle(DECK.filter((c) => !ten.includes(c)), rng);
      const out = [];
      const until = Date.now() + 250; // Notbremse für langsame Geräte
      // Paare gleichmäßig streuen, damit jede Karte etwa gleich oft vorkommt
      for (let gap = 1; gap < rest.length && out.length < tries; gap++) {
        for (let i = 0; i < rest.length && out.length < tries; i++) {
          if (out.length >= 12 && Date.now() > until) return out;
          const twelve = ten.concat(rest[i], rest[(i + gap) % rest.length]);
          const list = [];
          for (const game of GAMES) { const x = bestDiscard(twelve, game, first); if (x) list.push(x); }
          out.push(list);
        }
      }
      return out;
    });
  }

  const GAMES = ['C', 'S', 'H', 'D', 'G', 'N'];
  const isTrumpIn = (c, game) => game !== 'N' && (c[1] === 'J' || c[0] === game);

  /** Alle sinnvollen Drückungen für ein Spiel: Trumpf bleibt auf der Hand. */
  function discards(twelve, game) {
    let loose = twelve.filter((c) => !isTrumpIn(c, game));
    if (loose.length < 2) loose = twelve;
    const out = [];
    for (let i = 0; i < loose.length; i++) for (let k = i + 1; k < loose.length; k++) out.push([loose[i], loose[k]]);
    return out;
  }

  function bestDiscard(twelve, game, first) {
    if (game !== 'N' && game !== 'G' && twelve.filter((c) => isTrumpIn(c, game)).length < 5) return null;
    let best = -1;
    for (const laid of discards(twelve, game)) {
      const p = chance(twelve.filter((c) => c !== laid[0] && c !== laid[1]), game, eyesOf(laid), first);
      if (p > best) best = p;
    }
    return { game, p: best, value: game === 'N' ? 23 : BASE[game] * (run(twelve, game) + 1) };
  }

  /** Erwartungswert eines Spiels beim Reizwert bid, auch wenn es überreizt oder nur offen zu halten ist. */
  function outlook({ game, p, value }, bid, seeger) {
    if (game === 'N') return bid <= 23 ? expected(p, 23, seeger) : bid <= 46 ? expected(p * p, 46, seeger) : -1e9;
    if (value >= bid) return expected(p, value, seeger);
    return expected(p * (p > 0.95 ? 0.3 : 0.05), BASE[game] * Math.ceil(bid / BASE[game]), seeger);
  }

  /** Was ist das Blatt beim Reizwert bid wert? Mittel über mögliche Skatkarten. */
  function worth(ten, bid, first, seeger, tries, rng) {
    const list = scout(ten, first, tries, rng);
    let sum = 0;
    for (const games of list) {
      let best = -1e9;
      for (const x of games) { const ev = outlook(x, bid, seeger); if (ev > best) best = ev; }
      sum += best;
    }
    return sum / list.length;
  }

  /** Dasselbe fürs Handspiel: bestes Spiel mit den zehn Karten allein. */
  function worthHand(ten, bid, first, seeger) {
    const rest = DECK.filter((c) => !ten.includes(c));
    let best = { ev: -1e9 };
    for (const game of GAMES) {
      if (game === 'N' && bid > 59) continue;
      const p = chance(ten, game, game === 'N' ? 0 : ((120 - eyesOf(ten)) / 22) * 2, first);
      if (p < 0.4) continue;
      let ev = 0;
      if (game === 'N') { const v = bid <= 35 ? 35 : 59; ev = expected(v === 59 ? p * p : p, v, seeger); }
      else {
        // Der Skat kann die Spitzen verändern
        for (let i = 0; i < rest.length; i++) {
          const v = BASE[game] * (run(ten.concat(rest[i], rest[(i + 7) % rest.length]), game) + 2);
          ev += v >= bid ? expected(p, v, seeger) : expected(p * 0.1, bid, seeger);
        }
        ev /= rest.length;
      }
      if (ev > best.ev) best = { game, p, ev };
    }
    return best;
  }

  /* ================================================================ */
  /* 3. Stichproben                                                    */
  /* ================================================================ */
  const groupOf = (card, game) => (game !== 'N' && (card[1] === 'J' || card[0] === game) ? 'T' : card[0]);

  /** Verteilt die unbekannten Karten zufällig auf zwei Gegner (Rechnung vor dem ersten Stich). */
  function dealTwo(mine, laid, rng) {
    const rest = kit.shuffle(DECK.filter((c) => !mine.includes(c) && !laid.includes(c)), rng);
    return [rest.slice(0, 10), rest.slice(10, 20), rest.slice(20)];
  }

  /**
   * Macht eine Stichprobe glaubwürdiger: Der Alleinspieler hat gereizt, sein
   * Spiel ausgesucht und zwei passende Karten gedrückt. Unter mehreren
   * Verteilungen gewinnt eher die, die dazu passt.
   */
  function likely(sample, seat, rng, tries) {
    let total = 0;
    let chosen = null;
    for (let i = 0; i < tries; i++) {
      const s = sample();
      const { declarer: d, game } = s;
      if (d === null || game === 'R') return s;
      let w = 1;
      if (seat !== d) {
        if (tries > 1 && !s.hand && !s.ann.ouvert) relay(s, d, game, rng);
        const ten = s.played[d].concat(s.hands[d]);
        const p = chance(ten, game, eyesOf(s.skat), false);
        w = 0.02 + p * p;
        if (game !== 'N' && BASE[game] * (run(ten.concat(s.skat), game) + 1 + (s.hand ? 1 : 0)) < s.bid.value) w *= 0.08;
      }
      for (let p = 0; p < 3; p++) if (p !== d && p !== seat) w *= bidWeight(s, p);
      total += w;
      if (rng() * total < w) chosen = s;
    }
    return chosen;
  }

  /** Wählt im Beispielblatt des Alleinspielers die zwei Karten, die er am ehesten gedrückt hätte. */
  function relay(s, d, game, rng) {
    const all = s.hands[d].concat(s.skat);
    const played = s.played[d];
    let best = null;
    let bestScore = -1e9;
    const blocked = (c) => s.voids[d].includes(groupOf(c, game));
    for (let i = 0; i < all.length; i++) {
      for (let k = i + 1; k < all.length; k++) {
        const a = all[i]; const b = all[k];
        if (groupOf(a, game) === 'T' || groupOf(b, game) === 'T') continue;
        let ok = true;
        const hand = [];
        for (const c of all) if (c !== a && c !== b) { if (blocked(c)) { ok = false; break; } hand.push(c); }
        if (!ok) continue;
        const v = chance(played.concat(hand), game, eyesOf([a, b]), false) + rng() * 0.12;
        if (v > bestScore) { bestScore = v; best = [a, b, hand]; }
      }
    }
    if (best) { s.hands[d] = best[2]; s.skat = [best[0], best[1]]; }
  }

  /** Passt das Blatt eines Mitspielers zu seinem Reizen? */
  function bidWeight(s, p) {
    const reached = s.bid.top[p];
    const ten = s.played[p].concat(s.hands[p]);
    let best = 0;
    for (const g of SUITS) best = Math.max(best, chance(ten, g, 8, false));
    return reached ? 0.15 + best : 1.1 - best;
  }

  /* ================================================================ */
  /* 4. Kartenspiel                                                    */
  /* ================================================================ */
  /** Wert einer Karte, wenn alle Blätter in H stehen. */
  function valueOf(seat, c, trick, rest, alpha, beta, left) {
    const next = (seat + 1) % 3;
    let v;
    H[seat] ^= 1 << c;
    if (!trick.length) v = secondCard(next, seat, c, rest, alpha, beta, left, 0);
    else {
      let { p, b } = trick[0];
      const g = GR[b];
      let eyes = 0;
      let bits = 0;
      for (const x of [...trick.slice(1), { p: seat, b: c }]) if (GR[x.b] === GR[b] ? x.b > b : GR[x.b] === 0) { p = x.p; b = x.b; }
      for (const x of trick) { eyes += EY[x.b]; bits |= 1 << x.b; }
      eyes += EY[c];
      if (trick.length === 1) v = thirdCard(next, p, b, g, eyes, bits | (1 << c), rest, alpha, beta, left, 0);
      else {
        const add = p === solo ? eyes : 0;
        v = add + (left === 1 ? 0 : leadCard(p, rest - eyes, alpha - add, beta - add, left - 1, 0));
      }
    }
    H[seat] ^= 1 << c;
    return v;
  }
  function nullValueOf(seat, c, trick, left) {
    const next = (seat + 1) % 3;
    let v;
    H[seat] ^= 1 << c;
    if (!trick.length) v = nullFollow(next, seat, c, GR[c], 2, left, 0);
    else {
      let { p, b } = trick[0];
      const g = GR[b];
      for (const x of [...trick.slice(1), { p: seat, b: c }]) if (higher(x.b, b)) { p = x.p; b = x.b; }
      if (trick.length === 1) v = nullFollow(next, p, b, g, 3, left, 0);
      else v = p === solo ? true : nullLead(p, left - 1, 0);
    }
    H[seat] ^= 1 << c;
    return v;
  }

  // time: Bedenkzeit in ms, samples: höchstens so viele Verteilungen, tries: Auswahl
  // unter so vielen (siehe likely), margin: Augen rund um die Gewinngrenze,
  // lapse: so oft spielt die Figur nach Faustregel statt zu rechnen.
  const LEVELS = {
    2: { time: 120, samples: 3, tries: 1, margin: 4, lapse: 0.3 },
    3: { time: 360, samples: 160, tries: 5, margin: 12, lapse: 0 },
  };

  const SURE = 0.005; // Zuschlag je Auge, das als letzte Karte im Stich schon sicher ist

  function playCard({ seat, legal, sample, rng, level }) {
    const cards = legal.map((a) => a.card);
    const set = LEVELS[level];
    const s0 = sample();
    if (set.lapse && rng() < set.lapse) return simpleCard(s0, seat, cards);
    const { game } = s0;
    const left = s0.hands[seat].length;
    const few = game === 'R';
    const center = few ? seat : s0.declarer;
    prepare(game, center, few, left <= 6);
    const trick = s0.trick.map((x) => ({ p: x.seat, b: bit[x.card[0] + x.card[1]] }));
    const mine = seat === center;
    const sums = new Float64Array(cards.length);
    const bits = cards.map((c) => bit[c[0] + c[1]]);
    const row = new Float64Array(cards.length);
    deadline = Date.now() + set.time;
    let done = 0;
    try {
      for (let n = 0; n < set.samples; n++) {
        const s = likely(sample, seat, rng, set.tries);
        for (let p = 0; p < 3; p++) H[p] = maskOf(s.hands[p]);
        if (game === 'N') {
          for (let i = 0; i < cards.length; i++) row[i] = nullValueOf(seat, bits[i], trick, left) === mine ? 0 : 1;
        } else {
          const rest = eyesOf(s.hands[0]) + eyesOf(s.hands[1]) + eyesOf(s.hands[2]) + eyesOf(s.trick.map((x) => x.card));
          let target;
          if (few) target = Math.max(1, Math.max(...s.eyes.filter((_, p) => p !== seat)) - s.eyes[seat] + (rest >> 2));
          else {
            const now = s.eyes[center] + eyesOf(s.skat);
            let goal = 61;
            if (s.ann.schneider) goal = 90;
            else {
              const v = BASE[game] * (run(s.played[center].concat(s.hands[center], s.skat), game) + 1 + (s.hand ? 1 : 0));
              if (v < s.bid.value) goal = 90;
            }
            if (now >= goal) goal = 90; else if (now + rest < goal) goal = 31;
            target = goal - now;
          }
          for (let i = 0; i < cards.length; i++) {
            const v = valueOf(seat, bits[i], trick, rest, target - 1 - set.margin, target + set.margin, left);
            const win = v >= target ? 1 : 0;
            const eyes = Math.max(-1, Math.min(1, (v - target) / (set.margin + 1)));
            row[i] = (win + 0.2 * eyes) * (mine !== few ? 1 : -1);
          }
        }
        for (let i = 0; i < cards.length; i++) sums[i] += row[i];
        done++;
        if (Date.now() > deadline) break;
      }
    } catch (e) { if (e !== STOP) throw e; }
    if (!done) return simpleCard(s0, seat, cards);
    // Wer mit offenen Karten rechnet, überschätzt, was später noch zu holen ist.
    // Als Letzter im Stich zählen sichere Augen deshalb etwas mehr: So wird geschmiert.
    if (trick.length === 2 && game !== 'N') {
      for (let i = 0; i < cards.length; i++) {
        let { p, b } = trick[0];
        for (const x of [trick[1], { p: seat, b: bits[i] }]) if (GR[x.b] === GR[b] ? x.b > b : GR[x.b] === 0) { p = x.p; b = x.b; }
        const ours = few ? p !== seat : mine === (p === center);
        sums[i] += done * SURE * EY[bits[i]] * (ours ? 1 : -1);
      }
    }
    // Bei Gleichstand entscheidet die Faustregel, danach der Zufall.
    const hint = simpleCard(s0, seat, cards);
    let best = 0;
    for (let i = 1; i < cards.length; i++) {
      const d = sums[i] - sums[best];
      if (d > 1e-9 || (d > -1e-9 && cards[best] !== hint && (cards[i] === hint || rng() < 0.3))) best = i;
    }
    return cards[best];
  }

  /** Faustregeln eines Anfängers. Sieht nur das eigene Blatt und den Tisch. */
  function simpleCard(s, seat, cards) {
    const { game, trick, declarer } = s;
    const nullGame = game === 'N';
    const order = nullGame ? LOW_NULL : LOW;
    const isTrump = (c) => groupOf(c, game) === 'T';
    const rankOf = (c) => (!nullGame && c[1] === 'J' ? 20 + 3 - SI[c[0]] : (isTrump(c) ? 10 : 0) + order.indexOf(c[1]));
    const eye = (c) => EYES[c[1]] || 0;
    const pick = (score) => cards.reduce((a, b) => (score(b) > score(a) ? b : a));
    const alone = seat === declarer;
    const duck = game === 'R' || (nullGame && alone);
    if (!trick.length) {
      if (duck || nullGame) return pick((c) => -rankOf(c));
      if (alone && s.hands[seat].filter(isTrump).length >= 3) return pick((c) => (isTrump(c) ? 100 : 0) + rankOf(c));
      return pick((c) => (c[1] === 'A' && !isTrump(c) ? 100 : 0) - eye(c) - (isTrump(c) ? 20 : 0));
    }
    const lead = groupOf(trick[0].card, game);
    const strength = (c) => { const g = groupOf(c, game); return g === 'T' ? 100 + rankOf(c) : g === lead ? rankOf(c) : -1; };
    let winner = trick[0];
    for (const x of trick) if (strength(x.card) > strength(winner.card)) winner = x;
    const beats = (c) => strength(c) > strength(winner.card);
    if (duck) return pick((c) => (beats(c) ? -50 - rankOf(c) : rankOf(c)));
    if (nullGame) return pick((c) => (beats(c) ? -20 : 0) - rankOf(c));
    const mate = !alone && winner.seat !== declarer;
    const last = trick.length === 2;
    if (mate && (last || strength(winner.card) >= 100)) return pick((c) => (beats(c) ? -30 : 0) + eye(c) - (isTrump(c) ? 8 : 0));
    if (cards.some(beats)) return pick((c) => (beats(c) ? 50 + (last ? eye(c) - (isTrump(c) ? 5 : 0) : rankOf(c) * 0.5) : -eye(c)));
    return pick((c) => -eye(c) * 2 - (isTrump(c) ? 5 : 0) - rankOf(c) * 0.1);
  }

  /* ================================================================ */
  /* 5. Entscheidungen                                                 */
  /* ================================================================ */
  const isFirst = (s, seat) => seat === (s.dealer + 1) % 3;
  /** Ab welchem Erwartungswert wird gereizt? Passen ist auch nicht umsonst: Dann spielt ein anderer. */
  const COURAGE = { 1: 0, 2: -26, 3: -24 };

  const TRIES = { 1: 22, 2: 22, 3: 66 };

  function wantsBid(s, seat, value, level, rng) {
    const ten = s.hands[seat].slice().sort();
    const first = isFirst(s, seat);
    // Laune: Schwächere Spieler schätzen ihr Blatt mal zu gut, mal zu schlecht ein.
    const mood = remember(`mood|${level}|${ten.join()}`, () => (level === 1 ? (rng() - 0.5) * 40 : level === 2 ? (rng() - 0.5) * 60 : 0));
    const w = worth(ten, value, first, s.seeger, TRIES[level], rng);
    const h = level > 1 ? worthHand(ten, value, first, s.seeger).ev : -1e9;
    return Math.max(w, h) + mood > COURAGE[level];
  }

  /** Spielplan nach dem Aufnehmen: Spiel und zwei Karten zum Drücken. */
  function makePlan(s, seat, level, rng) {
    const twelve = s.hands[seat].concat(s.skat).sort();
    return remember(`plan|${level}|${s.bid.value}|${twelve.join()}`, () => {
      const first = isFirst(s, seat);
      const list = plans(twelve, s.bid.value, first, s.seeger, level === 3 ? 7 : 4);
      if (level === 1) return list[rng() < 0.7 ? 0 : rng.int(list.length)];
      if (level === 2) return list[rng() < 0.75 ? 0 : rng.int(Math.min(3, list.length))];
      return check(list, twelve, s, seat, rng, 360);
    });
  }

  /**
   * Das Spiel zu den zehn Karten auf der Hand. Hat ein Mensch gedrückt oder
   * Hand gewählt und die KI springt für ihn ein, wird neu bewertet.
   */
  function announcement(s, seat, level, rng) {
    if (!s.hand) {
      const plan = makePlan(s, seat, level, rng);
      if (plan.laid.every((c) => s.skat.includes(c))) return plan;
    }
    const first = isFirst(s, seat);
    const known = s.hand ? s.hands[seat] : s.hands[seat].concat(s.skat);
    let best = null;
    for (const game of GAMES) {
      if (game === 'N' && s.bid.value > (s.hand ? 59 : 46)) continue;
      const p = chance(s.hands[seat], game, s.hand ? 8 : eyesOf(s.skat), first);
      const ev = outlook({ game, p, value: game === 'N' ? 23 : BASE[game] * (run(known, game) + (s.hand ? 2 : 1)) }, s.bid.value, s.seeger);
      if (!best || ev > best.ev) best = { game, p, ev };
    }
    return best;
  }

  /** Rechnet die besten Pläne gegen zufällige Verteilungen nach. */
  function check(list, twelve, s, seat, rng, time) {
    const lead = (s.dealer + 1) % 3;
    const [a, b] = [(seat + 1) % 3, (seat + 2) % 3];
    const wins = list.map(() => 0);
    const until = Date.now() + time;
    const open = list.map((x) => x.game === 'N' && x.value >= 46);
    let n = 0;
    outer: for (; n < 60; n++) {
      const rest = kit.shuffle(DECK.filter((c) => !twelve.includes(c)), rng);
      const row = [];
      for (const x of list) {
        prepare(x.game, seat);
        H[seat] = maskOf(twelve.filter((c) => !x.laid.includes(c)));
        H[a] = maskOf(rest.slice(0, 10));
        H[b] = maskOf(rest.slice(10));
        const laid = eyesOf(x.laid);
        const goal = (x.lost ? 90 : 61) - laid;
        deadline = until;
        try { row.push(x.game === 'N' ? (nullLead(lead, 10, 0) ? 0 : 1) : leadCard(lead, 120 - laid, goal - 1, goal, 10, 0) >= goal ? 1 : 0); } catch (e) { if (e !== STOP) throw e; break outer; }
      }
      row.forEach((v, i) => { wins[i] += v; });
      if (Date.now() > until) { n++; break; }
    }
    let best = list[0];
    let bestEv = -1e9;
    list.forEach((x, i) => {
      const prior = 8;
      // Überreizt gewinnt nur, wer Schneider spielt, und offen wird Null schwerer.
      const before = x.lost ? x.p * 0.1 : open[i] ? x.p * x.p : x.p;
      let p = (before * prior + wins[i]) / (prior + n);
      if (x.game === 'N' && !open[i]) p = 1 - (1 - p) * 0.75;
      const ev = expected(p, x.value, s.seeger);
      const plan = { ...x, p, ev };
      if (ev > bestEv) { best = plan; bestEv = ev; }
      // Null offen, wenn es auch mit offenen Karten hält
      if (x.game === 'N' && !open[i]) {
        const q = (x.p * 2 + wins[i]) / (2 + n);
        const evOpen = expected(q, 46, s.seeger);
        if (evOpen > bestEv) { best = { ...x, p: q, ev: evOpen, ouvert: true }; bestEv = evOpen; }
      }
    });
    return best;
  }

  /** Hand oder Skat? Liefert den Plan fürs Handspiel oder null. */
  function handPlan(s, seat, level, rng) {
    const ten = s.hands[seat].slice().sort();
    return remember(`hand|${level}|${s.bid.value}|${ten.join()}`, () => {
      if (level === 1) return null;
      const first = isFirst(s, seat);
      const bid = s.bid.value;
      const hand = worthHand(ten, bid, first, s.seeger);
      if (!hand.game) return null;
      const skat = worth(ten, bid, first, s.seeger, TRIES[level], rng);
      if (hand.ev < skat - 15) return null;
      // Nachrechnen: Wie oft reicht es, wie oft sogar bis Schneider?
      const lead = (s.dealer + 1) % 3;
      const until = Date.now() + (level === 3 ? 300 : 100);
      let n = 0; let won = 0; let schneider = 0;
      prepare(hand.game, seat);
      deadline = until;
      try {
        for (; n < 50; n++) {
          const [x, y, sk] = dealTwo(ten, [], rng);
          H[seat] = maskOf(ten); H[(seat + 1) % 3] = maskOf(x); H[(seat + 2) % 3] = maskOf(y);
          const laid = eyesOf(sk);
          if (hand.game === 'N') { if (!nullLead(lead, 10, 0)) won++; continue; }
          const ok = leadCard(lead, 120 - laid, 60 - laid, 61 - laid, 10, 0) >= 61 - laid;
          if (ok) { won++; if (leadCard(lead, 120 - laid, 89 - laid, 90 - laid, 10, 0) >= 90 - laid) schneider++; }
        }
      } catch (e) { if (e !== STOP) throw e; }
      if (n < 5) return hand.ev > skat ? { game: hand.game } : null;
      const p = (hand.p * 6 + won) / (6 + n);
      const value = hand.game === 'N' ? 35 : BASE[hand.game] * (run(ten, hand.game) + 2);
      if (expected(p, Math.max(value, bid), s.seeger) < skat) return null;
      const q = schneider / n;
      return { game: hand.game, schneider: hand.game !== 'N' && q > 0.93, ouvert: hand.game === 'N' && won === n && n >= 20 };
    });
  }

  /** Wie oft gewinnt der Alleinspieler? Für Kontra und Re. */
  function soloChance({ sample, seat, rng, level }) {
    const s0 = sample();
    prepare(s0.game, s0.declarer);
    deadline = Date.now() + (level === 3 ? 340 : 120);
    let n = 0;
    let won = 0;
    try {
      for (; n < (level === 3 ? 60 : 24); n++) {
        const s = likely(sample, seat, rng, level === 3 ? 4 : 2);
        for (let p = 0; p < 3; p++) H[p] = maskOf(s.hands[p]);
        const lead = (s.dealer + 1) % 3;
        const goal = (s.ann.schneider ? 90 : 61) - eyesOf(s.skat);
        if (s.game === 'N' ? !nullLead(lead, 10, 0) : leadCard(lead, 120 - eyesOf(s.skat), goal - 1, goal, 10, 0) >= goal) won++;
      }
    } catch (e) { if (e !== STOP) throw e; }
    if (!n) return 0.7;
    const p = (won + 0.5) / (n + 1);
    return calibrated(Math.log(p / (1 - p)), CAL.suit);
  }

  function choose(input) {
    const { legal, seat, rng, sample } = input;
    const level = input.level === 1 || input.level === 3 ? input.level : 2;
    const s = sample();
    const has = (id) => legal.some((a) => a.id === id);
    const verb = (a) => a.id.split(':')[0];

    switch (s.phase) {
      case 'reizen': {
        const next = legal.find((a) => verb(a) === 'bid' || verb(a) === 'hold');
        if (!next) return 'pass';
        return wantsBid(s, seat, Number(next.id.split(':')[1]), level, rng) ? next.id : 'pass';
      }
      case 'skat':
        return handPlan(s, seat, level, rng) ? 'handspiel' : 'skat';
      case 'druecken': {
        // Liegen schon zwei Karten bereit, bleibt es dabei (auch wenn ein Mensch sie gewählt hat).
        if (s.pick.length === 2) return 'druecken';
        return `wahl:${makePlan(s, seat, level, rng).laid.find((c) => !s.pick.includes(c))}`;
      }
      case 'ansage': {
        const plan = (s.hand && handPlan(s, seat, level, rng)) || announcement(s, seat, level, rng);
        const { draft } = s;
        if (draft.game !== plan.game) return has(`spiel:${plan.game}`) ? `spiel:${plan.game}` : draft.game ? 'ansagen' : 'spiel:G';
        for (const extra of ['ouvert', 'schwarz', 'schneider']) if (!!plan[extra] !== draft[extra] && has(`zusatz:${extra}`)) return `zusatz:${extra}`;
        return 'ansagen';
      }
      case 'kontra':
        if (level === 1) return rng() < 0.05 ? 'kontra' : 'weiter';
        return soloChance({ ...input, level }) < (level === 3 ? 0.42 : 0.33) ? 'kontra' : 'weiter';
      case 're':
        if (level === 1) return 'weiter';
        return soloChance({ ...input, level }) > 0.85 ? 're' : 'weiter';
      default: {
        if (level > 1) return `play:${playCard({ seat, legal, sample, rng, level })}`;
        if (rng() < 0.18) return rng.pick(legal).id;
        return `play:${simpleCard(s, seat, legal.map((a) => a.card))}`;
      }
    }
  }

  return {
    choose(input) {
      const s = input.sample();
      if (!s.sits) return choose(input);
      return choose({ ...input, seat: s.sits.indexOf(input.seat), sample: () => input.sample().inner });   // zu viert: siehe game.js
    },
  };
};
