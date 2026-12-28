/*
 * KI für Tarock (Königrufen).
 *
 * Aufbau
 *  1. Rechenkern auf Zahlen: Jede Hand besteht aus fünf Bitmasken (vier Farben und Tarock), das ganze Spiel
 *     steht in einem einzigen Zahlenfeld. Ein Spiel zu Ende zu spielen dauert nur Bruchteile einer Millisekunde.
 *  2. Faustregeln (judge): bewerten jede Karte so, wie ein geübter Spieler denkt. Hält der Stich? Gehört er
 *     dem Partner? Was kostet mich die Karte? Jeder Spieler weiß dabei nur, was er am echten Tisch auch wüsste.
 *  3. Mögliche Verteilungen (imagine): Ausgehend von sample() werden verdeckte Karten getauscht. Verteilungen,
 *     zu denen Gebote und bisherige Züge gut passen, zählen mehr.
 *  4. Vorausrechnung (explore, forecast): jede Möglichkeit in vielen Verteilungen zu Ende spielen und abrechnen.
 *     Das gilt fürs Ausspielen genauso wie fürs Lizitieren, Rufen, Ablegen und Ansagen.
 *
 * Alles Wissen stammt aus sample() und where(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const T = 4;
  const PLAIN = ['789TJNQK', '789TJNQK', '432AJNQK', '432AJNQK'];
  /** Karte als Zahl: Gruppe mal 32 plus Rang. Tarock n hat Rang n - 1, der Sküs 21. */
  const codeOf = (id) => (id[0] === 'T' ? 128 + ((kit.tarock(id) || 22) - 1) : SUITS.indexOf(id[0]) * 32 + PLAIN[SUITS.indexOf(id[0])].indexOf(id[1]));
  const idOf = (c) => (c >> 5 === T ? `T${(c & 31) === 21 ? 0 : (c & 31) + 1}.0` : `${SUITS[c >> 5]}${PLAIN[c >> 5][c & 31]}.0`);
  const PAGAT = 128; const MOND = 148; const SKUES = 149;
  const FULL = [255, 255, 255, 255, (1 << 22) - 1];
  const PT = new Uint8Array(160).fill(1);
  for (let s = 0; s < 4; s++) { PT[s * 32 + 4] = 4; PT[s * 32 + 5] = 7; PT[s * 32 + 6] = 10; PT[s * 32 + 7] = 13; }
  PT[PAGAT] = PT[MOND] = PT[SKUES] = 13;
  const KING = 7;
  function count(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; }
  const top = (x) => 31 - Math.clz32(x);

  /* ---------------------------------------------------------------- */
  /* Laufende Welt                                                      */
  /* ---------------------------------------------------------------- */
  /** Alles, was sich beim Spielen ändert, steht in S. So ist Sichern und Laden eine einzige Kopie. */
  const HAND = 0; const GONE = 20; const NONE = 25; const RUNS = 29; const TC = 34; const TN = 38; const LEAD = 39; const BEST = 40; const POT = 41; const NR = 42; const OVER = 43; const EYES = 44; const TRICKS = 48; const SECRET = 52;
  const OWN = 53; const FOE = 54; const TRD = 55; const TRO = 56; const KID = 57; const KIO = 58; const BIRD = 59; const ULT = 63; const MON = 64; const KFG = 65; const KAI = 66; const LOCK = 67; const REL = 68; const SIDE = 84; const TAL = 88; const LAID = 94; const LEAN = 99; const SIZE = 104;
  const S = new Int32Array(SIZE);

  /** Der Vertrag: ändert sich während eines Spiels nicht. kind 0: Punkte, 1: wenige Stiche, 2: Trischaken. */
  const G = {
    kind: 0, plain: false, seat: 0, king: -1, value: 1, need: 107, aim: [-1, -1, -1, -1], step: 3, bird: [0, 0, 0, 0], cage: [-1, -1, -1, -1], call: [0, 0, 0, 0, 0, 0, 0, 0, 0], times: [1, 1, 1, 1, 1, 1, 1, 1, 1], game: 1, low: [1, 1, 1, 1], shown: [0, 0, 0, 0],
    must: true, last: true, kaiser: true, bonus: false, absolut: false, mond: false, fang: false, still: true, six: true, twice: true, maid: 0, mayor: false, first: 0, all: 0, allSide: 0, open: false,
  };
  const ORDER = ['pagat', 'uhu', 'kakadu', 'marabu', 'ultimo', 'trull', 'koenige', 'absolut'];

  /** Einstellungen des Tisches. */
  function rules(state) {
    const o = state.opt; G.step = state.step; G.must = o.stichzwang; G.last = o.pagatletzt; G.kaiser = o.kaiser !== 'aus'; G.bonus = o.kaiser === 'praemie'; G.absolut = o.absolut; G.mond = o.mondfang; G.fang = o.koenigsfang; G.still = o.still; G.six = o.talonstich; G.twice = o.doppelt; G.maid = o.jungfer === 'doppelt' ? 1 : o.jungfer === 'allein' ? 2 : 0; G.mayor = o.buerger; G.first = state.first; G.need = o.need;
    G.bird[0] = G.bird[1] = G.bird[2] = 1; G.bird[3] = o.marabu ? 1 : 0;
  }
  /** Legt das Spiel fest. calls wie im Zustand oder leer. also: weitere Spieler bei Piccolo und Bettler. */
  function contract(type, seat, king, kinds, rate, calls = {}, also = []) {
    const k = kinds[type]; G.kind = type === 'trischaken' ? 2 : k.low ? 1 : 0; G.plain = !!k.plain; G.open = !!k.open; G.seat = seat ?? 0; G.king = king ? codeOf(king) : -1; G.value = rate(type);
    G.aim.fill(-1); G.low.fill(0); if (G.kind === 1) { G.aim[seat] = k.aim; G.low[seat] = G.value * 2 ** (calls.spiel?.level || 0); for (const x of also) { G.aim[x.seat] = kinds[x.type].aim; G.low[x.seat] = rate(x.type) * 2 ** (calls[`mit${x.seat}`]?.level || 0); } }
    G.game = 2 ** (calls.spiel?.level || 0); G.all = calls.valat ? 8 * 2 ** calls.valat.level : 0; G.allSide = calls.valat ? (calls.valat.side ? 1 : -1) : 0;
    ORDER.forEach((n, i) => { const c = calls[n]; G.call[i] = c ? (c.side ? 1 : -1) : 0; G.times[i] = c ? 2 * 2 ** c.level : 1; if (i < 4) G.cage[i] = c ? c.seat : -1; });
    if (k.bird && !calls[k.bird]) { const i = ORDER.indexOf(k.bird); G.call[i] = 1; G.times[i] = 2; G.cage[i] = seat; }
  }

  /**
   * Neue Welt. hands: 20 Bitmasken, laid: Ablage als Liste von Zahlen, left: Karten, die den Gegnern gehören, talon: verdeckter Talon,
   * knows: Wer hat sich schon als Partner (1) oder Gegner (-1) gezeigt, open: Der gerufene König lag offen im Talon.
   */
  function begin(hands, leader, laid, left, talon, knows, open) {
    S.fill(0); for (let i = 0; i < 20; i++) S[HAND + i] = hands[i]; S[LEAD] = leader; S[KAI] = -1;
    let holder = -1; if (G.king >= 0) for (let p = 0; p < 4; p++) if (S[HAND + p * 5 + (G.king >> 5)] >> (G.king & 31) & 1) holder = p;
    for (let p = 0; p < 4; p++) S[SIDE + p] = G.kind ? (G.aim[p] >= 0 ? 1 : -1) : p === G.seat || p === holder ? 1 : -1;
    for (const c of laid) { S[LAID + (c >> 5)] |= 1 << (c & 31); S[OWN] += PT[c]; }
    for (const c of left) { S[GONE + (c >> 5)] |= 1 << (c & 31); bank(c, -1); }
    if (G.kind === 2) for (let i = 0; i < 6; i++) S[TAL + i] = talon[i]; else if (G.kind === 0) { const mine = G.king >= 0 && talon.includes(G.king) ? 1 : -1; for (const c of talon) bank(c, mine); }
    S[SECRET] = G.king >= 0 && !open && holder !== G.seat && !G.kind ? 1 : 0; for (let p = 0; p < 4; p++) { G.shown[p] = knows ? knows[p] : 0; if (S[SECRET] && G.shown[p] === 1 && p !== G.seat) S[SECRET] = 0; }
    learn();
  }
  /** Zählt eine Karte für eine Seite. */
  function bank(c, side) { if (side > 0) S[OWN] += PT[c]; else S[FOE] += PT[c]; if (c >= PAGAT) { if (PT[c] === 13) S[side > 0 ? TRD : TRO]++; } else if ((c & 31) === KING) S[side > 0 ? KID : KIO]++; }
  /** Wer weiß was über die Parteien? 1 Partner, -1 Gegner, 0 unbekannt. */
  function learn() {
    for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) {
      let r = S[SIDE + p] === S[SIDE + q] ? 1 : -1;
      if (G.kind === 1 && S[SIDE + p] === 1) r = -1; else if (G.kind === 2) r = -1;
      else if (S[SECRET] && p !== q && q !== G.seat && !(p !== G.seat && S[SIDE + p] === 1)) r = G.shown[q] === -1 ? (p === G.seat ? -1 : 1) : 0;
      S[REL + p * 4 + q] = p === q ? 1 : r;
    }
  }

  function play(p, c) {
    const g = c >> 5; const r = c & 31; S[HAND + p * 5 + g] &= ~(1 << r);
    const tn = S[TN]; if (S[SECRET] && p !== G.seat) suspect(p, c, g, tn);
    S[GONE + g] |= 1 << r;
    if (tn === 0) { S[LEAD] = p; S[BEST] = 0; S[POT] = PT[c]; S[RUNS + g]++; S[LOCK] = 0; if (G.plain && g === T) S[NONE + p] |= 15; } else {
      const lg = S[TC] >> 5; if (g !== lg) S[NONE + p] |= 1 << lg | (g !== T ? 16 : 0);
      S[POT] += PT[c]; if (!S[LOCK]) { const b = S[TC + S[BEST]]; const bg = b >> 5; if (g === bg ? c > b : g === T && !G.plain) S[BEST] = tn; }
    }
    S[TC + tn] = c; S[TN] = tn + 1;
    if (tn >= 2 && PT[c] === 13 && c >= PAGAT && G.kaiser && !S[LOCK] && (!G.plain || S[TC] >= PAGAT)) {
      let bits = 0; let at = 0; for (let k = 0; k <= tn; k++) { const x = S[TC + k]; if (x === PAGAT) { bits |= 1; at = k; } else if (x === MOND) bits |= 2; else if (x === SKUES) bits |= 4; }
      if (bits === 7) { S[BEST] = at; S[LOCK] = 1; }
    }
    if (c === G.king && S[SECRET]) { S[SECRET] = 0; learn(); }
    if (tn === 3) finish();
  }
  const seatAt = (k) => (S[LEAD] + k * G.step) & 3;
  function finish() {
    const w = seatAt(S[BEST]); const nr = S[NR]; let pot = S[POT]; const side = S[SIDE + w];
    if (G.kind === 2) { if (G.six) { if (nr < 6) pot += PT[S[TAL + nr]]; } else if (nr === 11) for (let i = 0; i < 6; i++) pot += PT[S[TAL + i]]; }
    else if (G.kind === 0) {
      for (let k = 0; k < 4; k++) {
        const c = S[TC + k];
        if (PT[c] === 13) { bank(c, side); if (c === MOND && G.mond) { const by = S[SIDE + seatAt(k)]; if (by !== side) S[MON] = side; } }
        if (c === G.king && (c & 31) === KING) { if (nr === 11) S[ULT] = side; else if (side < 0) S[KFG] = -1; }
        if (nr > 7 && c === PAGAT + 11 - nr && !G.plain && G.bird[11 - nr]) { const by = seatAt(k); S[BIRD + 11 - nr] = by === w ? S[SIDE + by] : -S[SIDE + by]; }
      }
      let rest = 0; for (let k = 0; k < 4; k++) if (PT[S[TC + k]] !== 13) rest += PT[S[TC + k]]; if (side > 0) S[OWN] += rest; else S[FOE] += rest;
    }
    if (S[LOCK]) S[KAI] = w; S[EYES + w] += pot; S[TRICKS + w]++; S[NR] = nr + 1; S[LEAD] = w; S[TN] = 0; S[POT] = 0; S[BEST] = 0; S[LOCK] = 0;
    if (nr === 11) S[OVER] = 1; else if (G.kind === 1) { let on = 0; for (let p = 0; p < 4; p++) if (G.aim[p] >= 0 && S[TRICKS + p] <= G.aim[p]) on = 1; if (!on) S[OVER] = 1; }
  }
  /** Was der Tisch aus einer Karte über die Partei vermutet, bis der König fällt. In Hundertsteln. */
  function suspect(p, c, g, tn) {
    let d = 0;
    if (tn === 0) d = g === T ? 30 : g === G.king >> 5 ? -20 : -25; else if (seatAt(S[BEST]) === G.seat) { if (PT[c] >= 7) d = 40; else if (tn === 3) d = -12; }
    const x = S[LEAN + p] + d; S[LEAN + p] = x > 90 ? 90 : x < -90 ? -90 : x;
  }

  /* ---------------------------------------------------------------- */
  /* Erlaubte Karten                                                    */
  /* ---------------------------------------------------------------- */
  const opts = new Uint8Array(32); const marks = new Float64Array(32);
  const U = new Int32Array(5); const open = new Uint8Array(5);         // was p nicht sieht und noch kommen kann
  function look(p) {
    const own = p === G.seat; for (let g = 0; g < 5; g++) { U[g] = FULL[g] & ~S[GONE + g] & ~S[HAND + p * 5 + g]; if (own) U[g] &= ~S[LAID + g]; open[g] = count(U[g]); }
  }
  let nOpt = 0;
  /** Karten einer Maske, von oben. Gleichwertige Nachbarn werden zusammengefasst, es bleibt die niedrigste. */
  function push(g, mask, merge) {
    let last = -1; let near = 0; if (merge) { near = U[g]; for (let k = 0; k < S[TN]; k++) if (S[TC + k] >> 5 === g) near |= 1 << (S[TC + k] & 31); }
    while (mask) {
      const r = top(mask); mask ^= 1 << r; const c = g * 32 + r;
      if (merge && last >= 0 && PT[c] === PT[g * 32 + last] && (near >>> r & ((1 << (last - r)) - 1)) === 0) { opts[nOpt - 1] = c; last = r; continue; }
      opts[nOpt++] = c; last = r;
    }
  }
  function legal(p, merge) {
    nOpt = 0; const at = HAND + p * 5; const tn = S[TN]; const tar = S[at + T];
    if (tn === 0) {
      let t = tar; if (G.plain && (S[at] | S[at + 1] | S[at + 2] | S[at + 3])) t = 0;
      if (G.kind) { if (G.last && t & (t - 1)) t &= ~1; } else if (t) { const f = caged(p, t); if (f || S[at] | S[at + 1] | S[at + 2] | S[at + 3]) t = f; }
      if (t) push(T, t, merge); for (let s = 0; s < 4; s++) if (S[at + s]) push(s, S[at + s], merge); return nOpt;
    }
    const lg = S[TC] >> 5; let g = S[at + lg] ? lg : T; let m = S[at + g];
    if (!m) { for (let s = 0; s < 4; s++) if (S[at + s]) push(s, S[at + s], merge); return nOpt; }
    if (G.kind) {
      const b = S[TC + S[BEST]]; const bg = b >> 5; const br = b & 31;
      if (g === T && G.kaiser && m & 1 && trull() === 6) { if (G.must) { opts[0] = PAGAT; nOpt = 1; return 1; } }
      else if (g === T && G.last && m & (m - 1)) m &= ~1;
      if (G.must && !S[LOCK]) { let over = bg === g ? m & ~((2 << br) - 1) : g === T ? m : 0; if (g === T && G.kaiser && (trull() & 3) === 3) over = 0; if (over) m = over; }
    } else if (g === T) m = caged(p, m) || m;
    push(g, m, merge); return nOpt;
  }
  const trull = () => { let bits = 0; for (let k = 0; k < S[TN]; k++) { const x = S[TC + k]; bits |= x === PAGAT ? 1 : x === MOND ? 2 : x === SKUES ? 4 : 0; } return bits; };
  /** Ohne die angesagten Vögel, die noch warten müssen. */
  function caged(p, m) { for (let b = 0; b < 4; b++) if (G.cage[b] === p && S[NR] < 11 - b) m &= ~(1 << b); return m; }

  /* ---------------------------------------------------------------- */
  /* Faustregeln für Spiele nach Punkten                                */
  /* ---------------------------------------------------------------- */
  /** Wahrscheinlichkeit, dass eine von drei Händen keine von n Karten hat. */
  const MISS = Float64Array.from({ length: 33 }, (_, n) => (2 / 3) ** n);
  /**
   * Gewichte in Drittelpunkten, durch Selbstspiel eingestellt.
   * later: erwartete Punkte je Mitspieler · mate: wie oft ein Partner den Stich noch holt · trump, fade, flat: was ein Tarock später noch wert ist ·
   * king: Wert einer höchsten Farbkarte später · blank: eine Farbe loswerden · lead*: Ausspielen · search: gerufene Farbe anspielen ·
   * hope: den Pagat für den letzten Stich aufheben · guard: letztes Tarock gegen einen fremden Vogel behalten · unknown, trust: Umgang mit unbekannter Partei · tempo: was das nächste Ausspielen wert ist
   */
  const NAMES = ['later', 'mate', 'trump', 'fade', 'flat', 'king', 'blank', 'leadTrump', 'leadHigh', 'leadLong', 'leadPlain', 'leadAgain', 'leadMateVoid', 'leadFoeVoid', 'search', 'hope', 'guard', 'unknown', 'trust', 'tempo'];
  const weights = (list) => { const W = {}; NAMES.forEach((n, i) => { W[n] = list[i]; }); W.FADE = Float64Array.from({ length: 33 }, (_, n) => W.trump * Math.exp(-W.fade * n) + W.flat); return W; };
  const RULES = {
    rufer: {
      spieler: weights([0.28, 0.62, 27.57, 0.34, 3.77, 3.07, 1.52, -2.34, 1.67, 1.94, -2, 3.82, 6.08, 0.84, -5.09, 1.5, -3.63, 0.53, 0.54, 0]),
      partner: weights([0.58, 1, 14.76, 0.34, 1.66, 1.83, 1.6, -0.59, 0.07, 2, 1.86, -4.44, 7.5, -3.62, -2.28, 6.91, 0, 0.5, 0.25, -3.17]),
      gegner: weights([-2.65, 0.82, 22.23, 0.54, 2, -2.66, 3, -3, 0.82, 3.89, 5.26, -0.54, 4.29, -4.4, 4.76, 1.67, 3.82, 0.71, 0.62, -3.86]),
    },
    solo: {
      spieler: weights([1.49, 0.87, 16.43, 0.2, 2, 4.87, 4.83, 1.87, 3.74, 3.77, -0.52, 1.21, 4.2, -2.28, -2.89, 4.17, 0.33, 0.33, 0.09, -2.43]),
      gegner: weights([-3.69, 1, 18.44, 0.53, 8.31, 4.09, -0.01, -3, -0.68, -0.48, 5.58, -2, 2.54, 1.78, 0, 3.58, 5.26, 0.04, 0.18, -1.76]),
    },
    farbe: {
      spieler: weights([1.22, 0.81, 2, 0.49, -3.4, 10.49, 5.15, 0, -1.9, 0, 1.04, 2.75, 2.21, 5.87, 0, 0, -2.58, 0.7, 0.5, -1.32]),
      gegner: weights([4.11, 0.71, 13.33, 0.43, 1.69, 8.92, 0, 0, 1.85, 1.28, -1.28, 0, 0.19, 0, 1.08, 1.05, 0, 0.37, 0.5, 3.5]),
    },
  };
  const brain = [null, null, null, null];
  function assign() { const set = G.plain ? RULES.farbe : G.king >= 0 ? RULES.rufer : RULES.solo; for (let p = 0; p < 4; p++) brain[p] = p === G.seat ? set.spieler : S[SIDE + p] === 1 ? set.partner : set.gegner; }

  /** Chance, dass Sitz q (noch nicht gespielt) die Karte c übernimmt. lg: ausgespielte Gruppe. */
  function overtake(q, c, lg) {
    const none = S[NONE + q]; const dry = G.plain || none >> T & 1 ? 0 : 1 - MISS[open[T]]; const g = c >> 5; const h = count(U[g] & ~((2 << (c & 31)) - 1));
    if (lg === T) return none >> T & 1 ? 0 : 1 - MISS[h];
    const free = none >> lg & 1 ? 1 : MISS[open[lg]];
    if (g === T) return none >> T & 1 ? 0 : free * (1 - MISS[h]);
    return (1 - free) * (1 - MISS[h]) + free * dry;
  }
  /** Für wie wahrscheinlich hält p, dass q ein Gegner ist, solange der König fehlt? */
  function doubt(p, q, W) {
    const base = p === G.seat ? 0.66 : 0.5; const x = base + (W.unknown - 0.5) * 0.5 - W.trust * 0.005 * (p === G.seat ? S[LEAN + q] : -S[LEAN + q]); return x < 0.05 ? 0.05 : x > 0.95 ? 0.95 : x;
  }
  const beats = (c, b) => { const g = c >> 5; return g === b >> 5 ? c > b : g === T && !G.plain; };

  /** Bewertet Karte c für Sitz p in Drittelpunkten. */
  function judge(p, c, W) {
    const g = c >> 5; const r = c & 31; const tn = S[TN]; const lg = tn ? S[TC] >> 5 : g; const rest = 3 - tn; const at = HAND + p * 5; const total = S[POT] + PT[c] + rest * W.later; let ours;
    const b = tn ? S[TC + S[BEST]] : 0;
    if (tn === 0 || (!S[LOCK] && beats(c, b)) || (c === PAGAT && tn > 1 && G.kaiser && trull() === 6)) {
      ours = 1; for (let k = 1; k <= rest; k++) { const q = (p + k * G.step) & 3; const a = S[REL + p * 4 + q]; if (a === 1) continue; ours *= 1 - overtake(q, c, lg) * (a === 0 ? doubt(p, q, W) : 1); }
    } else {
      const w = seatAt(S[BEST]); const a = S[REL + p * 4 + w]; let mine = a === 1 ? 1 : a === -1 ? 0 : 1 - doubt(p, w, W);
      for (let k = 1; k <= rest; k++) {
        const q = (p + k * G.step) & 3; const x = S[REL + p * 4 + q]; const o = S[LOCK] ? 0 : overtake(q, b, lg);
        if (x === -1) mine *= 1 - o; else if (x === 1) mine += (1 - mine) * o * W.mate; else mine += (1 - doubt(p, q, W) - mine) * o * 0.8;
      }
      ours = mine;
    }
    let v = (total + W.tempo) * (2 * ours - 1);
    // Was die Karte später noch wert wäre
    if (S[NR] < 11) {
      if (g === T) {
        const h = count(U[T] & ~((2 << r) - 1)); v -= W.FADE[h]; const n = count(S[at + T]);
        if (c === PAGAT && !G.plain) { const hope = n - 1 - open[T] * 0.35; if (hope > 0) v -= W.hope * (hope > 3 ? 3 : hope); }
        if (n === 1 && W.guard) for (let x = 0; x < 4; x++) if (G.cage[x] >= 0 && S[SIDE + G.cage[x]] !== S[SIDE + p]) v -= W.guard * 3;
      } else {
        const left = S[at + g] & ~(1 << r); if (open[g] > 0 && (U[g] >>> (r + 1)) === 0) v -= W.king * (1 - MISS[open[g]]);
        if (left === 0 && S[at + T]) v += W.blank;
      }
    }
    if (tn === 0) {
      if (g === T) { v += W.leadTrump + W.leadLong * (count(S[at + T]) - open[T] / 3); if ((U[T] >>> (r + 1)) === 0) v += W.leadHigh; } else {
        if (U[g] >>> (r + 1)) v += W.leadPlain; v += S[RUNS + g] * W.leadAgain; if (S[SECRET] && g === G.king >> 5) v += W.search;
        for (let k = 1; k < 4; k++) { const q = (p + k) & 3; const none = S[NONE + q]; if (!(none >> g & 1) || none >> T & 1) continue; const a = S[REL + p * 4 + q]; v += a === 1 ? W.leadMateVoid : a === -1 ? W.leadFoeVoid : 0; }
      }
    }
    return v;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln für Trischaken, Piccolo und Bettler                    */
  /* ---------------------------------------------------------------- */
  /** Wie gefährlich ist eine Karte später? 0: gewinnt nie, 1: gewinnt sicher. */
  function danger(p, c) {
    const g = c >> 5; const under = U[g] & ((1 << (c & 31)) - 1); const over = open[g] - count(under);
    if (g === T) return open[T] === 0 ? 1 : (count(under) + 0.5) / (open[T] + 1);
    if (open[g] === 0) return open[T] ? 0.5 : 1; return (1 - MISS[count(under)]) * MISS[over] * 0.9;
  }
  /**
   * Gewichte: dump: Gefährliches loswerden · spare: dasselbe, solange noch ein Stich fehlt · hot: ab so vielen drohenden Stichen lieber keinen mehr nehmen ·
   * hit: dem Spieler einen Stich geben · early: dasselbe, solange ihm noch einer fehlt · keep: als Gegner hohe Karten abwerfen · cash: dasselbe, solange ihm noch einer fehlt oder reicht (Piccolo) · pts, take, fear: Trischaken, Punkte im Stich, der Stich selbst, spätere Gefahr
   */
  const LOW = { dump: 10, spare: 10, hot: 1.4, hit: 30, early: 1.5, keep: 2.2, cash: 15, pts: 0.5, take: 7, fear: 13.5, throw: 1.2, risk: 1.3 };
  /** Muss der Spieler q den Stich nehmen, wenn b oben liegt? Liegt sein Blatt offen, weiß man es genau. */
  function forced(q, b, lg) {
    if (!G.open || S[NR] === 0) return overtake(q, b, lg); const h = HAND + q * 5; const over = b & 31;
    if (S[h + lg]) return b >> 5 === lg && S[h + lg] >>> (over + 1) ? 1 : 0; if (!S[h + T]) return 0; return b >> 5 !== T || S[h + T] >>> (over + 1) ? 1 : 0;
  }
  const lowOf = [LOW, LOW, LOW, LOW];
  function judgeLow(p, c) {
    const W = lowOf[p];
    const g = c >> 5; const tn = S[TN]; const lg = tn ? S[TC] >> 5 : g; const rest = 3 - tn; const b = tn ? S[TC + S[BEST]] : 0; const up = tn === 0 || (!S[LOCK] && beats(c, b)) || (c === PAGAT && trull() === 6 && G.kaiser); const d = danger(p, c);
    if (G.kind === 2 || (G.aim[p] >= 0 && S[TRICKS + p] <= G.aim[p])) {
      let mine = up ? 1 : 0; if (up) for (let k = 1; k <= rest; k++) mine *= 1 - overtake((p + k * G.step) & 3, c, lg) * 0.95;
      if (G.kind === 2) {
        const extra = S[NR] < 6 && G.six ? 3.9 : 0;
        return -mine * ((S[POT] + PT[c] + rest * 3.5 + extra) * W.pts + W.take) * (1 + S[EYES + p] / 90 * W.risk) + (1 - mine) * PT[c] * W.throw + d * W.fear;
      }
      const want = G.aim[p] - S[TRICKS + p]; if (want <= 0) return -mine * 30 + d * W.dump;
      let hot = 0; const h = HAND + p * 5; for (let s = 0; s < 5; s++) { let m = S[h + s]; while (m) { const r = top(m); m ^= 1 << r; if (s * 32 + r !== c) hot += danger(p, s * 32 + r); } }   // so viele Stiche drohen ohnehin noch
      return (hot < want + W.hot ? 12 : -12) * mine + d * W.spare * (hot > want ? 1 : 0.3);
    }
    // Gegner: Der Spieler soll Stiche bekommen. Kommt er noch, bleibt man klein, sonst wirft man Hohes ab.
    let hit = 0; const lead = up ? c : b;
    for (let k = 1; k <= rest; k++) { const q = (p + k * G.step) & 3; if (G.aim[q] < 0 || S[TRICKS + q] > G.aim[q]) continue; let x = forced(q, lead, lg); for (let j = k + 1; j <= rest; j++) x *= 1 - overtake((p + j * G.step) & 3, lead, lg) * 0.5; x *= S[TRICKS + q] < G.aim[q] ? W.early : W.hit; if (x > hit || !hit) hit = x; }
    if (tn && !up) { const w = seatAt(S[BEST]); if (G.aim[w] >= 0 && S[TRICKS + w] <= G.aim[w]) { let x = 1; for (let k = 1; k <= rest; k++) x *= 1 - overtake((p + k * G.step) & 3, b, lg); x *= S[TRICKS + w] < G.aim[w] ? W.early : W.hit; if (x > hit || !hit) hit = x; } }
    return hit + d * (G.aim[G.seat] > 0 ? W.cash : W.keep);
  }

  /** Bewertet alle erlaubten Karten von p; Rückgabe: Anzahl. */
  function weighAll(p) {
    look(p); const n = legal(p, true); if (n === 1) { marks[0] = 0; return 1; }
    if (G.kind) for (let k = 0; k < n; k++) marks[k] = judgeLow(p, opts[k]); else { const W = brain[p]; for (let k = 0; k < n; k++) marks[k] = judge(p, opts[k], W); }
    return n;
  }
  function pick(p) { const n = weighAll(p); let b = 0; for (let k = 1; k < n; k++) if (marks[k] > marks[b]) b = k; return opts[b]; }
  let luck = null;   // Stufe 4 spielt auch vor dem ersten Stich mit der gelernten Spielweise voraus
  function finishGame() { if (luck && !G.kind) { finishWise(luck); return; } while (!S[OVER]) { const p = seatAt(S[TN]); play(p, pick(p)); } }

  /* ---------------------------------------------------------------- */
  /* Abrechnung (gleiche Regeln wie game.js, ohne Radl)                 */
  /* ---------------------------------------------------------------- */
  const PRIZE = [1, 2, 3, 4, 1, 1, 1, 1];
  const outcome = new Int8Array(8); let valat = 0;
  function outcomes() {
    for (let b = 0; b < 4; b++) outcome[b] = S[BIRD + b]; outcome[4] = S[ULT]; outcome[5] = S[TRD] === 3 ? 1 : S[TRO] === 3 ? -1 : 0; outcome[6] = S[KID] === 4 ? 1 : S[KIO] === 4 ? -1 : 0; outcome[7] = S[OWN] >= 135 ? 1 : S[FOE] >= 135 ? -1 : 0;
    let t = 0; for (let p = 0; p < 4; p++) if (S[SIDE + p] === 1) t += S[TRICKS + p]; valat = t === 12 ? 1 : t === 0 ? -1 : 0;
  }
  /** Punkte der Spielerpartei von jedem Gegner. */
  function valueD() {
    outcomes(); let v; if (G.all) v = (valat === G.allSide ? 1 : -1) * G.allSide * G.value * G.all * G.game; else if (valat) v = valat * G.value * 4 * G.game; else v = (S[OWN] >= G.need ? 1 : -1) * G.value * G.game;
    const quiet = !G.all && !valat;
    for (let i = 0; i < 8; i++) { const c = G.call[i]; if (c) v += (outcome[i] === c ? c : -c) * PRIZE[i] * G.times[i]; else if (quiet && G.still && (i !== 7 || G.absolut)) v += outcome[i] * PRIZE[i]; }
    if (quiet) { if (G.mond) v += S[MON]; if (G.fang) v += S[KFG]; if (G.bonus && S[KAI] >= 0) v += S[SIDE + S[KAI]]; }
    return v;
  }
  /** Punkte der fertig gespielten Welt für einen Sitz. */
  function payoff(p) {
    if (G.kind === 2) return trischaken(p);
    if (G.kind === 1) { let v = 0; for (let q = 0; q < 4; q++) if (G.aim[q] >= 0) { const x = (S[TRICKS + q] === G.aim[q] ? 1 : -1) * G.low[q]; v += q === p ? 3 * x : -x; } return v; }
    const v = valueD(); if (S[SIDE + p] !== 1) return -v; let n = 0; for (let q = 0; q < 4; q++) if (S[SIDE + q] === 1) n++; return n === 1 ? 3 * v : v;
  }
  function trischaken(p) {
    let most = 0; let maids = 0; for (let q = 0; q < 4; q++) if (S[EYES + q] > most) most = S[EYES + q]; for (let q = 0; q < 4; q++) if (S[TRICKS + q] === 0) maids++;
    const alone = G.maid === 2 && maids > 0; let v = 0; const lost = S[EYES + p] === most; let to = 0; for (let q = 0; q < 4; q++) if (alone ? S[TRICKS + q] === 0 : S[EYES + q] !== most) to++;
    for (let q = 0; q < 4; q++) {
      if (S[EYES + q] !== most) continue; let x = G.value; if (G.twice && q === G.first) x *= 2; if (G.maid === 1 && maids) x *= 2; if (G.mayor && most > 105) x *= 2; if (alone) x *= 2;
      if (q === p) v -= x * to; else if (!lost && (!alone || S[TRICKS + p] === 0)) v += x;
    }
    return v;
  }

  /* ---------------------------------------------------------------- */
  /* Endspiel: die letzten Stiche genau ausrechnen                      */
  /* ---------------------------------------------------------------- */
  const stack = Array.from({ length: 32 }, () => new Int32Array(SIZE)); const moves = Array.from({ length: 32 }, () => new Uint8Array(24));
  const alone = () => { let n = 0; for (let p = 0; p < 4; p++) if (S[SIDE + p] === 1) n++; return n === 1; };
  const chief = () => { let n = 0; for (let p = 0; p < 4; p++) if (G.aim[p] >= 0) n++; return n; };
  /** Wert aus Sicht der Spielerpartei. */
  const leaf = () => (G.kind ? payoff(G.seat) / 3 - S[TRICKS + G.seat] * 0.01 : valueD() + (S[OWN] - 105) * POINT * G.value);
  /** Bester Ausgang für die Spielerpartei, wenn alle die Karten kennen (Alpha-Beta). */
  function solve(depth, alpha, beta) {
    if (S[OVER]) return leaf(); const p = seatAt(S[TN]); look(p); const n = legal(p, true); const list = moves[depth]; for (let k = 0; k < n; k++) list[k] = opts[k]; const max = S[SIDE + p] === 1; let value = max ? -1e9 : 1e9;
    if (n === 1) { play(p, list[0]); return solve(depth + 1, alpha, beta); }
    const keep = stack[depth]; keep.set(S);
    for (let k = 0; k < n; k++) {
      if (k) S.set(keep); play(p, list[k]); const v = solve(depth + 1, alpha, beta);
      if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return value;
  }
  /** Spielt nach Faustregel weiter, bis nur noch most Karten offen sind, und rechnet dann genau. Rückgabe: Wert für me. */
  function finishExact(me, most) {
    while (!S[OVER] && 48 - S[NR] * 4 - S[TN] > most) { const p = seatAt(S[TN]); play(p, pick(p)); }
    if (S[OVER]) return shaped(me); const v = solve(0, -1e9, 1e9); return S[SIDE + me] === 1 ? v * (alone() ? 3 : 1) : -v;
  }

  /* ---------------------------------------------------------------- */
  /* Rufen, Talon und Ablegen nach Faustregel                           */
  /* ---------------------------------------------------------------- */
  const mine = new Int32Array(5);      // Hand des Spielers, während er tauscht
  /** Welchen König ruft man mit dieser Hand? Die Farbe, von der man am wenigsten hat, am liebsten ohne Dame. */
  function callFor(m, at) {
    for (let r = KING; r > 3; r--) {
      let best = -1; let low = 1e9; for (let g = 0; g < 4; g++) { const x = m[at + g]; if (x >> r & 1) continue; const v = count(x) * 2 + (x >> 6 & 1) + (x >> 5 & 1) * 0.5; if (v < low) { low = v; best = g * 32 + r; } }
      if (best >= 0) return best;
    }
    return KING;
  }
  const worth = (c) => (c >= PAGAT ? 9 + (c & 31) * 0.35 : PT[c] === 13 ? 12 : PT[c] * 0.6);
  /** Wie gut ist eine Hälfte des Talons? Die andere Hälfte zählt für die Gegner. */
  function halfValue(take, leave, king) { let v = 0; for (const c of take) v += worth(c) + (c === king ? 25 : 0); for (const c of leave) v -= PT[c] * 0.5; return v; }
  /** Legt n Karten aus mine ab: erst ganze Farben loswerden, dann hohe Karten ohne Schutz in Sicherheit bringen. */
  function layAway(n, king) {
    const out = []; const free = [0, 0, 0, 0]; const size = [0, 0, 0, 0];
    for (let g = 0; g < 4; g++) { free[g] = mine[g] & 127; if (king >= 0 && king >> 5 === g) free[g] &= ~(1 << (king & 31)); size[g] = count(free[g]); }
    let pickSet = 0; let high = -1; const lone = (g) => (mine[g] >> KING & 1 ? 0 : 1);
    for (let set = 1; set < 16; set++) { let k = 0; let v = 0; for (let g = 0; g < 4; g++) if (set >> g & 1) { k += size[g]; v += size[g] ? 3 + lone(g) * 3 : 0; let m = free[g]; while (m) { const r = top(m); m ^= 1 << r; v += PT[g * 32 + r] * (lone(g) ? 0.5 : 0.2); } } if (k <= n && v > high) { high = v; pickSet = set; } }
    for (let g = 0; g < 4; g++) if (pickSet >> g & 1) { let m = free[g]; while (m) { const r = top(m); m ^= 1 << r; out.push(g * 32 + r); } free[g] = 0; }
    while (out.length < n) {
      let best = -1; let v = -1e9; for (let g = 0; g < 4; g++) { let m = free[g]; while (m) { const r = top(m); m ^= 1 << r; const x = PT[g * 32 + r] * (lone(g) ? 1 : 0.4) - count(free[g]) + lone(g) * 2; if (x > v) { v = x; best = g * 32 + r; } } }
      if (best < 0) { let t = mine[T] & ~(1 | 3 << 20); for (const c of out) if (c >= PAGAT) t &= ~(1 << (c - PAGAT)); best = PAGAT + top(t & -t); } else free[best >> 5] &= ~(1 << (best & 31));
      out.push(best);
    }
    for (const c of out) mine[c >> 5] &= ~(1 << (c & 31)); return out;
  }
  const buf = new Int32Array(20);
  /** Spielt ein Spiel ab dem Gebot: rufen, tauschen, ausspielen. deal: { h: 20 Masken, t: Talon }. how: feste Entscheidungen { king, half, lay }. Der Vertrag steht schon in G. */
  function launch(deal, seat, size, mate, first, how) {
    const { h, t } = deal; for (let i = 0; i < 20; i++) buf[i] = h[i]; let laid = []; let left = []; let king = G.king; const at = seat * 5;
    if (mate) { king = how?.king ?? callFor(h, at); G.king = king; }
    if (size) {
      let take = t; if (size === 3) { const a = t.slice(0, 3); const b = t.slice(3); const second = how?.half !== undefined ? how.half === 1 : halfValue(b, a, king) > halfValue(a, b, king); take = second ? b : a; left = second ? a : b; }
      for (let g = 0; g < 5; g++) mine[g] = h[at + g]; for (const c of take) mine[c >> 5] |= 1 << (c & 31);
      if (how?.lay) { laid = how.lay; for (const c of laid) mine[c >> 5] &= ~(1 << (c & 31)); } else laid = layAway(size, king); for (let g = 0; g < 5; g++) buf[at + g] = mine[g];
    }
    begin(buf, first, laid, left, size ? [] : t, null, size > 0 && king >= 0 && t.includes(king)); assign(); finishGame();
  }

  /* ---------------------------------------------------------------- */
  /* Mögliche Verteilungen                                              */
  /* ---------------------------------------------------------------- */
  const now = () => performance.now();
  const HID = 54;                              // so viele verdeckte Karten sind es höchstens
  const cards = new Uint8Array(HID); const at = new Uint8Array(HID); const may = new Uint8Array(HID); let hidden = 0;
  const base = new Int32Array(20);             // was offen in einer Hand liegt oder schon gespielt ist
  const cur = new Int32Array(30);              // verdeckte Karten je Ort (4 Hände, Ablage, Talon)
  const fit = new Float64Array(4); let info = null;

  /** Bereitet die Stichproben vor: Was kann wo liegen, und was hat jeder geboten? */
  function prepare(state, me, game) {
    rules(state); const w = game.where(state, me); hidden = w.pool.length; base.fill(0); const put = (c, p) => { base[p * 5 + (c >> 5)] |= 1 << (c & 31); };
    w.pool.forEach((id, i) => { cards[i] = codeOf(id); let bits = 0; for (const p of w.may.get(id)) bits |= 1 << p; may[i] = bits; });
    const secret = new Set(w.pool); for (let p = 0; p < 4; p++) for (const id of state.hands[p]) if (!secret.has(id)) put(codeOf(id), p); for (const x of state.log) put(codeOf(x.card), x.seat);
    const g = state.game; const order = (p) => ((p - state.first + 4) * state.step) % 4; const taken = g?.half === 2 ? state.talon : g?.half === 0 || g?.half === 1 ? state.talon.slice(g.half * 3, g.half * 3 + 3) : [];
    const laid = state.laid.filter((c) => !secret.has(c)).map(codeOf); const extra = new Int32Array(5); for (const c of laid) extra[c >> 5] |= 1 << (c & 31);
    info = {
      me, laid, extra, seat: g ? g.seat : -1, log: state.log.map((x) => ({ seat: x.seat, c: codeOf(x.card) })), taken: taken.reduce((m, id) => { const c = codeOf(id); m[c >> 5] |= 1 << (c & 31); return m; }, new Int32Array(5)),
      left: g && (g.half === 0 || g.half === 1) ? state.talon.slice(3 - g.half * 3, 6 - g.half * 3).map(codeOf) : [], known: state.shown ? [] : state.talon.filter((c) => !secret.has(c)).map(codeOf), leader: state.log.length ? state.log[0].seat : state.turn,
      says: says(state), hides: !!g && g.seat !== me && state.laid.length > 0, sides: state.sides.map((x) => (x === null ? 0 : x ? 1 : -1)), open: state.shown && !!g?.king && state.talon.includes(g.king), bids: state.bids.map((b) => (!b || b === 'vorhand' ? 0 : b === 'weiter' ? 1 : KINDS[b].low ? 2 : KINDS[b].mate ? 3 : 4)), late: state.bids.map((b, p) => b === 'weiter' && !!state.high && order(p) > order(state.high.seat)),   // Wer nach einem hohen Gebot passt, verrät weniger
    };
    if (g) contract(g.type, g.seat, g.king, KINDS, (t) => game.rate(state, t), state.calls, state.also);
  }
  let KINDS = null;
  /** Was jeder angesagt hat, als Bits: 1 Trull, 2 vier Könige, 4 ein Vogel, 8 Kontra oder Re, 16 Valat. */
  function says(state) {
    const out = [0, 0, 0, 0]; const { calls } = state; const { bird } = state.game ? KINDS[state.game.type] : {}; if (state.game && !KINDS[state.game.type].low) for (const k in calls) { const { seat } = calls[k]; if (k !== 'spiel' && k !== bird) out[seat] |= k === 'trull' ? 1 : k === 'koenige' ? 2 : k === 'valat' ? 16 : BIRDS.includes(k) ? 4 : 0; }
    for (const x of state.raises) if (state.game && !KINDS[state.game.type].low) out[x.seat] |= 8; return out;
  }
  const BIRDS = ORDER.slice(0, 4);
  /** Übernimmt die Verteilung aus einer Stichprobe. */
  function startDeal(state) {
    const spot = new Map(); for (let p = 0; p < 4; p++) for (const id of state.hands[p]) spot.set(codeOf(id), p); for (const id of state.laid) spot.set(codeOf(id), 4); if (!state.shown) for (const id of state.talon) spot.set(codeOf(id), 5);
    cur.fill(0); for (let i = 0; i < hidden; i++) { const p = spot.get(cards[i]); at[i] = p; cur[p * 5 + (cards[i] >> 5)] |= 1 << (cards[i] & 31); }
    for (let p = 0; p < 4; p++) fit[p] = fitOf(p);
  }
  /**
   * Was ein Gebot über das Blatt verrät: Logarithmus der Chance, mit diesem Blatt so zu bieten, aus Testspielen gelernt.
   * Merkmale: Zahl der Tarock, davon hohe (ab 17), Könige, leere Farben, Damen und Reiter.
   */
  const BID = { solo: [-19.28, 1.73, 1.9, 1.49, 0.21, 0.19], mate: [-7.65, 0.72, 0.46, 0.27, -0.32, -0.07], low: [7.03, -2.13, -0.46, -2.84, 0.54, -0.83] };
  const MILD = 0.9;
  const start = new Int32Array(5);
  const logit = (w, a, b, c, d, e) => 1 / (1 + Math.exp(-(w[0] + w[1] * a + w[2] * b + w[3] * c + w[4] * d + w[5] * e)));
  function fitOf(p) {
    if (p === info.me) return 0; let v = 0;
    if (p === info.seat) {
      // Wer ablegt, macht Farben leer. Wer ruft, nimmt eine kurze Farbe.
      if (info.hides) for (let g = 0; g < 4; g++) if (!(base[p * 5 + g] | cur[p * 5 + g])) v += 1.4;
      if (G.king >= 0) { const s = G.king >> 5; const n = count(base[p * 5 + s] | cur[p * 5 + s] | cur[20 + s]); for (let g = 0; g < 4; g++) { const x = base[p * 5 + g] | cur[p * 5 + g] | cur[20 + g]; if (g !== s && !(x >> KING & 1) && count(x) < n) v -= 0.6; } }
    }
    const say = info.says[p];
    if (say) {   // Wer etwas ansagt oder Kontra gibt, hat dafür meist die Karten
      const t = base[p * 5 + T] | cur[p * 5 + T]; const n = count(t); if (say & 1) v += count(t & 0x300001) * 1.6; if (say & 2) for (let g = 0; g < 4; g++) v += ((base[p * 5 + g] | cur[p * 5 + g]) >> KING & 1) * 1.2;
      if (say & 4) v += n * 0.6; if (say & 8) v += n * 0.35 + count(t >>> 16) * 0.4; if (say & 16) v += n * 0.9 + count(t >>> 16) * 0.8;
    }
    const bid = info.bids[p]; if (!bid) return v;
    for (let g = 0; g < 5; g++) start[g] = base[p * 5 + g] | cur[p * 5 + g]; if (p === info.seat) for (let g = 0; g < 5; g++) start[g] = (start[g] | info.extra[g] | cur[20 + g]) & ~info.taken[g];
    const a = count(start[T]); const b = count(start[T] >>> 16); const c = (start[0] >> 7 & 1) + (start[1] >> 7 & 1) + (start[2] >> 7 & 1) + (start[3] >> 7 & 1); const d = (start[0] ? 0 : 1) + (start[1] ? 0 : 1) + (start[2] ? 0 : 1) + (start[3] ? 0 : 1);
    const e = count(start[0] & 96) + count(start[1] & 96) + count(start[2] & 96) + count(start[3] & 96); const solo = logit(BID.solo, a, b, c, d, e); if (bid === 1 && info.late[p]) return v + MILD * 0.4 * Math.log(1 - solo + 0.02);
    const mate = logit(BID.mate, a, b, c, d, e); const low = logit(BID.low, a, b, c, d, e); return v + MILD * Math.log(bid === 1 ? (1 - solo) * (1 - mate) * (1 - low) + 0.02 : (bid === 2 ? low : bid === 3 ? mate : solo) + 0.001);
  }
  /** Tauscht zufällig verdeckte Karten zwischen zwei Orten. Was zu den Geboten passt, bleibt eher. */
  function shuffleDeal(steps, rng) {
    if (hidden < 2 || !belief) return;
    for (let n = 0; n < steps; n++) {
      const i = rng.int(hidden); const j = rng.int(hidden); const a = at[i]; const b = at[j]; if (a === b || !(may[i] >> b & 1) || !(may[j] >> a & 1)) continue;
      const x = cards[i]; const y = cards[j]; const swap = () => { cur[a * 5 + (x >> 5)] ^= 1 << (x & 31); cur[b * 5 + (x >> 5)] ^= 1 << (x & 31); cur[b * 5 + (y >> 5)] ^= 1 << (y & 31); cur[a * 5 + (y >> 5)] ^= 1 << (y & 31); };
      swap(); at[i] = b; at[j] = a; let old = 0; let fresh = 0; const seats = [a, b].map((p) => (p === 4 ? info.seat : p)); const fa = seats[0] < 4 ? fitOf(seats[0]) : 0; const fb = seats[1] < 4 && seats[1] !== seats[0] ? fitOf(seats[1]) : 0;
      if (seats[0] < 4) { old += fit[seats[0]]; fresh += fa; } if (seats[1] < 4 && seats[1] !== seats[0]) { old += fit[seats[1]]; fresh += fb; }
      if (fresh >= old || rng() < Math.exp(fresh - old)) { if (seats[0] < 4) fit[seats[0]] = fa; if (seats[1] < 4 && seats[1] !== seats[0]) fit[seats[1]] = fb; } else { swap(); at[i] = a; at[j] = b; }
    }
  }
  let belief = true;
  const pile = (p) => { const out = []; for (let i = 0; i < hidden; i++) if (at[i] === p) out.push(cards[i]); return out; };
  const mixed = (list, rng) => { for (let i = list.length - 1; i > 0; i--) { const j = rng.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const full = new Int32Array(20);

  /**
   * Baut die Welt zur aktuellen Verteilung auf und spielt den Verlauf nach. Rückgabe: wie gut die Züge der anderen dazu passen.
   */
  function replay(judging, rng) {
    for (let i = 0; i < 20; i++) full[i] = base[i] | cur[i]; begin(full, info.leader, info.laid.concat(pile(4)), info.left, info.known.concat(mixed(pile(5), rng)), info.sides, info.open); assign(); let sum = 0;
    for (const x of info.log) {
      if (judging && smart) { if (x.seat !== info.me) sum += chanceOf(x.seat, x.c); } else if (judging && x.seat !== info.me) {
        const n = weighAll(x.seat);
        if (n > 1) { let high = -1e9; for (let k = 0; k < n; k++) if (marks[k] > high) high = marks[k]; let all = 0; let own = 0; for (let k = 0; k < n; k++) { const v = Math.exp((marks[k] - high) / HEAT); all += v; const o = opts[k]; if (o === x.c || (o >> 5 === x.c >> 5 && o < x.c && PT[o] === PT[x.c] && (k === 0 || opts[k - 1] > x.c || opts[k - 1] >> 5 !== o >> 5))) own = v; } sum += Math.log(0.9 * own / all + 0.1 / n); }
      }
      play(x.seat, x.c);
    }
    return sum;
  }
  const HEAT = 6; let smart = false;   // smart: Stufe 4 urteilt mit der gelernten Spielweise
  const MOST = 1600; const slots = Array.from({ length: MOST }, () => new Int32Array(SIZE)); const heavy = new Float64Array(MOST);
  /** Zieht mögliche Verteilungen und behält sie danach, wie gut sie zum Verlauf passen. Rückgabe: Nummern in slots. */
  function imagine(sample, tries, keep, rng, until) {
    const fits = []; let high = -1e9; const judging = tries > keep && info.log.length > 0; const most = judging ? tries : keep;
    for (let k = 0; k < most; k++) {
      if (k % 80 === 0 || !belief) { startDeal(sample()); shuffleDeal(500, rng); } else shuffleDeal(50, rng);
      const f = replay(judging, rng); slots[k].set(S); fits.push(f); if (f > high) high = f; if (k >= 12 && (k & 7) === 7 && now() > until) break;
    }
    if (!judging) { heavy.fill(1, 0, fits.length); return fits.map((_, k) => k); }
    let all = 0; for (let k = 0; k < fits.length; k++) all += fits[k] = Math.exp(fits[k] - high); const out = []; let x = rng() * all / keep; let c = 0;
    for (let k = 0; k < fits.length; k++) { c += fits[k]; let n = 0; while (x < c) { n++; x += all / keep; } if (n) { heavy[k] = n; out.push(k); } }
    return mixed(out, rng);
  }

  /* ---------------------------------------------------------------- */
  /* Ausspielen                                                         */
  /* ---------------------------------------------------------------- */
  /** Zu den Punkten des Spiels kommt ein kleiner Zuschlag für Kartenpunkte und Stiche, damit auch Entschiedenes ordentlich gespielt wird. */
  const POINT = 0.004;
  function shaped(me) {
    const v = payoff(me); if (G.kind === 0) return v + S[SIDE + me] * (S[OWN] - 105) * POINT * G.value; if (G.kind === 2) return v - S[EYES + me] * 0.012;
    let x = 0; for (let q = 0; q < 4; q++) if (G.aim[q] >= 0 && q !== me) x += S[TRICKS + q] * 0.02; return v + x;
  }
  /** Spielt jede erlaubte Karte in allen Verteilungen aus. Rückgabe: Liste, beste zuerst. */
  function explore(me, worlds, until, prior, exact, tail) {
    S.set(slots[worlds[0]]); assign(); const n = weighAll(me); let list = []; for (let k = 0; k < n; k++) list.push({ c: opts[k], hint: n > 1 ? marks[k] : 0, sum: 0, w: 0 });
    const cut = Math.max(10, worlds.length >> 2); const fair = G.kind === 0 || (G.kind === 1 && chief() === 1); const most = !fair ? 0 : 48 - S[NR] * 4 - S[TN] <= exact ? exact : tail;
    for (let k = 0; k < worlds.length && list.length > 1; k++) {
      const w = heavy[worlds[k]]; for (const o of list) { S.set(slots[worlds[k]]); assign(); play(me, o.c); if (most) o.sum += finishExact(me, most) * w; else { finishGame(); o.sum += shaped(me) * w; } o.w += w; }
      if (list.length > 2 && (k + 1) % cut === 0) { list.sort((a, b) => b.sum / b.w - a.sum / a.w); const lead = list[0].sum / list[0].w; const gap = (G.kind === 1 ? 2 : 1) * (G.value + 1) * 1.2 * Math.sqrt(cut / (k + 1)) * (cut < 20 ? 1.5 : 1); list = list.filter((o, j) => j < 2 || lead - o.sum / o.w < gap * 0.5); }
      if ((k & 3) === 3 && now() > until) break;
    }
    const score = (o) => (o.w ? o.sum / o.w : 0) + prior * G.value * o.hint; return list.sort((a, b) => score(b) - score(a));
  }

  /* ---------------------------------------------------------------- */
  /* Profi: gelernte Spielweise                                         */
  /* ---------------------------------------------------------------- */
  /**
   * heat, soft: wie entschieden in gedachten Runden gespielt wird, mit Tabelle und nach Faustregel · trust, doubt: wie viel eine gespielte Karte über das Blatt verrät und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · wide: Neugier im Baum · tail: ab so vielen offenen Karten wird jede gedachte Runde genau zu Ende gerechnet ·
   * cut, least: ab so vielen Durchgängen scheidet aus, wer so viele Standardfehler zurückliegt · most, rounds: so viele Verteilungen und Durchgänge höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 0.2, soft: 0.17, trust: 0.8, doubt: 0.1, share: 0.3, wide: 0.35, tail: 8, cut: 2.6, least: 24, table: 1, wise: 1, most: 1600, rounds: 1e7 }; const START = { ...PROFI };
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle, je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend Runden der Suche
   * gegen sich selbst: Wie viel war welche Karte besser als die anderen? Damit spielen alle in den gedachten Runden, und damit prüft Stufe 4,
   * ob ein Blatt zu dem passt, was sein Besitzer gelegt hat. Jeder sieht dabei nur, was er am Tisch auch sähe. Für Trischaken, Piccolo und Bettler bleibt die Faustregel.
   */
  const NT = 8; let TOP = 0; const room4 = (size) => { const o = TOP; TOP += size; return o; }; const min = (a, b) => (a < b ? a : b);
  const A1 = room4(2 * 6 * 6 * 4 * 3); const A2 = room4(12 * 6 * 3 * 2); const A3 = room4(2 * 4 * 5 * 6 * 3); const A4 = room4(2 * 4 * 2 * 3 * 2 * 2 * 3); const A5 = room4(2 * 12 * 4 * 3 * 5); const A6 = room4(12 * 12 * 3 * 2); const A7 = room4(2 * 6 * 5 * 3 * 2 * 2);
  const F1 = room4(5 * 3 * 4 * 4 * 4 * 3); const F2 = room4(5 * 6 * 6 * 4 * 3); const F3 = room4(5 * 12 * 5 * 4 * 3); const F4 = room4(5 * 4 * 3 * 4 * 4); const F5 = room4(5 * 6 * 5 * 4 * 3); const F6 = room4(5 * 12 * 12 * 3); const F7 = room4(5 * 12 * 12 * 3); const HINT = room4(2 * 12 * 2);
  const LEARNED = null;
  let TAB = LEARNED ? Float32Array.from(atob(LEARNED[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * LEARNED[0]) : null; const CC = new Uint8Array(32); const CV = new Float64Array(32); const CI = new Int32Array(32 * NT); let CN = 0;
  const VC = (v) => (v < 4 ? 0 : v < 7 ? 1 : v < 13 ? 2 : 3); const PC = (v) => (v < 4 ? 0 : v < 10 ? 1 : v < 20 ? 2 : 3);
  /** Rang in Klassen: 0 bis 4 leere Karten bis König, 5 bis 11 Pagat, niedrige bis hohe Tarock, Mond, Sküs. */
  const RANK = new Uint8Array(160); for (let c = 0; c < 128; c++) RANK[c] = (c & 31) < 4 ? 0 : min(4, (c & 31) - 3); for (let r = 0; r < 22; r++) RANK[128 + r] = r === 0 ? 5 : r < 7 ? 6 : r < 13 ? 7 : r < 17 ? 8 : r < 20 ? 9 : r === 20 ? 10 : 11;
  const OWNT = [0, 1, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]; const OUTT = [0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4];
  const gelernt = () => TAB && PROFI.table && G.kind === 0;
  /** Bewertet alle erlaubten Karten von p: CC Karten, CV Werte, CI die benutzten Zeilen. Rückgabe: Anzahl. */
  function gauge(p) {
    const n = weighAll(p); CN = n; let liked = 0; for (let k = 0; k < n; k++) { CC[k] = opts[k]; CV[k] = marks[k]; if (marks[k] > marks[liked]) liked = k; } if (n === 1 || G.kind || (!gelernt() && !gauge.rows)) return n;
    const at = HAND + p * 5; const tn = S[TN]; const role = p === G.seat ? 0 : S[SIDE + p] === 1 ? 1 : 2; const ns = OWNT[count(S[at + T])]; const to = OUTT[open[T]]; const ph = S[NR]; const flat = G.plain ? 1 : 0; const secret = S[SECRET];
    if (tn === 0) {
      for (let k = 0; k < n; k++) {
        const c = CC[k]; const g = c >> 5; const r = c & 31; const tr = g === T ? 1 : 0; const over = ~((2 << r) - 1); const up = min(count(U[g] & over), 5); const dn = min(count(U[g] & ~over), 5); const u4 = min(up, 3); const len = count(S[at + g]); const o = min(open[g], 8) >> 1; let mateOut = 0; let foeOut = 0;
        for (let q = 0; q < 4; q++) if (q !== p && S[NONE + q] >> g & 1 && !(S[NONE + q] >> T & 1)) { if (S[REL + p * 4 + q] === 1) mateOut = 1; else foeOut++; } foeOut = min(foeOut, 2); const i = k * NT;
        CI[i] = A1 + (((tr * 6 + up) * 6 + dn) * 4 + min(len - 1, 3)) * 3 + role; CI[i + 1] = A2 + ((RANK[c] * 6 + min(len, 6) - 1) * 3 + role) * 2 + flat; CI[i + 2] = A3 + (((tr * 4 + u4) * 5 + o) * 6 + ns) * 3 + role; CI[i + 3] = A4 + (((((tr * 4 + u4) * 2 + mateOut) * 3 + foeOut) * 2 + (to ? 1 : 0)) * 2 + (ns ? 1 : 0)) * 3 + role;
        CI[i + 4] = A5 + (((tr * 12 + ph) * 4 + u4) * 3 + role) * 5 + to; CI[i + 5] = A6 + ((RANK[c] * 12 + ph) * 3 + role) * 2 + (secret && g === G.king >> 5 ? 1 : 0); CI[i + 6] = A7 + ((((tr * 6 + ns) * 5 + to) * 3 + role) * 2 + (up ? 0 : 1)) * 2 + secret; CI[i + 7] = HINT + ph * 2 + (k === liked ? 1 : 0);
      }
    } else {
      const lg = S[TC] >> 5; const b = S[TC + S[BEST]]; const bg = b >> 5; const w = seatAt(S[BEST]); const later = 3 - tn; const rel = S[REL + p * 4 + w]; let foeLater = false; for (let q = 1; q <= later; q++) if (S[REL + p * 4 + ((p + q * G.step) & 3)] !== 1) foeLater = true;
      const lit = U[bg] & ~((2 << (b & 31)) - 1); const firm = S[LOCK] || !foeLater || (!lit && (bg === T || G.plain || !open[T])); const hold = rel === 1 ? (firm ? 3 : 2) : rel === 0 ? 1 : 0; const pt = PC(S[POT]);
      for (let k = 0; k < n; k++) {
        const c = CC[k]; const g = c >> 5; const r = c & 31; const wins = !S[LOCK] && beats(c, b); const type = g === lg ? (wins ? 1 : 0) : g === T ? (wins ? 2 : 3) : 4; const over = ~((2 << r) - 1); const up = min(count(U[g] & over), 5); const dn = min(count(U[g] & ~over), 5); const len = min(count(S[at + g]), 5) - 1;
        const same = k + 1 < n && CC[k + 1] >> 5 === g && (!S[LOCK] && beats(CC[k + 1], b)) === wins; const before = k > 0 && CC[k - 1] >> 5 === g && (!S[LOCK] && beats(CC[k - 1], b)) === wins; const kind = same ? (before ? 1 : 2) : before ? 0 : 3; const i = k * NT;
        CI[i] = F1 + ((((type * 3 + later) * 4 + hold) * 4 + pt) * 4 + VC(PT[c])) * 3 + role; CI[i + 1] = F2 + (((type * 6 + up) * 6 + dn) * 4 + hold) * 3 + later; CI[i + 2] = F3 + (((type * 12 + RANK[c]) * 5 + len) * 4 + hold) * 3 + role; CI[i + 3] = F4 + (((type * 4 + kind) * 3 + later) * 4 + hold) * 4 + pt;
        CI[i + 4] = F5 + (((type * 6 + ns) * 5 + to) * 4 + pt) * 3 + role; CI[i + 5] = F6 + ((type * 12 + RANK[c]) * 12 + ph) * 3 + role; CI[i + 6] = F7 + ((type * 12 + RANK[b]) * 12 + RANK[c]) * 3 + later; CI[i + 7] = HINT + 24 + ph * 2 + (k === liked ? 1 : 0);
      }
    }
    if (gelernt()) for (let k = 0, i = 0; k < n; k++) { let v = 0; for (let x = 0; x < NT; x++) v += TAB[CI[i++]]; CV[k] = v; } return n;
  }
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Runde sieht. */
  const dice = (seed) => { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const warm = () => (gelernt() ? PROFI.heat : PROFI.soft);
  /** Würfelt eine Karte nach diesen Werten, die besseren viel häufiger. */
  function wise(p, r) {
    const k = gauge(p); if (k < 2) return CC[0]; const heat = warm(); let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * (CV[i] - high));
    let x = r() * sum; for (let i = 0; i < k; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[k - 1];
  }
  function finishWise(r) { while (!S[OVER]) { const p = seatAt(S[TN]); play(p, wise(p, r)); } }
  /** Logarithmus der Chance, dass p in dieser Lage gerade die Karte c legt. */
  function chanceOf(p, c) {
    const k = gauge(p); if (k < 2) return 0; const heat = warm() * PROFI.trust; let high = CV[0]; let own = -1; for (let i = 0; i < k; i++) { if (CV[i] > high) high = CV[i]; if (CC[i] <= c && CC[i] >> 5 === c >> 5 && PT[CC[i]] === PT[c] && (own < 0 || CC[i] > CC[own])) own = i; }   // zusammengefasste Karten stehen bei der niedrigsten
    let all = 0; for (let i = 0; i < k; i++) all += Math.exp(heat * (CV[i] - high)); return Math.log((1 - PROFI.doubt) * (own < 0 ? 0 : Math.exp(heat * (CV[own] - high))) / all + PROFI.doubt / k);
  }

  const NODES = 50000; const WIDE = 54; const spot = (c) => (c >= PAGAT ? c - 96 : (c >> 5) * 8 + (c & 31)); let kids = null; let seen = null; let paid = null; let used = 1; const val = new Float64Array(4);
  /** Ergebnis der gedachten Runde für jeden Sitz, geteilt durch den Wert des Spiels. exact: Wert aus solve() oder null. */
  function reward(exact) {
    if (G.kind === 0) { const x = (exact ?? leaf()) / G.value; for (let p = 0; p < 4; p++) val[p] = S[SIDE + p] * x; return; }
    for (let p = 0; p < 4; p++) val[p] = exact === null ? shaped(p) / G.value / (G.kind === 1 && G.aim[p] >= 0 ? 3 : 1) : S[SIDE + p] === 1 ? exact / G.value : -exact / G.value;
  }
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher gut bekommen sind
   * oder die er nach der gelernten Spielweise gern macht, ohne die Karten der anderen zu kennen. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [{ c, n, mean }], die beste Karte zuerst, mean in Vierzigsteln des Spielwerts.
   */
  function deep(me, worlds, until, rng) {
    if (!kids) { kids = new Int32Array(NODES * WIDE); seen = new Int32Array(NODES); paid = new Float64Array(NODES * 4); } kids.fill(0, 0, used * WIDE); seen.fill(0, 0, used); paid.fill(0, 0, used * 4); used = 1;
    const bag = []; for (const k of worlds) for (let i = 0; i < heavy[k] && bag.length < 4000; i++) bag.push(k); mixed(bag, rng); const tail = G.kind === 0 || (G.kind === 1 && chief() === 1) ? PROFI.tail : 0; const path = []; const heat = warm(); const { wide, cut } = PROFI; const scale = 0.25;
    S.set(slots[bag[0]]); assign(); const k0 = gauge(me); let arms = []; { let high = -1e9; let all = 0; for (let i = 0; i < k0; i++) high = Math.max(high, CV[i]); for (let i = 0; i < k0; i++) { const p = Math.exp(heat * (CV[i] - high)); all += p; arms.push({ c: CC[i], kid: used++, p, got: [], sum: 0 }); } for (const a of arms) a.p /= all; } const every = arms.slice(); let runs = 0;
    for (; runs < PROFI.rounds && arms.length > 1; runs++) {
      if ((runs & 1) && runs > 5 && now() > until) break; const w = slots[bag[runs % bag.length]]; const seed = rng.int(2 ** 31);
      for (const arm of arms) {
        S.set(w); assign(); const r = dice(seed); path.length = 0; let node = arm.kid; let grown = false; let exact = null; play(me, arm.c);
        while (!S[OVER]) {
          const p = seatAt(S[TN]); if (grown || used >= NODES - 2) { if (48 - S[NR] * 4 - S[TN] <= tail) { exact = solve(0, -1e9, 1e9); break; } play(p, wise(p, r)); continue; }
          const k = gauge(p); if (k === 1) { play(p, CC[0]); continue; }
          let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * 0.5 * (CV[i] - high)); const root = Math.sqrt(seen[node] + 1); const mean = seen[node] ? paid[node * 4 + p] / seen[node] : 0; let good = 0; let score = -1e9;
          for (let i = 0; i < k; i++) { const q = kids[node * WIDE + spot(CC[i])]; const m = q ? seen[q] : 0; const u = (m ? paid[q * 4 + p] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (u > score) { score = u; good = i; } }
          const at = node * WIDE + spot(CC[good]); let kid = kids[at]; if (!kid) { kid = kids[at] = used++; grown = true; } path.push(kid); node = kid; play(p, CC[good]);
        }
        reward(exact); const x = val[me] * scale; arm.got.push(x); arm.sum += x; path.push(arm.kid); for (const q of path) { seen[q]++; for (let i = 0; i < 4; i++) paid[q * 4 + i] += val[i] * scale; }
      }
      if (runs + 1 >= PROFI.least && (runs & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (runs + 1); for (let i = 0; i <= runs; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / runs / (runs + 1)) || (v === 0 && runs < 40); }); }
    }
    deep.rounds = runs; deep.worlds = worlds.length; deep.list = every.map((a) => ({ c: a.c, n: a.got.length, mean: 40 * a.sum / scale / Math.max(1, a.got.length), p: a.p })).sort((a, b) => b.n - a.n || b.mean - a.mean || b.p - a.p); return deep.list;
  }

  /* ---------------------------------------------------------------- */
  /* Lizitieren, Rufen, Talon und Ansagen                               */
  /* ---------------------------------------------------------------- */
  /** Zieht Verteilungen für alles vor dem Ausspielen: { h: Hände, t: Talon }. */
  function dealsFor(state, sample, n, rng, until) {
    const out = []; for (let k = 0; k < n; k++) {
      if (k % 80 === 0 || !belief) { startDeal(k ? sample() : state); shuffleDeal(500, rng); } else shuffleDeal(50, rng);
      const h = new Int32Array(20); for (let i = 0; i < 20; i++) h[i] = base[i] | cur[i]; out.push({ h, t: state.shown ? state.talon.map(codeOf) : info.known.concat(mixed(pile(5), rng)) }); if (k > 18 && now() > until) break;
    }
    return out;
  }
  /** Mittlere Punkte für me, wenn seat dieses Spiel spielt. */
  function forecast(deals, me, type, seat, how, state, game, also) {
    let sum = 0; const k = KINDS[type]; const lead = type === 'trischaken' ? null : seat; contract(type, lead, null, KINDS, (t) => game.rate(state, t), {}, also); const king = how?.king ?? -1;
    const first = state.opt.ausspiel === 'solist' && lead !== null && !k.mate ? seat : state.first; const size = k.talon || 0;
    for (const d of deals) { G.king = king; launch(d, G.seat, size, !!k.mate, first, how); sum += payoff(me); }
    return sum / deals.length;
  }

  /** Mögliche Ablagen, die beste zuerst nach Faustregel. pick: schon gewählte Karten, die drinbleiben. */
  function layings(state, game, pickNow, most) {
    const { n, plain, tarocks } = game.layable(state); if (plain.length < n) return [plain.concat(tarocks.sort((a, b) => codeOf(a) - codeOf(b))).slice(0, n).map(codeOf)];
    const list = plain.map(codeOf); const need = pickNow.map(codeOf); const rest = list.filter((c) => !need.includes(c)); const hand = new Int32Array(5); for (const id of state.hands[state.game.seat]) { const c = codeOf(id); hand[c >> 5] |= 1 << (c & 31); }
    const tarock = count(hand[T]); const out = []; const set = need.slice();
    const rateSet = () => {
      let v = 0; const m = hand.slice(); for (const c of set) { m[c >> 5] &= ~(1 << (c & 31)); v += PT[c] * 0.45; }
      for (let g = 0; g < 4; g++) { if (!m[g]) { v += tarock > 3 ? 7 : 3; continue; } const k = m[g] >> KING & 1; v -= (m[g] >> 6 & 1) * (k ? 1 : 5) + (m[g] >> 5 & 1) * (k ? 0.5 : 2.5) + (m[g] >> 4 & 1) + count(m[g] & 15) * 1.2; }
      return v;
    };
    const walk = (from) => { if (set.length === n) { out.push({ v: rateSet(), s: set.slice() }); return; } for (let i = from; i <= rest.length - (n - set.length); i++) { set.push(rest[i]); walk(i + 1); set.pop(); } };
    walk(0); return out.sort((a, b) => b.v - a.v).slice(0, most).map((x) => x.s);
  }

  /** Mittlere Punkte mit einer bestimmten Ablage. Die Hand des Spielers enthält den Talon schon. */
  function tryLay(deals, me, type, king, set, state, game) {
    contract(type, me, null, KINDS, (t) => game.rate(state, t), {}); G.king = king; let sum = 0; const first = state.opt.ausspiel === 'solist' && !KINDS[type].mate ? me : state.first;
    for (const d of deals) { for (let i = 0; i < 20; i++) buf[i] = d.h[i]; for (const c of set) buf[me * 5 + (c >> 5)] &= ~(1 << (c & 31)); begin(buf, first, set, info.left, [], null, info.open); assign(); finishGame(); sum += shaped(me); }
    return sum / deals.length;
  }

  /** Wie oft kommt was heraus? Spielt den Vertrag in allen Verteilungen zu Ende. */
  function survey(worlds, me) {
    const r = { n: 0, win: 0, up: new Float64Array(8), down: new Float64Array(8), sweep: 0, mean: 0 };
    for (const k of worlds) {
      S.set(slots[k]); assign(); finishGame(); const side = S[SIDE + me]; r.n++; r.mean += payoff(me);
      if (G.kind) { if (G.aim[G.seat] !== S[TRICKS + G.seat]) r.win++; continue; }
      outcomes(); const won = valat ? valat : S[OWN] >= G.need ? 1 : -1; if (won === side) r.win++; if (valat === side) r.sweep++;
      for (let i = 0; i < 8; i++) { if (outcome[i] === side) r.up[i]++; else if (outcome[i] === -side) r.down[i]++; }
    }
    return r;
  }

  /**
   * ms: Zeitgrenze · tries, keep: gezogene und behaltene Verteilungen beim Ausspielen · deals: Verteilungen beim Lizitieren · bid: so viel besser als Passen muss ein Gebot sein ·
   * low: Aufschlag für Spiele mit wenigen Stichen · call: nötige Siegchance fürs Kontra und Ansagen · prior: Gewicht der Faustregel ·
   * belief: zieht aus Geboten und Zügen Schlüsse auf die Blätter · exact, tail: ab so vielen offenen Karten wird genau gerechnet, am Tisch und in der Vorausrechnung
   */
  const SKILL = {
    1: { ms: 40, deals: 10, bid: 0.9, low: 1.2, call: 2, noise: 9 },
    2: { ms: 90, tries: 4, keep: 4, deals: 14, bid: 0.5, low: 0.8, call: 0.74, prior: 0.01 },
    3: { ms: 130, tries: 1000, keep: 320, deals: 240, bid: 0.15, low: 0.3, call: 0.64, prior: 0.002, belief: true, exact: 14, tail: 10 },
  };
  const sayWorlds = { 2: 50, 3: 300 };
  /** Um so viel schätzt die Vorausrechnung diese Spiele zu gut ein, gemessen an ausgespielten Partien: Gegner arbeiten am Tisch besser zusammen als nach Faustregel. */
  const BIAS = { piccolo: 1.8, zwiccolo: 2, bettler: 3.6, piccolo_offen: 5.5, zwiccolo_offen: 5.5, bettler_offen: 5, solorufer: 0.2 };

  /** Lizitieren: Was bringt welches Spiel, und was bringt es, zu passen? Rückgabe: Liste mit { id, v }, beste zuerst. pass ist dabei. */
  function auction(state, sample, me, skill, rng, until, game) {
    const deals = dealsFor(state, sample, skill.deals, rng, now() + skill.ms * 0.25); const out = []; const list = game.offers(state, me); const free = state.phase === 'wahl'; let pass = -1e9; const part = 20;
    const calc = [];
    if (!free) {
      if (state.high) calc.push({ id: 'pass', type: state.high.type, seat: state.high.seat }); else if (me !== state.first) calc.push({ id: 'pass', type: state.opt.vorhand === 'trischaken' ? 'trischaken' : 'rufer', seat: state.first });
      else for (const t of ['rufer', 'trischaken', 'sechser']) if (state.opt.menu.includes(t) && !(t === 'trischaken' && (state.opt.vorhand === 'rufer' || state.again)) && !(t !== 'trischaken' && state.opt.vorhand === 'trischaken')) calc.push({ id: 'pass', type: t, seat: me });
    }
    for (const t of list) calc.push({ id: t, type: t, seat: me }); for (const c of calc) { c.sum = 0; c.n = 0; }
    // In Portionen rechnen und Aussichtsloses früh weglassen
    let on = calc.slice();
    for (let k = 0; k < deals.length && on.length > 1; k += part) {
      const some = deals.slice(k, k + part); for (const c of on) { c.sum += forecast(some, me, c.type, c.seat, null, state, game) * some.length; c.n += some.length; }
      if (now() > until) break; const best = Math.max(...on.map((c) => c.sum / c.n)); on = on.filter((c) => c.id === 'pass' || best - c.sum / c.n < 6 / Math.sqrt(k / part + 1));
    }
    if (calc.length === 1) calc[0].n = 1;
    for (const c of calc) { if (!c.n) continue; const v = c.sum / c.n; if (c.id === 'pass') pass = Math.max(pass, v); else out.push({ id: c.id, v: v - (BIAS[c.id] || 0) - (KINDS[c.id].low && c.id !== 'trischaken' ? skill.low : 0) }); }
    return { pass, list: out.sort((a, b) => b.v - a.v) };
  }

  /** Ansagen: Kontra und Prämien, die sich lohnen. Rückgabe: Aktionen, beste zuerst. */
  function announce(state, sample, me, level, skill, rng, game, all) {
    const worlds = imagine(sample, 0, sayWorlds[Math.min(3, level)], rng, now() + skill.ms * 0.3); const r = survey(worlds, me); const out = []; const side = S[SIDE + me]; const { calls } = state;
    for (const a of all) {
      if (!a.id.startsWith('kontra:')) continue; const k = a.id.slice(7); let p;
      if (k === 'spiel') p = r.win / r.n; else if (k.startsWith('mit')) continue; else if (k === 'valat') p = calls[k].side === (side === 1) ? r.sweep / r.n : 1 - r.sweep / r.n; else { const i = ORDER.indexOf(k); p = calls[k].side === (side === 1) ? r.up[i] / r.n : 1 - r.down[i] / r.n; }
      if (G.kind && me === G.seat) p = 1 - p; const wants = Math.min(0.95, skill.call + calls[k].level * 0.11 + (k === 'spiel' ? 0 : 0.13)); if (p > wants) out.push({ id: a.id, gain: (p - wants) * 4 });
    }
    if (G.kind) return out;
    // Ist die Liste schon offen, war die Entscheidung gefallen: Kleine Schwankungen der Stichprobe werfen sie nicht mehr um.
    const slack = state.choosing ? (level > 2 ? 0.12 : 0.25) : 0; const least = state.choosing ? -0.25 : 0.15;
    for (const k of game.announcable(state, me)) {
      const i = ORDER.indexOf(k); let p; let quiet;
      if (k === 'valat') { p = r.sweep / r.n; quiet = 4 * p; const gain = G.value * (8 * (2 * p - 1) - quiet - (1 - p) * 2); if (p > 0.8 - slack && gain > least * 4 - 0.6) out.push({ id: 'ansage:valat', gain }); continue; }
      if (i < 4) {   // Ein angesagter Vogel wird anders gespielt: Er bleibt bis zuletzt auf der Hand.
        const c = G.call[i]; const t = G.times[i]; const own = G.cage[i]; G.call[i] = side; G.times[i] = 2; G.cage[i] = me; const x = survey(worlds, me); p = x.up[i] / x.n; const gain = x.mean / x.n - r.mean / r.n; G.call[i] = c; G.times[i] = t; G.cage[i] = own;
        if (p > skill.call - slack && gain > least) out.push({ id: `ansage:${k}`, gain }); continue;
      }
      p = r.up[i] / r.n; quiet = p - r.down[i] / r.n; const gain = 2 * (2 * p - 1) - quiet; if (p > skill.call + 0.1 - slack && gain > least) out.push({ id: `ansage:${k}`, gain });
    }
    return out.sort((a, b) => b.gain - a.gain);
  }

  /** Nur für tests/tarock.test.js: prüft, dass der Rechenkern wie game.js spielt und abrechnet. */
  const LAB = { PROFI, HINT, NT, CC, CI, CV, gauge, TOP: () => TOP, setTable: (t) => { TAB = t; }, deep, prepare, startDeal, replay, setKinds: (k) => { KINDS = k; }, launch, callFor, S, G, rules, contract, begin, play, legal, look, opts, codeOf, idOf, payoff, pick, finishGame, assign, RULES, LOW, lowOf, weights, NAMES, SIDE, HAND, OVER, TN, seatAt, count, top, marks, weighAll };

  return {
    top: 4,
    choose({ view, legal: list, seat: me, level, rng, sample, game, ms = 1200, options: ask }) {
      const probe = ask?.probe?.[level]; if (level > 3) Object.assign(PROFI, START, probe);
      KINDS = game.KINDS; const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.88, tries: 1600, keep: 700, deals: Math.min(PROFI.most, Math.round(ms * 1.6)) } : SKILL[level] || SKILL[2]; const begun = now(); const until = begun + skill.ms; const can = (id) => list.some((a) => a.id === id); const state = sample(); const { phase } = view; belief = !!skill.belief || phase === 'ansagen'; smart = level > 3; luck = level > 3 && PROFI.wise ? rng : null; prepare(state, me, game);
      if (phase === 'lizit' || phase === 'wahl') {
        const r = auction(state, sample, me, skill, rng, until, game); const good = r.list.filter((x) => phase === 'wahl' || state.choosing || x.v > r.pass + skill.bid);
        // Erst die Art wählen, dann das Spiel
        for (const x of good) { if (can(`spiel:${x.id}`)) return `spiel:${x.id}`; if (can(`art:${game.groupOf(x.id)}`)) return `art:${game.groupOf(x.id)}`; }
        return can('weiter') ? 'weiter' : can('vorhand') ? 'vorhand' : list[0].id;
      }
      if (phase === 'ruf') {
        const deals = dealsFor(state, sample, skill.deals, rng, begun + skill.ms * 0.3); const { type } = state.game; let best = null;
        const marksOf = list.map((a) => ({ id: a.id, c: codeOf(a.id.slice(4)), v: 0 })); const quick = callFor(base, me * 5); if (level === 1) return (marksOf.find((x) => x.c === quick) || marksOf[0]).id;
        for (const x of marksOf) { x.v = forecast(deals, me, type, me, { king: x.c }, state, game) + (x.c === quick ? 0.05 : 0); if (!best || x.v > best.v) best = x; if (now() > until + 60) break; }
        return best.id;
      }
      if (phase === 'talon') {
        const { type, king } = state.game; const k = king ? codeOf(king) : -1; const deals = dealsFor(state, sample, level === 1 ? 6 : skill.deals, rng, begun + skill.ms * 0.4); const a = [0, 1].map((h) => forecast(deals, me, type, me, { half: h, ...(king ? { king: k } : {}) }, state, game)); const h = a[1] > a[0] ? 1 : 0;
        const bird = KINDS[type].bird; const loss = -3 * (game.rate(state, type) + (bird ? 2 * game.PRIZE[bird] : 0)); if (can('aufgeben') && a[h] < loss - 0.2) return 'aufgeben'; return `haelfte:${h}`;
      }
      if (phase === 'ablegen') {
        if (can('ablegen')) return 'ablegen'; const sets = layings(state, game, state.pick, level === 1 ? 1 : level === 2 ? 4 : 10); let best = sets[0];
        if (sets.length > 1) {
          const worlds = dealsFor(state, sample, Math.ceil(skill.deals / 2), rng, begun + skill.ms * 0.3); const { type, king } = state.game; const k = king ? codeOf(king) : -1; let high = -1e9;
          const { laid } = info; for (const s of sets) { const v = tryLay(worlds, me, type, k, s, state, game); if (v > high) { high = v; best = s; } if (now() > until) break; } info.laid = laid;
        }
        const next = best.find((c) => !state.pick.includes(idOf(c)) && can(`leg:${idOf(c)}`)); return next === undefined ? list[0].id : `leg:${idOf(next)}`;
      }
      if (phase === 'mit') {
        const deals = dealsFor(state, sample, skill.deals, rng, begun + skill.ms * 0.3); const { type, seat } = state.game; const no = forecast(deals, me, type, seat, null, state, game, state.also); let best = { id: 'nein', v: no + 0.5 + skill.low };
        for (const a of list) if (a.id !== 'nein') { const v = forecast(deals, me, type, seat, null, state, game, [...state.also, { seat: me, type: a.id.slice(4) }]); if (v > best.v) best = { id: a.id, v }; if (now() > until) break; }
        return best.id;
      }
      if (phase === 'ansagen') {
        if (level === 1) return can('weiter') ? 'weiter' : list[0].id; const found = announce(state, sample, me, level, skill, rng, game, list);
        if (state.choosing) return (found.find((x) => can(x.id)) || { id: 'zurueck' }).id;
        if (!found.length) return 'weiter'; return found[0].id.startsWith('kontra') ? found[0].id : 'mehr';
      }

      const byCode = (c) => `karte:${idOf(c)}`;
      if (level === 1) {
        startDeal(state); replay(false, rng); assign(); if (rng() < 0.12) return rng.pick(list).id; const n = weighAll(me); let b = 0; let high = -1e9;
        for (let k = 0; k < n; k++) { const v = marks[k] + (rng() + rng() - 1) * skill.noise; if (v > high) { high = v; b = k; } } return byCode(opts[b]);
      }
      if (level > 3 && !probe?.old) { if (list.length === 1) return list[0].id; const worlds = imagine(sample, Math.min(PROFI.most, skill.tries), Math.min(PROFI.most, skill.keep), rng, begun + skill.ms * PROFI.share); return byCode(deep(me, worlds, until, rng)[0].c); }
      const worlds = imagine(sample, skill.tries, skill.keep, rng, begun + skill.ms * 0.4); const found = explore(me, worlds, until, skill.prior, skill.exact || 0, skill.tail || 0); return byCode(found[0].c);
    },
    _lab: LAB,
  };
};
