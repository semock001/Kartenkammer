/*
 * KI für Schafkopf.
 *
 * Aufbau
 *  1. Rechenkern auf Zahlen: Jedes Blatt ist ein Bit, eine Hand ist eine 32-Bit-Zahl.
 *     Je Trumpfart liegen die Karten so in den Bits, dass Gruppen beieinander und
 *     höhere Karten höher stehen. Ein ganzes Spiel zu Ende zu spielen dauert Mikrosekunden.
 *  2. Faustregeln (judge): bewerten jede Karte so, wie ein geübter Spieler denkt.
 *     Hält der Stich? Gehört er dem Partner? Was kostet mich die Karte?
 *     Jeder Spieler weiß dabei nur, was er am echten Tisch auch wüsste.
 *  3. Mögliche Verteilungen (imagine): Ausgehend von sample() werden verdeckte Karten
 *     getauscht. Verteilungen, zu denen Ansagen und bisherige Züge gut passen, zählen mehr.
 *  4. Vorausrechnung (explore): jede erlaubte Karte in vielen Verteilungen zu Ende spielen,
 *     die letzten Stiche genau ausrechnen.
 *
 * Alles Wissen stammt aus sample(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  /* ---------------------------------------------------------------- */
  /* Karten als Bits                                                    */
  /* ---------------------------------------------------------------- */
  const SUITS = 'CSHD';
  const RANKS = '789JQKTA';
  const CODE = {};
  for (let c = 0; c < 32; c++) CODE[`${SUITS[c >> 3]}${RANKS[c & 7]}.0`] = c;
  const EYES = [0, 0, 0, 2, 3, 4, 10, 11];
  const TRUMP = 4;
  const maskOf = (cards) => { let m = 0; for (const id of cards) m |= 1 << CODE[id]; return m; };
  const FULL = -1;
  const SHORT = 0xfcfcfcfc | 0;            // ohne Siebener und Achter
  function count(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }
  const top = (x) => 31 - Math.clz32(x);

  /** Bitlage je Trumpfart: 'C' 'S' 'H' 'D' (Ober, Unter, Farbe), 'J' (Wenz), 'Q' (Geier). */
  const tables = {};
  for (const mode of ['C', 'S', 'H', 'D', 'J', 'Q']) {
    const power = (c) => {
      const s = SUITS[c >> 3];
      const r = RANKS[c & 7];
      const color = 3 - (c >> 3);
      if (mode === 'J' || mode === 'Q') return r === mode ? 20 + color : -1;
      return r === 'Q' ? 20 + color : r === 'J' ? 10 + color : s === mode ? c & 7 : -1;
    };
    const plain = [0, 1, 2, 3].map((s) => Array.from({ length: 8 }, (_, r) => s * 8 + r).filter((c) => power(c) < 0));
    const groups = [...plain, Array.from({ length: 32 }, (_, c) => c).filter((c) => power(c) >= 0).sort((a, b) => power(a) - power(b))];
    const made = { grp: new Uint8Array(32), eye: new Uint8Array(32), back: new Uint8Array(32), at: new Uint8Array(32), GM: new Int32Array(5), above: new Int32Array(32), map: new Int32Array(1024) };
    let bit = 0;
    groups.forEach((list, g) => list.forEach((c) => {
      made.grp[bit] = g; made.eye[bit] = EYES[c & 7]; made.back[bit] = c; made.at[c] = bit; made.GM[g] |= 1 << bit; bit++;
    }));
    for (let i = 0; i < 32; i++) made.above[i] = made.GM[made.grp[i]] & (i === 31 ? 0 : -1 << (i + 1));
    for (let b = 0; b < 4; b++) for (let v = 0; v < 256; v++) for (let k = 0; k < 8; k++) if (v >> k & 1) made.map[b * 256 + v] |= 1 << made.at[b * 8 + k];
    tables[mode] = made;
  }
  /** Rechnet eine Hand aus der festen Reihenfolge in die Bitlage der Trumpfart um. */
  const turn = (m, h) => m.map[h & 255] | m.map[256 + (h >>> 8 & 255)] | m.map[512 + (h >>> 16 & 255)] | m.map[768 + (h >>> 24)];

  /* ---------------------------------------------------------------- */
  /* Laufende Welt                                                      */
  /* ---------------------------------------------------------------- */
  let T = tables.H; let grp = T.grp; let eye = T.eye; let GM = T.GM; let above = T.above;
  const use = (t) => { T = t; grp = t.grp; eye = t.eye; GM = t.GM; above = t.above; };
  let size = 8; let deck = FULL; let runNeeds = 4;
  let kind = 'ruf'; let tout = false; let need = 61;
  const hand = new Int32Array(4);
  const start = new Int32Array(4);  // Hände zu Beginn, in Bitlage
  const none = new Uint8Array(4);   // Gruppen, die ein Sitz öffentlich nicht mehr hat (5 Bits)
  const side = new Int8Array(4);    // 1 Spielerpartei, -1 Gegenspieler
  const barred = new Uint8Array(4); // hat öffentlich nicht das Ruf-Ass (Stoß)
  const lean = new Float64Array(4); // öffentliche Vermutung über die Partei, -1 bis 1
  const runs = new Uint8Array(5);   // wie oft eine Gruppe angespielt wurde
  const trick = new Uint8Array(4);
  const rel = new Int8Array(16);    // was p über q weiß: 1 Partner, -1 Gegner, 0 unbekannt
  const eyesOf = new Uint8Array(4); // nur im Ramsch gebraucht
  const tricksOf = new Uint8Array(4);
  // seat: Spieler, called: Ruffarbe oder -1, ace: Bit des Ruf-Asses, open_: Parteien noch nicht öffentlich
  let seat = 0; let called = -1; let ace = 0; let searched = false; let secret = false;
  let gone = 0; let tn = 0; let leader = 0; let best = 0; let pot = 0; let nr = 0; let over = false;
  let eyesD = 0; let tricksD = 0;

  const slotOf = () => ({ i: new Int32Array(24), f: new Float64Array(4), b: new Int8Array(48) });
  function save(s) {
    const { i, f, b } = s;
    i[0] = hand[0]; i[1] = hand[1]; i[2] = hand[2]; i[3] = hand[3]; i[4] = start[0]; i[5] = start[1]; i[6] = start[2]; i[7] = start[3];
    i[8] = gone; i[9] = tn; i[10] = leader; i[11] = best; i[12] = pot; i[13] = nr; i[14] = eyesD; i[15] = tricksD; i[16] = searched ? 1 : 0; i[17] = secret ? 1 : 0; i[18] = over ? 1 : 0;
    for (let k = 0; k < 4; k++) { f[k] = lean[k]; b[k] = none[k]; b[4 + k] = side[k]; b[8 + k] = trick[k]; b[12 + k] = eyesOf[k]; b[16 + k] = tricksOf[k]; b[20 + k] = runs[k]; }
    b[24] = runs[4];
    for (let k = 0; k < 16; k++) b[28 + k] = rel[k];
  }
  function load(s) {
    const { i, f, b } = s;
    hand[0] = i[0]; hand[1] = i[1]; hand[2] = i[2]; hand[3] = i[3]; start[0] = i[4]; start[1] = i[5]; start[2] = i[6]; start[3] = i[7];
    gone = i[8]; tn = i[9]; leader = i[10]; best = i[11]; pot = i[12]; nr = i[13]; eyesD = i[14]; tricksD = i[15]; searched = i[16] === 1; secret = i[17] === 1; over = i[18] === 1;
    for (let k = 0; k < 4; k++) { lean[k] = f[k]; none[k] = b[k]; side[k] = b[4 + k]; trick[k] = b[8 + k]; eyesOf[k] = b[12 + k]; tricksOf[k] = b[16 + k]; runs[k] = b[20 + k]; }
    runs[4] = b[24];
    for (let k = 0; k < 16; k++) rel[k] = b[28 + k];
  }

  /** Legt das Spiel fest. g: { type, suit, tout, seat } wie in game.js. */
  function contract(g, short, muss) {
    kind = g.type; tout = g.tout; size = short ? 6 : 8; deck = short ? SHORT : FULL; runNeeds = short ? 3 : 4;
    use(tables[kind === 'wenz' ? 'J' : kind === 'geier' ? 'Q' : kind === 'solo' ? g.suit : 'H']);
    deck = turn(T, deck);
    seat = g.seat ?? 0; need = muss && kind === 'ruf' ? 60 : 61;
    called = kind === 'ruf' ? SUITS.indexOf(g.suit) : -1;
    ace = called >= 0 ? 1 << T.at[called * 8 + 7] : 0;
  }
  /** Neue Welt mit den Anfangshänden (feste Reihenfolge). first spielt aus, stoss ist der Sitz, der Stoß gab, oder -1. */
  function begin(hands, first, stoss) {
    for (let s = 0; s < 4; s++) {
      hand[s] = start[s] = turn(T, hands[s]);
      side[s] = kind === 'ramsch' ? 0 : s === seat || (ace && hand[s] & ace) ? 1 : -1;
      none[s] = 0; lean[s] = 0; eyesOf[s] = 0; tricksOf[s] = 0; runs[s] = 0; barred[s] = s === stoss ? 1 : 0;
    }
    runs[4] = 0; gone = 0; tn = 0; leader = first; best = 0; pot = 0; nr = 0; over = false; eyesD = 0; tricksD = 0; searched = false; secret = kind === 'ruf';
    learn();
  }
  /** Wer weiß was über die Parteien? */
  function learn() {
    for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) {
      let r = side[p] === side[q] ? 1 : -1;
      if (kind === 'ramsch') r = -1;
      else if (secret && p !== q && q !== seat && !(p !== seat && side[p] === 1)) {
        // Offen, außer jemand hat Stoß gegeben: Der hat das Ass nicht. Für einen Gegenspieler ist der andere dann der Mitspieler.
        const known = barred[0] | barred[1] | barred[2] | barred[3];
        if (barred[q]) r = p === seat ? -1 : 1;
        else r = known && p !== seat && !barred[p] ? -1 : 0;
      }
      rel[p * 4 + q] = p === q ? 1 : r;
    }
  }
  function reveal() { secret = false; learn(); }

  const beats = (a, b) => (grp[a] === grp[b] ? a > b : grp[a] === TRUMP);

  /** Erlaubte Karten von p als Bits. */
  function legalOf(p) {
    const h = hand[p];
    const bound = ace !== 0 && !searched && (h & ace) !== 0;
    if (tn === 0) {
      if (!bound) return h;
      const own = h & GM[called];
      return count(own) >= runNeeds ? h : (h & ~own) | ace;
    }
    const lg = grp[trick[0]];
    if (bound && lg === called) return ace;
    const must = h & GM[lg];
    if (must) return must;
    return bound && h !== ace ? h & ~ace : h;
  }

  function play(p, i) {
    const g = grp[i];
    const bit = 1 << i;
    hand[p] &= ~bit;
    if (secret && p !== seat) suspect(p, i, g);
    gone |= bit;
    if (tn === 0) { leader = p; best = 0; trick[0] = i; pot = eye[i]; runs[g]++; } else {
      const lg = grp[trick[0]];
      if (g !== lg) none[p] |= 1 << lg;
      trick[tn] = i; pot += eye[i];
      if (beats(i, trick[best])) best = tn;
    }
    tn++;
    if (secret && bit === ace) reveal();
    if (tn === 4) finish();
  }
  function finish() {
    const w = (leader + best) & 3;
    if (called >= 0 && grp[trick[0]] === called) { searched = true; if (secret) reveal(); }
    nr++;
    if (side[w] === 1) { eyesD += pot; tricksD++; } else if (tout) over = true;
    eyesOf[w] += pot; tricksOf[w]++;
    leader = w; tn = 0; pot = 0; best = 0;
    if (nr === size) over = true;
  }

  /** Was der Tisch aus einer Karte über die Partei von p vermutet, bis das Ruf-Ass fällt. */
  function suspect(p, i, g) {
    let d = 0;
    if (tn === 0) d = g === TRUMP ? 0.4 : g === called ? 0 : -0.35;
    else if (((leader + best) & 3) === seat) {
      if (beats(i, trick[best])) d = -0.3; else if (eye[i] >= 10) d = 0.45; else if (tn === 3) d = -0.12;
    }
    const x = lean[p] + d;
    lean[p] = x > 0.9 ? 0.9 : x < -0.9 ? -0.9 : x;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln                                                        */
  /* ---------------------------------------------------------------- */
  /** Wahrscheinlichkeit, dass eine von drei Händen keine von n Karten hat. */
  const NONE = Float64Array.from({ length: 33 }, (_, n) => (2 / 3) ** n);
  /**
   * Gewichte der Faustregeln in Augen, durch Selbstspiel eingestellt.
   * later: erwartete Augen je Mitspieler · will: wie sicher Gegner stechen, wenn sie können ·
   * unknown: dasselbe bei unbekannter Partei · mate: wie oft ein Partner noch sticht ·
   * trump, fade, flat: was ein Trumpf später noch wert ist · ace: was ein Ass später wert ist ·
   * blank: sich freistellen · bare: eine Zehn blank stehen lassen · lead*: Ausspielen ·
   * search: Ruffarbe anspielen · trust: Vertrauen in die Partnervermutung
   */
  const NAMES = ['later', 'will', 'unknown', 'mate', 'trump', 'fade', 'flat', 'ace', 'blank', 'bare', 'leadTrump', 'leadHigh', 'leadLong', 'leadPlain', 'leadAgain', 'leadMateVoid', 'leadFoeVoid', 'search', 'way', 'trust'];
  const weights = (list) => {
    const W = {};
    NAMES.forEach((n, i) => { W[n] = list[i]; });
    W.FADE = Float64Array.from({ length: 33 }, (_, n) => W.trump * Math.exp(-W.fade * n) + W.flat);
    return W;
  };
  const RULES = {
    ruf: {
      spieler: weights([0.08, 0.9, 0.24, 0.89, 18.7, 0.5, -1.02, 3.6, 3.44, 2.89, 0, 7.17, 1.83, -2, -3, 9.3, -6, -7.37, 1.44, 0.61]),
      partner: weights([3.82, 0.9, 0.61, 1, 14, 0.86, -2.36, 5, 3.12, 2.72, 0, 4.7, 0.48, -0.65, -3, 6.36, -9.03, 1.04, 0, 0.44]),
      gegner: weights([0.84, 0.9, 0.22, 1, 14, 0.76, 0.86, 2, 2.47, -0.69, 0, 2.25, 0, 0.33, -3, 11.4, -6, 6.85, -0.33, 0.53]),
    },
    solo: {
      spieler: weights([2.98, 0.97, 0.74, 1, 15, 0.75, -0.34, 8.59, 10.34, -6.82, 7.85, 6.03, 10.46, -10.15, -6.99, 7.5, -4.15, 1.36, 2.5, 0.83]),
      gegner: weights([0.01, 1, 0.45, 1, 16.97, 0.66, 2.29, 0.83, 4.01, 0.33, -5.46, 7.65, 2.07, -3.62, 11.09, 13.36, -1.14, -0.46, 6.22, 0.51]),
    },
    wenz: {
      spieler: weights([1.8, 0.74, 0.82, 0.91, 13.99, 0.57, 2.42, 5.81, -0.74, -2.68, -1.09, 3, 0, -1.32, -1.96, 6, 0.85, -5.96, 5.84, 0.79]),
      gegner: weights([-1.16, 0.9, 0.7, 0.55, 14.4, 0.71, -0.28, 1.9, 5.51, -2.17, -13.47, 4.07, -0.51, -9.7, 6.94, -2.86, 1.29, -1.66, 3.4, 0.41]),
    },
  };
  const brain = [null, null, null, null];
  function assignRules() {
    const set = kind === 'ruf' ? RULES.ruf : kind === 'solo' ? RULES.solo : RULES.wenz;
    for (let s = 0; s < 4; s++) brain[s] = side[s] !== 1 ? set.gegner : s === seat ? set.spieler : set.partner;
  }

  let unseen = 0;                    // was p nicht sieht und noch nicht gefallen ist
  const open = new Uint8Array(5);    // davon je Gruppe
  /** Chance, dass Sitz q (noch nicht gespielt) die Karte i übernimmt. lg = ausgespielte Gruppe. */
  function overtake(q, i, lg, will) {
    const dry = none[q] >> TRUMP & 1 || open[TRUMP] === 0;
    const h = count(unseen & above[i]);
    if (lg === TRUMP) return dry ? 0 : (1 - NONE[h]) * will;
    const free = none[q] >> lg & 1 ? 1 : NONE[open[lg]];
    if (grp[i] === TRUMP) return dry ? 0 : free * (1 - NONE[h]) * will;
    return (1 - free) * (1 - NONE[h]) + (dry ? 0 : free * will);
  }

  /** Bewertet Karte i für Sitz p in Augen. */
  function judge(p, i, W) {
    const g = grp[i];
    const lg = tn === 0 ? g : grp[trick[0]];
    const rest = 3 - tn;
    const h = hand[p];
    const total = pot + eye[i] + rest * W.later;
    let ours;
    if (tn === 0 || beats(i, trick[best])) {
      ours = 1;
      for (let k = 1; k <= rest; k++) {
        const q = (p + k) & 3;
        const a = rel[p * 4 + q];
        if (a === 1) continue;
        ours *= 1 - overtake(q, i, lg, W.will) * (a === 0 ? doubt(p, q, W) : 1);
      }
    } else {
      const holder = (leader + best) & 3;
      const a = rel[p * 4 + holder];
      let mine = a === 1 ? 1 : a === -1 ? 0 : 1 - doubt(p, holder, W);
      for (let k = 1; k <= rest; k++) {
        const q = (p + k) & 3;
        const b = rel[p * 4 + q];
        const o = overtake(q, trick[best], lg, W.will);
        if (b === -1) mine *= 1 - o;
        else if (b === 1) mine += (1 - mine) * o * W.mate;
        else mine += (1 - doubt(p, q, W) - mine) * o * 0.6;
      }
      ours = mine;
    }
    let v = total * (2 * ours - 1);

    // Was die Karte später noch wert wäre
    if (nr < size - 1) {
      if (g === TRUMP) v -= W.FADE[count(unseen & above[i])];
      else {
        const left = h & GM[g] & ~(1 << i);
        if (open[g] > 0 && (unseen & above[i]) === 0) v -= W.ace * (1 - NONE[open[g]]);
        if (left === 0) { if (h & GM[TRUMP]) v += W.blank; } else if ((left & (left - 1)) === 0 && eye[top(left)] === 10 && unseen & above[top(left)]) v -= W.bare;
      }
    }
    if (tn === 0) {
      if (g === TRUMP) {
        v += W.leadTrump + W.leadLong * (count(h & GM[TRUMP]) - open[TRUMP] / 3);
        if ((unseen & above[i]) === 0) v += W.leadHigh;
      } else {
        if (unseen & above[i]) v += W.leadPlain;
        v += runs[g] * W.leadAgain;
        if (g === called && !searched) v += W.search;
        for (let k = 1; k < 4; k++) {
          const q = (p + k) & 3;
          if (!(none[q] >> g & 1) || none[q] >> TRUMP & 1) continue;
          const a = rel[p * 4 + q];
          v += a === 1 ? W.leadMateVoid : a === -1 ? W.leadFoeVoid : 0;
        }
        // Kurzer Weg, lange Farbe: Sitzt der Spieler gleich dahinter, lieber lange Farben anspielen.
        if (side[p] === -1) v += W.way * (count(h & GM[g]) - 2) * (((seat - p) & 3) === 1 ? 1 : ((seat - p) & 3) === 3 ? -1 : 0);
      }
    }
    return v;
  }
  /** Für wie wahrscheinlich hält p, dass q ein Gegner ist, solange das Ruf-Ass fehlt? */
  function doubt(p, q, W) {
    const base = p === seat ? (barred[0] | barred[1] | barred[2] | barred[3] ? 0.5 : 0.667) : 0.5;
    const x = base + (1 - W.unknown * 2) * 0.25 - W.trust * 0.5 * (p === seat ? lean[q] : -lean[q]);
    return x < 0.05 ? 0.05 : x > 0.95 ? 0.95 : x;
  }

  /** Ramsch: Jeder will möglichst wenige Augen. */
  function judgeRamsch(p, i) {
    const g = grp[i];
    const lg = tn === 0 ? g : grp[trick[0]];
    const rest = 3 - tn;
    let mine = 0;
    if (tn === 0 || beats(i, trick[best])) { mine = 1; for (let k = 1; k <= rest; k++) mine *= 1 - overtake((p + k) & 3, i, lg, 0.7); }
    const danger = g === TRUMP ? 1.2 * NONE[count(unseen & above[i])] : 2.5 * NONE[count(unseen & above[i])] + (open[g] === 0 ? 2 : 0);
    let v = -mine * (pot + eye[i] + rest * 5) + (1 - mine) * eye[i] + danger * 3;
    if (g !== TRUMP && (hand[p] & GM[g] & ~(1 << i)) === 0) v += 1.5;
    return v;
  }

  const options = new Uint8Array(32);
  const marks = new Float64Array(32);
  /** Bewertet alle erlaubten Karten von p; Rückgabe = Anzahl. */
  function weighAll(p) {
    let l = legalOf(p);
    let n = 0;
    if ((l & (l - 1)) === 0) { options[0] = top(l); marks[0] = 0; return 1; }
    unseen = deck & ~gone & ~hand[p];
    for (let g = 0; g < 5; g++) open[g] = count(unseen & GM[g]);
    while (l) {
      const i = top(l);
      l ^= 1 << i;
      options[n] = i;
      marks[n++] = kind === 'ramsch' ? judgeRamsch(p, i) : judge(p, i, brain[p]);
    }
    return n;
  }
  function pick(p) {
    const n = weighAll(p);
    let b = 0;
    for (let k = 1; k < n; k++) if (marks[k] > marks[b]) b = k;
    return options[b];
  }
  function finishGame() { while (!over) { const p = (leader + tn) & 3; play(p, pick(p)); } }

  /* ---------------------------------------------------------------- */
  /* Abrechnung (gleiche Regeln wie game.js, ohne Stoß und Legen)       */
  /* ---------------------------------------------------------------- */
  let laufende = 0;
  /** Laufende aus den Anfangshänden. */
  function countRuns() {
    if (kind === 'ramsch') { laufende = 0; return; }
    let own = 0;
    for (let s = 0; s < 4; s++) if (side[s] === 1) own |= start[s];
    let list = GM[TRUMP] & deck;
    const first = own >>> top(list) & 1;
    const max = kind === 'solo' ? size : 32;
    let n = 0;
    while (list && n < max) { const i = top(list); if ((own >>> i & 1) !== first) break; n++; list ^= 1 << i; }
    laufende = n >= (kind === 'wenz' || kind === 'geier' ? 2 : 3) ? n : 0;
  }
  /** Punkte für die Spielerpartei je Gegenüber. */
  function valueD(eyes, tricks) {
    if (tout) return (tricks === size ? 2 : -2) * (5 + laufende);
    let v = (kind === 'ruf' ? 1 : 5) + laufende;
    if (eyes < need - 30 || eyes > need + 29) v++;
    if (tricks === 0 || tricks === size) v++;
    return eyes >= need ? v : -v;
  }
  /** Punkte der fertig gespielten Welt für einen Sitz. */
  function payoff(p) {
    if (kind === 'ramsch') return ramsch(p);
    const v = side[p] * valueD(eyesD, tricksD);
    return kind !== 'ruf' && p === seat ? 3 * v : v;
  }
  function ramsch(p) {
    let loser = 0; let maids = 0;
    for (let s = 0; s < 4; s++) {
      if (tricksOf[s] === size) return s === p ? 21 : -7;
      if (tricksOf[s] === 0) maids++;
      if (eyesOf[s] > eyesOf[loser] || (eyesOf[s] === eyesOf[loser] && tricksOf[s] > tricksOf[loser])) loser = s;
    }
    return (p === loser ? -3 : 1) * 2 ** maids;
  }

  /* ---------------------------------------------------------------- */
  /* Endspiel: die letzten Karten genau ausrechnen                      */
  /* ---------------------------------------------------------------- */
  /**
   * heat: wie streng Züge der anderen auf ihr Blatt schließen lassen · eye: Wert eines Auges in Punkten
   * eines Einzelspiels · prior: Gewicht der Faustregel bei knappen Fragen · exact: ab so vielen offenen
   * Karten (alle Hände zusammen) wird genau gerechnet
   */
  const BELIEF = { heat: 4.5, eye: 0.012, prior: 0.004, exact: 14, draw: 0.2, keep: 0.08, search: 0.25, calm: 0.4 };
  let unit = 1;                      // Grundtarif, macht Augen und Punkte vergleichbar
  const leaf = () => valueD(eyesD, tricksD) + (eyesD - 60) * BELIEF.eye * unit;
  /** Bester Ausgang für die Spielerpartei, wenn alle vier die Karten kennen (Alpha-Beta). */
  function solve(alpha, beta) {
    if (over) return leaf();
    const p = (leader + tn) & 3;
    const max = side[p] === 1;
    let l = legalOf(p);
    let value = max ? -1e9 : 1e9;
    let others = hand[0] | hand[1] | hand[2] | hand[3];
    others &= ~hand[p];
    for (let k = 0; k < tn; k++) others |= 1 << trick[k];
    let last = -1;
    while (l) {
      const i = top(l);
      const bit = 1 << i;
      l ^= bit;
      // Gleichwertig zur eben geprüften Karte: gleiche Augen, und dazwischen liegt nichts Fremdes.
      if (last >= 0 && grp[last] === grp[i] && eye[last] === eye[i] && (above[i] & ~above[last] & others) === 0) { last = i; continue; }
      last = i;
      const wasLeader = leader; const wasBest = best; const wasPot = pot; const wasTn = tn; const wasSearched = searched;
      const a = trick[0]; const b = trick[1]; const c = trick[2]; const d = trick[3];
      hand[p] ^= bit;
      if (tn === 0) { leader = p; best = 0; trick[0] = i; pot = eye[i]; } else { trick[tn] = i; pot += eye[i]; if (beats(i, trick[best])) best = tn; }
      tn++;
      let v;
      if (tn === 4) {
        const w = (leader + best) & 3;
        const own = side[w] === 1;
        const wasPotAll = pot;
        if (called >= 0 && grp[trick[0]] === called) searched = true;
        nr++;
        if (own) { eyesD += pot; tricksD++; } else if (tout) over = true;
        if (nr === size) over = true;
        leader = w; tn = 0;
        v = solve(alpha, beta);
        over = false; nr--;
        if (own) { eyesD -= wasPotAll; tricksD--; }
      } else v = solve(alpha, beta);
      leader = wasLeader; best = wasBest; pot = wasPot; tn = wasTn; searched = wasSearched;
      trick[0] = a; trick[1] = b; trick[2] = c; trick[3] = d;
      hand[p] ^= bit;
      if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
      if (alpha >= beta) return value;
    }
    return value;
  }

  /* ---------------------------------------------------------------- */
  /* Was eine Ansage über das Blatt verrät                              */
  /* ---------------------------------------------------------------- */
  /**
   * Punkte je Karte: Logarithmus der Chance, mit diesem Blatt dieses Spiel zu nennen. Aus Testspielen
   * gelernt. trumps: von der Sieben bis zum höchsten Trumpf · plain: 7, 8, 9, (Bild), König, Zehn, Ass.
   */
  const BID = {
    ruf: { base: -24.6, trumps: [4.2, 4.2, 4, 4.4, 5, 5.5, 4.4, 4.6, 4.9, 5.6, 6.3, 10.4, 11.6, 12.9], plain: [0, 0, 0, 0, 0.1, 2.6] },
    wenz: { base: -18.8, trumps: [3.8, 3.8, 4.3, 5.9], plain: [0, 0, 0, 0, 0.2, 1.3, 2.9] },
    solo: { base: -31.2, trumps: [3.2, 3.4, 3.4, 3.7, 4.3, 4.4, 3.6, 3.8, 3.8, 4.4, 4.6, 5.7, 6.9, 7.5], plain: [0, 0, 0, 0, 0, 3] },
  };
  /** So entschieden urteilt ein Mensch nicht: Die gelernten Werte werden abgemildert. */
  const MILD = 0.6;
  const fast = {};
  for (const k in BID) {
    const { trumps, plain } = BID[k];
    const each = [0, 1, 2, 3].flatMap(() => plain).concat(trumps).slice(k === 'wenz' ? 0 : plain.length);
    fast[k] = new Float64Array(1024);
    for (let b = 0; b < 4; b++) for (let v = 0; v < 256; v++) for (let j = 0; j < 8; j++) if (v >> j & 1) fast[k][b * 256 + v] += each[b * 8 + j];
  }
  /** h in der Bitlage der jeweiligen Trumpfart. */
  const logit = (k, h) => { const f = fast[k]; return MILD * (BID[k].base * size / 8 + f[h & 255] + f[256 + (h >>> 8 & 255)] + f[512 + (h >>> 16 & 255)] + f[768 + (h >>> 24)]); };
  const chance = (x) => 1 / (1 + Math.exp(-x));
  const PLAIN = 0xe7;                 // 7 8 9 K T A einer Farbe
  const rufOdds = (h) => {
    let ok = false;
    for (const s of [0, 1, 3]) { const x = h >>> s * 8 & PLAIN; if (x && x < 128) ok = true; }
    return ok ? chance(logit('ruf', turn(tables.H, h))) : 0;
  };
  const wenzOdds = (h) => chance(logit('wenz', turn(tables.J, h)));
  const soloOdds = (h, s) => chance(logit('solo', turn(tables[SUITS[s]], h)));
  /** Wie gut passt ein Anfangsblatt (feste Reihenfolge) zu dem, was sein Sitz angesagt hat? */
  function bidFit(bid, first, h) {
    if (bid === 'weiter') {
      let x = (first ? 1 - rufOdds(h) : 1) * (1 - wenzOdds(h));
      for (let s = 0; s < 4; s++) x *= 1 - soloOdds(h, s);
      return Math.log(x + 0.01);
    }
    if (bid.startsWith('ruf')) {
      const s = SUITS.indexOf(bid[4]);
      const x = h >>> s * 8 & PLAIN;
      if (!x || x > 127) return -30;
      // Gerufen wird meist die kürzeste Farbe.
      let better = 0;
      for (const o of [0, 1, 3]) { const y = h >>> o * 8 & PLAIN; if (o !== s && y && y < 128 && count(y) < count(x)) better++; }
      return Math.log(chance(logit('ruf', turn(tables.H, h))) + 0.02) - better;
    }
    if (bid.startsWith('solo')) return Math.log(soloOdds(h, SUITS.indexOf(bid[5])) + 0.002);
    if (bid.startsWith('wenz') || bid.startsWith('geier')) return Math.log(wenzOdds(bid[0] === 'w' ? h : swapCourt(h)) + 0.002);
    return first ? Math.log(rufOdds(h) + 0.05) : Math.log(Math.max(wenzOdds(h), soloOdds(h, 0), soloOdds(h, 1), soloOdds(h, 2), soloOdds(h, 3)) + 0.01);
  }
  /** Tauscht Ober und Unter, damit der Geier wie ein Wenz bewertet werden kann. */
  const swapCourt = (h) => (h & ~0x18181818) | ((h & 0x08080808) << 1) | ((h & 0x10101010) >>> 1);

  /* ---------------------------------------------------------------- */
  /* Mögliche Verteilungen                                              */
  /* ---------------------------------------------------------------- */
  const cur = new Int32Array(4);      // verdeckte Karten je Sitz (feste Reihenfolge)
  const was = new Int32Array(4);      // schon gespielte
  const may = new Int32Array(4);      // was ein Sitz haben kann
  const fit = new Float64Array(4);
  const deal = new Int32Array(4);
  /** Zustand für die Stichproben: nur öffentlich Bekanntes und das eigene Blatt. */
  let ctx = null;
  function prepare(state, me) {
    const g = state.game;
    const short = state.size === 6;
    if (g) contract(g, short, state.muss !== null);
    else contract({ type: 'ruf', suit: 'C', seat: 0 }, short, false);
    was.fill(0);
    for (const x of state.log) was[x.seat] |= 1 << CODE[x.card];
    may.fill(FULL);
    const order = [0, 1, 2, 3].map((k) => (state.first + k) % 4);
    const speaker = order.find((s) => state.bids[s] && state.bids[s] !== 'weiter');
    ctx = {
      others: [0, 1, 2, 3].filter((s) => s !== me), log: state.log, first: state.first, stoss: state.stoss ?? -1,
      bids: state.bids.map((b, s) => (b && state.muss === null ? (b === 'weiter' || (g && s === g.seat) ? b : 'spielt') : null)),
      // Wer nach dem ersten „Ich spiele“ dran war, konnte kein Rufspiel mehr nennen.
      early: [0, 1, 2, 3].map((s) => speaker === undefined || order.indexOf(s) <= order.indexOf(speaker)),
      owes: -1, ran: -1, suit: 0, aceBit: 0,
    };
    if (state.muss !== null && state.muss !== me) for (const o of ctx.others) if (o !== state.muss) may[o] &= ~(1 << CODE['CQ.0']);
    if (!g) return;
    const groupMask = (k) => { let m = 0; for (let c = 0; c < 32; c++) if (grp[T.at[c]] === k) m |= 1 << c; return m; };
    const { log } = state;
    for (let k = 0; k < log.length; k++) {
      const lg = grp[T.at[CODE[log[k - k % 4].card]]];
      if (grp[T.at[CODE[log[k].card]]] !== lg) may[log[k].seat] &= ~groupMask(lg);
    }
    if (called < 0) return;
    const aceBit = 1 << called * 8 + 7;
    ctx.suit = groupMask(called); ctx.aceBit = aceBit;
    if (g.seat !== me && !(was[g.seat] & ctx.suit)) ctx.owes = g.seat;
    let known = -1;
    for (let k = 0; k < log.length; k += 4) {
      if (k + 4 <= log.length && grp[T.at[CODE[log[k].card]]] === called) { known = log[k].seat; break; }
    }
    if ((was[0] | was[1] | was[2] | was[3]) & aceBit) return;
    for (const o of ctx.others) if (o === g.seat || o === state.stoss || (known >= 0 && o !== known)) may[o] &= ~aceBit;
    const lying = log.slice(log.length - log.length % 4);
    if (known < 0 && lying.length && grp[T.at[CODE[lying[0].card]]] === called) {
      for (const x of lying.slice(1)) may[x.seat] &= ~aceBit;
      if (lying[0].seat !== me) ctx.ran = lying[0].seat;
    }
  }
  const sound = (o) => !(o === ctx.owes && !(cur[o] & ctx.suit)) && !(o === ctx.ran && cur[o] & ctx.aceBit && count(cur[o] & ctx.suit) < runNeeds - 1);
  const fitOf = (o) => (ctx.bids[o] ? bidFit(ctx.bids[o], ctx.early[o], cur[o] | was[o]) : 0);
  const nth = (h, n) => { while (n--) h &= h - 1; return h & -h; };
  /** Tauscht zufällig verdeckte Karten zwischen zwei Sitzen. Was zu den Ansagen passt, bleibt eher. */
  function shuffleDeal(steps, rng) {
    const { others } = ctx;
    for (let k = 0; k < steps; k++) {
      const r = rng.int(3);
      const a = others[r];
      const b = others[(r + 1) % 3];
      const na = count(cur[a]);
      const nb = count(cur[b]);
      if (!na || !nb) continue;
      const x = nth(cur[a], rng.int(na));
      const y = nth(cur[b], rng.int(nb));
      if (!(may[b] & x) || !(may[a] & y)) continue;
      cur[a] ^= x | y; cur[b] ^= x | y;
      let ok = sound(a) && sound(b);
      if (ok) {
        const fa = fitOf(a);
        const fb = fitOf(b);
        ok = rng() < Math.exp(fa + fb - fit[a] - fit[b]);
        if (ok) { fit[a] = fa; fit[b] = fb; }
      }
      if (!ok) { cur[a] ^= x | y; cur[b] ^= x | y; }
    }
  }
  function startDeal(state) {
    for (let s = 0; s < 4; s++) { cur[s] = maskOf(state.hands[s]); fit[s] = fitOf(s); }
  }
  /** Baut die Welt zur aktuellen Verteilung auf und spielt den Verlauf nach. Rückgabe: wie gut die Züge der anderen dazu passen. */
  function replay(me, judging) {
    for (let s = 0; s < 4; s++) deal[s] = cur[s] | was[s];
    begin(deal, ctx.first, ctx.stoss);
    assignRules();
    let sum = 0;
    for (const x of ctx.log) {
      const i = T.at[CODE[x.card]];
      if (judging && x.seat !== me) {
        const n = weighAll(x.seat);
        if (n > 1) {
          let high = -1e9;
          for (let k = 0; k < n; k++) if (marks[k] > high) high = marks[k];
          let all = 0; let own = 0;
          for (let k = 0; k < n; k++) { const v = Math.exp((marks[k] - high) / BELIEF.heat); all += v; if (options[k] === i) own = v; }
          sum += Math.log(0.9 * own / all + 0.1 / n);
        }
      }
      play(x.seat, i);
    }
    return sum;
  }

  const MOST = 1500;
  const pool = Array.from({ length: MOST }, slotOf);
  const laufendeOf = new Uint8Array(MOST);
  const heavy = new Float64Array(MOST);
  const now = () => performance.now();
  /** Zieht mögliche Verteilungen und behält sie danach, wie gut sie zum Verlauf passen. Rückgabe: Nummern in pool. */
  function imagine(sample, me, tries, keep, rng, until) {
    const fits = [];
    let high = -1e9;
    const judging = tries > keep;
    for (let k = 0; k < tries; k++) {
      if (k % 50 === 0) { startDeal(sample()); shuffleDeal(60, rng); } else shuffleDeal(14, rng);
      const f = replay(me, judging);
      countRuns();
      save(pool[k]); laufendeOf[k] = laufende;
      fits.push(f);
      if (f > high) high = f;
      if (k >= 20 && (k & 15) === 15 && now() > until) break;
    }
    if (!judging) { heavy.fill(1, 0, fits.length); return fits.map((_, k) => k); }
    // Ziehen mit Gewicht, gleichmäßig gestaffelt; Mehrfachtreffer werden zu einem höheren Gewicht
    let all = 0;
    for (let k = 0; k < fits.length; k++) all += fits[k] = Math.exp(fits[k] - high);
    const out = [];
    let x = rng() * all / keep; let c = 0;
    for (let k = 0; k < fits.length; k++) {
      c += fits[k];
      let n = 0;
      while (x < c) { n++; x += all / keep; }
      if (n) { heavy[k] = n; out.push(k); }
    }
    return kit.shuffle(out, rng);
  }

  /**
   * Steht schon fest, wem der Stich gehört, gelten Grundsätze, die jeder Stammtisch kennt: Dem Partner
   * gibt man Volle und sticht ihm nichts weg, den Gegnern schenkt man nichts, einen fetten Stich nimmt
   * man als Letzter mit, und zwar so billig wie möglich. Liefert die Karten, die in Frage kommen.
   */
  function sensible(me, list) {
    if (tn === 0 || kind === 'ramsch' || list.length < 2) return list;
    const holder = (leader + best) & 3;
    const a = rel[me * 4 + holder];
    if (a === 0) return list;
    const free = deck & ~gone & ~hand[me];
    let foes = 0; let mates = 0;
    for (let k = 1; k <= 3 - tn; k++) { const b = rel[me * 4 + ((me + k) & 3)]; if (b === 1) mates++; else foes++; }
    const firm = grp[trick[best]] === TRUMP && (free & above[trick[best]]) === 0; // kann niemand mehr überbieten
    const wins = (o) => beats(o.i, trick[best]);
    const full = (o) => eye[o.i] >= 10;
    const court = (o) => grp[o.i] === TRUMP && !full(o) && eye[o.i] > 0 && eye[o.i] < 4;
    /** Streicht b, wenn eine schwächere Karte derselben Gruppe bei den Augen mindestens so gut passt. */
    const thrift = (l, taking, fits) => l.filter((b) => wins(b) !== taking || !l.some((c) => wins(c) === taking && grp[c.i] === grp[b.i] && c.i < b.i && fits(eye[c.i], eye[b.i])));
    if (a === 1 && (foes === 0 || firm)) {
      const under = list.filter((o) => !wins(o));
      let l = under.length ? under : list;
      if (foes === 0) { const rich = list.filter((o) => full(o) && (!wins(o) || grp[o.i] === TRUMP)); if (rich.length) l = rich; }
      else { const rich = l.filter(full); if (rich.length) l = rich; }
      return thrift(l, false, (x, y) => x >= y);
    }
    if (a === -1 && mates === 0) {
      const taking = tn === 3 ? thrift(list.filter(wins), true, (x, y) => x >= y) : list.filter(wins);
      if (tn === 3 && taking.length && pot >= 14) return taking;
      const under = thrift(list.filter((o) => !wins(o)), false, (x, y) => x <= y);
      const small = under.filter((o) => !full(o) && !court(o));
      const cheap = small.length ? small : under.filter((o) => !full(o));
      return taking.concat(cheap.length ? cheap : under);
    }
    return list;
  }

  /** Spielt jede erlaubte Karte in allen Verteilungen aus. Rückgabe: Liste, beste zuerst. */
  function explore(me, worlds, until, exactFrom) {
    unit = kind === 'ruf' ? 1 : 5;
    load(pool[worlds[0]]); assignRules();
    const n = weighAll(me);
    const seen = deck & ~gone & ~hand[me];
    let list = [];
    for (let k = 0; k < n; k++) {
      const i = options[k];
      const o = list.at(-1);
      let onTable = 0;
      for (let j = 0; j < tn; j++) onTable |= 1 << trick[j];
      // Von gleichwertigen Karten nur die niedrigste betrachten
      if (o && grp[o.i] === grp[i] && eye[o.i] === eye[i] && (above[i] & ~above[o.i] & (seen | onTable)) === 0) { o.i = i; o.hint = marks[k]; continue; }
      list.push({ i, hint: n > 1 ? marks[k] : 0, sum: 0, w: 0, wins: 0, gain: 0 });
    }
    const calm = new Set(sensible(me, list));
    const left = size * 4 - nr * 4 - tn;
    // Gewohnheiten beim Ausspielen: Was sie an Wissen bringen, sieht die Vorausrechnung nicht.
    const habit = (o) => {
      if (tn > 0 || kind === 'ramsch') return 0;
      if (grp[o.i] === TRUMP) return firm * (side[me] === 1 ? BELIEF.draw : -BELIEF.keep);
      return side[me] === -1 && grp[o.i] === called && !searched ? firm * BELIEF.search : 0;
    };
    for (const o of list) o.habit = habit(o);   // jetzt, denn das Durchspielen unten verändert tn und searched
    const exact = left <= exactFrom && kind !== 'ramsch';
    const cut = Math.max(16, worlds.length >> 2);
    for (let k = 0; k < worlds.length; k++) {
      const slot = pool[worlds[k]];
      const w = heavy[worlds[k]];
      laufende = laufendeOf[worlds[k]];
      load(slot); assignRules();
      for (const o of list) {
        load(slot);
        play(me, o.i);
        let v; let g;
        if (exact) { v = side[me] * solve(-1e9, 1e9); g = v; } else {
          finishGame();
          g = kind === 'ramsch' ? payoff(me) : side[me] * valueD(eyesD, tricksD);
          v = kind === 'ramsch' ? g - eyesOf[me] * 0.02 : g + side[me] * (eyesD - 60) * BELIEF.eye * unit;
        }
        o.sum += v * w; o.gain += g * w; o.w += w; if (g > 0) o.wins += w;
      }
      // Nach einem Teil der Welten nur noch die aussichtsreichen Karten weiterverfolgen
      if (list.length > 3 && (k + 1) % cut === 0) {
        list.sort((a, b) => b.sum / b.w - a.sum / a.w);
        const lead = list[0].sum / list[0].w;
        list = list.filter((o, j) => j < 3 || lead - o.sum / o.w < unit * cut / (k + 1));
      }
      if ((k & 7) === 7 && now() > until) break;
    }
    const score = (o) => o.sum / o.w + unit * (BELIEF.prior * o.hint + o.habit - (calm.has(o) ? 0 : exact ? BELIEF.calm / 3 : BELIEF.calm));
    return list.sort((a, b) => score(b) - score(a));
  }

  /* ---------------------------------------------------------------- */
  /* Ansagen                                                            */
  /* ---------------------------------------------------------------- */
  /** Mittlere Punkte und Siegchance für ein Spiel, das ich ansage. deals: Anfangshände in fester Reihenfolge. */
  function forecast(deals, me, id, state) {
    const plus = id.endsWith('+');
    const [type, s] = (plus ? id.slice(0, -1) : id).split(':');
    // Ein Tout wird wie das einfache Spiel gespielt und nur anders gezählt.
    contract({ type, suit: s || null, tout: false, seat: me }, state.size === 6, state.muss !== null);
    let sum = 0; let wins = 0; let all = 0;
    for (const d of deals) {
      begin(d, state.first, -1); assignRules(); countRuns(); finishGame();
      if (tricksD === size) all++;
      const v = valueD(eyesD, tricksD);
      sum += plus ? (tricksD === size ? 2 : -2) * (5 + laufende) : v;
      if (plus ? tricksD === size : v > 0) wins++;
    }
    return { id, mean: sum / deals.length * (type === 'ruf' ? 1 : 3), wins: wins / deals.length, all: all / deals.length };
  }
  /** Spiele, die ein Sitz nach den Regeln nennen dürfte. */
  function games(state, me, least) {
    const h = maskOf(state.hands[me]);
    const out = [];
    if (least <= 1) for (const s of [0, 1, 3]) { const x = h >>> s * 8 & PLAIN; if (x && x < 128) out.push(`ruf:${SUITS[s]}`); }
    if (least <= 2 && state.opt.geier) out.push('geier');
    if (least <= 3) out.push('wenz');
    if (least <= 4) out.push('solo:C', 'solo:S', 'solo:H', 'solo:D');
    return out;
  }

  /**
   * tries, keep: gezogene und behaltene Verteilungen · ms: Zeitgrenze · deals: Verteilungen beim Ansagen ·
   * exact: ab so vielen offenen Karten genau rechnen · ruf, alone: so viele Punkte muss ein Spiel erwarten lassen ·
   * stoss: nötige Siegchance für Stoß und Re · firm: wie stark die Gewohnheiten beim Ausspielen zählen
   */
  let firm = 1;
  const SKILL = {
    1: { ms: 40, deals: 12, ruf: 0.1, alone: 4 },
    2: { ms: 120, tries: 10, keep: 10, exact: 8, deals: 30, ruf: 0.1, alone: 2.5, stoss: 0.8, firm: 2 },
    3: { ms: 300, tries: 900, keep: 260, exact: 16, deals: 260, ruf: 0, alone: 0.5, stoss: 0.62, firm: 0.7 },
  };

  /** Beste Ansage für den Sitz, oder null für „weiter“. */
  function bestGame(state, sample, me, skill, rng) {
    const forced = state.muss !== null;
    const spoken = state.bids.filter((b) => b && b !== 'weiter').length;
    const rungs = state.opt.geier ? [1, 2, 3, 4, 5] : [1, 3, 4, 6];
    const list = games(state, me, forced ? 0 : rungs[spoken]);
    prepare(state, me);
    const deals = [];
    startDeal(state);
    for (let k = 0; k < skill.deals; k++) {
      if (k % 40 === 39) startDeal(sample());
      shuffleDeal(k % 40 ? 12 : 40, rng);
      deals.push(Int32Array.from(cur));
    }
    const calls = list.filter((g) => g.startsWith('ruf'));
    const rated = (forced && calls.length ? calls : list).map((id) => forecast(deals, me, id, state));
    if (!forced) for (const f of rated.slice()) if (!f.id.startsWith('ruf') && (f.all > 0.8 || spoken > 2)) rated.push(forecast(deals, me, `${f.id}+`, state));
    rated.sort((a, b) => b.mean - a.mean);
    return rated;
  }

  /** Legen: ab vier Trümpfen in der ersten Hälfte, oder drei mit einem der beiden höchsten. */
  function worthLaying(first) {
    const trumps = first.filter((c) => c[0] === 'H' || c[1] === 'Q' || c[1] === 'J').length;
    return trumps >= 4 || (trumps === 3 && first.some((c) => c[1] === 'Q' && (c[0] === 'C' || c[0] === 'S')));
  }

  return {
    choose({ view, legal, seat: me, level, rng, sample }) {
      const skill = SKILL[level] || SKILL[2]; firm = skill.firm || 1;
      const until = now() + skill.ms;
      const can = (id) => legal.some((a) => a.id === id);

      const state = sample();
      if (view.phase === 'legen') return worthLaying(state.hands[me].slice(0, state.size / 2)) ? 'legen' : 'nicht';

      if (view.phase === 'ansage') {
        const rated = bestGame(state, sample, me, skill, rng);
        const good = rated.find((f) => f.mean > (f.id.startsWith('ruf') ? skill.ruf : skill.alone));
        if (can('weiter')) return good ? 'spielen' : 'weiter';
        const found = (good || rated[0]).id;
        if (can(found)) return found;
        if (found.endsWith('+') && can('tout') && !state.tout) return 'tout';
        const next = rated.find((f) => can(f.id));
        return next ? next.id : legal[0].id;
      }

      const cards = legal.filter((a) => a.card);
      const chosen = (i) => cards.find((a) => T.at[CODE[a.card]] === i).id;
      prepare(state, me);
      if (level === 1) {
        startDeal(state); replay(me, false);
        if (rng() < 0.15) return rng.pick(cards).id;
        const n = weighAll(me);
        let b = 0; let high = -1e9;
        for (let k = 0; k < n; k++) { const v = marks[k] + (rng() + rng() - 1) * 14; if (v > high) { high = v; b = k; } }
        return chosen(options[b]);
      }
      const worlds = imagine(sample, me, skill.tries, skill.keep, rng, until - skill.ms * 0.5);
      const found = explore(me, worlds, until, skill.exact);
      const call = legal.find((a) => a.id === 'stoss' || a.id === 're');
      if (call && found[0].wins / found[0].w >= skill.stoss && found[0].gain > 0) return call.id;
      return chosen(found[0].i);
    },
    /** Nur für tests/schafkopf.test.js: prüft, dass der Rechenkern wie game.js spielt und abrechnet. */
    _lab: { contract, begin, countRuns, payoff, play, legalOf, maskOf, bit: (card) => T.at[CODE[card]], next: () => (leader + tn) & 3 },
  };
};
