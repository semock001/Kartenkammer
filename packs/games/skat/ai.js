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
 * Für die Hausregeln kommen dazu: Probepartien nach Faustregeln (Schieben im
 * Ramsch), eine Suche nach der besten Kartenverteilung (Revolution) und eine
 * Rechnung, ob ein Spiel noch zu drehen ist (Schenken).
 *
 * Die KI liest ausschließlich ihr eigenes Blatt und öffentliche Angaben. Alles
 * andere in einer Stichprobe ist ausgewürfelt.
 */
export default (kit) => {
  /** Uhr für alle Zeitgrenzen. Mit der Stellschraube fix steht sie still: Dann zählen feste Stückzahlen, und gleiche Lagen ergeben gleiche Züge (Tests, Messungen). */
  // TAPE-ANFANG (nur zum Lernen, kommt vor der Übergabe wieder heraus)
  const tape = []; const record = (x) => { tape.push(x); if (tape.length >= 50) { process.getBuiltinModule('fs').writeSync(2, `DATA ${tape.join('|')}\n`); tape.length = 0; } }; const sign = (n) => String.fromCharCode(65 + n);
  // TAPE-ENDE
  let frozen = false; const clock = () => (frozen ? 0 : performance.now());
  /** Stufe 4 bekommt ihre Bedenkzeit vom Tisch, und die kann kürzer sein als die Zeiten von Stufe 3, die sie mitbenutzt. */
  let cap = 0; const most = (ms) => (cap ? Math.min(ms, cap * 0.6) : ms);
  function freeze(rng, what) { frozen = true; let h = 2166136261; const text = JSON.stringify(what); for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); rng.state = h; }
  const SUITS = ['C', 'S', 'H', 'D'];
  const BASE = { C: 12, S: 11, H: 10, D: 9, G: 24 };
  // Die Hausregeln des Tisches, an dem gerade gedacht wird. choose() setzt sie vor jedem Zug, BASE.G gleich mit.
  let RULES = {};
  let NV = [23, 35, 46, 59];              // Nullwerte: mit Skat, Hand, ouvert, ouvert Hand
  let POT = 0;                            // so viel liegt im Pott und lockt zum Grand
  let table = '';
  function useRules(s) {
    RULES = s.rules || {};
    BASE.G = RULES.grand20 ? 20 : 24;
    NV = RULES.oldNulls ? [20, 30, 40, 60] : [23, 35, 46, 59];
    POT = RULES.pott ? s.pot || 0 : 0;
    table = `${BASE.G}${s.seeger ? 1 : 0}${RULES.handEinfach ? 1 : 0}${RULES.revolution ? 1 : 0}${RULES.spitze ? 1 : 0}${RULES.oldNulls ? 1 : 0}${RULES.pott || 0}/${POT}${RULES.jacksToo ? 1 : 0}${RULES.lowTen ? 1 : 0}`;
  }
  /** Im Ramsch kann die Zehn nach Hausregel so tief stehen wie beim Null. */
  const LOW_TEN = ['7', '8', '9', 'T', 'Q', 'K', 'A'];
  const orderOf = (game) => (game === 'R' && RULES.lowTen ? LOW_TEN : LOW);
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
    const order = orderOf(game);
    const key = `${game}${seat}${wantsFew}${exact}${order === LOW}`;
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
    for (const s of SUITS) if (s !== game) { for (const r of order) add(s + r, g); g++; }
    // Buben liegen beim Grand auf Bit 0, sonst auf Bit 7, danach alle 7 Bits eine Farbe.
    shifts.set(BASE[game] && game !== 'G' ? [7, 0, 11, 18, 25] : [0, 4, 11, 18, 25]);
    keep = ~((15 << shifts[0]) | (7 << shifts[1]) | (7 << shifts[2]) | (7 << shifts[3]) | (7 << shifts[4]));
  }
  const maskOf = (list) => { let m = 0; for (const c of list) m |= 1 << bit[c[0] + c[1]]; return m; };

  const tick = () => { if ((++nodes & 1023) === 0 && clock() > deadline) throw STOP; };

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
  const nullMasks = (cards) => { const m = [0, 0, 0, 0]; for (const c of cards) m[SI[c[0]]] |= RN[c[1]]; return m; };
  /** Dicht: In keiner Farbe liegen unter einer eigenen Karte mehr fremde als eigene. Dagegen hilft keine Verteilung. */
  const tight = (cards) => nullMasks(cards).every((x) => GAPS[x].every((g) => g === 0));

  function nullFeatures(cards, first) {
    const m = nullMasks(cards);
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

  /** Erwartete Punkte: Gewinn oder Verlust samt Seeger-Fabian. lose: So oft zählt ein verlorenes Spiel. game: Ein Grand gewinnt auch den Pott. */
  const expected = (p, value, seeger, game = '', lose = 2) => p * (value + (seeger ? 50 : 0) + (game === 'G' ? POT : 0)) - (1 - p) * (lose * value + (seeger ? 90 : 0) + (RULES.pott || 0));
  /** Verlorene Handspiele zählen nach alter Regel nur einfach. */
  const expectedHand = (p, value, seeger, game) => expected(p, value, seeger, game, RULES.handEinfach ? 1 : 2);

  /** Die besten Kombinationen aus Spiel und gedrückten Karten für zwölf Karten. */
  function plans(twelve, bid, first, seeger, keep) {
    const out = [];
    for (const game of GAMES) {
      if (game === 'N' && bid > NV[2]) continue;
      if (game !== 'N' && game !== 'G' && twelve.filter((c) => isTrumpIn(c, game)).length < 5) continue;
      const full = game === 'N' ? NV[0] : BASE[game] * (run(twelve, game) + 1);
      for (const laid of discards(twelve, game)) {
        const p = chance(twelve.filter((c) => c !== laid[0] && c !== laid[1]), game, eyesOf(laid), first);
        const lost = full < bid;
        const value = !lost ? full : game === 'N' ? NV[2] : BASE[game] * Math.ceil(bid / BASE[game]);
        out.push({ game, laid, p, value, lost: lost && game !== 'N', ev: outlook({ game, p, value: full }, bid, seeger) });
      }
    }
    return out.sort((a, b) => b.ev - a.ev).slice(0, keep);
  }

  const DECK = SUITS.flatMap((s) => ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].map((r) => `${s}${r}.0`));
  const memo = new Map();
  function remember(name, make) {
    const key = `${table}|${name}`;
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
      const until = clock() + most(250); // Notbremse für langsame Geräte
      // Paare gleichmäßig streuen, damit jede Karte etwa gleich oft vorkommt
      for (let gap = 1; gap < rest.length && out.length < tries; gap++) {
        for (let i = 0; i < rest.length && out.length < tries; i++) {
          if (out.length >= 12 && clock() > until) return out;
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
    return { game, p: best, value: game === 'N' ? NV[0] : BASE[game] * (run(twelve, game) + 1) };
  }

  /** Erwartungswert eines Spiels beim Reizwert bid, auch wenn es überreizt oder nur offen zu halten ist. */
  function outlook({ game, p, value }, bid, seeger) {
    if (game === 'N') return bid <= NV[0] ? expected(p, NV[0], seeger) : bid <= NV[2] ? expected(p * p, NV[2], seeger) : -1e9;
    if (value >= bid) return expected(p, value, seeger, game);
    return expected(p * (p > 0.95 ? 0.3 : 0.05), BASE[game] * Math.ceil(bid / BASE[game]), seeger, game);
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
    // Ein dichtes Nullblatt hält auch dann, wenn die Gegner ihre Karten danach sortieren.
    if (RULES.revolution && bid <= 92 && tight(ten)) best = { game: 'N', revolution: true, p: 0.99, ev: expectedHand(0.99, 92, seeger) };
    for (const game of GAMES) {
      if (game === 'N' && bid > NV[3]) continue;
      const p = chance(ten, game, game === 'N' ? 0 : ((120 - eyesOf(ten)) / 22) * 2, first);
      if (p < 0.4) continue;
      let ev = 0;
      if (game === 'N') { const open = bid > NV[1]; ev = expectedHand(open ? p * p : p, NV[open ? 3 : 1], seeger); }
      else {
        // Der Skat kann die Spitzen verändern
        for (let i = 0; i < rest.length; i++) {
          const v = BASE[game] * (run(ten.concat(rest[i], rest[(i + 7) % rest.length]), game) + 2);
          ev += v >= bid ? expectedHand(p, v, seeger, game) : expectedHand(p * 0.1, bid, seeger, game);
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
      if (!s.forced) for (let p = 0; p < 3; p++) if (p !== d && p !== seat) w *= bidWeight(s, p);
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
        v = add + (left === 1 ? (p === solo ? rest - eyes : 0) : leadCard(p, rest - eyes, alpha - add, beta - add, left - 1, 0));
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

  /**
   * Durchmarsch im Ramsch: Hat bisher einer alles bekommen, zählt auch, ob er den Rest noch holt.
   * Bin ich es selbst und es klappt meistens, wird durchgezogen. Droht es einem anderen, bleiben
   * nur Karten übrig, die es ihm am ehesten verderben.
   */
  function sweepCards(s0, seat, cards, sample, rng) {
    const count = s0.tricks[0] + s0.tricks[1] + s0.tricks[2];
    const who = count ? s0.tricks.indexOf(count) : seat;
    if (who < 0) return cards;
    const hand = s0.hands[seat];
    const jacks = hand.filter((c) => c[1] === 'J').length;
    if (who === seat ? count < 3 && jacks * 2 + hand.filter((c) => c[1] === 'A').length < 8 : count < 4) return cards;
    const left = hand.length;
    prepare('R', who, false, left <= 6);
    const trick = s0.trick.map((x) => ({ p: x.seat, b: bit[x.card[0] + x.card[1]] }));
    const bits = cards.map((c) => bit[c[0] + c[1]]);
    const made = cards.map(() => 0);
    deadline = clock() + most(110);
    let n = 0;
    try {
      for (; n < 40; n++) {
        const s = sample();
        for (let p = 0; p < 3; p++) H[p] = maskOf(s.hands[p]);
        const rest = eyesOf(s.hands.flat()) + eyesOf(s.trick.map((x) => x.card)) + ((RULES.skatTo || 'letzter') === 'letzter' ? eyesOf(s.skat) : 0);
        const row = bits.map((b) => (valueOf(seat, b, trick, rest, rest - 1, rest, left) >= rest ? 1 : 0));
        row.forEach((v, i) => { made[i] += v; });
        if (clock() > deadline) { n++; break; }
      }
    } catch (e) { if (e !== STOP) throw e; }
    if (n < 4) return cards;
    const most = Math.max(...made) / n;
    const least = Math.min(...made) / n;
    if (who === seat) return most >= 0.7 ? [cards[made.indexOf(Math.max(...made))]] : cards;
    return most > 0.3 && most - least > 0.15 ? cards.filter((_, i) => made[i] / n <= least + 0.1) : cards;
  }

  function playCard({ seat, cards: all, sample, rng, level, spent = 0 }) {
    const s0 = sample();
    let cards = spitzeCards(s0, seat, all);
    if (cards.length > 1 && s0.game === 'R' && level === 3 && RULES.sweep !== 'aus') cards = sweepCards(s0, seat, cards, sample, rng);
    if (cards.length === 1) return cards[0];
    // Nach dem Tausch der Revolution kennen die Gegenspieler jede Karte, da genügt eine Rechnung.
    const known = !!s0.swap && seat !== s0.declarer;
    const set = known ? { ...LEVELS[level], samples: 1, tries: 1 } : LEVELS[level];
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
    deadline = clock() + Math.max(40, most(set.time) - spent);   // Was das Schenken gekostet hat, geht hier ab
    let done = 0;
    try {
      for (let n = 0; n < set.samples; n++) {
        const s = likely(sample, seat, rng, set.tries);
        for (let p = 0; p < 3; p++) H[p] = maskOf(s.hands[p]);
        if (game === 'N') {
          for (let i = 0; i < cards.length; i++) row[i] = nullValueOf(seat, bits[i], trick, left) === mine ? 0 : 1;
        } else {
          // Im Ramsch gehört meist auch der Skat dem letzten Stich. Was am Ende übrig ist, bekommt in der Rechnung sein Gewinner.
          const rest = eyesOf(s.hands[0]) + eyesOf(s.hands[1]) + eyesOf(s.hands[2]) + eyesOf(s.trick.map((x) => x.card)) + (few && (RULES.skatTo || 'letzter') === 'letzter' ? eyesOf(s.skat) : 0);
          let target;
          if (few) target = Math.max(1, Math.max(...s.eyes.filter((_, p) => p !== seat)) - s.eyes[seat] + (rest >> 2));
          else {
            const now = s.eyes[center] + eyesOf(s.skat);
            let goal = 61;
            if (s.ann.schneider || s.gift?.must) goal = 90;
            else {
              const v = BASE[game] * (run(s.played[center].concat(s.hands[center], s.skat), game) + 1 + (s.hand ? 1 : 0) + (s.ann.spitze ? 1 : 0));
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
        if (clock() > deadline) break;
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
    // Gegen eine angesagte Spitze ist jeder Trumpf wertvoll, der bis zum letzten Stich übrig bleibt.
    if (s0.ann.spitze && !mine) for (let i = 0; i < cards.length; i++) if (GR[bits[i]] === 0) sums[i] -= done * 0.06;
    // Bei Gleichstand entscheidet die Faustregel, danach der Zufall.
    const hint = simpleCard(s0, seat, cards);
    let best = 0;
    for (let i = 1; i < cards.length; i++) {
      const d = sums[i] - sums[best];
      if (d > 1e-9 || (d > -1e-9 && cards[best] !== hint && (cards[i] === hint || rng() < 0.3))) best = i;
    }
    return cards[best];
  }

  /** Der kleinste Trumpf, der bei angesagter Spitze den letzten Stich holen muss. */
  const lowTrump = (game) => (game === 'G' ? 'DJ.0' : `${game}7.0`);

  /**
   * Angesagte Spitze: Der Alleinspieler hält den kleinsten Trumpf zurück und
   * zieht, sobald er ausspielt, von oben Trumpf, bis die Gegner keinen mehr haben.
   */
  function spitzeCards(s, seat, cards) {
    const { game, declarer, ann } = s;
    if (!ann.spitze || seat !== declarer) return cards;
    const low = lowTrump(game);
    if (!s.hands[seat].includes(low)) return cards;
    const free = cards.filter((c) => c !== low);
    if (!free.length) return cards;
    const others = [(seat + 1) % 3, (seat + 2) % 3].filter((p) => !s.voids[p].includes('T'));
    const gone = s.played.flat().concat(s.hands[seat], s.hand ? [] : s.skat).filter((c) => isTrumpIn(c, game)).length;
    const mine = free.filter((c) => isTrumpIn(c, game));
    if (s.trick.length || !others.length || gone >= (game === 'G' ? 4 : 11) || !mine.length) return free;
    return [mine.reduce((a, b) => (trumpRank(b) > trumpRank(a) ? b : a))];
  }
  const trumpRank = (c) => (c[1] === 'J' ? 20 + 3 - SI[c[0]] : LOW.indexOf(c[1]));

  /** Faustregeln eines Anfängers. Sieht nur das eigene Blatt und den Tisch. */
  function simpleCard(s, seat, cards) {
    const { game, trick, declarer } = s;
    const nullGame = game === 'N';
    const order = nullGame ? LOW_NULL : orderOf(game);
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
  /* 6. Profi: gewichtete Verteilungen                                 */
  /* ================================================================ */
  /*
   * Stufe 4 zieht viele Verteilungen und fragt bei jeder: Hätte der Alleinspieler damit dieses Spiel genannt? Hätten die
   * anderen damit so gereizt und so gespielt? Je besser es passt, desto mehr zählt die Verteilung.
   */
  // Reizen: Chance, mit zehn Karten bis zu einem Wert mitzugehen, gelernt an 4000 Blättern. [bis Reizwert, fest, bestes Farbspiel, Grand, Null, Vorhand]
  const BIDDER = [[20, 4.31, 1.38, 0.01, 0.16, 0.5], [26, 0.06, 1.34, 0.47, -0.51, 0.14], [40, 0.06, 0.36, 1.24, -0.52, -0.16], [999, 0.06, 0.32, 1.85, -0.55, 0.02]];
  const logitOf = (x, [a, b]) => a + b * x;
  function goesTo(ten, value, first) {
    const m = masks(ten); let suit = -9; let i = 0; while (BIDDER[i][0] < value) i++;
    for (let t = 0; t < 4; t++) if (BASE[SUITS[t]] * (run(ten, SUITS[t]) + 1) >= value) suit = Math.max(suit, logitOf(dot(SUIT_W, suitFeatures(m, t, 8, false)), CAL.suit));
    const grand = Math.max(-9, logitOf(dot(GRAND_W, grandFeatures(m, 8, false)), CAL.grand)); const nul = value <= NV[0] ? logitOf(dot(NULL_W, nullFeatures(ten, false)), CAL.null) : -9; const w = BIDDER[i];
    return sigmoid(w[1] + w[2] * suit + w[3] * grand + w[4] * nul + (first ? w[5] : 0));
  }
  /** Wie gut passt das Blatt eines anderen zu dem, was er bisher gereizt hat? */
  function bidFits(s, p, ten) {
    const first = isFirst(s, p); const { top: went, value, said, shy } = s.bid; const soft = (x) => 0.08 + 0.84 * x; const out = said[p]?.what === 'pass';
    if (!went[p]) return out && (shy?.[p] ?? true) ? soft(1 - goesTo(ten, 18, first)) : 1;
    return soft(goesTo(ten, went[p], first)) * (out ? soft(1 - goesTo(ten, Math.max(value, went[p]) + 1, first)) : 1);
  }
  /** Hätte er mit diesem Blatt gerade dieses Spiel genannt? Verglichen wird der Erwartungswert aller Spiele. */
  function gameFits(s, ten, laid, game) {
    const m = masks(ten); const eyes = eyesOf(laid); const twelve = ten.concat(laid); let own = 0; let all = 0;
    for (const g of GAMES) {
      const p = g === 'N' ? calibrated(dot(NULL_W, nullFeatures(ten, false)), CAL.null) : g === 'G' ? calibrated(dot(GRAND_W, grandFeatures(m, eyes, false)), CAL.grand) : calibrated(dot(SUIT_W, suitFeatures(m, SI[g], eyes, false)), CAL.suit);
      const x = Math.exp(Math.max(-400, outlook({ game: g, p, value: g === 'N' ? NV[0] : BASE[g] * (run(twelve, g) + 1 + (s.hand ? 1 : 0)) }, s.bid.value, s.seeger)) / READ.games); all += x; if (g === game) own = x;
    }
    return 0.05 + own / all;
  }

  /** Der bisherige Verlauf als Zahlen. Gilt für die Spielart, die prepare() gerade eingerichtet hat. */
  function storyOf(s) {
    const steps = []; let lead = (s.dealer + 1) % 3; const nul = s.game === 'N';
    for (let t = 0; t < 10; t++) {
      let best = -1; let who = -1; let g = 0; let pot = 0;
      for (let k = 0; k < 3; k++) {
        const p = (lead + k) % 3; const card = s.played[p][t]; if (!card) return steps; const c = bit[card[0] + card[1]];
        steps.push({ p, c, k, g, best, who, pot });
        if (!k) { g = GR[c]; best = c; who = p; } else if (GR[c] === GR[best] ? c > best : !nul && GR[c] === 0) { best = c; who = p; }
        pot += EY[c];
      }
      lead = who;
    }
    return steps;
  }

  /**
   * Wie sehr läge es nahe, in dieser Lage die Karte b zu spielen (in Augen)? Nur mit dem, was der Spieler selbst sieht.
   * h: sein Blatt, gone: was schon gefallen ist, x: der Schritt aus storyOf()
   */
  const READ = { heat: 2.8, doubt: 0.13, games: 15, trump: 3.5, rank: 0.2, ace: 0.6, ten: 2.5, top: 1.6, own: 2.2, away: -1, low: 0.15, third: 0.47 };
  function urge(p, b, h, gone, x, d) {
    const g = GR[b]; const alone = p === d; const over = GM[g] & ~((2 << b) - 1) & ~gone & ~h;
    if (!x.k) {
      if (g === 0) return (alone ? READ.own : READ.away) + (over ? 0 : READ.top) - EY[b] * READ.low;
      return over ? -EY[b] * READ.low : READ.top + EY[b] * 0.3;
    }
    const takes = g === GR[x.best] ? b > x.best : g === 0; const holder = takes ? p : x.who; let ours = alone ? (holder === p ? 1 : 0) : holder === d ? 0 : 1;
    if (x.k === 1) {
      const r = (p + 1) % 3; const foe = alone || r === d; const best = takes ? b : x.best; const beat = GM[GR[best]] & ~((2 << best) - 1) & ~gone & ~h;
      if (foe) { if (ours) ours = beat ? 1 - READ.third : GR[best] ? 0.85 : 1; } else if (!ours) ours = beat ? READ.third : GR[best] ? 0.15 : 0;
    }
    const keep = g === 0 ? READ.trump + READ.rank * (b - 4) : EY[b] === 11 ? READ.ace : EY[b] === 10 ? READ.ten : 0;
    return (x.pot + EY[b]) * (2 * ours - 1) - keep;
  }
  /** Null: Der Alleinspieler wirft die höchste Karte weg, die noch unter dem Stich bleibt. Bei den Gegnern lässt sich wenig schließen. */
  function nullUrge(p, b, h, x, d) {
    if (p !== d) return x.k && x.who === d && GR[b] === x.g ? (b > x.best ? -14 : 0) : 0;
    if (!x.k) return -(b & 7);
    return GR[b] === x.g ? (b > x.best ? -20 : b & 7) : (b & 7) * 0.8;
  }
  const hands = new Int32Array(3);
  /** Logarithmus der Chance, dass alle anderen mit diesen Anfangsblättern (in hands) so gespielt hätten. */
  function playFits(steps, seat, d, nul, laid = 0) {
    let sum = 0; let gone = 0;
    if (GELERNT.length && P.learned && !nul && steps.length) {
      dawn(steps[0].p, laid);
      for (const { p, c } of steps) {
        const n = p === seat ? 0 : gauge(p);
        if (n > 1) { let high = -1e9; for (let i = 0; i < n; i++) if (taste[i] > high) high = taste[i]; let all = 0; let own = 0; for (let i = 0; i < n; i++) { const v = Math.exp((taste[i] - high) / P.read); all += v; if (pickC[i] === c) own = v; } sum += Math.log((1 - READ.doubt) * own / all + READ.doubt / n); }
        lay(p, c);
      }
      return sum;
    }
    for (const x of steps) {
      const { p, c } = x; const h = hands[p];
      if (p !== seat) {
        const can = x.k && h & GM[x.g] || h;
        if (can & (can - 1)) {
          let all = 0; let own = 0; let n = 0;
          for (let m = can; m; m &= m - 1) { const b = top(m & -m); const v = Math.exp((nul ? nullUrge(p, b, h, x, d) : urge(p, b, h, gone, x, d)) / READ.heat); all += v; n++; if (b === c) own = v; }
          sum += Math.log((1 - READ.doubt) * own / all + READ.doubt / n);
        }
      }
      hands[p] = h & ~(1 << c); gone |= 1 << c;
    }
    return sum;
  }

  /* ---------------- Gelernte Spielweise ---------------- */
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle: je Blickwinkel (wem gehört der Stich, wer kommt noch, wie hoch steht die
   * Karte, wie lang ist die Farbe …) eine Zeile. Die Tabelle stammt aus Zehntausenden Lagen, die die Rechnung mit vielen Verteilungen
   * bewertet hat. Sie sagt, wie ein starker Spieler hier wohl gespielt hätte. Nur für Farbspiel und Grand.
   */
  const GELERNT = [0.019149, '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'];
  const NT = 7; let TOP = 0; const room = (n) => { const o = TOP; TOP += n; return o; };
  const L1 = room(18 * 3 * 2 * 4); const L2 = room(2 * 5 * 5 * 5 * 3 * 2); const L3 = room(2 * 5 * 4 * 3 * 2 * 3); const L4 = room(2 * 3 * 6 * 2 * 3 * 2); const L5 = room(3 * 3 * 4 * 3 * 5); const L6 = room(6 * 5 * 4 * 3 * 2); const L7 = room(18 * 4 * 5 * 3);
  const F1 = room(2 * 2 * 4 * 6 * 5 * 2); const F2 = room(18 * 2 * 2 * 4 * 2); const F3 = room(2 * 5 * 4 * 5 * 2 * 2); const F4 = room(6 * 2 * 4 * 5 * 2); const F5 = room(18 * 3 * 4 * 2 * 2); const F6 = room(5 * 2 * 2 * 4 * 6); const F7 = room(6 * 5 * 5 * 3 * 2);
  const V1 = room(3 * 2 * 4 * 6 * 5); const V2 = room(3 * 4 * 6 * 5 * 3); const V3 = room(18 * 3 * 2 * 4 * 2); const V4 = room(3 * 5 * 4 * 5 * 2); const V5 = room(3 * 4 * 5 * 2 * 4); const V6 = room(18 * 3 * 4 * 2); const V7 = room(4 * 6 * 3 * 5 * 3);
  const TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP);
  const pickC = new Uint8Array(12); const rows = new Int32Array(12 * NT); const taste = new Float64Array(12); const EC = [0, 0, 1, 2, 3, 0, 0, 0, 0, 0, 4, 5]; const five = (n) => (n > 4 ? 4 : n > 2 ? 3 : n);
  const cardKind = (b) => { const g = GR[b]; if (g) { const r = b - 4 - 7 * g; return 11 + r; } return shifts[0] ? (b > 6 ? b - 7 : 4 + b) : b; };     // Buben 0 bis 3, Trumpffarbe 4 bis 10, Fehl 11 bis 17
  // Laufende gedachte Partie: Blätter in hands, dazu was alle sehen
  let gone_ = 0; let known_ = 0; let ks = 0; let gs = 0; let bs = 0; let ws = 0; let ps = 0; let turn_ = 0; const none_ = new Uint8Array(3); const led_ = new Uint8Array(5); let lay_ = 0;
  function dawn(first, laid) { gone_ = 0; known_ = laid; ks = 0; ps = 0; turn_ = first; none_.fill(0); led_.fill(0); }
  /** p spielt b. Liefert -1 oder, wenn der Stich voll ist, seine Augen; der Gewinner steht dann in turn_. */
  function lay(p, b) {
    const g = GR[b]; hands[p] &= ~(1 << b); gone_ |= 1 << b;
    if (!ks) { gs = g; bs = b; ws = p; ps = EY[b]; led_[g]++; } else { if (g !== gs) none_[p] |= 1 << gs; ps += EY[b]; if (g === GR[bs] ? b > bs : g === 0) { bs = b; ws = p; } }
    if (++ks < 3) { turn_ = p === 2 ? 0 : p + 1; return -1; } ks = 0; turn_ = ws; return ps;
  }
  /** Alle erlaubten Karten von p mit der Neigung zu jeder. Sieht nur, was p sieht. Liefert die Anzahl. */
  function gauge(p) {
    const h = hands[p]; const can = ks && h & GM[gs] || h; let n = 0; for (let m = can; m;) { const b = 31 - Math.clz32(m); m ^= 1 << b; pickC[n++] = b; } if (n < 2) { taste[0] = 0; return n; }
    const d = solo; const alone = p === d; const role = alone ? 0 : (d - p + 3) % 3; const grand = shifts[0] ? 0 : 1; const all = ALL32 & ~gone_ & ~h & ~(alone ? known_ : 0); const cards = bitCount(h); const phase = cards > 8 ? 0 : cards > 5 ? 1 : cards > 2 ? 2 : 3; const tc = five(bitCount(h & GM[0])); const lt = bitCount(all & GM[0]); const left = lt > 5 ? 3 : lt > 2 ? 2 : lt ? 1 : 0;
    if (!ks) {
      lay_ = 0; const q1 = p === 2 ? 0 : p + 1; const q2 = p === 0 ? 2 : p - 1;
      for (let i = 0; i < n; i++) {
        const b = pickC[i]; const g = GR[b]; const tr = g ? 0 : 1; const c = cardKind(b); const ec = EC[EY[b]]; const hb = five(bitCount(all & GM[g] & ~((2 << b) - 1))); const own = five(bitCount(h & GM[g])); const o = five(bitCount(all & GM[g])); const h3 = hb > 2 ? 2 : hb; const run = led_[g] > 2 ? 2 : led_[g]; let mv = 0; let fv = 0;
        if (!tr) for (const q of [q1, q2]) if (none_[q] >> g & 1) { if (!alone && q !== d) mv = none_[q] & 1 ? 0 : 1; else if (!(none_[q] & 1)) fv++; }
        const k = i * NT; rows[k] = L1 + ((c * 3 + role) * 2 + grand) * 4 + phase; rows[k + 1] = L2 + ((((tr * 5 + hb) * 5 + own) * 5 + o) * 3 + role) * 2 + grand; rows[k + 2] = L3 + ((((tr * 5 + tc) * 4 + left) * 3 + role) * 2 + grand) * 3 + h3; rows[k + 3] = L4 + ((((mv * 3 + fv) * 6 + ec) * 2 + tr) * 3 + role) * 2 + grand;
        rows[k + 4] = L5 + (((run * 3 + h3) * 4 + (own > 3 ? 3 : own ? own - 1 : 0)) * 3 + role) * 5 + tc; rows[k + 5] = L6 + (((ec * 5 + own) * 4 + left) * 3 + role) * 2 + tr; rows[k + 6] = L7 + ((c * 4 + left) * 5 + own) * 3 + role;
      }
    } else {
      const hold = alone ? 0 : ws === d ? 0 : 1; const r = p === 2 ? 0 : p + 1; const after = ks === 2 ? 0 : alone ? 1 : r === d ? 2 : 3; const pt = ps < 4 ? 0 : ps < 8 ? 1 : ps < 12 ? 2 : ps < 18 ? 3 : 4; const trL = gs ? 0 : 1; const bt = five(bitCount(all & GM[GR[bs]] & ~((2 << bs) - 1)));
      if (h & GM[gs]) {
        lay_ = 1; let hw = -1; let lw = -1; let hl = -1; let ll = -1; for (let i = 0; i < n; i++) { const b = pickC[i]; if (GR[b] === GR[bs] ? b > bs : GR[b] === 0) { if (hw < 0) hw = i; lw = i; } else { if (hl < 0) hl = i; ll = i; } }
        for (let i = 0; i < n; i++) {
          const b = pickC[i]; const g = GR[b]; const w = g === GR[bs] ? (b > bs ? 1 : 0) : g ? 0 : 1; const c = cardKind(b); const ec = EC[EY[b]]; const hb = five(bitCount(all & GM[g] & ~((2 << b) - 1))); const own = five(bitCount(h & GM[g])); const line = w ? (i === lw ? 0 : i === hw ? 2 : 1) : i === ll ? 3 : i === hl ? 5 : 4; const k = i * NT;
          rows[k] = F1 + ((((hold * 2 + w) * 4 + after) * 6 + ec) * 5 + pt) * 2 + trL; rows[k + 1] = F2 + (((c * 2 + w) * 2 + hold) * 4 + after) * 2 + grand; rows[k + 2] = F3 + ((((w * 5 + hb) * 4 + after) * 5 + pt) * 2 + hold) * 2 + trL; rows[k + 3] = F4 + (((line * 2 + hold) * 4 + after) * 5 + pt) * 2 + trL;
          rows[k + 4] = F5 + (((c * 3 + role) * 4 + phase) * 2 + w) * 2 + grand; rows[k + 5] = F6 + (((bt * 2 + w) * 2 + hold) * 4 + after) * 6 + ec; rows[k + 6] = F7 + (((line * 5 + own) * 5 + tc) * 3 + role) * 2 + grand;
        }
      } else {
        lay_ = 2;
        for (let i = 0; i < n; i++) {
          const b = pickC[i]; const g = GR[b]; const type = g ? 2 : GR[bs] === 0 && b < bs ? 1 : 0; const c = cardKind(b); const ec = EC[EY[b]]; const hb = five(bitCount(all & GM[g] & ~((2 << b) - 1))); const own = bitCount(h & GM[g]); const len = own > 3 ? 3 : own - 1; const o = bitCount(all & GM[g]); const o4 = o > 4 ? 3 : o > 2 ? 2 : o ? 1 : 0; const k = i * NT;
          rows[k] = V1 + (((type * 2 + hold) * 4 + after) * 6 + ec) * 5 + pt; rows[k + 1] = V2 + (((type * 4 + len) * 6 + ec) * 5 + tc) * 3 + role; rows[k + 2] = V3 + (((c * 3 + type) * 2 + hold) * 4 + after) * 2 + grand; rows[k + 3] = V4 + (((type * 5 + hb) * 4 + after) * 5 + pt) * 2 + hold;
          rows[k + 4] = V5 + (((type * 4 + o4) * 5 + tc) * 2 + (ks - 1)) * 4 + phase; rows[k + 5] = V6 + ((c * 3 + role) * 4 + phase) * 2 + grand; rows[k + 6] = V7 + (((len * 6 + ec) * 3 + type) * 5 + hb) * 3 + role;
        }
      }
    }
    for (let i = 0, k = 0; i < n; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[rows[k++]]; taste[i] = v; } return n;
  }
  const ALL32 = -1;

  /** Zieht Verteilungen und gewichtet sie. Gleiche Verteilungen werden zusammengelegt. Liefert [{ h: [a, b, c], skat, s, w }], die wahrscheinlichsten zuerst. */
  function imagine(sample, seat, s0, steps, count, rng, until) {
    const { game, declarer: d } = s0; const nul = game === 'N'; const past = s0.played.map(maskOf); const found = new Map(); let high = -1e9;
    const known = [0, 1, 2].map((p) => p === seat); const plain = game === 'R' || d === null;
    for (let i = 0; i < count; i++) {
      if ((i & 15) === 15 && clock() > until) break;
      const s = sample(); if (!plain && seat !== d && !s.hand && !s.ann.ouvert) relay(s, d, game, rng);
      const h = [maskOf(s.hands[0]), maskOf(s.hands[1]), maskOf(s.hands[2])]; const key = `${h[0]},${h[1]},${h[2]}`; const old = found.get(key); if (old) { old.n++; continue; }
      let w = 0;
      if (!plain) {
        for (let p = 0; p < 3; p++) if (!known[p] && p !== d && !s0.forced) w += Math.log(bidFits(s, p, s.played[p].concat(s.hands[p])));
        if (seat !== d) w += Math.log(gameFits(s, s.played[d].concat(s.hands[d]), s.skat, game));
      }
      for (let p = 0; p < 3; p++) hands[p] = h[p] | past[p];
      w += playFits(steps, seat, d, nul, maskOf(s.skat));
      if (w > high) high = w; found.set(key, { h, s, w, n: 1 });
    }
    const out = [...found.values()]; for (const x of out) x.w = Math.exp(x.w - high) * x.n; return out.sort((a, b) => b.w - a.w);
  }

  /* ---------------- Kartenspiel ---------------- */
  /*
   * Stufe 3 rechnet jede Verteilung mit offenen Karten bis zum Schluss und tut dabei so, als wüsste sie schon beim nächsten
   * eigenen Zug, welche es ist. Hier bleibt dieser nächste Zug (in den letzten Stichen jeder weitere) noch blind: Verteilungen,
   * die bis dahin gleich aussehen, müssen dieselbe Karte bekommen.
   */
  let goalOf_ = 0; let slack = 12;      // Augen, ab denen gewonnen ist, und wie weit daneben noch gezählt wird
  const worthOf = (v, target) => (v >= target ? 1 : 0) + 0.2 * Math.max(-1, Math.min(1, (v - target) / (slack + 1)));
  /** Augen für den Alleinspieler ab hier, wenn alle alles sehen. trick: was schon liegt, p: wer dran ist. */
  function openValue(p, trick, rest, alpha, beta, left) {
    if (left === 0) return 0; if (!trick.length) return leadCard(p, rest, alpha, beta, left, 0);
    const g = GR[trick[0].b]; const max = p === solo; const can = H[p] & GM[g] || H[p]; let best = max ? -1 : 999; const foreign = ((H[0] | H[1] | H[2]) & ~H[p]) | trick.reduce((m, x) => m | 1 << x.b, 0); let prev = -1;
    for (let m = can; m;) {
      const b = top(m); m ^= 1 << b; if (twin(prev, b, foreign)) { prev = b; continue; } prev = b;
      const v = valueOf(p, b, trick, rest, alpha, beta, left); if (max ? v > best : v < best) best = v; if (max) { if (v > alpha) alpha = v; } else if (v < beta) beta = v; if (alpha >= beta) break;
    }
    return best;
  }
  /** Null: Muss der Alleinspieler ab hier noch einen Stich nehmen? */
  function openNull(p, trick, left) {
    if (left === 0) return false; if (!trick.length) return nullLead(p, left, 0);
    const mine = p === solo; const can = H[p] & GM[GR[trick[0].b]] || H[p]; for (let m = can; m; m &= m - 1) if (nullValueOf(p, top(m & -m), trick, left) !== mine) return !mine; return mine;
  }

  /** Eine Lage je Verteilung: Blätter, Stich, wer dran ist, was der Alleinspieler seit Beginn der Rechnung geholt hat. */
  const stage = (h, trick, turn, got, rest, left, target, w, key) => ({ h, trick, turn, got, rest, left, target, w, key });
  function put_(x) { H[0] = x.h[0]; H[1] = x.h[1]; H[2] = x.h[2]; }
  /** Dieselbe Lage, nachdem der Sitz am Zug b gespielt hat. note: Haben die anderen (nicht ich) gespielt, unterscheidet das die Lagen. */
  function step(x, b, note, nul) {
    const h = x.h.slice(); h[x.turn] &= ~(1 << b); const trick = x.trick.concat({ p: x.turn, b }); const key = note ? `${x.key}.${b}` : x.key;
    if (trick.length < 3) return stage(h, trick, (x.turn + 1) % 3, x.got, x.rest, x.left, x.target, x.w, key);
    let { p, b: high } = trick[0]; let eyes = EY[high]; for (let k = 1; k < 3; k++) { const y = trick[k]; eyes += EY[y.b]; if (nul ? higher(y.b, high) : GR[y.b] === GR[high] ? y.b > high : GR[y.b] === 0) { p = y.p; high = y.b; } }
    return stage(h, [], p, x.got + (nul ? (p === solo ? 1 : 0) : p === solo ? eyes : 0), x.rest - eyes, x.left - 1, x.target, x.w, key);
  }
  const canPlay = (x) => (x.trick.length && x.h[x.turn] & GM[GR[x.trick[0].b]]) || x.h[x.turn];
  /** Wert der Lage, wenn ab hier alle alles sehen. */
  function seen(x, nul) {
    put_(x); if (nul) return x.got || openNull(x.turn, x.trick, x.left) ? 0 : 1;
    const t = x.target - x.got; return worthOf(x.got + (x.left ? openValue(x.turn, x.trick, x.rest, t - 1 - slack, t + slack, x.left) : 0), x.target);
  }
  /** Die Karte, die der Sitz am Zug mit Blick in alle Karten nähme. Bei Gleichstand die naheliegende. */
  function reply(x, nul, d) {
    const can = canPlay(x); if (!(can & (can - 1))) return top(can);
    const mine = x.turn === solo; let best = -1; let high = -1e9; const all = x.h[0] | x.h[1] | x.h[2]; let prev = -1; const foreign = (all & ~x.h[x.turn]) | x.trick.reduce((m, y) => m | 1 << y.b, 0);
    let hold = -1; let pot = 0; let who = -1; for (const y of x.trick) { if (hold < 0 || (nul ? higher(y.b, hold) : GR[y.b] === GR[hold] ? y.b > hold : GR[y.b] === 0)) { hold = y.b; who = y.p; } pot += EY[y.b]; }
    const at = { k: x.trick.length, g: x.trick.length ? GR[x.trick[0].b] : 0, best: hold, who, pot }; const gone = ~all & FULL & ~x.trick.reduce((m, y) => m | 1 << y.b, 0);
    for (let m = can; m;) {
      const b = top(m); m ^= 1 << b; if (prev >= 0 && !EY[prev] && !EY[b] && twin(prev, b, foreign)) { prev = b; continue; } prev = b;
      const v = (mine ? 1 : -1) * seen(step(x, b, false, nul), nul) * 100 + (nul ? nullUrge(x.turn, b, x.h[x.turn], at, d) : urge(x.turn, b, x.h[x.turn], gone, at, d)) * 0.01;
      if (v > high) { high = v; best = b; }
    }
    return best;
  }
  const FULL = -1;
  /** Mittlerer Wert je Karte. list: Lagen, in denen ich dran bin und die für mich gleich aussehen. deep: So viele eigene Züge bleiben noch blind. */
  function blind(list, seat, cards, deep, nul, d, out) {
    const sign = seat === solo ? 1 : -1; let best = -1e9;
    for (let i = 0; i < cards.length; i++) {
      const b = cards[i]; let sum = 0;
      if (deep <= 0 || list.length < 2) for (const x of list) sum += x.w * sign * seen(step(x, b, false, nul), nul);
      else {
        const groups = new Map();
        for (const x of list) {
          let y = step(x, b, false, nul); y.key = ''; while (y.left && y.turn !== seat && !(nul && y.got)) y = step(y, reply(y, nul, d), true, nul);
          if (!y.left || (nul && y.got)) { sum += x.w * sign * (nul ? (y.got ? 0 : 1) : worthOf(y.got, y.target)); continue; }
          const g = groups.get(y.key); if (g) g.push(y); else groups.set(y.key, [y]);
        }
        for (const g of groups.values()) { const can = canPlay(g[0]); const next = []; for (let m = can; m; m &= m - 1) next.push(top(m & -m)); sum += blind(g, seat, next, deep - 1, nul, d, null); }
      }
      if (out) out[i] = sum; if (sum > best) best = sum;
    }
    return best;
  }

  /* ---------------- Suchbaum über alle Verteilungen ---------------- */
  /*
   * In den ersten Stichen reicht die Zeit nur für wenige Dutzend Rechnungen mit offenen Karten, und die trauen allen Hellsicht zu. Hier wächst
   * stattdessen ein Baum, der für alle Verteilungen zugleich gilt: Ein Knoten ist ein Verlauf, den jeder am Tisch sieht. Den Rest der Partie
   * spielen alle nach der gelernten Spielweise, die letzten tail Karten je Hand werden genau ausgerechnet.
   */
  const NODES = 1 << 15; let kid = null; let seen_; let won_; let sum_; let made = 1; const path = new Int32Array(32); const mover = new Uint8Array(32); const wish = new Float64Array(12);
  let seed_ = 1; const roll = () => { seed_ = (Math.imul(seed_, 1664525) + 1013904223) | 0; return (seed_ >>> 0) / 4294967296; };
  function pickWise(p, luck) {
    const n = gauge(p); if (n < 2) return pickC[0]; let high = taste[0]; for (let i = 1; i < n; i++) if (taste[i] > high) high = taste[i]; let all = 0; for (let i = 0; i < n; i++) all += taste[i] = Math.exp((taste[i] - high) / luck); let x = roll() * all; for (let i = 0; i < n; i++) { x -= taste[i]; if (x < 0) return pickC[i]; } return pickC[0];
  }
  /** Liefert je Karte in bits [Besuche, Mittel]. lots: gewichtete Lagen wie in proCard. */
  function tree(lots, steps, first, seat, bits, until, rng) {
    if (!kid) { kid = new Int32Array(NODES * 32); seen_ = new Int32Array(NODES); won_ = new Float64Array(NODES); sum_ = new Float64Array(NODES); } kid.fill(0, 0, made * 32); seen_.fill(0, 0, made); won_.fill(0, 0, made); sum_.fill(0, 0, made); made = 1; seed_ = (rng() * 2 ** 32) | 0;
    hands.fill(-1); dawn(first, 0); for (const x of steps) lay(x.p, x.c); const at = [gone_, ks, gs, bs, ws, ps, turn_]; const none0 = none_.slice(); const led0 = led_.slice();
    // Ziehen mit Gewicht, gleichmäßig gestaffelt
    let all = 0; for (const x of lots) all += x.w; const order = []; const each = all / 400; let c = 0; let y = rng() * each; for (const x of lots) { c += x.w; while (y < c && order.length < 400) { order.push(x); y += each; } } kit.shuffle(order, rng);
    let only = 0; for (const b of bits) only |= 1 << b; let k = 0; const { c: wide, warm, luck, tail, fresh } = P;
    for (; P.fix ? k < P.fix * 4000 : (k & 15) !== 15 || clock() < until; k++) {
      const w = order[k % order.length]; hands[0] = w.h[0]; hands[1] = w.h[1]; hands[2] = w.h[2]; [gone_, ks, gs, bs, ws, ps, turn_] = at; none_.set(none0); led_.set(led0); known_ = w.laid; let got = 0; let rest = w.rest; let left = w.left; let node = 0; let depth = 0; let grown = false;
      while (left && !(grown && ks === 0 && left <= tail)) {
        const p = turn_; let b;
        if (grown) b = pickWise(p, luck); else {
          const n = gauge(p); let pick = 0;
          if (n > 1) {
            let high = -1e9; for (let i = 0; i < n; i++) if (taste[i] > high) high = taste[i]; let sum = 0; let visits = 0; for (let i = 0; i < n; i++) { const q = kid[node * 32 + pickC[i]]; wish[i] = node || only >>> pickC[i] & 1 ? Math.exp((taste[i] - high) / warm) : 0; sum += wish[i]; if (q) visits += seen_[q]; }
            const root = Math.sqrt(visits + 1); const mean = (p === solo ? 1 : -1) * sum_[node] / Math.max(1, seen_[node]) - fresh; let score = -1e9;
            for (let i = 0; i < n; i++) { if (!node && !(only >>> pickC[i] & 1)) continue; const q = kid[node * 32 + pickC[i]]; const m = q ? seen_[q] : 0; const v = (m ? won_[q] / m : mean) + wide * (0.9 * wish[i] / sum + 0.1 / n) * root / (1 + m); if (v > score) { score = v; pick = i; } }
          }
          b = pickC[pick]; const place = node * 32 + b; let q = kid[place]; if (!q) { if (made >= NODES - 1) grown = true; else { q = kid[place] = made++; grown = true; } } if (q) { path[depth] = q; mover[depth++] = p; node = q; }
        }
        const e = lay(p, b); if (e >= 0) { left--; rest -= e; if (turn_ === solo) got += e; }
      }
      if (left) { H[0] = hands[0]; H[1] = hands[1]; H[2] = hands[2]; const t = w.target - got; got += leadCard(turn_, rest, t - 1 - slack, t + slack, left, 0); }
      const v = worthOf(got, w.target); seen_[0]++; sum_[0] += v; for (let i = 0; i < depth; i++) { const q = path[i]; seen_[q]++; sum_[q] += v; won_[q] += mover[i] === solo ? v : -v; }
    }
    globalThis.PROBE?.(`baum${lots[0].left}`, k); return bits.map((b) => { const q = kid[b]; return q ? [seen_[q], won_[q] / seen_[q]] : [0, 0]; });
  }
  const PRO = { look: 1, courage: -36, alone: -30, tries: 90, shy: 0.16, foe: 0.25, plans: 9, prior: 8, bids: true, learned: true, read: 1.3, tree: 99, c: 0.5, warm: 1.5, luck: 0.7, tail: 3, fresh: 0.05 };
  let P = PRO;
  function proCard({ seat, cards: all, sample, rng, ms }) {
    const from = clock(); const until = from + ms; const s0 = sample(); const cards = spitzeCards(s0, seat, all); if (cards.length === 1) return cards[0];
    const { game, declarer: d } = s0; const nul = game === 'N'; const left = s0.hands[seat].length; prepare(game, d, false, left <= 6);
    const known = !!s0.swap && seat !== d; const bits = cards.map((c) => bit[c[0] + c[1]]); const trick = s0.trick.map((x) => ({ p: x.seat, b: bit[x.card[0] + x.card[1]] }));
    const tries = known ? 1 : Math.ceil((left >= 9 ? 240 : left >= 7 ? 500 : 900) * (P.fix || 1)); let worlds;
    if (P.plain) { worlds = []; for (let i = 0; i < 160; i++) { const s = likely(sample, seat, rng, 5); worlds.push({ h: s.hands.map(maskOf), s, w: 1 }); if (clock() > from + ms * 0.3) break; } } else worlds = imagine(sample, seat, s0, storyOf(s0), tries, rng, from + ms * 0.35);
    const lots = worlds.map((x) => {
      const { s } = x; const rest = eyesOf(s.hands[0]) + eyesOf(s.hands[1]) + eyesOf(s.hands[2]) + eyesOf(s.trick.map((y) => y.card)); let target = 0;
      if (!nul) {
        const now = s.eyes[d] + eyesOf(s.skat); let goal = 61;
        if (s.ann.schneider || s.gift?.must) goal = 90; else if (BASE[game] * (run(s.played[d].concat(s.hands[d], s.skat), game) + 1 + (s.hand ? 1 : 0) + (s.ann.spitze ? 1 : 0)) < s.bid.value) goal = 90;
        if (now >= goal) goal = 90; else if (now + rest < goal) goal = 31; target = goal - now;
      }
      return stage(x.h, trick, seat, 0, rest, left, target, x.w, '');
    });
    slack = 12; deadline = clock() + Math.max(20, until - clock()); const n = cards.length; const total = new Float64Array(n); let weight = 0; const look = left <= 8 ? P.look : 0;
    if (GELERNT.length && !nul && !known && left >= P.tree && worlds.length > 1) {
      lots.forEach((x, i) => { x.laid = maskOf(worlds[i].s.skat); }); const steps = storyOf(s0);
      try { const found = tree(lots, steps, steps.length ? steps[0].p : seat, seat, bits, until, rng); let best = 0; found.forEach((x, i) => { if (x[0] > found[best][0]) best = i; }); return cards[best]; } catch (e) { if (e !== STOP) throw e; }
    }
    // In Portionen: Jede ist eine gewichtete Auswahl, damit jederzeit Schluss sein darf.
    const part = left >= 9 ? 8 : left >= 7 ? 40 : 120; const parts = Math.max(1, Math.ceil(lots.length / part)); let live = bits.map((_, i) => i); let done = 0; const rows = [];
    try {
      for (let k = 0; k < parts; k++) {
        const some = lots.filter((_, i) => i % parts === k); if (!some.length) break; const row = new Float64Array(live.length); blind(some, seat, live.map((i) => bits[i]), look, nul, d, row);
        let w = 0; for (const x of some) w += x.w; live.forEach((i, j) => { total[i] += row[j]; }); weight += w; done++; rows.push([w, live.slice(), row]);
        if (clock() > until) break;
        if (done >= 3 && live.length > 1) {
          const lead = live.reduce((a, b) => (total[b] > total[a] ? b : a));
          live = live.filter((i) => { if (i === lead) return true; let m = 0; const ds = rows.filter((r) => r[1].includes(i)).map((r) => (r[2][r[1].indexOf(lead)] - r[2][r[1].indexOf(i)]) / r[0]); for (const x of ds) m += x; m /= ds.length; let v = 0; for (const x of ds) v += (x - m) ** 2; return m < 0.02 || m < 2.5 * Math.sqrt(v / (ds.length - 1) / ds.length); });
          for (let i = 0; i < n; i++) if (!live.includes(i)) total[i] = -1e9; if (live.length === 1) break;
        }
      }
    } catch (e) { if (e !== STOP) throw e; }
    if (!done) return playCard({ seat, cards, sample, rng, level: 3, spent: 300 });
    globalThis.PROBE?.(left, seat === d, done * part, clock() - from);
    if (P.tape) { const num = (c) => sign('CSHD'.indexOf(c[0]) * 8 + '789TJQKA'.indexOf(c[1])); const s = lots.length ? worlds[0].s : s0; const list = bits.map((_, i) => { let v = 0; let w = 0; for (const [m, on, row] of rows) { const j = on.indexOf(i); if (j >= 0) { v += row[j]; w += m; } } return `${num(cards[i])}${Math.round(1000 * v / w)}:${rows.filter((r) => r[1].includes(i)).length}`; }); record(`${[seat, game, d, s0.dealer, s0.hand ? 1 : 0, s0.ann.ouvert ? 1 : 0].join()};${[0, 1, 2].map((p) => s.played[p].concat(s.hands[p]).map(num).join('')).join('')}${s.skat.map(num).join('')};${s0.played.map((l) => l.length).join()};${list.join()}`); }
    const mine = seat === d;
    if (trick.length === 2 && !nul) for (let i = 0; i < n; i++) { let { p, b } = trick[0]; for (const x of [trick[1], { p: seat, b: bits[i] }]) if (GR[x.b] === GR[b] ? x.b > b : GR[x.b] === 0) { p = x.p; b = x.b; } total[i] += weight * SURE * EY[bits[i]] * (mine === (p === d) ? 1 : -1); }
    if (s0.ann.spitze && !mine) for (let i = 0; i < n; i++) if (GR[bits[i]] === 0) total[i] -= weight * 0.06;
    const hint = simpleCard(s0, seat, cards); let best = 0;
    for (let i = 1; i < n; i++) { const diff = total[i] - total[best]; if (diff > 1e-9 * weight || (diff > -1e-9 * weight && cards[i] === hint)) best = i; }
    return cards[best];
  }

  /* ---------------- Reizen und Spielwahl ---------------- */
  /**
   * Was das Reizen der anderen für die eigene Gewinnchance heißt (als Zuschlag im Logarithmus, aus Testspielen): Wer schon bei 18
   * gepasst hat, hat selten Trumpf und Asse dagegen, wer mitreizt, eher schon.
   */
  function mood(s, seat) { let x = 0; for (let p = 0; p < 3; p++) if (p !== seat) x += s.bid.top[p] ? -P.foe : s.bid.said[p]?.what === 'pass' ? P.shy : 0; return x; }
  const nudge = (p, x) => (x && p > 0 && p < 1 ? sigmoid(Math.log(p / (1 - p)) + x) : p);
  function bidWell(s, seat, value, rng) {
    const ten = s.hands[seat].slice().sort(); const first = isFirst(s, seat); const x = mood(s, seat); const list = scout(ten, first, P.tries, rng); let sum = 0;
    for (const games of list) { let best = -1e9; for (const g of games) best = Math.max(best, outlook({ ...g, p: nudge(g.p, x) }, value, s.seeger)); sum += best; }
    const worth_ = Math.max(sum / list.length, worthHand(ten, value, first, s.seeger).ev);
    // Haben die beiden anderen gepasst, kostet Passen nichts: Dann wird neu gegeben. Sonst spielt ein anderer, und das ist im Schnitt schlecht für mich.
    return worth_ > (s.bid.stage === 3 && !s.ramsch ? P.alone : P.courage);
  }
  /** Zwei Blätter für die Gegner, die zu ihrem Reizen passen. */
  function dealLikely(s, seat, mine, laid, rng) {
    const [a, b] = [(seat + 1) % 3, (seat + 2) % 3]; let last = null;
    for (let k = 0; k < 12; k++) { last = dealTwo(mine, laid, rng); if (rng() * 0.75 < bidFits(s, a, last[0]) * bidFits(s, b, last[1])) break; } return last;
  }
  /** Drücken und Spiel wählen: Die aussichtsreichsten Pläne an denselben Verteilungen durchrechnen und die schwächeren nach und nach fallen lassen. */
  function planWell(s, seat, rng, ms) {
    const twelve = s.hands[seat].concat(s.skat).sort();
    return remember(`profi|${s.bid.value}|${twelve.join()}`, () => {
      const first = isFirst(s, seat); const x = mood(s, seat); const lead = (s.dealer + 1) % 3; const [a, b] = [(seat + 1) % 3, (seat + 2) % 3]; const until = clock() + ms;
      let list = plans(twelve, s.bid.value, first, s.seeger, P.plans).map((o) => ({ ...o, p: nudge(o.p, x), wins: 0, n: 0, open: o.game === 'N' && o.value >= NV[2] })); const byGame = () => list.sort((o, q) => (o.game < q.game ? -1 : o.game > q.game ? 1 : 0));
      const rate = (o) => {
        // Mit offenen Karten gewinnt der Alleinspieler seltener als am Tisch, je Spielart verschieden (CAL)
        const raw = (o.wins + 0.5) / (o.n + 1); const real = o.game === 'N' ? sigmoid(CAL.null[0] + CAL.null[1] * Math.log(raw / (1 - raw))) : calibrated(Math.log(raw / (1 - raw)), o.game === 'G' ? CAL.grand : CAL.suit); const before = o.lost ? o.p * 0.1 : o.open ? o.p * o.p : o.p; const w = P.prior;
        o.real = (before * w + (o.lost || o.open ? raw : real) * o.n) / (w + o.n); o.ev = expected(o.real, o.value, s.seeger, o.game); return o;
      };
      let n = 0; byGame();
      outer: for (; n < (P.fix ? Math.ceil(P.fix * 160) : 400); n++) {
        const [ha, hb] = dealLikely(s, seat, twelve, [], rng).map((h) => h);
        for (const o of list) {
          prepare(o.game, seat); H[seat] = maskOf(twelve.filter((c) => !o.laid.includes(c))); H[a] = maskOf(ha); H[b] = maskOf(hb); const laid = eyesOf(o.laid); const goal = (o.lost ? 90 : 61) - laid; deadline = until;
          try { if (o.game === 'N' ? !nullLead(lead, 10, 0) : leadCard(lead, 120 - laid, goal - 1, goal, 10, 0) >= goal) o.wins++; } catch (e) { if (e !== STOP) throw e; break outer; } o.n++;
        }
        if (clock() > until) break;
        if (n === 3 || n === 7 || n === 15 || n === 31) { list.forEach(rate); list.sort((o, q) => q.ev - o.ev); list = list.slice(0, Math.max(n < 8 ? 4 : 2, Math.ceil(list.length / 2))).filter((o) => o.ev > list[0].ev - 45); if (list.length < 2) break; byGame(); }
      }
      list.forEach(rate); globalThis.PROBE?.('plan', n); let top_ = list.reduce((o, q) => (q.ev > o.ev ? q : o));
      // Null offen, wenn es auch mit offenen Karten hält
      for (const o of list) if (o.game === 'N' && !o.open) { const q = (o.p * o.p * 4 + o.wins) / (4 + o.n); const ev = expected(q, NV[2], s.seeger); if (ev > top_.ev) top_ = { ...o, p: q, ev, ouvert: true }; }
      return top_;
    });
  }

  /* ================================================================ */
  /* 5. Entscheidungen                                                 */
  /* ================================================================ */
  const isFirst = (s, seat) => seat === (s.dealer + 1) % 3;
  /** Ab welchem Erwartungswert wird gereizt? Passen ist auch nicht umsonst: Dann spielt ein anderer. */
  const COURAGE = { 1: 0, 2: -26, 3: -24 };

  const TRIES = { 1: 22, 2: 22, 3: 66 };

  function wantsBid(s, seat, value, level, rng, pro = false) {
    const ten = s.hands[seat].slice().sort();
    const first = isFirst(s, seat);
    // Laune: Schwächere Spieler schätzen ihr Blatt mal zu gut, mal zu schlecht ein.
    const mood = remember(`mood|${level}|${ten.join()}`, () => (level === 1 ? (rng() - 0.5) * 40 : level === 2 ? (rng() - 0.5) * 60 : 0));
    const w = worth(ten, value, first, s.seeger, pro ? P.tries : TRIES[level], rng);
    const h = level > 1 ? worthHand(ten, value, first, s.seeger).ev : -1e9;
    return Math.max(w, h) + mood > (pro ? P.courage : COURAGE[level]);
  }

  /** Spielplan nach dem Aufnehmen: Spiel und zwei Karten zum Drücken. */
  function makePlan(s, seat, level, rng) {
    if (level > 3) return planWell(s, seat, rng, P.planMs ?? P.ms);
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
      if (game === 'N' && s.bid.value > (s.hand ? (RULES.revolution ? 92 : NV[3]) : NV[2])) continue;
      const p = chance(s.hands[seat], game, s.hand ? 8 : eyesOf(s.skat), first);
      if (game === 'N' && s.hand) { const v = s.bid.value <= NV[1] ? NV[1] : s.bid.value <= NV[3] ? NV[3] : 92; const e = expectedHand(v === NV[1] ? p : p * p, v, s.seeger); if (!best || e > best.ev) best = { game, p, ev: e }; continue; }
      const ev = outlook({ game, p, value: game === 'N' ? NV[0] : BASE[game] * (run(known, game) + (s.hand ? 2 : 1)) }, s.bid.value, s.seeger);
      if (!best || ev > best.ev) best = { game, p, ev };
    }
    return best;
  }

  /** Rechnet die besten Pläne gegen zufällige Verteilungen nach. */
  function check(list, twelve, s, seat, rng, time) {
    const lead = (s.dealer + 1) % 3;
    const [a, b] = [(seat + 1) % 3, (seat + 2) % 3];
    const wins = list.map(() => 0);
    const until = clock() + time;
    const open = list.map((x) => x.game === 'N' && x.value >= NV[2]);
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
      if (clock() > until) { n++; break; }
    }
    let best = list[0];
    let bestEv = -1e9;
    list.forEach((x, i) => {
      const prior = 8;
      // Überreizt gewinnt nur, wer Schneider spielt, und offen wird Null schwerer.
      const before = x.lost ? x.p * 0.1 : open[i] ? x.p * x.p : x.p;
      let p = (before * prior + wins[i]) / (prior + n);
      if (x.game === 'N' && !open[i]) p = 1 - (1 - p) * 0.75;
      const ev = expected(p, x.value, s.seeger, x.game);
      const plan = { ...x, p, ev };
      if (ev > bestEv) { best = plan; bestEv = ev; }
      // Null offen, wenn es auch mit offenen Karten hält
      if (x.game === 'N' && !open[i]) {
        const q = (x.p * 2 + wins[i]) / (2 + n);
        const evOpen = expected(q, NV[2], s.seeger);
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
      if (hand.revolution) return hand.ev < skat ? null : { game: 'N', ouvert: true, revolution: true };
      // Nachrechnen: Wie oft reicht es, wie oft sogar bis Schneider?
      const lead = (s.dealer + 1) % 3;
      const until = clock() + most(level === 3 ? 300 : 100);
      let n = 0; let won = 0; let schneider = 0;
      prepare(hand.game, seat);
      deadline = until;
      try {
        for (; n < (frozen ? Math.ceil(P.fix * 140) : 50); n++) {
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
      const value = hand.game === 'N' ? NV[1] : BASE[hand.game] * (run(ten, hand.game) + 2);
      if (expectedHand(p, Math.max(value, bid), s.seeger, hand.game) < skat) return null;
      const q = schneider / n;
      // Offen hält es immer. Hält es auch, wenn die Gegner danach sortieren? Dann ist es eine Revolution.
      if (hand.game === 'N' && RULES.revolution && level === 3 && won === n && n >= 20 && neverBeaten(s, seat, ten, rng)) return { game: 'N', ouvert: true, revolution: true };
      return { game: hand.game, schneider: hand.game !== 'N' && q > 0.93, ouvert: hand.game === 'N' && won === n && n >= 20 };
    });
  }

  /** Grand Hand statt Ramsch: Reicht das Blatt allein? Liefert den Plan oder null. */
  function grandPlan(s, seat, level, rng) {
    const ten = s.hands[seat].slice().sort();
    return remember(`grand|${level}|${ten.join()}`, () => {
      const first = isFirst(s, seat);
      const guess = chance(ten, 'G', 8, first);
      if (level === 1) return guess > 0.75 ? { game: 'G' } : null;
      if (guess < 0.35) return null;
      const lead = (s.dealer + 1) % 3;
      let n = 0; let won = 0; let schneider = 0;
      prepare('G', seat);
      deadline = clock() + most(level === 3 ? 260 : 100);
      try {
        for (; n < 50; n++) {
          const [x, y, sk] = dealTwo(ten, [], rng);
          H[seat] = maskOf(ten); H[(seat + 1) % 3] = maskOf(x); H[(seat + 2) % 3] = maskOf(y);
          const laid = eyesOf(sk);
          if (leadCard(lead, 120 - laid, 60 - laid, 61 - laid, 10, 0) < 61 - laid) continue;
          won++;
          if (leadCard(lead, 120 - laid, 89 - laid, 90 - laid, 10, 0) >= 90 - laid) schneider++;
        }
      } catch (e) { if (e !== STOP) throw e; }
      const p = (guess * 6 + won) / (6 + n);
      // Wer Buben und Asse hat, verliert auch den Ramsch gern. Ganz umsonst ist Mitspielen also nicht.
      if (expectedHand(p, BASE.G * (run(ten, 'G') + 2), s.seeger, 'G') < -20) return null;
      return { game: 'G', p, schneider: n > 5 && schneider / n > 0.93 };
    });
  }

  /* ---------------- Spitze ---------------- */
  /**
   * Hält der kleinste Trumpf bis zum letzten Stich? Dafür müssen vorher alle
   * fremden Trümpfe fallen. Durchgespielt wird das Trumpfziehen von oben, und
   * jeder verlorene Stich kostet einen weiteren Trumpf, um wieder dranzukommen.
   */
  function spitzeHolds(ten, laid, game, hand, rng, tries) {
    const mine = ten.filter((c) => isTrumpIn(c, game) && c !== lowTrump(game)).map(trumpRank).sort((a, b) => b - a);
    const loose = SUITS.some((x) => x !== game && ten.some((c) => c[0] === x && !isTrumpIn(c, game) && c[1] !== 'A'));
    let ok = 0;
    for (let i = 0; i < tries; i++) {
      const [a, b] = dealTwo(ten, hand ? [] : laid, rng);
      const own = mine.slice();
      const foes = [a, b].map((h) => h.filter((c) => isTrumpIn(c, game)).map(trumpRank).sort((x, y) => x - y));
      while (own.length && foes.some((f) => f.length)) {
        const lead = own.shift();
        let lost = false;
        for (const f of foes) { if (!f.length) continue; if (f[f.length - 1] > lead) { f.pop(); lost = true; } else f.shift(); }
        if (lost) own.pop();
      }
      if (!foes.some((f) => f.length) && own.length >= (loose ? 1 : 0)) ok++;
    }
    return ok / tries;
  }

  /** Eine Stufe mehr lohnt nur, wenn Spiel und Spitze so gut wie sicher sind. */
  function wantsSpitze(s, seat, plan, level, rng) {
    if (level === 1 || !RULES.spitze || plan.game === 'N') return false;
    const ten = s.hands[seat];
    if (!ten.includes(lowTrump(plan.game))) return false;
    return remember(`spitze|${level}|${plan.game}|${ten.slice().sort().join()}`, () => {
      const p = chance(ten, plan.game, s.hand ? 8 : eyesOf(s.skat), isFirst(s, seat));
      if (p < 0.92 || spitzeHolds(ten, s.hand ? [] : s.skat, plan.game, s.hand, rng, level === 3 ? 80 : 20) < (level === 3 ? 0.97 : 0.9)) return false;
      // Das Trumpfziehen kostet Augen. Deshalb muss das Spiel auch mit Reserve noch sicher sein.
      return level === 2 ? p > 0.94 : reachesEasily(s, seat, plan.game, rng, plan.game === 'G' ? 80 : 70);
    });
  }
  /** Kommt das Spiel gegen zufällige Verteilungen fast immer auf so viele Augen? */
  function reachesEasily(s, seat, game, rng, goal) {
    const ten = s.hands[seat];
    const lead = (s.dealer + 1) % 3;
    let n = 0; let made = 0;
    prepare(game, seat);
    deadline = clock() + most(160);
    try {
      for (; n < 40; n++) {
        const [x, y, z] = dealTwo(ten, s.hand ? [] : s.skat, rng);
        H[seat] = maskOf(ten); H[(seat + 1) % 3] = maskOf(x); H[(seat + 2) % 3] = maskOf(y);
        const laid = eyesOf(s.hand ? z : s.skat);
        if (leadCard(lead, 120 - laid, goal - laid - 1, goal - laid, 10, 0) >= goal - laid) made++;
      }
    } catch (e) { if (e !== STOP) throw e; }
    return n >= 5 && made / n >= 0.95;
  }

  /* ---------------- Schieberamsch ---------------- */
  // Wie gefährlich ist ein Blatt im Ramsch? Gewichte aus durchgespielten Runden, höher heißt: verliert öfter.
  const RAMSCH_W = [0.09, 1, 1.07, 0.21, -1.41, 0.25, 0.25, 0.09, -0.67, -0.64, 0.24, 1.87, 0.17];
  function ramschFeatures(cards, first) {
    const m = masks(cards);
    const j = m[4];
    const f = [1, POP[j], j >> 3, (j >> 2) & 1, 0, 0, 0, 0, 0, 0, 0, 0, first ? 1 : 0];
    for (let i = 0; i < 4; i++) {
      const x = m[i];
      if (!x) { f[4]++; continue; }
      const low = POP[x & 7];
      const high = POP[x & 120];
      if (x & 64) f[5]++;
      if (x & 32) f[6]++;
      if (x & 24) f[7] += POP[x & 24];
      f[8] += low;
      if (!low) f[9]++;                                   // nur hohe Karten: Hier bleibt man leicht hängen
      f[10] += Math.max(0, high - low);
      if (POP[x] >= 5) f[11]++;
    }
    return f;
  }
  const danger = (cards, first) => sigmoid(dot(RAMSCH_W, ramschFeatures(cards, first)));

  /** Alle Paare zum Weitergeben, die ungefährlichsten Reste zuerst. Buben bleiben meist auf der Hand. */
  const pushable = (cards) => (RULES.jacksToo ? cards.slice() : cards.filter((c) => c[1] !== 'J'));
  function pushPairs(twelve, first) {
    const loose = pushable(twelve);
    const out = [];
    for (let i = 0; i < loose.length; i++) for (let k = i + 1; k < loose.length; k++) out.push({ laid: [loose[i], loose[k]], risk: danger(twelve.filter((c) => c !== loose[i] && c !== loose[k]), first) });
    return out.sort((a, b) => a.risk - b.risk);
  }

  const SAFE_HAND = 0.2;                                  // So ungefährlich muss ein Blatt sein, damit Mitspieler in Probepartien ungesehen schieben
  /** Eine Probepartie: Alle schieben und spielen nach Faustregeln. Liefert den Abstand zu den anderen beiden. */
  function ramschTrial(game, s, seat, rng) {
    const ctx = { rng, options: {}, emit() {} };
    const act = (who, id) => game.apply(s, who, id, ctx);
    while (s.phase !== 'end') {
      const p = s.turn;
      if (s.phase === 'play') {
        if (s.trick.length === 3) { act(null, 'collect'); continue; }
        const hand = s.hands[p];
        const lead = s.trick.length ? groupOf(s.trick[0].card, 'R') : null;
        const follow = lead ? hand.filter((c) => groupOf(c, 'R') === lead) : hand;
        act(p, `play:${simpleCard(s, p, follow.length ? follow : hand)}`);
      } else if (s.phase === 'schieben') act(p, danger(s.hands[p], isFirst(s, p)) < SAFE_HAND ? 'schieben' : 'aufnehmen');
      else { s.pick = pushPairs(s.hands[p], isFirst(s, p))[0].laid; act(p, 'weitergeben'); }
    }
    const { points } = game.result(s);
    return points[seat] * 1.5 - (points[0] + points[1] + points[2]) / 2;
  }

  /**
   * Aufnehmen oder ungesehen schieben? Und welche zwei Karten gehen weiter?
   * handicap: So viele Punkte muss die zweite Wahl im Schnitt besser sein. Blindes
   * Schieben sieht in Probepartien etwas besser aus, als es gegen gute Spieler ist.
   */
  function pushChoice({ sample, seat, rng, level, game }, ids, start, handicap = 0) {
    const until = clock() + most(level === 3 ? 240 : 80);
    const sums = ids.map(() => 0);
    let n = 0;
    for (; n < (level === 3 ? 120 : 14); n++) {
      const seed = rng.int(1e9);
      const s = sample();
      ids.forEach((id, i) => { const copy = kit.clone(s); start(copy, id); sums[i] += ramschTrial(game, copy, seat, kit.makeRng(seed)); });
      if (clock() > until) break;
    }
    sums[1] -= handicap * (n + 1);
    return ids[sums.indexOf(Math.max(...sums))];
  }

  function wantsBlind(input) {
    const { seat, rng, level, game } = input;
    if (level === 1) return false;
    const ctx = { rng, options: {}, emit() {} };
    return pushChoice(input, ['aufnehmen', 'schieben'], (copy, id) => game.apply(copy, seat, id, ctx), 15) === 'schieben';
  }

  function pushPlan(input, s) {
    const { seat, rng, level, game } = input;
    const twelve = s.hands[seat].slice().sort();
    return remember(`push|${level}|${s.asked}|${s.push.blind.length}|${twelve.join()}`, () => {
      const loose = pushable(twelve);
      if (level === 1) return loose.sort((a, b) => (EYES[b[1]] || 0) - (EYES[a[1]] || 0)).slice(0, 2);
      const list = pushPairs(twelve, isFirst(s, seat));
      if (level === 2) return list[rng() < 0.8 ? 0 : rng.int(3)].laid;
      const ctx = { rng, options: {}, emit() {} };
      return pushChoice(input, list.slice(0, 5), (copy, x) => { copy.pick = x.laid.slice(); game.apply(copy, seat, 'weitergeben', ctx); }).laid;
    });
  }

  /* ---------------- Revolution ---------------- */
  /**
   * Sucht für die Gegenspieler eine Aufteilung ihrer zwanzig Karten, gegen die
   * der Alleinspieler einen Stich nehmen muss. Gut ist meist: Einer sammelt eine
   * schwache Farbe des Alleinspielers, der andere hat sie gar nicht.
   */
  function arrange(s, sure, ms) {
    const d = s.declarer;
    const [a, b] = [(d + 1) % 3, (d + 2) % 3];
    const pool = s.hands[a].concat(s.hands[b]).sort();
    return remember(`tausch|${sure}|${s.dealer}|${s.hands[d].slice().sort().join()}|${pool.join()}|${s.hands[a].slice().sort().join()}`, () => {
      const rng = kit.makeRng(pool.join());
      const lead = (s.dealer + 1) % 3;
      const works = (x, y) => { H[d] = maskOf(s.hands[d]); H[a] = maskOf(x); H[b] = maskOf(y); return nullLead(lead, 10, 0); };
      prepare('N', d);
      deadline = clock() + most(ms);
      try {
        if (sure && works(s.hands[a], s.hands[b])) return null;               // passt schon
        const m = nullMasks(s.hands[d]);
        const weak = SUITS.filter((x) => m[SI[x]] && GAPS[m[SI[x]]].some((g) => g > 0) && pool.some((c) => c[0] === x));
        if (!weak.length) return null;
        for (let n = 0; n < 4000; n++) {
          const g = weak[n % weak.length];
          const suit = kit.shuffle(pool.filter((c) => c[0] === g), rng);
          // Ab und zu behält der andere einzelne Karten der Farbe, damit er hineinspielen kann.
          const stay = rng() < 0.6 ? 0 : 1 + rng.int(2);
          const one = suit.slice(stay);
          const rest = kit.shuffle(pool.filter((c) => !one.includes(c)), rng);
          while (one.length < 10) one.push(rest.pop());
          const [x, y] = rng() < 0.5 ? [one, rest] : [rest, one];
          if (!sure || works(x, y)) return { [a]: x, [b]: y };
        }
      } catch (e) { if (e !== STOP) throw e; }
      return null;
    });
  }

  /** Probiert ein Nullblatt gegen drei zufällige Verteilungen aus, die sich die Gegner jeweils zurechtlegen dürfen. */
  function neverBeaten(s, seat, ten, rng) {
    for (let i = 0; i < 3; i++) {
      const hands = [];
      const [x, y] = dealTwo(ten, [], rng);
      hands[seat] = ten; hands[(seat + 1) % 3] = x; hands[(seat + 2) % 3] = y;
      const trial = { declarer: seat, dealer: s.dealer, hands };
      if (beaten(trial) || arrange(trial, true, 60)) return false;
    }
    return true;
  }

  function swapMove(s, seat, level, rng) {
    if (level === 1 && !s.swap.n && !s.swap.pick && rng() < 0.5) return 'fertig';
    const goal = arrange(s, level > 1, level === 3 ? 280 : 90);
    const want = goal?.[seat];
    if (!want) return s.swap.pick ? `eigene:${s.swap.pick}` : 'fertig';
    const give = s.hands[seat].filter((c) => !want.includes(c));
    if (!give.length) return s.swap.pick ? `eigene:${s.swap.pick}` : 'fertig';
    if (!s.swap.pick) return `eigene:${give[0]}`;
    if (!give.includes(s.swap.pick)) return `eigene:${s.swap.pick}`;
    return `tausch:${want.find((c) => !s.hands[seat].includes(c))}`;
  }

  /* ---------------- Schenken ---------------- */
  /**
   * Wie oft erreicht der Alleinspieler von hier aus goal Augen (beim Null:
   * keinen Stich)? s.gift.back oder s.turn ist am Zug. giveUp bricht ab, sobald
   * eine Verteilung dagegen spricht.
   */
  function outcome({ sample, seat, rng, level }, mover, goal, { ms, tries, giveUp = false }) {
    const s0 = sample();
    const { game, declarer: d } = s0;
    prepare(game, d);
    deadline = clock() + most(ms);
    const trick = s0.trick.map((x) => ({ p: x.seat, b: bit[x.card[0] + x.card[1]] }));
    const lead = s0.trick.length ? groupOf(s0.trick[0].card, game) : null;
    let n = 0;
    let made = 0;
    try {
      for (; n < tries; n++) {
        const s = likely(sample, seat, rng, level === 3 ? 3 : 1);
        for (let p = 0; p < 3; p++) H[p] = maskOf(s.hands[p]);
        const hand = s.hands[mover];
        const follow = lead ? hand.filter((c) => groupOf(c, game) === lead) : hand;
        const cards = (follow.length ? follow : hand).map((c) => bit[c[0] + c[1]]);
        const now = s.eyes[d] + eyesOf(s.skat);
        const rest = eyesOf(s.hands.flat()) + eyesOf(s.trick.map((x) => x.card));
        const reached = (c) => (game === 'N' ? !nullValueOf(mover, c, trick, hand.length) : valueOf(mover, c, trick, rest, goal - now - 1, goal - now, hand.length) >= goal - now);
        const ok = now >= goal && game !== 'N' ? true : mover === d ? cards.some(reached) : cards.every(reached);
        if (ok) made++; else if (giveUp) return 0;
      }
    } catch (e) { if (e !== STOP) throw e; }
    return n ? made / n : null;
  }

  /** Aufgeben lohnt sich, wenn nichts mehr zu holen ist und sogar Schneider droht. */
  function wantsToGive(input, s) {
    const { seat, level, rng } = input;
    if (s.game === 'N' || s.ann.schneider) return false;
    const ours = s.eyes[(s.declarer + 1) % 3] + s.eyes[(s.declarer + 2) % 3];
    if (ours > 30) return false;
    if (level === 1) return s.eyes[s.declarer] >= 61 && rng() < 0.5;
    if (s.eyes[s.declarer] < 25 && ours > 12) return false;                    // Da ist noch alles offen, die Rechnung lohnt nicht
    const least = level === 3 ? 10 : 5;
    return outcome(input, seat, 61, { ms: level === 3 ? 110 : 60, tries: level === 3 ? 24 : least, giveUp: true }) === 1
      && outcome(input, seat, 90, { ms: 50, tries: 8 }) > 0.5;
  }

  /** Einfach gewonnen, aber zu hoch gereizt? Dann hilft ein Geschenk nicht. */
  function giftTooSmall(s, seat) {
    if (s.game === 'N') return false;
    const known = s.played[seat].concat(s.hands[seat], s.hand ? [] : s.skat);
    const steps = run(known, s.game) + 1 + (s.hand ? 1 : 0) + (s.ann.spitze ? 1 : 0);
    return BASE[s.game] * steps < s.bid.value;
  }

  /** Lässt sich diese Revolution kontern? Die Karten des Alleinspielers liegen schon offen. */
  function revolutionHolds({ sample, level }) {
    let holds = 0;
    const tries = level === 3 ? 4 : 2;
    for (let i = 0; i < tries; i++) { const s = sample(); if (tight(s.hands[s.declarer]) || !(arrange(s, true, 80) || beaten(s))) holds++; }
    return holds / tries;
  }
  /** Muss der Alleinspieler schon ohne Tausch einen Stich nehmen? */
  function beaten(s) {
    prepare('N', s.declarer);
    deadline = clock() + most(60);
    for (let p = 0; p < 3; p++) H[p] = maskOf(s.hands[p]);
    try { return nullLead((s.dealer + 1) % 3, 10, 0); } catch (e) { if (e !== STOP) throw e; return false; }
  }

  /** Wie oft gewinnt der Alleinspieler? Für Kontra und Re. */
  function soloChance({ sample, seat, rng, level }) {
    const s0 = sample();
    if (s0.ann.revolution && seat !== s0.declarer) return revolutionHolds({ sample, level });
    prepare(s0.game, s0.declarer);
    deadline = clock() + most(level === 3 ? 340 : 120);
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

  /** Dasselbe mitten im ersten Stich, wenn Kontra bis zur eigenen ersten Karte erlaubt ist. */
  function chanceNow(input, s) {
    if (!RULES.late) return soloChance(input);
    const p = outcome(input, s.phase === 'play' ? input.seat : s.back, s.ann.schneider ? 90 : 61, { ms: input.level === 3 ? 340 : 120, tries: input.level === 3 ? 60 : 24 });
    if (p === null) return 0.7;
    const q = Math.min(0.98, Math.max(0.02, p));
    return calibrated(Math.log(q / (1 - q)), CAL.suit);
  }

  function choose(input) {
    const { legal, seat, rng, sample } = input;
    const level = input.level === 1 || input.level > 2 ? Math.min(3, input.level) : 2; const pro = input.level > 3; if (pro) P = { ...PRO, ms: input.ms ?? 400, ...input.options?.probe?.[input.level] };
    let s = sample(); frozen = false; cap = pro ? P.ms : 0; if (pro && P.fix) { freeze(rng, [seat, legal.map((a) => a.id), s.hands[seat], s.trick, s.played[seat], s.eyes, s.bid, s.pick]); s = sample(); }
    useRules(s);
    const has = (id) => legal.some((a) => a.id === id);
    const verb = (a) => a.id.split(':')[0];

    switch (s.phase) {
      case 'reizen': {
        const next = legal.find((a) => verb(a) === 'bid' || verb(a) === 'hold');
        if (!next) return 'pass';
        const value = Number(next.id.split(':')[1]);
        return (pro && P.bids ? bidWell(s, seat, value, rng) : wantsBid(s, seat, value, level, rng, pro)) ? next.id : 'pass';
      }
      case 'skat':
        return handPlan(s, seat, level, rng) ? 'handspiel' : 'skat';
      case 'druecken': {
        // Liegen schon zwei Karten bereit, bleibt es dabei (auch wenn ein Mensch sie gewählt hat).
        if (s.pick.length === 2) return 'druecken';
        return `wahl:${makePlan(s, seat, pro && P.bids ? 4 : level, rng).laid.find((c) => !s.pick.includes(c))}`;
      }
      case 'ansage': {
        const plan = { ...(s.instead ? grandPlan(s, seat, level, rng) || { game: 'G' } : (s.hand && handPlan(s, seat, level, rng)) || announcement(s, seat, pro && P.bids ? 4 : level, rng)) };
        const { draft } = s;
        plan.spitze = draft.game === plan.game && has('zusatz:spitze') && wantsSpitze(s, seat, plan, level, rng);
        if (draft.game !== plan.game) return has(`spiel:${plan.game}`) ? `spiel:${plan.game}` : draft.game ? 'ansagen' : 'spiel:G';
        for (const extra of ['revolution', 'ouvert', 'schwarz', 'schneider', 'spitze']) if (!!plan[extra] !== !!draft[extra] && has(`zusatz:${extra}`)) return `zusatz:${extra}`;
        return 'ansagen';
      }
      case 'kontra':
        if (level === 1) return rng() < 0.05 ? 'kontra' : 'weiter';
        return soloChance({ ...input, level }) < (level === 3 ? 0.42 : 0.33) ? 'kontra' : 'weiter';
      case 're':
        if (level === 1) return 'weiter';
        return chanceNow({ ...input, level }, s) > 0.85 ? 're' : 'weiter';
      // Wer schon Re gehört hat, braucht bessere Gründe: Der Alleinspieler war sich sicher.
      case 'bock':
        return level > 1 && chanceNow({ ...input, level }, s) < (level === 3 ? 0.18 : 0.12) ? 'bock' : 'weiter';
      case 'hirsch':
        return level > 1 && chanceNow({ ...input, level }, s) > 0.93 ? 'hirsch' : 'weiter';
      case 'grandhand':
        return grandPlan(s, seat, level, rng) ? 'grandhand' : 'mitspielen';
      case 'schieben':
        return wantsBlind({ ...input, level }) ? 'schieben' : 'aufnehmen';
      case 'abgeben': {
        if (s.pick.length === 2) return 'weitergeben';
        return `wahl:${pushPlan({ ...input, level }, s).find((c) => !s.pick.includes(c))}`;
      }
      case 'tausch':
        return swapMove(s, seat, level, rng);
      case 'schenken': {
        if (level === 1) return s.game === 'N' ? 'weiterspielen' : s.eyes[s.declarer] >= 45 ? 'zustimmen' : 'weiterspielen';
        const lost = outcome({ ...input, level }, s.gift.back, 61, { ms: level === 3 ? 200 : 80, tries: level === 3 ? 30 : 8 });
        return lost !== null && lost >= (level === 3 ? 0.92 : 0.85) ? 'zustimmen' : 'weiterspielen';
      }
      case 'geschenk': {
        if (giftTooSmall(s, seat)) return 'ablehnen';
        if (level === 1 || s.eyes[seat] + (s.hand ? 0 : eyesOf(s.skat)) >= 90) return 'annehmen';
        const more = outcome({ ...input, level }, s.gift.back, 90, { ms: level === 3 ? 200 : 80, tries: level === 3 ? 30 : 10 });
        return more !== null && more >= 0.98 ? 'ablehnen' : 'annehmen';
      }
      default: {
        const cards = legal.filter((a) => a.id.startsWith('play:')).map((a) => a.card);
        const start = clock();
        if (has('kontra') && (level === 1 ? rng() < 0.05 : chanceNow({ ...input, level }, s) < (level === 3 ? 0.42 : 0.33))) return 'kontra';
        if (has('schenken') && wantsToGive({ ...input, level }, s)) return 'schenken';
        if (cards.length === 1) return `play:${cards[0]}`;
        if (pro && s.game !== 'R') return `play:${proCard({ seat, cards, sample, rng, ms: Math.max(P.ms * 0.4, P.ms - clock() + start) })}`;
        if (level > 1) return `play:${playCard({ seat, cards, sample, rng, level, spent: clock() - start })}`;
        const mine = spitzeCards(s, seat, cards);
        if (rng() < 0.18) return `play:${rng.pick(mine)}`;
        return `play:${simpleCard(s, seat, mine)}`;
      }
    }
  }

  return {
    top: 4,
    choose(input) {
      const s = input.sample();
      if (!s.sits) return choose(input);
      return choose({ ...input, seat: s.sits.indexOf(input.seat), sample: () => input.sample().inner });   // zu viert: siehe game.js
    },
  };
};
