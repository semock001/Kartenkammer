/*
 * KI für Belote, für alle Spielarten und zwei bis vier Spieler.
 *
 *  1. Rechenkern auf Zahlen: Eine Hand ist eine 32-Bit-Zahl, je Farbe acht Bits, höhere Karten stehen höher.
 *     Weil Bube und Neun nur im Trumpf oben sind, gibt es für jede Trumpfart eine eigene Lage der Karten (tables).
 *  2. Faustregeln (judge): Wem gehört der Stich wohl, wie viele Punkte liegen darin, was ist die Karte später noch wert?
 *     Jeder Spieler weiß dabei nur, was er am echten Tisch auch wüsste.
 *  3. Mögliche Verteilungen (imagine): Verdecktes wird neu gemischt. Was zu Geboten und Ansagen passt, zählt mehr.
 *  4. Vorausrechnung (explore): jede erlaubte Karte in vielen Verteilungen zu Ende spielen, die letzten Stiche genau.
 *     Bewertet wird mit derselben Abrechnung wie im Spiel (game.settle).
 *  5. Profi (Stufe 4): Verteilungen zählen mehr, wenn die gespielten Karten zu ihnen passen. Alle Karten werden in denselben
 *     Verteilungen geprüft, darunter wächst je Karte ein Baum (deep). In den gedachten Runden spielen alle nach einer gelernten
 *     Tabelle (gauge). Vor dem Annehmen rechnet sie auch aus, was das Passen bringt (passing).
 *
 * Alles Wissen stammt aus sample(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  /* ---------------------------------------------------------------- */
  /* Karten als Bits                                                    */
  /* ---------------------------------------------------------------- */
  const SUITS = 'CSHD'; const NATURAL = '789TJQKA'; const TRUMPS = '78QKTA9J'; const PLAIN = '789JQKTA'; const MODES = 'CSHDNA';
  const CODE = {}; const CARD = [];
  for (let c = 0; c < 32; c++) { CARD[c] = `${SUITS[c >> 3]}${NATURAL[c & 7]}.0`; CODE[CARD[c]] = c; }
  const maskOf = (cards) => { let m = 0; for (const id of cards) m |= 1 << CODE[id]; return m; };
  function count(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; }
  const top = (x) => 31 - Math.clz32(x);
  const GM = [0xff, 0xff00, 0xff0000, 0xff000000 | 0];
  const ABOVE = new Int32Array(32); for (let i = 0; i < 32; i++) ABOVE[i] = GM[i >> 3] & (i === 31 ? 0 : -1 << (i + 1));

  const tables = {};
  function tableOf(game, m, full) {
    const key = m + (full ? '+' : ''); if (tables[key]) return tables[key];
    const t = { m, trump: SUITS.indexOf(m), every: m === 'A', at: new Uint8Array(32), back: new Uint8Array(32), val: new Uint8Array(32), map: new Int32Array(1024), all: game.allPoints(m, full), last: game.lastTrick(m, full), kq: 0 };
    for (let c = 0; c < 32; c++) {
      const strong = m === 'A' || SUITS[c >> 3] === m; const bit = (c >> 3) * 8 + (strong ? TRUMPS : PLAIN).indexOf(NATURAL[c & 7]);
      t.at[c] = bit; t.back[bit] = c; t.val[bit] = game.worth(m, CARD[c], full); if (strong && m !== 'N' && 'KQ'.includes(NATURAL[c & 7])) t.kq |= 1 << bit;
    }
    for (let b = 0; b < 4; b++) for (let v = 0; v < 256; v++) for (let k = 0; k < 8; k++) if (v >> k & 1) t.map[b * 256 + v] |= 1 << t.at[b * 8 + k];
    tables[key] = t; return t;
  }
  /** Rechnet eine Hand aus der festen Reihenfolge in die Lage der Trumpfart um. */
  const turn = (t, h) => t.map[h & 255] | t.map[256 + (h >>> 8 & 255)] | t.map[512 + (h >>> 16 & 255)] | t.map[768 + (h >>> 24)];

  /* ---------------------------------------------------------------- */
  /* Laufende Welt                                                      */
  /* ---------------------------------------------------------------- */
  let T = null; let val = null; let trump = -1; let every = false; let n = 4; let size = 8; let taker = 0; let deck = -1;
  let lenient = false; let forceMate = false; let underFree = false; let rise = false;
  const hand = new Int32Array(4); const side = new Int8Array(4); const none = new Uint8Array(4); const trick = new Uint8Array(4); const eyes = new Int32Array(4); const tricks = new Int32Array(4); const led = new Uint8Array(4);
  const under = new Int8Array(32);              // zu zweit: welche Karte liegt darunter, -1 keine
  let gone = 0; let tn = 0; let leader = 0; let best = 0; let pot = 0; let nr = 0; let bel0 = 0; let bel1 = 0;

  const slotOf = () => new Int32Array(32);
  function save(s) {
    for (let k = 0; k < 4; k++) { s[k] = hand[k]; s[4 + k] = none[k]; s[8 + k] = trick[k]; s[12 + k] = eyes[k]; s[16 + k] = tricks[k]; s[20 + k] = led[k]; }
    s[24] = gone; s[25] = tn; s[26] = leader; s[27] = best; s[28] = pot; s[29] = nr; s[30] = bel0; s[31] = bel1;
  }
  function load(s) {
    for (let k = 0; k < 4; k++) { hand[k] = s[k]; none[k] = s[4 + k]; trick[k] = s[8 + k]; eyes[k] = s[12 + k]; tricks[k] = s[16 + k]; led[k] = s[20 + k]; }
    gone = s[24]; tn = s[25]; leader = s[26]; best = s[27]; pot = s[28]; nr = s[29]; bel0 = s[30]; bel1 = s[31];
  }

  /** Regeln und Trumpfart festlegen. */
  function contract(game, opt, players, m, who) {
    T = tableOf(game, m, opt.full); val = T.val; trump = T.trump; every = T.every; n = players; size = n === 2 ? 16 : 8; taker = who;
    lenient = opt.steigen; forceMate = opt.stechen; underFree = opt.unterfrei; rise = opt.hoeher;
    for (let s = 0; s < 4; s++) side[s] = n === 4 ? (s & 1) === (who & 1) ? 0 : 1 : s === who ? 0 : 1;
    deck = 0; for (let c = 0; c < 32; c++) if (n !== 3 || (c & 7) > 1) deck |= 1 << T.at[c];
  }
  /** Neue Welt mit den Anfangsblättern (feste Reihenfolge). below: zu zweit die verdeckten Karten als [oben, unten]. */
  function begin(hands, first, below) {
    bel0 = 0; bel1 = 0; under.fill(-1);
    if (below) for (const [a, b] of below) under[T.at[a]] = T.at[b];
    for (let s = 0; s < 4; s++) {
      hand[s] = s < n ? turn(T, hands[s]) : 0; none[s] = 0; eyes[s] = 0; tricks[s] = 0; led[s] = 0;
      if (s >= n) continue;
      let own = hand[s]; if (below) for (let i = 0; i < 32; i++) if (under[i] >= 0 && hand[s] >>> i & 1) own |= 1 << under[i];
      const x = own & T.kq; for (let g = 0; g < 4; g++) if (count(x & GM[g]) === 2) { if (side[s]) bel1 += 20; else bel0 += 20; }
    }
    gone = 0; tn = 0; leader = first; best = 0; pot = 0; nr = 0;
  }

  const beats = (a, b) => (a >> 3 === b >> 3 ? a > b : a >> 3 === trump);

  /** Erlaubte Karten von p als Bits, dieselben Regeln wie duty() im Spiel. */
  function legalOf(p) {
    const h = hand[p]; if (tn === 0) return h;
    const lg = trick[0] >> 3; const b = trick[best]; const mate = side[(leader + best) % n] === side[p]; const soft = mate && lenient; const same = h & GM[lg];
    if (same) { if ((every || lg === trump || rise) && b >> 3 === lg && !soft) return same & ABOVE[b] || same; return same; }
    if (trump < 0) return h;
    const t = h & GM[trump]; if (!t || (mate && !forceMate)) return h;
    if (b >> 3 !== trump) return t;
    const over = soft ? 0 : t & ABOVE[b]; return over || (underFree ? h : t);
  }

  function play(p, i) {
    const g = i >> 3; hand[p] &= ~(1 << i); gone |= 1 << i;
    if (tn === 0) { leader = p; best = 0; trick[0] = i; pot = val[i]; led[g]++; } else {
      if (g !== trick[0] >> 3) { none[p] |= 1 << (trick[0] >> 3); if (trump >= 0 && g !== trump && !underFree && side[(leader + best) % n] !== side[p]) none[p] |= 1 << trump; }
      trick[tn] = i; pot += val[i]; if (beats(i, trick[best])) best = tn;
    }
    tn++; if (tn === n) finish();
  }
  function finish() {
    const w = (leader + best) % n; nr++;
    if (n === 2) for (let k = 0; k < 2; k++) { const u = under[trick[k]]; if (u >= 0) { hand[(leader + k) % 2] |= 1 << u; under[trick[k]] = -1; none[(leader + k) % 2] = 0; } }
    if (nr === size) pot += T.last; eyes[w] += pot; tricks[w]++; leader = w; tn = 0; pot = 0; best = 0;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln                                                        */
  /* ---------------------------------------------------------------- */
  /**
   * Gewichte in Punkten, durch Selbstspiel eingestellt.
   * later: erwartete Punkte je Mitspieler, der noch kommt · mate: wie oft der Partner noch sticht ·
   * keep, fade: was ein hoher Trumpf später wert ist · ace: was eine sichere hohe Karte später wert ist ·
   * blank: sich freistellen · bare: eine Zehn blank stehen lassen · draw, drawTop: Trumpf ausspielen ·
   * low: ohne sicheren Stich ausspielen · again: Farbe zum zweiten Mal · ruff: Partner kann stechen · foe: Gegner kann stechen
   */
  const NAMES = ['later', 'mate', 'keep', 'fade', 'ace', 'blank', 'bare', 'draw', 'drawTop', 'low', 'again', 'ruff', 'foe'];
  const RULES = {
    suit: { own: [0.14, 0.5, 27, 0.77, 5.5, 2.7, 3.7, 4.1, 7.1, -5.8, 2.7, 8.2, 0], foes: [0.18, 0.78, 38.6, 0.82, 3.4, 21.7, 4.9, -13, 4, -6.6, 9.7, 3.8, 43.7] },
flat: { own: [0, 0.47, 16.8, 1.17, 26.7, 4, 1, 4, 6, -18, 16.8, 6, -6], foes: [1.5, 0.68, 21.2, 1.18, 20.9, 4, 3.1, -8, 4, -21.9, 8.3, 6, -6] },
  };
  const POW = Array.from({ length: 12 }, (_, k) => Float64Array.from({ length: 33 }, (_, x) => (1 - k / 12) ** x));   // Chance, dass k/12 der Karten x bestimmte nicht enthalten
  let rules = RULES.suit;

  let unseen = 0; const open = new Uint8Array(4);
  /** Chance, dass q (noch nicht dran) die beste Karte b übernimmt. */
  function overtake(q, b, lg, share) {
    if (n === 2) {                                                                      // zu zweit liegt alles offen
      const same = hand[q] & GM[lg]; if (same) return b >> 3 === lg && same & ABOVE[b] ? 1 : 0;
      return trump >= 0 && hand[q] & GM[trump] & (b >> 3 === trump ? ABOVE[b] : -1) ? 1 : 0;
    }
    const P = POW[share]; const high = 1 - P[count(unseen & ABOVE[b])]; const free = none[q] >> lg & 1 ? 1 : P[open[lg]];
    if (every || trump < 0) return none[q] >> lg & 1 ? 0 : high;
    const dry = none[q] >> trump & 1;
    if (lg === trump) return dry ? 0 : high;
    if (b >> 3 === trump) return dry ? 0 : free * high;
    return (none[q] >> lg & 1 ? 0 : high) + (dry ? 0 : free * (1 - P[open[trump]]));
  }

  function judge(p, i, w) {
    const g = i >> 3; const lg = tn === 0 ? g : trick[0] >> 3; const rest = n - 1 - tn; const h = hand[p];
    const wins = tn === 0 || beats(i, trick[best]); const b = wins ? i : trick[best]; const holder = wins ? p : (leader + best) % n;
    let ours = side[holder] === side[p] ? 1 : 0; const share = n === 2 ? 0 : n === 3 ? 6 : 4;
    for (let k = 1; k <= rest; k++) {
      const q = (p + k) % n; const o = overtake(q, b, lg, share);
      if (side[q] === side[p]) ours += (1 - ours) * o * w[1]; else ours *= 1 - o;
    }
    let v = (pot + val[i] + rest * w[0]) * (2 * ours - 1);
    const above = count(unseen & ABOVE[i]); const strong = every || g === trump; const left = h & GM[g] & ~(1 << i);
    if (nr < size - 1) {
      if (strong) v -= w[2] * Math.exp(-w[3] * above) + (every ? 0 : 2);
      else {
        if (above === 0 && open[g] > 0) v -= w[4];
        if (left === 0) { if (trump >= 0 && h & GM[trump]) v += w[5]; } else if ((left & (left - 1)) === 0 && val[top(left)] === 10 && unseen & ABOVE[top(left)]) v -= w[6];
      }
    }
    if (tn === 0) {
      if (g === trump) v += w[7] + (above === 0 ? w[8] : 0);
      else {
        if (above) v += w[9]; v += led[g] * w[10];
        if (trump >= 0) for (let k = 1; k < n; k++) { const q = (p + k) % n; if (none[q] >> g & 1 && !(none[q] >> trump & 1)) v += side[q] === side[p] ? w[11] : w[12]; }
      }
    }
    return v;
  }

  const options = new Uint8Array(32); const marks = new Float64Array(32);
  /** Bewertet alle erlaubten Karten von p; Rückgabe = Anzahl. */
  function weighAll(p) {
    let l = legalOf(p); let k = 0; if ((l & (l - 1)) === 0) { options[0] = top(l); marks[0] = 0; return 1; }
    unseen = deck & ~gone & ~hand[p]; for (let g = 0; g < 4; g++) open[g] = count(unseen & GM[g]);
    const w = side[p] ? rules.foes : rules.own;
    while (l) { const i = top(l); l ^= 1 << i; options[k] = i; marks[k++] = judge(p, i, w); }
    return k;
  }
  function pick(p) { const k = weighAll(p); let b = 0; for (let i = 1; i < k; i++) if (marks[i] > marks[b]) b = i; return options[b]; }
  function finishGame() { while (nr < size) { const p = (leader + tn) % n; play(p, pick(p)); } }

  /* ---------------------------------------------------------------- */
  /* Was ist das Ergebnis wert?                                         */
  /* ---------------------------------------------------------------- */
  /** Tabelle: Punkte des Ansagers in Stichen → Vorsprung seiner Partei in der Abrechnung. Einmal je Lage mit game.settle gerechnet. */
  let price = null; let single = false;
  function pricing(game, opt, m, value, kontra, decl, left) {
    const cache = {}; const third = n === 3; const all = game.allPoints(m, opt.full); const c = { trump: m, value, kontra };
    const make = (b0, b1, forced) => {
      const out = new Float64Array(all + 4); const rate = (r) => { const x = game.settle(opt, c, { bel: [b0, b1], decl, pot: left, foul: null, parts: forced == null ? null : forced ? [-1, -1] : [1e6, 1e6], ...r }); return x.pts[0] - (third ? x.pts[1] / 2 : x.pts[1]); };
      for (let e = 0; e <= all; e++) out[e] = rate({ eyes: [e, all - e], capot: 0, solo: false }) + e * 0.05;
      out[all + 1] = rate({ eyes: [all, 0], capot: 1, solo: false }) + 9; out[all + 2] = rate({ eyes: [0, all], capot: -1, solo: false }); out[all + 3] = rate({ eyes: [all, 0], capot: 1, solo: true }) + 9; return out;
    };
    single = third && opt.dritt && !value;
    price = (b0, b1, forced) => { const key = b0 * 100 + b1 + (forced == null ? 0 : forced ? 0.25 : 0.5); return cache[key] ||= make(b0, b1, forced); };
    price.all = all;
  }
  /** Ergebnis der fertig gespielten Welt aus Sicht der Partei des Ansagers. */
  function payoff() {
    let e = 0; let k = 0; for (let s = 0; s < n; s++) if (side[s] === 0) { e += eyes[s]; k += tricks[s]; }
    let forced = null; if (single) { let most = 0; for (let s = 0; s < 3; s++) if (side[s]) most = Math.max(most, eyes[s]); forced = e > most; }
    const t = price(bel0, bel1, forced); return k === size ? t[price.all + (tricks[taker] === size ? 3 : 1)] : k === 0 ? t[price.all + 2] : t[e];
  }

  /* ---------------------------------------------------------------- */
  /* Endspiel genau ausrechnen                                          */
  /* ---------------------------------------------------------------- */
  /*
   * Kennen alle alle Karten, will jede Seite einfach möglichst viele Punkte. Welche Karten gefallen sind und wer ausspielt,
   * bestimmt dann allein, was noch zu holen ist. Solche Lagen merkt sich eine Tabelle (Alpha-Beta mit Grenzen).
   */
  const KEEP = 1 << 15; const keyOf = new Int32Array(KEEP); const whoOf = new Int8Array(KEEP); const age = new Int32Array(KEEP); const least = new Int16Array(KEEP); const mostOf = new Int16Array(KEEP); let world = 0;
  /** Punkte, die die Partei des Ansagers ab hier noch holt. */
  function solve(alpha, beta) {
    if (nr === size) return 0;
    let slot = -1;
    if (tn === 0) {
      slot = (Math.imul(gone ^ leader * 0x5bd1e995, 0x9e3779b1) >>> 17);
      if (age[slot] === world && keyOf[slot] === gone && whoOf[slot] === leader) { if (least[slot] >= beta) return least[slot]; if (mostOf[slot] <= alpha) return mostOf[slot]; if (least[slot] === mostOf[slot]) return least[slot]; if (least[slot] > alpha) alpha = least[slot]; if (mostOf[slot] < beta) beta = mostOf[slot]; } else { age[slot] = world; keyOf[slot] = gone; whoOf[slot] = leader; least[slot] = 0; mostOf[slot] = 999; }
    }
    const a0 = alpha; const b0 = beta; const key = gone; const starts = leader;
    const p = (leader + tn) % n; const max = side[p] === 0; let l = legalOf(p); let value = max ? -1 : 1e4;
    let others = 0; for (let k = 0; k < n; k++) if (k !== p) others |= hand[k]; for (let k = 0; k < tn; k++) others |= 1 << trick[k];
    let last = -1;
    while (l) {
      const i = top(l); const bit = 1 << i; l ^= bit;
      if (n !== 2 && last >= 0 && last >> 3 === i >> 3 && val[last] === val[i] && (ABOVE[i] & ~ABOVE[last] & others) === 0) { last = i; continue; }   // gleichwertig zur eben geprüften Karte
      last = i;
      const wL = leader; const wB = best; const wP = pot; const wN = tn; const a = trick[0]; const b = trick[1]; const c = trick[2]; const d = trick[3]; let v;
      hand[p] ^= bit; gone |= bit; if (tn === 0) { leader = p; best = 0; trick[0] = i; pot = val[i]; } else { trick[tn] = i; pot += val[i]; if (beats(i, trick[best])) best = tn; }
      tn++;
      if (tn === n) {
        const w = (leader + best) % n; const l0 = leader; nr++; const gain = side[w] ? 0 : pot + (nr === size ? T.last : 0); leader = w; tn = 0;
        const u0 = n === 2 ? under[trick[0]] : -1; const u1 = n === 2 ? under[trick[1]] : -1; if (u0 >= 0) hand[l0] |= 1 << u0; if (u1 >= 0) hand[1 - l0] |= 1 << u1;
        v = gain + solve(alpha - gain, beta - gain);
        if (u0 >= 0) hand[l0] &= ~(1 << u0); if (u1 >= 0) hand[1 - l0] &= ~(1 << u1); nr--;
      } else v = solve(alpha, beta);
      leader = wL; best = wB; pot = wP; tn = wN; trick[0] = a; trick[1] = b; trick[2] = c; trick[3] = d; hand[p] ^= bit; gone &= ~bit;
      if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    if (slot >= 0) {
      if (age[slot] !== world || keyOf[slot] !== key || whoOf[slot] !== starts) { age[slot] = world; keyOf[slot] = key; whoOf[slot] = starts; least[slot] = 0; mostOf[slot] = 999; }
      if (value > a0 && value > least[slot]) least[slot] = value; if (value < b0 && value < mostOf[slot]) mostOf[slot] = value;
    }
    return value;
  }
  /** Ergebnis bei bestem Spiel aller ab hier, aus Sicht der Partei des Ansagers. */
  function solved() {
    let e = 0; let k = 0; let all = 0; let done = 0; for (let s = 0; s < n; s++) { all += eyes[s]; done += tricks[s]; if (side[s] === 0) { e += eyes[s]; k += tricks[s]; } }
    const rest = price.all - all; const x = nr === size ? 0 : solve(0, rest); const t = price(bel0, bel1, single ? (e + x) * 1.8 > price.all : null);
    if (k === done && x === rest) return t[price.all + (tricks[taker] === done ? 3 : 1)]; return k === 0 && x === 0 ? t[price.all + 2] : t[e + x];
  }

  /* ---------------------------------------------------------------- */
  /* Blattbewertung: wie viele Punkte holt dieses Blatt wohl als Ansager? */
  /* ---------------------------------------------------------------- */
  /** Aus Testspielen gelernt (vier Spieler, 162 Punkte). trump und plain in der Reihenfolge 7 8 9 10 B D K A. */
  const HANDS = {
    suit: { base: 21.5, trump: [12.1, 12.1, 22.6, 14.7, 30.5, 16, 17, 17.6], plain: [1.8, 1.7, 1.8, 4.9, 1.5, 2, 3.2, 12.3] },
    N: { base: 9, plain: [6.1, 5.9, 6.1, 11, 5.9, 6.4, 8, 22.8] }, A: { base: 10.2, plain: [6.5, 6.7, 12.9, 6.4, 23, 9.3, 9.2, 7.9] },
  };
  const quick = {};
  function buildGuess() {
    for (const m of MODES) {
      const f = new Float64Array(1024);
      for (let b = 0; b < 4; b++) { const each = m === 'N' ? HANDS.N.plain : m === 'A' ? HANDS.A.plain : SUITS[b] === m ? HANDS.suit.trump : HANDS.suit.plain; for (let v = 0; v < 256; v++) for (let k = 0; k < 8; k++) if (v >> k & 1) f[b * 256 + v] += each[k]; }
      quick[m] = f;
    }
  }
  buildGuess();
  const guess = (h, m) => { const f = quick[m]; return (m === 'N' ? HANDS.N : m === 'A' ? HANDS.A : HANDS.suit).base + f[h & 255] + f[256 + (h >>> 8 & 255)] + f[512 + (h >>> 16 & 255)] + f[768 + (h >>> 24)]; };
  const chance = (x) => 1 / (1 + Math.exp(-x));

  /* ---------------------------------------------------------------- */
  /* Mögliche Verteilungen                                              */
  /* ---------------------------------------------------------------- */
  const may = new Int32Array(4); const sure = new Int32Array(4); const was = new Int32Array(4); const room = new Int32Array(4); const got = new Int32Array(4);
  let pool = []; let others = []; let me = 0; let talks = []; let voices = null; let mood = null;

  /** Merkt sich, was alle wissen: Karten im Spiel, sichere und unmögliche Karten je Sitz, Gebote. full: Jeder bekommt acht Karten. */
  function prepare(game, state, seat, deal) {
    me = seat; others = []; const k = game.known(state); const m = state.trump; was.fill(0); for (const x of state.log) was[x.seat] |= 1 << CODE[x.card]; pool = state.stock.map((c) => CODE[c]);
    for (let s = 0; s < state.n; s++) {
      const h = maskOf(state.hands[s]); if (s === seat) { sure[s] = h; may[s] = 0; room[s] = deal ? deal[s] - count(h) : 0; if (room[s] > 0) may[s] = -1; continue; }
      others.push(s); sure[s] = 0; may[s] = -1;
      for (const c of k.has[s]) if (state.hands[s].includes(c)) sure[s] |= 1 << CODE[c]; for (const c of k.not[s]) may[s] &= ~(1 << CODE[c]);
      if (m) { const t = tableOf(game, m, false); for (let c = 0; c < 32; c++) if ((t.at[c] & 7) > k.limit[s][SUITS[c >> 3]]) may[s] &= ~(1 << c); }
      for (const c of state.hands[s]) if (!(sure[s] >>> CODE[c] & 1)) pool.push(CODE[c]);
      room[s] = (deal ? deal[s] : state.hands[s].length) - count(sure[s]);
    }
    voices = state.opt.ansagen && state.log.length && !(m === 'N' && state.opt.art === 'bulgarisch') ? state.said.map((v, s) => (state.log.some((x) => x.seat === s) ? v || 0 : null)) : null;
    mood = moodOf(state, seat);
  }
  /** Was die Ansagen über die Blätter verraten: je Sitz eine Funktion Anfangsblatt → Gewicht. */
  function moodOf(state, seat) {
    const out = []; const { opt } = state; const wide = opt.wide ? [...MODES] : [...'CSHD'];
    for (const s of others) {
      const list = []; const bid = state.bid && state.bid.seat === s ? state.bid : null; const call = state.calls[s];
      if (opt.points) {
        const b = bid || (call?.v === 'gebot' && call.suit ? { suit: call.suit, value: call.value } : null);
        // Aus Testspielen: Wer als Erster eine Farbe bietet, hat meist 12 bis 36 Punkte Reserve, wer den Partner anhebt, kaum
        if (b) { const mate = state.n === 4 && state.calls[(s + 2) % 4]; const lift = mate?.v === 'gebot' && mate.suit === b.suit; const want = Math.min(b.value, 120) + (lift ? -8 : 12); list.push((h) => chance((guess(h, b.suit) - want) / (lift ? 8 : 5))); }
        else if (call?.v === 'passe' && !(state.bid && (state.bid.seat - s) % 2 === 0)) list.push((h) => { let most = 0; for (const m of wide) most = Math.max(most, guess(h, m)); return 1.02 - chance((most - (state.bid ? state.bid.value + 14 : 97)) / 5); });
      } else if (opt.art === 'bulgarisch') {
        if (bid) list.push((h) => chance((guess(h, bid.suit) - 93) / 6)); else if (call?.v === 'passe' && !state.bid) list.push((h) => { let most = 0; for (const m of wide) most = Math.max(most, guess(h, m)); return 1.02 - chance((most - 92) / 8); });
      } else if (state.taker === s) { if (!state.forced) list.push((h) => chance((guess(h, state.trump) - 93) / 6)); } else if (state.up) {
        // Wer an der offenen Karte vorbeiging, ist in ihrer Farbe nicht stark
        const q = state.up[0]; const early = state.taker === null ? state.phase === 'farbe' || call?.v === 'passe' : true; const before = state.taker !== null && state.trump === q ? order(state, s) < order(state, state.taker) : early;
        if (before && s !== seat) list.push((h) => 1.02 - chance((guess(h, q) - 90) / 7));
      } else if (call?.v === 'passe') list.push((h) => { let most = 0; for (const m of wide) most = Math.max(most, guess(h, m)); return 1.02 - chance((most - 90) / 8); });
      if (list.length) out.push([s, list]);
    }
    return out;
  }
  const order = (state, s) => (s - state.first + state.n) % state.n;

  /** Höchste Ansage eines Blatts in fester Reihenfolge: 0, 3, 4, 5 oder 'four'. */
  function voiceOf(h) {
    const four = h & h >>> 8 & h >>> 16 & h >>> 24 & 0xff; if (four & ~3) return 'four'; let most = 0;
    for (let b = 0; b < 32; b += 8) { const x = h >>> b & 255; const y = x & x >> 1 & x >> 2; if (!y) continue; const z = y & x >> 3; most = Math.max(most, !z ? 3 : z & x >> 4 ? 5 : 4); }
    return most;
  }
  /** Verteilt die unbekannten Karten zufällig nach got[]. */
  function shuffleOut(rng) {
    for (let round = 0; round < 12; round++) {
      for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
      const seats = room[me] > 0 ? [me, ...others] : others; let total = 0; got.fill(0); for (const s of seats) total += room[s];
      const free = seats.map((s) => room[s]); let spare = pool.length - total; let ok = true;
      // Karten mit wenigen möglichen Plätzen zuerst
      for (let pass = 1; pass <= seats.length && ok; pass++) for (const c of pool) {
        let fits = 0; for (const s of seats) if (may[s] >>> c & 1) fits++;
        if (fits !== pass && !(pass === 1 && fits === 0)) continue;
        let sum = 0; for (let k = 0; k < seats.length; k++) if (may[seats[k]] >>> c & 1) sum += free[k];
        if (spare > 0 && rng() * (sum + spare) < spare) { spare--; continue; }
        if (!sum) { if (spare > 0) { spare--; continue; } ok = false; break; }
        let y = rng() * sum; for (let k = 0; k < seats.length; k++) if (may[seats[k]] >>> c & 1) { y -= free[k]; if (y < 0) { free[k]--; got[seats[k]] |= 1 << c; break; } }
      }
      if (!ok || free.some((x) => x > 0)) continue;
      for (const s of others) got[s] |= sure[s]; got[me] |= sure[me];
      if (voices && round < 9 && others.some((s) => voices[s] !== null && voiceOf(got[s] | was[s]) !== voices[s])) continue;
      return true;
    }
    return false;
  }
  function likely() { let w = 1; for (const [s, list] of mood) for (const f of list) w *= f(got[s] | was[s]); return w; }

  const MOST = 3000; const slots = Array.from({ length: MOST }, slotOf); const heavy = new Float64Array(MOST); const belows = [];
  const now = () => performance.now();

  /** Baut die Welt zur Verteilung in got[] auf und spielt den Verlauf nach. */
  const start = new Int32Array(4);
  function replay(state, below, judging) {
    for (let s = 0; s < n; s++) start[s] = got[s] | was[s];
    begin(start, state.log.length ? state.log[0].seat : state.turn, below);
    if (!judging) { for (const x of state.log) play(x.seat, T.at[CODE[x.card]]); return 0; }
    // Profi: Wie gut passen die gespielten Karten zu diesen Blättern? (Logarithmus der Chance)
    let sum = 0;
    for (const x of state.log) {
      const i = T.at[CODE[x.card]];
      if (x.seat !== me) sum += chanceOf(x.seat, i);
      play(x.seat, i);
    }
    return sum;
  }
  /** Zieht mögliche Verteilungen und behält sie nach Gewicht. Rückgabe: Nummern in slots. */
  function imagine(state, sample, tries, keep, rng, until, judging = false) {
    const out = []; let made = 0; const weigh = (mood.length > 0 || judging) && tries > keep; let all = 0;
    for (let k = 0; k < tries; k++) {
      if (!shuffleOut(rng)) { const s = sample(); for (let i = 0; i < n; i++) got[i] = maskOf(s.hands[i]); }
      heavy[made] = weigh ? likely() : 1; const f = replay(state, null, judging); if (judging) heavy[made] *= Math.exp(f); all += heavy[made]; save(slots[made]); made++;
      if ((k & 31) === 31 && now() > until) break;
    }
    if (!weigh) { for (let k = 0; k < made; k++) out.push(k); return out; }
    let x = rng() * all / keep; let c = 0;
    for (let k = 0; k < made; k++) { c += heavy[k]; let w = 0; while (x < c) { w++; x += all / keep; } heavy[k] = w; if (w) out.push(k); }
    return kit.shuffle(out, rng);
  }

  /** Spielt jede erlaubte Karte in allen Verteilungen aus. Rückgabe: Liste, beste zuerst. */
  function explore(seat, worlds, until, exact) {
    load(slots[worlds[0]]); const k0 = weighAll(seat); const seen = deck & ~gone & ~hand[seat]; let list = []; let onTable = 0; for (let j = 0; j < tn; j++) onTable |= 1 << trick[j];
    for (let k = 0; k < k0; k++) {
      const i = options[k]; const o = list.at(-1);
      if (n !== 2 && o && o.i >> 3 === i >> 3 && val[o.i] === val[i] && (ABOVE[i] & ~ABOVE[o.i] & (seen | onTable)) === 0) { o.i = i; o.hint = marks[k]; continue; }   // von gleichwertigen nur die niedrigste
      list.push({ i, hint: marks[k], sum: 0, w: 0 });
    }
    const left = n * (size - nr) - tn; const sharp = left <= exact; const sign = side[seat] ? -1 : 1; const cut = Math.max(12, worlds.length >> 2);
    if (list.length > 1) for (let k = 0; k < worlds.length; k++) {
      const w = heavy[worlds[k]]; const below = belows[worlds[k]]; world++;
      for (const o of list) {
        load(slots[worlds[k]]); if (below) under.set(below);
        play(seat, o.i); if (!sharp) finishGame();
        o.sum += w * sign * (sharp ? solved() : payoff()); o.w += w;
      }
      if (list.length > 2 && (k + 1) % cut === 0) { list.sort((a, b) => b.sum / b.w - a.sum / a.w); const lead = list[0].sum / list[0].w; list = list.filter((o, j) => j < 2 || lead - o.sum / o.w < 40 * cut / (k + 1)); }
      if ((k & 7) === 7 && now() > until) break;
    }
    const score = (o) => (o.w ? o.sum / o.w : 0) + o.hint * 0.12;
    return list.sort((a, b) => score(b) - score(a));
  }

  /* ---------------------------------------------------------------- */
  /* Profi: gelernte Spielweise                                         */
  /* ---------------------------------------------------------------- */
  /**
   * heat: wie entschieden in gedachten Runden gespielt wird (je Punkt Unterschied) · trust, doubt: wie viel eine gespielte Karte über das Blatt verrät und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · wide: Neugier im Baum · tail: zu zweit wird ab so vielen offenen Karten genau zu Ende gerechnet · cut, least: ab so vielen Durchgängen scheidet aus, wer so viele Standardfehler zurückliegt ·
   * take, again: ab so vielen geschätzten Punkten nehmen die anderen im ersten und zweiten Durchgang · dare: so viel besser als Passen muss Nehmen sein · most, rounds: so viele Verteilungen und Durchgänge höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 0.12, trust: 0.8, doubt: 0.1, share: 0.25, wide: 0.35, tail: 10, cut: 2.6, least: 24, take: 92, again: 88, dare: 1, most: 3000, rounds: 1e7 };
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle, je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend Runden der Suche
   * gegen sich selbst: Um wie viele Punkte war welche Karte besser als die anderen? Damit spielen alle in den gedachten Runden, und damit prüft Stufe 4,
   * ob ein Blatt zu dem passt, was sein Besitzer gelegt hat. Jeder sieht dabei nur, was er am Tisch auch sähe.
   */
  const NT = 8; let TOP = 0; const room4 = (size) => { const o = TOP; TOP += size; return o; }; const min = (a, b) => (a < b ? a : b);
  const A1 = room4(4 * 6 * 6 * 4 * 2); const A2 = room4(4 * 8 * 6 * 2); const A3 = room4(4 * 4 * 8 * 5 * 2); const A4 = room4(4 * 4 * 2 * 3 * 2 * 2 * 2); const A5 = room4(4 * 8 * 4 * 2 * 3); const A6 = room4(4 * 4 * 6 * 3 * 2); const A7 = room4(4 * 5 * 6 * 2 * 2);
  const F1 = room4(5 * 3 * 3 * 4 * 4 * 2); const F2 = room4(5 * 6 * 6 * 3 * 3); const F3 = room4(5 * 8 * 5 * 4 * 3); const F4 = room4(5 * 4 * 3 * 3 * 4); const F5 = room4(5 * 5 * 6 * 4 * 4); const F6 = room4(5 * 8 * 4 * 3); const F7 = room4(5 * 8 * 8 * 3 * 4); const HINT = room4(2 * 8 * 2);
  const LEARNED = [0.25856, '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'];
  let TAB = LEARNED ? Float32Array.from(atob(LEARNED[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * LEARNED[0]) : null; const CC = new Uint8Array(32); const CV = new Float64Array(32); const CI = new Int32Array(32 * NT); let CN = 0;
  const VC = (v) => (v < 2 ? 0 : v < 5 ? 1 : v < 12 ? 2 : 3); const PC = (v) => (v < 5 ? 0 : v < 13 ? 1 : v < 23 ? 2 : 3);
  /** Bewertet alle erlaubten Karten von p in Punkten, von gleichwertigen nur die niedrigste: CC Karten, CV Werte, CI die benutzten Zeilen. */
  function gauge(p) {
    const k0 = weighAll(p); CN = 0; if (k0 === 1) { CC[0] = options[0]; CV[0] = 0; return CN = 1; } let liked = 0; for (let k = 1; k < k0; k++) if (marks[k] > marks[liked]) liked = k; liked = options[liked];
    let board = unseen; for (let j = 0; j < tn; j++) board |= 1 << trick[j]; let hint = -1;
    for (let k = 0; k < k0; k++) { const o = options[k]; const l = CN ? CC[CN - 1] : -1; if (n !== 2 && CN && l >> 3 === o >> 3 && val[l] === val[o] && (ABOVE[o] & ~ABOVE[l] & board) === 0) CN--; CC[CN] = o; CV[CN++] = marks[k]; if (o === liked) hint = CN - 1; else if (hint >= CN) hint = CN - 1; }
    if (n === 2 || !TAB) return CN;
    const h = hand[p]; const role = side[p]; const pal = n === 4 ? (p + 2) % 4 : role ? 3 - p - taker : -1; const kindOf = trump >= 0 ? 0 : every ? 3 : 2; const ns = trump < 0 ? 0 : min(count(h & GM[trump]), 4); const to = trump < 0 ? 0 : min(open[trump], 5); const t3 = to === 0 ? 0 : to < 3 ? 1 : 2; const ph = nr >> (size > 8 ? 1 : 0);
    if (tn === 0) {
      for (let k = 0; k < CN; k++) {
        const c = CC[k]; const g = c >> 3; const m = g === trump ? 1 : kindOf; const others = unseen & GM[g]; const len = count(h & GM[g]); const o = min(open[g], 7); let foeOut = 0; let palOut = 0; for (let q = 0; q < n; q++) if (q !== p && none[q] >> g & 1 && (trump < 0 || !(none[q] >> trump & 1))) { if (q === pal) palOut = 1; else foeOut++; } foeOut = min(foeOut, 2);
        const up = min(count(others & ABOVE[c]), 5); const dn = min(count(others & ~ABOVE[c]), 5); const u4 = min(up, 3); const i = k * NT;
        CI[i] = A1 + (((m * 6 + up) * 6 + dn) * 4 + min(len - 1, 3)) * 2 + role; CI[i + 1] = A2 + ((m * 8 + (c & 7)) * 6 + min(len, 6) - 1) * 2 + role; CI[i + 2] = A3 + (((m * 4 + u4) * 8 + o) * 5 + ns) * 2 + role; CI[i + 3] = A4 + (((((m * 4 + u4) * 2 + palOut) * 3 + foeOut) * 2 + (to ? 1 : 0)) * 2 + (ns ? 1 : 0)) * 2 + role;
        CI[i + 4] = A5 + (((m * 8 + ph) * 4 + u4) * 2 + role) * 3 + t3; CI[i + 5] = A6 + (((m * 4 + VC(val[c])) * 6 + up) * 3 + t3) * 2 + role; CI[i + 6] = A7 + (((m * 5 + ns) * 6 + to) * 2 + role) * 2 + (up ? 0 : 1); CI[i + 7] = HINT + ph * 2 + (k === hint ? 1 : 0);
      }
    } else {
      const lg = trick[0] >> 3; const b = trick[best]; const bg = b >> 3; const w = (leader + best) % n; const later = n - 1 - tn; let foeLater = false; for (let q = 1; q <= later; q++) if (side[(p + q) % n] !== role) foeLater = true; const firm = !foeLater || (!(unseen & ABOVE[b]) && (bg === trump || !to)); const hold = side[w] === role ? (firm ? 2 : 1) : 0; const pt = PC(pot); const m = lg === trump ? 1 : kindOf; const pos = min(later, 2);
      let lowW = -1; let highW = -1; let lowL = -1; let highL = -1; for (let k = 0; k < CN; k++) { if (beats(CC[k], b)) { if (highW < 0) highW = k; lowW = k; } else { if (highL < 0 || CC[k] >> 3 !== CC[k - 1] >> 3) highL = k; lowL = k; } }
      for (let k = 0; k < CN; k++) {
        const c = CC[k]; const g = c >> 3; const wins = beats(c, b); const type = g === lg ? (wins ? 1 : 0) : g === trump ? (wins ? 2 : 3) : 4; const others = unseen & GM[g]; const up = min(count(others & ABOVE[c]), 5); const dn = min(count(others & ~ABOVE[c]), 5); const len = min(count(h & GM[g]), 5) - 1; const v = VC(val[c]); const r = c & 7;
        const same = k + 1 < CN && CC[k + 1] >> 3 === g && beats(CC[k + 1], b) === wins; const before = k > 0 && CC[k - 1] >> 3 === g && beats(CC[k - 1], b) === wins; const kind = same ? (before ? 1 : 2) : before ? 0 : 3; const i = k * NT;
        CI[i] = F1 + ((((type * 3 + pos) * 3 + hold) * 4 + pt) * 4 + v) * 2 + role; CI[i + 1] = F2 + (((type * 6 + up) * 6 + dn) * 3 + hold) * 3 + pos; CI[i + 2] = F3 + (((type * 8 + r) * 5 + len) * 4 + m) * 3 + hold; CI[i + 3] = F4 + (((type * 4 + kind) * 3 + pos) * 3 + hold) * 4 + pt;
        CI[i + 4] = F5 + (((type * 5 + ns) * 6 + to) * 4 + pt) * 4 + m; CI[i + 5] = F6 + ((type * 8 + ph) * 4 + v) * 3 + hold; CI[i + 6] = F7 + (((type * 8 + (b & 7)) * 8 + r) * 3 + pos) * 4 + m; CI[i + 7] = HINT + 16 + ph * 2 + (k === hint ? 1 : 0);
      }
    }
    if (TAB) for (let k = 0, i = 0; k < CN; k++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[i++]]; CV[k] = v; } return CN;
  }
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Runde sieht. */
  const dice = (seed) => { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  /** Würfelt eine Karte nach diesen Werten, die besseren viel häufiger. */
  function wise(p, r) {
    const k = gauge(p); if (k < 2) return CC[0]; let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(PROFI.heat * (CV[i] - high));
    let x = r() * sum; for (let i = 0; i < k; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[k - 1];
  }
  function finishWise(r) { while (nr < size) { const p = (leader + tn) % n; play(p, wise(p, r)); } }
  /** Logarithmus der Chance, dass p in dieser Lage gerade die Karte i legt. */
  function chanceOf(p, i) {
    const k = gauge(p); if (k < 2) return 0; const heat = PROFI.heat * PROFI.trust; let high = CV[0]; let at = -1; for (let j = 0; j < k; j++) { if (CV[j] > high) high = CV[j]; if (CC[j] <= i && CC[j] >> 3 === i >> 3 && (at < 0 || CC[j] > CC[at])) at = j; }   // zusammengefasste Karten stehen bei der niedrigsten
    let all = 0; for (let j = 0; j < k; j++) all += Math.exp(heat * (CV[j] - high)); return Math.log((1 - PROFI.doubt) * (at < 0 ? 0 : Math.exp(heat * (CV[at] - high))) / all + PROFI.doubt / k);
  }

  const NODES = 60000; let kids = null; let seen = null; let paid = null; let used = 1;
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher gut bekommen sind
   * oder die er nach der gelernten Spielweise gern macht, ohne die Karten der anderen zu kennen. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [{ c, n, mean }], die beste Karte zuerst, mean für die eigene Seite und auf 162 Punkte gerechnet.
   */
  function deep(seat, worlds, until, rng) {
    if (!kids) { kids = new Int32Array(NODES * 32); seen = new Int32Array(NODES); paid = new Float64Array(NODES); } kids.fill(0, 0, used * 32); seen.fill(0, 0, used); paid.fill(0, 0, used); used = 1;
    const bag = []; for (const k of worlds) for (let i = 0; i < heavy[k] && bag.length < 4000; i++) bag.push(k); kit.shuffle(bag, rng); const table = price(0, 0, single ? true : null); const scale = 1 / Math.max(50, Math.abs(table[price.all]), Math.abs(table[0])); const path = []; const mine = side[seat] ? -1 : 1;
    load(slots[bag[0]]); if (belows[bag[0]]) under.set(belows[bag[0]]); const k0 = gauge(seat); const { wide, cut, heat } = PROFI; let arms = []; { let high = -1e9; let all = 0; for (let i = 0; i < k0; i++) high = Math.max(high, CV[i]); for (let i = 0; i < k0; i++) { const p = Math.exp(heat * (CV[i] - high)); all += p; arms.push({ c: CC[i], kid: used++, p, got: [], sum: 0 }); } for (const a of arms) a.p /= all; } const every = arms.slice(); let runs = 0;
    for (; runs < PROFI.rounds && arms.length > 1; runs++) {
      if ((runs & 1) && runs > 5 && now() > until) break; const w = bag[runs % bag.length]; const seed = rng.int(2 ** 31); world++;
      for (const arm of arms) {
        load(slots[w]); if (belows[w]) under.set(belows[w]); const r = dice(seed); path.length = 0; let node = arm.kid; let grown = false; let v = null; play(seat, arm.c);
        while (nr < size) {
          const p = (leader + tn) % n; if (grown || used >= NODES - 2) { if (n === 2 && 2 * (size - nr) - tn <= PROFI.tail) { v = solved(); break; } play(p, wise(p, r)); continue; }
          const k = gauge(p); if (k === 1) { play(p, CC[0]); continue; }
          let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * 0.5 * (CV[i] - high)); const root = Math.sqrt(seen[node] + 1); const sign = side[p] ? -1 : 1; const mean = seen[node] ? sign * paid[node] / seen[node] : 0; let good = 0; let score = -1e9;
          for (let i = 0; i < k; i++) { const q = kids[node * 32 + CC[i]]; const m = q ? seen[q] : 0; const u = (m ? sign * paid[q] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (u > score) { score = u; good = i; } }
          const at = node * 32 + CC[good]; let kid = kids[at]; if (!kid) { kid = kids[at] = used++; grown = true; } path.push(kid); node = kid; play(p, CC[good]);
        }
        const x = (v ?? payoff()) * scale; arm.got.push(x * mine); arm.sum += x * mine; path.push(arm.kid); for (const q of path) { seen[q]++; paid[q] += x; }
      }
      if (runs + 1 >= PROFI.least && (runs & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (runs + 1); for (let i = 0; i <= runs; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / runs / (runs + 1)) || (v === 0 && runs < 40); }); }
    }
    deep.rounds = runs; deep.worlds = bag.length; deep.list = every.map((a) => ({ c: a.c, n: a.got.length, mean: 162 * a.sum / Math.max(1, a.got.length), p: a.p })).sort((a, b) => b.n - a.n || b.mean - a.mean || b.p - a.p); return deep.list;
  }

  /* ---------------------------------------------------------------- */
  /* Trumpf bestimmen und bieten                                        */
  /* ---------------------------------------------------------------- */
  /** Spielt Trumpfart m mit dem Ansager who in den gezogenen Verteilungen zu Ende. Liefert je Verteilung { e, capot, solo, b0, b1, w }. */
  function forecast(game, state, m, who, deals, until = Infinity) {
    contract(game, state.opt, state.n, m, who); rules = RULES[trump >= 0 ? 'suit' : 'flat'];
    const out = [];
    for (const d of deals) {
      if (out.length >= 40 && (out.length & 7) === 0 && now() > until) break;
      begin(d.hands, state.first, d.below); if (forecast.wise) finishWise(forecast.wise); else finishGame(); let e = 0; let k = 0; let most = 0; for (let s = 0; s < n; s++) if (side[s] === 0) { e += eyes[s]; k += tricks[s]; } else most = Math.max(most, eyes[s]);
      out.push({ e, k: k === size ? (tricks[who] === size ? 3 : 1) : k === 0 ? 2 : 0, single: e > most, b0: bel0, b1: bel1, w: d.w });
    }
    return out;
  }
  /** Erwarteter Vorsprung des Ansagers und Chance, dass er es schafft. */
  function expect(game, state, m, who, value, kontra, runs) {
    contract(game, state.opt, state.n, m, who); pricing(game, state.opt, m, value, kontra, [0, 0], state.pot); let v = 0; let w = 0; let ok = 0;
    for (const r of runs) { const t = price(r.b0, r.b1, single ? r.single : null); const x = r.k ? t[price.all + r.k] : t[r.e]; v += x * r.w; w += r.w; if (x > 0) ok += r.w; }
    return { v: v / w, ok: ok / w };
  }

  /** Verteilungen für die Ansage: Alle haben schon ihre acht Karten. Mit offener Karte bekommt sie, wer nimmt. */
  function dealsFor(game, state, seat, count0, rng, sample) {
    const out = [];
    if (state.n === 2) { for (let k = 0; k < count0; k++) { const s = k ? sample() : state; out.push({ hands: s.hands.map(maskOf), below: s.slots.flat().filter((x) => x.under).map((x) => [CODE[x.top], CODE[x.under]]), w: 1 }); } return out; }
    const own = state.up ? 1 : 0; prepare(game, state, seat, Array.from({ length: state.n }, (_, s) => 8 - (s === seat ? own : 0)));
    const draws = mood.length ? count0 * 6 : count0; let all = 0;
    for (let k = 0; k < draws; k++) {
      if (!shuffleOut(rng)) continue; const hands = Int32Array.from({ length: 4 }, (_, s) => (s < state.n ? got[s] : 0));
      const start0 = hands.slice(); if (own) hands[seat] |= 1 << CODE[state.up];
      got.set(start0); const w = likely() + 0.0005; all += w; out.push({ hands, w });
    }
    if (out.length <= count0) return out;
    // Nach Gewicht ziehen: Mischen ist billig, Durchspielen teuer
    const picked = []; const step = all / count0; let x = rng() * step; let c = 0; for (const d of out) { c += d.w; let w = 0; while (x < c) { w++; x += step; } if (w) picked.push({ hands: d.hands, w }); }
    return picked;
  }

  /**
   * Profi: Was bringt es, zu passen? In jeder gedachten Verteilung entscheiden die anderen der Reihe nach nach ihrem Blatt, ob sie nehmen.
   * later: { m, x } meine beste andere Farbe im zweiten Durchgang und was sie bringt. Rückgabe: mittlerer Vorsprung für mich.
   */
  function passing(game, state, seat, deals, rng, until, later) {
    const groups = new Map(); const q = state.up ? CODE[state.up] : -1; const suit = state.up ? state.up[0] : ''; const second = state.phase === 'farbe'; let all = 0; let sum = 0; const mine = order(state, seat); const wide = state.opt.wide ? MODES : SUITS;
    const enter = (m, who, hands, w) => { const key = m + who; if (!groups.has(key)) groups.set(key, { m, who, list: [], w: 0 }); const g = groups.get(key); g.list.push({ hands, w }); g.w += w; };
    for (const d of deals) {
      all += d.w; let done = false;
      for (let round = second ? 1 : 0; round < 2 && !done; round++) for (let k = round === (second ? 1 : 0) ? mine + 1 : 0; k < state.n && !done; k++) {
        const s = (state.first + k) % state.n; const must = round && state.opt.muss && k === state.n - 1; if (s === seat) { if (later && (later.x > 0 || must)) { sum += later.x * d.w; done = true; } continue; }
        // Nimmt ein anderer die offene Karte, liegt sie bei ihm, und ich habe dafür eine andere.
        const h = d.hands.slice(); if (q >= 0) { let x = h[s]; for (let j = (rng() * count(x)) | 0; j > 0; j--) x &= x - 1; const c = x & -x; h[seat] = h[seat] & ~(1 << q) | c; h[s] = h[s] & ~c | 1 << q; }
        let m = suit; let v = -1e9; if (!round) v = guess(h[s], suit); else for (const t of wide) if (t !== suit) { const x = guess(h[s], t); if (x > v) { v = x; m = t; } }
        if (must || rng() < chance((v - (round ? PROFI.again : PROFI.take)) / 5)) { enter(m, s, h, d.w); done = true; }
      }
    }
    const list = [...groups.values()].sort((a, b) => b.w - a.w); const start = now();
    list.forEach((g, i) => { const x = expect(game, state, g.m, g.who, null, 1, forecast(game, state, g.m, g.who, g.list, start + (until - start) * (i + 1) / list.length)).v; sum += g.w * (state.n === 4 ? ((g.who - seat) % 2 ? -x : x) : -x / 2); });
    return sum / all;
  }

  /**
   * tries, keep: gezogene und behaltene Verteilungen · ms: Zeitgrenze · deals: Verteilungen beim Ansagen ·
   * exact: ab so vielen offenen Karten genau rechnen · take, again: so viel Vorsprung muss das Annehmen im ersten und zweiten Durchgang bringen ·
   * bid: Vorsicht beim Bieten · double: nötige Chance für Kontra
   */
  const SKILL = {
    1: { ms: 30, deals: 14, take: 25, again: 10, bid: 25, double: 0.85 },
    2: { ms: 60, tries: 8, keep: 8, exact: 8, deals: 30, take: 12, again: 3, bid: 12, double: 0.75 },
    3: { ms: 130, tries: 700, keep: 260, exact: 16, deals: 260, take: 4, again: -4, bid: 4, double: 0.7 },
  };

  function chooseTrump({ view, legal, seat, skill, rng, sample, game, level, until }) {
    forecast.wise = level > 3 ? rng : null;
    const state = sample(); const can = (id) => legal.some((a) => a.id === id); const { opt } = state; const deals = dealsFor(game, state, seat, skill.deals, rng, sample); const noise = () => (level === 1 ? (rng() + rng() - 1) * 40 : 0);
    const modes = legal.filter((a) => /^(trumpf|farbe):/.test(a.id)).map((a) => a.id.split(':')[1]); if (can('nehmen')) modes.push(state.up[0]);
    const start = now(); let turn = 0; const slot = () => (level > 3 ? start + (until - start) * ++turn / (modes.length + (state.bid ? 1 : 0)) * (state.phase === 'nehmen' || state.phase === 'farbe' ? 0.4 : 1) : Infinity);   // Profi: jedes Gebot bekommt gleich viel Zeit
    if (state.phase === 'kontra') { const runs = forecast(game, state, state.bid.suit, state.bid.seat, deals, slot()); return expect(game, state, state.bid.suit, state.bid.seat, state.bid.value, 2, runs).ok > skill.double && level > 1 ? 'sur' : 'weiter'; }
    if (state.phase === 'nehmen' || state.phase === 'farbe') {
      let good = null; for (const m of modes) { const x = expect(game, state, m, seat, null, 1, forecast(game, state, m, seat, deals, slot())).v + noise(); if (!good || x > good.x) good = { m, x }; }
      if (level > 3 && state.n > 2 && can('passe')) {
        // Erst rechnen, was meine zweite Wahl später wert wäre, dann das Passen gegen das Nehmen stellen.
        let later = null; if (state.phase === 'nehmen') { const h = maskOf(state.hands[seat]); let m = ''; let v = -1e9; for (const t of state.opt.wide ? MODES : SUITS) if (t !== state.up[0]) { const x = guess(h, t); if (x > v) { v = x; m = t; } } const x = expect(game, state, m, seat, null, 1, forecast(game, state, m, seat, deals, start + (until - start) * 0.6)).v; later = { m, x }; }
        const pass = passing(game, state, seat, deals, rng, until, later); if (good.x < pass + PROFI.dare) return 'passe'; return can('nehmen') && good.m === state.up[0] ? 'nehmen' : `trumpf:${good.m}`;
      }
      const last = state.passes === state.n - 1 && state.phase === 'farbe'; const want = state.phase === 'nehmen' ? skill.take : last ? Math.min(0, skill.again) : skill.again;
      if (can('passe') && good.x < want) return 'passe';
      return can('nehmen') && good.m === state.up[0] ? 'nehmen' : `trumpf:${good.m}`;
    }
    /* Bieten: Was bringt Passen, was ein eigenes Gebot, was Kontra? */
    const { bid } = state; const friend = bid && (state.n === 4 ? (bid.seat - seat) % 2 === 0 : bid.seat === seat); let pass = 0; let fail = 0;
    if (bid) { const runs = forecast(game, state, bid.suit, bid.seat, deals, slot()); const x = expect(game, state, bid.suit, bid.seat, bid.value, state.kontra, runs); pass = friend ? x.v : -x.v; fail = 1 - x.ok; }
    if (can('kontra') && !friend && fail > skill.double) return 'kontra';
    if (can('kontra') && friend && 1 - fail > skill.double && level > 1) return 'kontra';
    let good = null; const own = state.pick ? [state.pick] : modes;            // die Farbe steht schon fest, es fehlt nur noch die Zahl
    const rated = own.map((m) => ({ m, runs: forecast(game, state, m, seat, deals, slot()) }));
    for (const r of rated) { let e = 0; let w = 0; for (const x of r.runs) { e += (x.e + (opt.belote === 'extra' ? 0 : x.b0)) * x.w; w += x.w; } r.e = e / w / (opt.full ? game.allPoints(r.m, true) / 162 : 1); }
    rated.sort((a, b) => b.e - a.e);
    if (opt.points) {
      const steps = game.levels(state).filter((v) => !bid || v > bid.value);
      for (const r of rated.slice(0, 2)) for (const v of steps) { if (v < 250 && v > r.e + 40) continue; if (v >= 250 && r.e < 130) continue; const x = expect(game, state, r.m, seat, v, 1, r.runs); const y = x.v + noise() - (friend && v < 250 ? 4 : 0); if (x.ok > 0.5 && (!good || y > good.x)) good = { m: r.m, x: y, v }; }
    } else for (const r of rated) { const x = expect(game, state, r.m, seat, null, 1, r.runs).v + noise(); if (!good || x > good.x) good = { m: r.m, x }; }
    const floor = bid ? pass : 0;
    if (!good || good.x < floor + skill.bid) return 'passe';
    if (!opt.points) return `trumpf:${good.m}`;
    return state.pick === good.m && can(`biete:${good.v}`) ? `biete:${good.v}` : state.pick === good.m ? 'passe' : `farbe:${good.m}`;
  }

  return {
    top: 4,
    choose({ view, legal, seat, level, rng, sample, game, ms = 1200 }) {
      const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.9, tries: 1200, keep: 600, deals: Math.min(PROFI.most, Math.round(1.2 * ms)) } : SKILL[level] || SKILL[2]; const until = now() + skill.ms;
      if (view.phase !== 'play') {
        // Hat sie die Farbe schon gewählt, steht das Gebot fest: Es wird nur noch einmal nachgerechnet
        return chooseTrump({ view, legal, seat, skill, rng, sample, game, level, until });
      }
      const cards = legal.filter((a) => a.card); if (cards.length === 1) return cards[0].id; 
      const state = sample(); contract(game, state.opt, state.n, state.trump, state.taker); rules = RULES[trump >= 0 ? 'suit' : 'flat'];
      const idOf = (i) => `karte:${CARD[T.back[i]]}`; let worlds;
      const both = [0, 0]; state.decl.forEach((v, s) => { both[side[s]] += v; });
      if (state.n === 2) {
        const few = state.slots.flat().filter((x) => x.under).length; const many = few ? (level > 3 ? Math.min(PROFI.most, 800) : level > 2 ? 120 : 12) : 1; worlds = [];
        for (let k = 0; k < (level === 1 ? 1 : many); k++) {
          if (level > 3 && k > 23 && (k & 7) === 0 && now() > until - skill.ms * 0.7) break;
          const s = k ? sample() : state; begin(s.hands.map(maskOf), state.log.length ? 0 : state.turn, s.slots.flat().filter((x) => x.under && x.top).map((x) => [CODE[x.top], CODE[x.under]]));
          setTable(s); belows[k] = under.slice(); heavy[k] = 1; save(slots[k]); worlds.push(k);
        }
      } else {
        belows.length = 0; prepare(game, state, seat, null); const judging = level > 3 && PROFI.trust > 0 && state.log.length > 0;
        if (level === 1) { for (let i = 0; i < n; i++) got[i] = maskOf(state.hands[i]); replay(state, null); } else worlds = imagine(state, sample, judging ? PROFI.most : Math.min(level > 3 ? PROFI.most : 1e9, skill.tries), skill.keep, rng, until - skill.ms * (level > 3 ? 1 - PROFI.share : 0.6), judging);
      }
      if (level === 1) {
        if (rng() < 0.12) return rng.pick(cards).id;
        const k = weighAll(seat); let b = 0; let high = -1e9; for (let i = 0; i < k; i++) { const v = marks[i] + (rng() + rng() - 1) * 14; if (v > high) { high = v; b = i; } }
        return idOf(options[b]);
      }
      pricing(game, state.opt, state.trump, state.value, state.kontra, both, state.pot);
      if (level > 3) return idOf(deep(seat, worlds, until, rng)[0].c);
      return idOf(explore(seat, worlds, until, state.n === 2 ? (level > 2 ? 10 : 6) : skill.exact)[0].i);
    },
    /** Für Tests und zum Einstellen. */
    _lab: { PROFI, HINT, NT, CC, CI, CV, gauge, TOP: () => TOP, setTable: (t) => { TAB = t; }, deep, imagine, prepare, slots, load, belows, setGot: (h) => got.set(h), replay, NAMES, RULES, HANDS, SKILL, buildGuess, guess, contract, begin, play, pick, legalOf, finishGame, payoff, pricing, tableOf, maskOf, forecast, expect, CARD, CODE, solved, solve, fresh: () => { world++; }, state: () => ({ eyes: [...eyes], tricks: [...tricks], bel: [bel0, bel1], next: (leader + tn) % n, nr, tn, bit: T.at }), setRules: (r) => { rules = r; } },
  };

  /** Zu zweit: laufenden Stich, Punkte und gespielte Karten aus dem Zustand übernehmen. */
  function setTable(s) {
    nr = s.winners.length; tn = 0; gone = 0; for (let k = 0; k < 2; k++) { eyes[k] = s.eyes[k]; tricks[k] = s.tricks[k]; none[k] = 0; }
    for (const x of s.log) gone |= 1 << T.at[CODE[x.card]];
    bel0 = 0; bel1 = 0;
    for (let k = 0; k < 2; k++) { let own = 0; for (const x of s.slots[k]) { if (x.top) own |= 1 << T.at[CODE[x.top]]; if (x.under) own |= 1 << T.at[CODE[x.under]]; } for (const x of s.log) if (x.seat === k) own |= 1 << T.at[CODE[x.card]]; own &= T.kq; for (let g = 0; g < 4; g++) if (count(own & GM[g]) === 2) { if (side[k]) bel1 += 20; else bel0 += 20; } }
    leader = s.turn; if (s.trick.length) { const x = s.trick[0]; leader = x.seat; trick[0] = T.at[CODE[x.card]]; tn = 1; best = 0; pot = val[trick[0]]; const slot = s.slots[x.seat].find((y) => !y.top && y.under); under[trick[0]] = slot ? T.at[CODE[slot.under]] : -1; }
  }
};
