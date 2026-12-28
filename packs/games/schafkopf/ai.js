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
 *  5. Bettel (untouched): Hier zählt nur, ob der Spieler einen Stich bekommt. Das lässt sich für eine
 *     gedachte Verteilung vom ersten Stich an genau ausrechnen.
 *  6. Zu zweit (duel): offene und verdeckte Karten auf dem Tisch, eigene Vorausrechnung.
 *
 * Alles Wissen stammt aus sample(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  /** Uhr für alle Zeitgrenzen. Mit der Stellschraube fix steht sie still: Dann zählen feste Stückzahlen, und gleiche Lagen ergeben gleiche Züge (Tests, Messungen). */
  // TAPE-ANFANG (nur zum Lernen, kommt vor der Übergabe wieder heraus)
  const tape = []; const record = (x) => { tape.push(x); if (tape.length >= 50) { process.getBuiltinModule('fs').writeSync(2, `DATA ${tape.join('|')}\n`); tape.length = 0; } }; const sign = (n) => String.fromCharCode(65 + n);
  // TAPE-ENDE
  let frozen = false; const clock = () => (frozen ? 0 : performance.now());
  function freeze(rng, what) { frozen = true; let h = 2166136261; const text = JSON.stringify(what); for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); rng.state = h; }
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

  /** Bitlage je Trumpfart: 'C' 'S' 'H' 'D' (Ober, Unter, Farbe), 'J' (Wenz), 'Q' (Geier), 'JC' (Farbwenz), 'QC' (Farbgeier), 'N' (ohne Trumpf). */
  const tables = {};
  for (const mode of [...SUITS, 'J', 'Q', ...[...SUITS].flatMap((s) => [`J${s}`, `Q${s}`]), 'N']) {
    const power = (c) => {
      const s = SUITS[c >> 3];
      const r = RANKS[c & 7];
      const color = 3 - (c >> 3);
      if (mode === 'N') return -1;
      if (mode[0] === 'J' || mode[0] === 'Q') return r === mode[0] ? 20 + color : s === mode[1] ? c & 7 : -1;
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
  let N = 4;                        // Zahl der Spieler, 3 oder 4
  let size = 8; let deck = FULL; let runNeeds = 4;
  let kind = 'ruf'; let tout = false; let need = 61;
  let pairs = true;                 // zwei gegen zwei: Rufspiel, Hochzeit, Kreuzspiel
  let nix = 0;                      // Bettel: sein Wert, offen das Doppelte, 0 in allen anderen Spielen
  let mate = -1;                    // öffentlich bekannter Mitspieler in Hochzeit und Kreuzspiel
  const NORMAL = { ruf: 1, solo: 5, extra: 1, runs: true, maids: true, bettel: 3 };
  let rate = NORMAL;                // Tarif, umgerechnet auf 5 für ein Einzelspiel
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

  /** Tarif und Zusatzregeln eines Tischs, so umgerechnet, dass ein Einzelspiel immer 5 wert ist. */
  function rateOf(opt) {
    const t = opt.tarif || NORMAL;
    const f = 5 / t.solo;
    return { ruf: t.ruf * f, solo: 5, extra: t.extra * f, bettel: Math.round((t.ruf + t.solo) / 2) * f, runs: opt.laufende !== false, maids: opt.jungfrau !== false };
  }
  /** Legt das Spiel fest. g: { type, suit, tout, seat, mate } wie in game.js. sixty: Der Spielerpartei genügen 60 Augen. more: { rate, stay } */
  function contract(g, short, sixty, players = 4, more = {}) {
    N = players; rate = more.rate || NORMAL; NONE = NONES[N];
    kind = g.type; tout = g.tout; size = short && N === 4 ? 6 : 8; deck = short || N === 3 ? SHORT : FULL; runNeeds = more.stay ? 99 : short ? 3 : 4;
    pairs = kind === 'ruf' || kind === 'hochzeit' || kind === 'kreuz';
    nix = kind === 'bettel' ? rate.bettel : kind === 'obettel' ? 2 * rate.bettel : 0;
    use(tables[nix ? g.suit || 'N' : kind === 'wenz' || kind === 'fwenz' ? `J${g.suit || ''}` : kind === 'geier' || kind === 'fgeier' ? `Q${g.suit || ''}` : kind === 'solo' ? g.suit : 'H']);
    deck = turn(T, deck);
    seat = g.seat ?? 0; mate = pairs ? g.mate ?? -1 : -1; need = sixty ? 60 : 61;
    called = kind === 'ruf' ? SUITS.indexOf(g.suit) : -1;
    ace = called >= 0 ? 1 << T.at[called * 8 + 7] : 0;
  }
  /** Neue Welt mit den Anfangshänden (feste Reihenfolge). first spielt aus, stoss ist der Sitz, der Stoß gab, oder -1. */
  function begin(hands, first, stoss) {
    for (let s = 0; s < 4; s++) {
      hand[s] = start[s] = turn(T, hands[s]);
      side[s] = kind === 'ramsch' ? 0 : s === seat || s === mate || (ace && hand[s] & ace) ? 1 : -1;
      none[s] = 0; lean[s] = 0; eyesOf[s] = 0; tricksOf[s] = 0; runs[s] = 0; barred[s] = s === stoss ? 1 : 0;
    }
    runs[4] = 0; gone = 0; tn = 0; leader = first; best = 0; pot = 0; nr = 0; over = false; eyesD = 0; tricksD = 0; searched = false; secret = kind === 'ruf';
    if (kind === 'hochzeit') none[mate] = 1 << TRUMP;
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
    if (tn === N) finish();
  }
  function finish() {
    const w = (leader + best) % N;
    if (called >= 0 && grp[trick[0]] === called) { searched = true; if (secret) reveal(); }
    nr++;
    if (side[w] === 1) { eyesD += pot; tricksD++; if (nix) over = true; } else if (tout) over = true;
    eyesOf[w] += pot; tricksOf[w]++;
    leader = w; tn = 0; pot = 0; best = 0;
    if (nr === size) over = true;
  }

  /** Was der Tisch aus einer Karte über die Partei von p vermutet, bis das Ruf-Ass fällt. */
  function suspect(p, i, g) {
    let d = 0;
    if (tn === 0) d = g === TRUMP ? 0.4 : g === called ? 0 : -0.35;
    else if ((leader + best) % N === seat) {
      if (beats(i, trick[best])) d = -0.3; else if (eye[i] >= 10) d = 0.45; else if (tn === 3) d = -0.12;
    }
    const x = lean[p] + d;
    lean[p] = x > 0.9 ? 0.9 : x < -0.9 ? -0.9 : x;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln                                                        */
  /* ---------------------------------------------------------------- */
  /** Wahrscheinlichkeit, dass eine der anderen Hände keine von n Karten hat. */
  const NONES = { 3: Float64Array.from({ length: 33 }, (_, n) => 0.5 ** n), 4: Float64Array.from({ length: 33 }, (_, n) => (2 / 3) ** n) };
  let NONE = NONES[4];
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
    const set = pairs ? RULES.ruf : kind === 'wenz' || kind === 'geier' ? RULES.wenz : RULES.solo;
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
    const rest = N - 1 - tn;
    const h = hand[p];
    const total = pot + eye[i] + rest * W.later;
    let ours;
    if (tn === 0 || beats(i, trick[best])) {
      ours = 1;
      for (let k = 1; k <= rest; k++) {
        const q = (p + k) % N;
        const a = rel[p * 4 + q];
        if (a === 1) continue;
        ours *= 1 - overtake(q, i, lg, W.will) * (a === 0 ? doubt(p, q, W) : 1);
      }
    } else {
      const holder = (leader + best) % N;
      const a = rel[p * 4 + holder];
      let mine = a === 1 ? 1 : a === -1 ? 0 : 1 - doubt(p, holder, W);
      for (let k = 1; k <= rest; k++) {
        const q = (p + k) % N;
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
        for (let k = 1; k < N; k++) {
          const q = (p + k) % N;
          if (!(none[q] >> g & 1) || none[q] >> TRUMP & 1) continue;
          const a = rel[p * 4 + q];
          v += a === 1 ? W.leadMateVoid : a === -1 ? W.leadFoeVoid : 0;
        }
        // Kurzer Weg, lange Farbe: Sitzt der Spieler gleich dahinter, lieber lange Farben anspielen.
        if (side[p] === -1) v += W.way * (count(h & GM[g]) - 2) * ((seat - p + N) % N === 1 ? 1 : (seat - p + N) % N === N - 1 ? -1 : 0);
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
    const rest = N - 1 - tn;
    let mine = 0;
    if (tn === 0 || beats(i, trick[best])) { mine = 1; for (let k = 1; k <= rest; k++) mine *= 1 - overtake((p + k) % N, i, lg, 0.7); }
    const danger = g === TRUMP ? 1.2 * NONE[count(unseen & above[i])] : 2.5 * NONE[count(unseen & above[i])] + (open[g] === 0 ? 2 : 0);
    let v = -mine * (pot + eye[i] + rest * 5) + (1 - mine) * eye[i] + danger * 3;
    if (g !== TRUMP && (hand[p] & GM[g] & ~(1 << i)) === 0) v += 1.5;
    return v;
  }

  const under = (i) => GM[grp[i]] & ((1 << i) - 1);     // alle niedrigeren Karten derselben Gruppe
  /**
   * Bettel: Der Spieler will unter jedem Stich bleiben, die anderen halten den Stich klein, bis er gelegt hat,
   * und werfen danach Hohes ab. Kleine Karten sind für beide Seiten die wertvollen.
   */
  function judgeBettel(p, i) {
    const g = grp[i];
    const high = count(under(i));                       // so hoch steht die Karte in ihrer Gruppe
    const lone = (hand[p] & GM[g] & ~(1 << i)) === 0 ? 2 : 0;
    const wins = tn === 0 || beats(i, trick[best]);
    if (p === seat) {
      if (!wins) return 20 + (g === grp[trick[0]] ? high : 2 * count(unseen & under(i)) + lone);
      // Nimmt ihn noch jemand? Wer drunter bleiben kann, tut es.
      const low = count(unseen & under(i));
      const above_ = count(unseen & above[i]);
      let risk = above_ ? 1 : 1.2;
      if (above_) for (let k = 1; k <= N - 1 - tn; k++) risk *= Math.min(1, 1 - NONE[low] + NONE[low + above_]);
      return -20 * risk + (tn ? 0 : 0.2 * high);
    }
    const done = (seat - leader + N) % N < tn;           // Hat der Spieler in diesem Stich schon gelegt?
    if (tn === 0) return -2 * high + 3 * count(unseen & above[i]) / (N - 1) - (none[seat] >> g & 1 ? 12 : 0);
    if (g !== grp[trick[0]] && !(g === TRUMP && wins)) return 6 + high + lone;
    if (done) return (leader + best) % N === seat ? (wins ? -30 : 10 + high) : high;
    return wins ? -high : 1 + 0.5 * high;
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
      marks[n++] = kind === 'ramsch' ? judgeRamsch(p, i) : nix ? judgeBettel(p, i) : judge(p, i, brain[p]);
    }
    return n;
  }
  /* ---------------------------------------------------------------- */
  /* Gelernte Spielweise (Stufe 4)                                      */
  /* ---------------------------------------------------------------- */
  /*
   * Die Faustregeln oben sagen, was eine Karte in Augen wert ist. Was die Suche in vielen Tausend Lagen besser gefunden hat, steht als
   * Zuschlag in einer Tabelle: je Blickwinkel (wem gehört der Stich, wer kommt noch, wie lang ist die Farbe …) eine Zeile, die Summe
   * entscheidet. So spielen in den gedachten Partien alle, und so prüft Stufe 4, ob eine Verteilung zu dem passt, was gelegt wurde.
   */
  const GELERNT = [0.012937, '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'];
  const NT = 7; let TOP = 0; const room = (n) => { const o = TOP; TOP += n; return o; };
  const L1 = room(22 * 9 * 4); const L2 = room(2 * 6 * 6 * 5 * 9); const L3 = room(3 * 3 * 4 * 6 * 2 * 3); const L4 = room(2 * 3 * 6 * 2 * 9); const L5 = room(6 * 2 * 6 * 9 * 2); const L6 = room(5 * 22 * 2 * 4); const L7 = room(5 * 6 * 4 * 9);
  const F1 = room(3 * 2 * 5 * 6 * 4 * 2); const F2 = room(22 * 2 * 3 * 5); const F3 = room(2 * 6 * 5 * 4 * 3 * 2); const F4 = room(6 * 3 * 5 * 4 * 2); const F5 = room(22 * 9 * 4 * 2); const F6 = room(6 * 2 * 3 * 5 * 6); const F7 = room(5 * 6 * 3 * 9);
  const V1 = room(3 * 3 * 5 * 6 * 4); const V2 = room(3 * 4 * 6 * 6 * 2); const V3 = room(22 * 3 * 3 * 5); const V4 = room(3 * 6 * 5 * 4 * 3); const V5 = room(3 * 4 * 6 * 3 * 4); const V6 = room(22 * 9 * 4); const V7 = room(5 * 6 * 3 * 9);
  const HINTS = room(3 * 9);        // wie viel die Faustregel zählt: Ausspiel, bedienen, frei, je nach Spielart und Rolle
  const TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP);
  const rows = new Int32Array(32 * NT); const level_ = new Float64Array(32); const taste = new Float64Array(32); const UP = [0, 1, 2, 3, 3, 4, 4, 4]; const up6 = (n) => (n > 7 ? 5 : UP[n]); const EC = [0, 0, 1, 2, 3, 0, 0, 0, 0, 0, 4, 5];
  let style = 0; let sort_ = 0;     // Spielart und Rolle, dazu die Lage (ausspielen, bedienen, frei)
  /** Kartenklasse: Ober und Unter als Trumpf 0 bis 7, andere Trümpfe 8 bis 13, Fehl 14 bis 21. */
  const kindOf = (i) => { const c = T.back[i]; const r = c & 7; return grp[i] !== TRUMP ? 14 + r : r === 4 ? c >> 3 : r === 3 ? 4 + (c >> 3) : 8 + (r > 4 ? r - 2 : r); };
  /** Bewertet alle erlaubten Karten wie weighAll(), dazu mit der Tabelle: taste ist die Neigung zu jeder Karte. Sieht nur, was p sieht. */
  function gauge(p) {
    const n = weighAll(p); if (n < 2) { taste[0] = 0; return n; } if (nix || kind === 'ramsch') { for (let i = 0; i < n; i++) taste[i] = marks[i] / 4; return n; }
    let top_ = marks[0]; for (let i = 1; i < n; i++) if (marks[i] > top_) top_ = marks[i];
    style = (pairs ? 0 : kind === 'wenz' || kind === 'geier' ? 6 : 3) + (side[p] !== 1 ? 2 : p === seat ? 0 : 1); const phase = nr < 1 ? 0 : nr < size - 5 ? 1 : nr < size - 2 ? 2 : 3; const h = hand[p]; const tn_ = count(h & GM[TRUMP]); const tc = tn_ > 6 ? 5 : tn_ > 4 ? 4 : tn_ > 3 ? 3 : tn_ > 1 ? 2 : tn_; const rest = N - 1 - tn;
    let foes = 0; let blind = 0; let sure = 0; for (let i = 1; i < N; i++) { const r = rel[p * 4 + (p + i) % N]; if (i <= rest) { if (r === -1) foes++; else if (r === 0) blind++; } if (r === 1) sure = 1; }
    const after = !rest ? 0 : !foes && !blind ? 1 : !foes ? 2 : foes === rest ? 4 : 3; const far = (seat - p + N) % N;
    for (let i = 0; i < n; i++) { const d = top_ - marks[i]; let r = 0; for (let j = 0; j < n; j++) if (marks[j] > marks[i]) r++; level_[i] = (r > 4 ? 4 : r) * 6 + (d <= 0 ? 0 : d < 1.5 ? 1 : d < 4 ? 2 : d < 8 ? 3 : d < 15 ? 4 : 5); }
    if (tn === 0) {
      sort_ = 0; const left = open[TRUMP] > 8 ? 4 : open[TRUMP] > 5 ? 3 : open[TRUMP] > 2 ? 2 : open[TRUMP] ? 1 : 0;
      for (let j = 0; j < n; j++) {
        const i = options[j]; const g = grp[i]; const tr = g === TRUMP ? 1 : 0; const ec = EC[eye[i]]; const hb = up6(count(unseen & above[i])); const own = count(h & GM[g]); const l6 = own > 5 ? 5 : own; const o = open[g]; const o5 = tr ? left : o > 4 ? 4 : o; const len = own > 3 ? 3 : own - 1; const run = runs[g] > 2 ? 2 : runs[g]; let mv = 0; let fv = 0; const cf = g === called && !searched ? 2 : secret ? 1 : 0;
        if (!tr) for (let k = 1; k < N; k++) { const q = (p + k) % N; if (none[q] >> g & 1 && !(none[q] >> TRUMP & 1)) { const r = rel[p * 4 + q]; if (r === 1) mv = 1; else if (r === -1) fv = 2; else if (!fv) fv = 1; } }
        const k = j * NT; const c = kindOf(i); rows[k] = L1 + (c * 9 + style) * 4 + phase; rows[k + 1] = L2 + (((tr * 6 + hb) * 6 + l6) * 5 + o5) * 9 + style; rows[k + 2] = L3 + ((((run * 3 + (hb > 2 ? 2 : hb)) * 4 + len) * 6 + tc) * 2 + tr) * 3 + cf; rows[k + 3] = L4 + (((mv * 3 + fv) * 6 + ec) * 2 + tr) * 9 + style;
        rows[k + 4] = L5 + (((tc * 2 + tr) * 6 + hb) * 9 + style) * 2 + sure; rows[k + 5] = L6 + ((left * 22 + c) * 2 + (side[p] === 1 ? 1 : 0)) * 4 + far; rows[k + 6] = L7 + (level_[j] * 4 + phase) * 9 + style;
      }
    } else {
      const lg = grp[trick[0]]; const hold = rel[p * 4 + (leader + best) % N] + 1; const pt = pot < 6 ? 0 : pot < 12 ? 1 : pot < 20 ? 2 : 3; const trLed = lg === TRUMP ? 1 : 0; const pos = tn - 1;
      if (h & GM[lg]) {
        sort_ = 1; let lw = -1; let hw = -1; let ll = -1; let hl = -1; for (let j = 0; j < n; j++) { if (beats(options[j], trick[best])) { if (hw < 0) hw = j; lw = j; } else { if (hl < 0) hl = j; ll = j; } } const bt = grp[trick[best]] === lg ? up6(count(unseen & above[trick[best]])) : 5;   // options kommen von oben nach unten
        for (let j = 0; j < n; j++) {
          const i = options[j]; const w = beats(i, trick[best]) ? 1 : 0; const ec = EC[eye[i]]; const hb = up6(count(unseen & above[i])); const line = w ? (j === lw ? 0 : j === hw ? 2 : 1) : j === ll ? 3 : j === hl ? 5 : 4; const k = j * NT; const c = kindOf(i);
          rows[k] = F1 + ((((hold * 2 + w) * 5 + after) * 6 + ec) * 4 + pt) * 2 + trLed; rows[k + 1] = F2 + ((c * 2 + w) * 3 + hold) * 5 + after; rows[k + 2] = F3 + ((((w * 6 + hb) * 5 + after) * 4 + pt) * 3 + hold) * 2 + trLed; rows[k + 3] = F4 + (((line * 3 + hold) * 5 + after) * 4 + pt) * 2 + trLed;
          rows[k + 4] = F5 + ((c * 9 + style) * 4 + phase) * 2 + w; rows[k + 5] = F6 + (((bt * 2 + w) * 3 + hold) * 5 + after) * 6 + ec; rows[k + 6] = F7 + (level_[j] * 3 + pos) * 9 + style;
        }
      } else {
        sort_ = 2;
        for (let j = 0; j < n; j++) {
          const i = options[j]; const g = grp[i]; const type = g !== TRUMP ? 2 : beats(i, trick[best]) ? 0 : 1; const ec = EC[eye[i]]; const hb = up6(count(unseen & above[i])); const own = count(h & GM[g]); const len = own > 3 ? 3 : own - 1; const k = j * NT; const o = open[g] > 4 ? 3 : open[g] > 2 ? 2 : open[g] ? 1 : 0; const c = kindOf(i);
          rows[k] = V1 + (((type * 3 + hold) * 5 + after) * 6 + ec) * 4 + pt; rows[k + 1] = V2 + (((type * 4 + len) * 6 + ec) * 6 + tc) * 2 + sure; rows[k + 2] = V3 + ((c * 3 + type) * 3 + hold) * 5 + after; rows[k + 3] = V4 + (((type * 6 + hb) * 5 + after) * 4 + pt) * 3 + hold;
          rows[k + 4] = V5 + (((type * 4 + o) * 6 + tc) * 3 + pos) * 4 + phase; rows[k + 5] = V6 + (c * 9 + style) * 4 + phase; rows[k + 6] = V7 + (level_[j] * 3 + pos) * 9 + style;
        }
      }
    }
    const a = 0.12 + TAB[HINTS + sort_ * 9 + style]; for (let i = 0, k = 0; i < n; i++) { let v = a * (marks[i] - top_); for (let j = 0; j < NT; j++) v += TAB[rows[k++]]; taste[i] = v; }
    return n;
  }
  let wise = null;                 // Stufe 4 spielt nach der gelernten Spielweise durch: { luck } sagt, wie sehr der Zufall mitredet
  let seed_ = 1; const roll = () => { seed_ = (Math.imul(seed_, 1664525) + 1013904223) | 0; return (seed_ >>> 0) / 4294967296; };
  function pick(p) {
    if (wise) {
      const n = gauge(p); if (n < 2) return options[0]; let top_ = taste[0]; let b = 0; for (let i = 1; i < n; i++) if (taste[i] > top_) { top_ = taste[i]; b = i; }
      if (!wise.luck) return options[b]; let sum = 0; for (let i = 0; i < n; i++) sum += taste[i] = Math.exp((taste[i] - top_) / wise.luck); let x = roll() * sum; for (let i = 0; i < n; i++) { x -= taste[i]; if (x < 0) return options[i]; } return options[b];
    }
    const n = weighAll(p);
    let b = 0;
    for (let k = 1; k < n; k++) if (marks[k] > marks[b]) b = k;
    return options[b];
  }
  function finishGame() { while (!over) { const p = (leader + tn) % N; play(p, pick(p)); } }

  /* ---------------------------------------------------------------- */
  /* Abrechnung (gleiche Regeln wie game.js, ohne Stoß und Legen)       */
  /* ---------------------------------------------------------------- */
  let laufende = 0;
  /** Laufende aus den Anfangshänden. */
  function countRuns() {
    if (kind === 'ramsch' || nix || !rate.runs) { laufende = 0; return; }
    let own = 0;
    for (let s = 0; s < 4; s++) if (side[s] === 1) own |= start[s];
    let list = GM[TRUMP] & deck;
    const first = own >>> top(list) & 1;
    const max = pairs ? 32 : size;
    let n = 0;
    while (list && n < max) { const i = top(list); if ((own >>> i & 1) !== first) break; n++; list ^= 1 << i; }
    laufende = n >= (pairs || kind === 'solo' ? 3 : 2) ? n : 0;
  }
  /** Punkte für die Spielerpartei je Gegenüber. */
  function valueD(eyes, tricks) {
    if (nix) return tricks === 0 ? nix : -nix;
    if (tout) return (tricks === size ? 2 : -2) * (rate.solo + laufende * rate.extra);
    let v = (pairs ? rate.ruf : rate.solo) + laufende * rate.extra;
    if (eyes < need - 30 || eyes > need + 29) v += rate.extra;
    if (tricks === 0 || tricks === size) v += rate.extra;
    return eyes >= need ? v : -v;
  }
  /** Punkte der fertig gespielten Welt für einen Sitz. */
  function payoff(p) {
    if (kind === 'ramsch') return ramsch(p);
    const v = side[p] * valueD(eyesD, tricksD);
    return !pairs && p === seat ? (N - 1) * v : v;
  }
  function ramsch(p) {
    let loser = 0; let maids = 0;
    for (let s = 0; s < N; s++) {
      if (tricksOf[s] === size) return (s === p ? N - 1 : -1) * (rate.solo + 2 * rate.extra);
      if (tricksOf[s] === 0) maids++;
      if (eyesOf[s] > eyesOf[loser] || (eyesOf[s] === eyesOf[loser] && tricksOf[s] > tricksOf[loser])) loser = s;
    }
    return (p === loser ? 1 - N : 1) * rate.ruf * (rate.maids ? 2 ** maids : 1);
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
  const leaf = () => (nix ? valueD(eyesD, tricksD) : valueD(eyesD, tricksD) + (eyesD - 60) * BELIEF.eye * unit);
  /** Bester Ausgang für die Spielerpartei, wenn alle vier die Karten kennen (Alpha-Beta). */
  function solve(alpha, beta) {
    if (over) return leaf();
    const p = (leader + tn) % N;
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
      if (tn === N) {
        const w = (leader + best) % N;
        const own = side[w] === 1;
        const wasPotAll = pot;
        if (called >= 0 && grp[trick[0]] === called) searched = true;
        nr++;
        if (own) { eyesD += pot; tricksD++; if (nix) over = true; } else if (tout) over = true;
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
  /* Bettel: Bleibt der Spieler ohne Stich?                             */
  /* ---------------------------------------------------------------- */
  // Merkt sich Stellungen am Stichanfang: Restkarten und Ausspieler. round trennt die Verteilungen voneinander.
  const CELLS = 1 << 15;
  const seenCards = new Int32Array(CELLS); const seenWhat = new Int32Array(CELLS);
  let round = 0; let effort = 0;
  /**
   * Wie leicht zwingt man den Spieler in dieser Gruppe zu einem Stich? Seine j-te Karte von unten ist sicher, wenn
   * höchstens j - 1 fremde Karten darunter liegen. 0 oder weniger heißt: Hier kann ihm nichts passieren.
   */
  function gap(g, own, rest) {
    let worst = -9; let j = 0;
    for (let x = own & GM[g]; x; x &= x - 1) { const bit = x & -x; const n = count(rest & ~own & GM[g] & (bit - 1)) - j++; if (n > worst) worst = n; }
    return worst;
  }
  /** Genaue Antwort für eine Verteilung, die alle kennen. effort zählt die Schritte herunter; bei 0 gilt der Bettel als geschafft. */
  function untouched() {
    if (nr === size) return true;
    let cell = -1;
    const rest = hand[0] | hand[1] | hand[2] | hand[3];
    if (tn === 0) {
      cell = ((Math.imul(rest, 0x9e3779b1) >>> 17) ^ (leader * 0x2aaa)) & (CELLS - 1);
      if (seenCards[cell] === rest && seenWhat[cell] >> 3 === round && (seenWhat[cell] >> 1 & 3) === leader) return (seenWhat[cell] & 1) === 1;
    }
    if (--effort <= 0) return true;
    const p = (leader + tn) % N;
    const mine = p === seat;
    let weak = 0;                        // Gruppen, in denen der Spieler angreifbar ist
    if (tn === 0 && !mine) {
      const own = hand[seat];
      for (let g = 0; g < 5; g++) if (own & GM[g] && gap(g, own, rest) > 0) weak |= GM[g];
      // Hat er noch Trumpf, kann er am Ende auch in fremden Farben stechen müssen.
      if (!weak && !(own & GM[TRUMP])) return true;
    }
    let l = legalOf(p);
    const h = hand[p];
    let list = 0;
    if (tn > 0 && mine) {
      const over_ = above[trick[best]] | (grp[trick[best]] === TRUMP ? 0 : GM[TRUMP]);
      const safe = grp[trick[0]] === grp[top(l)] && grp[trick[best]] !== grp[trick[0]] ? l : l & ~over_;
      // Unter dem Stich bleiben kostet nichts, und die höchste solche Karte je Farbe wird man am liebsten los.
      if (safe) { l = 0; for (let g = 0; g < 5; g++) { const x = safe & GM[g]; if (x) l |= 1 << top(x); } } else if (tn === N - 1) return false;
    }
    let others = rest & ~h;
    for (let k = 0; k < tn; k++) others |= 1 << trick[k];
    // Gleichwertige Karten nur einmal
    let last = -1;
    for (let x = l; x;) { const i = top(x); x ^= 1 << i; if (last < 0 || grp[last] !== grp[i] || above[i] & ~above[last] & others) list |= 1 << i; last = i; }
    const wasLeader = leader; const wasBest = best; const wasTn = tn; const wasNone = none[p];
    const a = trick[0]; const b = trick[1]; const c = trick[2]; const d = trick[3];
    // Reihenfolge: Die anderen halten den Stich klein, bis der Spieler gelegt hat, und werfen danach Hohes ab.
    const upwards = !mine && ((seat - leader + N) % N >= tn || (leader + best) % N === seat);
    let good = !mine;                    // gut für den Spieler; er braucht einen Weg, die anderen einen Gegenzug
    while (list && good !== mine) {
      const pick_ = list & weak || list;
      const i = upwards ? 31 - Math.clz32(pick_ & -pick_) : top(pick_);
      const bit = 1 << i;
      list ^= bit;
      hand[p] = h & ~bit;
      if (tn === 0) { leader = p; best = 0; trick[0] = i; } else { trick[tn] = i; if (beats(i, trick[best])) best = tn; }
      tn++;
      let r;
      if (tn === N) {
        const w = (leader + best) % N;
        if (w === seat) r = false; else { leader = w; tn = 0; nr++; r = untouched(); nr--; }
      } else r = untouched();
      leader = wasLeader; best = wasBest; tn = wasTn; none[p] = wasNone;
      trick[0] = a; trick[1] = b; trick[2] = c; trick[3] = d;
      hand[p] = h;
      good = r;
      if (r === mine) break;
    }
    if (cell >= 0 && effort > 0) { seenCards[cell] = rest; seenWhat[cell] = round << 3 | leader << 1 | (good ? 1 : 0); }
    return good;
  }
  const staysClean = (steps) => { round = (round + 1) & 0xfffffff; effort = steps; return untouched(); };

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
  const DARK = 0x18181818;             // Unter und Ober (Bild), siehe swapCourt
  /** Farbwenz und Farbgeier, in fester Reihenfolge: fremde Unter (Ober) stehen anstelle der ganzen Trumpfreihe. */
  function mixedOdds(h, court, s) {
    const m = tables[`${court}${SUITS[s]}`];
    const x = turn(m, h);
    const trumps = x & m.GM[TRUMP];
    const heads = x & (m.GM[TRUMP] & m.above[m.at[s * 8 + 7]]);
    let aces = 0;
    for (let o = 0; o < 4; o++) if (o !== s && h >>> o * 8 + 7 & 1) aces++;
    return chance(-11.5 + 1.1 * count(trumps) + 1.3 * count(heads) + (heads & x && top(heads) === 31 ? 0.8 : 0) + 1.2 * aces);
  }
  /** Bettel: Wie viele Karten des Blatts sind nicht von kleineren gedeckt? */
  function bettelRisk(h, m) {
    const x = turn(m, h);
    let sum_ = 0;
    for (let g = 0; g < 5; g++) if (x & m.GM[g]) { let j = 0; for (let y = x & m.GM[g]; y; y &= y - 1) { const bit = y & -y; const n = count(turn(m, N === 3 || size === 6 ? SHORT : FULL) & ~x & m.GM[g] & (bit - 1)) - j++; if (n > 0) sum_ += n * (g === TRUMP ? 1.4 : 1); } }
    return sum_;
  }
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
    if (bid.startsWith('fwenz')) return Math.log(mixedOdds(h, 'J', SUITS.indexOf(bid[6])) + 0.002);
    if (bid.startsWith('fgeier')) return Math.log(mixedOdds(h, 'Q', SUITS.indexOf(bid[7])) + 0.002);
    if (bid.includes('bettel')) return -0.45 * bettelRisk(h, T);
    if (bid.startsWith('wenz') || bid.startsWith('geier')) return Math.log(wenzOdds(bid[0] === 'w' ? h : swapCourt(h)) + 0.002);
    return first ? Math.log(rufOdds(h) + 0.05) : Math.log(Math.max(wenzOdds(h), soloOdds(h, 0), soloOdds(h, 1), soloOdds(h, 2), soloOdds(h, 3)) + 0.01);
  }
  /** Tauscht Ober und Unter, damit der Geier wie ein Wenz bewertet werden kann. */
  const swapCourt = (h) => (h & ~DARK) | ((h & 0x08080808) << 1) | ((h & 0x10101010) >>> 1);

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
  const extras = (state) => ({ rate: rateOf(state.opt), stay: state.opt.davonlaufen === false });
  const doubled = (state) => (state.stoss === null ? 0 : 1 + !!state.re + !!state.sub + !!state.hirsch);
  const sixty = (state) => (state.muss !== null && (!state.game || state.game.type === 'ruf')) || (!!state.opt.uebernahme && doubled(state) % 2 === 1);
  const HEARTS = maskOf([...SUITS].flatMap((s) => [`${s}J.0`, `${s}Q.0`]).concat([...'789KTA'].map((r) => `H${r}.0`)));   // Trumpf im Rufspiel, feste Reihenfolge
  function prepare(state, me) {
    const g = state.game;
    const short = state.size === 6;
    const n = state.hands.length;
    if (g) contract(g, short, sixty(state), n, extras(state));
    else contract({ type: 'ruf', suit: 'C', seat: 0 }, short, false, n, extras(state));
    was.fill(0);
    for (const x of state.log) was[x.seat] |= 1 << CODE[x.card];
    may.fill(FULL);
    const seats = state.hands.map((_, s) => s);
    const order = seats.map((k) => (state.first + k) % n);
    const speaker = order.find((s) => state.bids[s] && state.bids[s] !== 'weiter' && state.bids[s] !== 'hochzeit');
    // Der offene Bettel liegt nach dem ersten Stich auf dem Tisch, da gibt es nichts zu raten.
    const shown = g && g.type === 'obettel' && state.winners.length ? g.seat : -1;
    const traded = g && g.type === 'hochzeit' ? [g.seat, g.mate] : [];
    ctx = {
      others: seats.filter((s) => s !== me && s !== shown), log: state.log, first: state.first, stoss: state.stoss ?? -1,
      bids: state.bids.map((b, s) => (b && b !== 'hochzeit' && state.muss === null && !traded.includes(s) ? (b === 'weiter' || (g && s === g.seat) ? b : 'spielt') : null)),
      // Wer nach dem ersten „Ich spiele“ dran war, konnte kein Rufspiel mehr nennen. Zu dritt gibt es keins.
      early: seats.map((s) => n === 4 && (speaker === undefined || order.indexOf(s) <= order.indexOf(speaker))),
      owes: -1, ran: -1, suit: 0, aceBit: 0, wed: g ? [] : seats.filter((s) => state.bids[s] === 'hochzeit'),
    };
    // Karten, deren Besitzer ich kenne: offene Asse, selbst Getauschtes und Geschobenes
    const sure = (card, holder) => { if (holder !== me) for (const o of ctx.others) if (o !== holder) may[o] &= ~(1 << CODE[card]); };
    for (const x of state.asse || []) if (x.card) sure(x.card, x.seat);
    const { ehe } = state;
    if (ehe && ehe.an !== null && ehe.an !== undefined) { if (me === ehe.von) sure(ehe.trumpf, ehe.an); if (me === ehe.an && ehe.zurueck) sure(ehe.zurueck, ehe.von); may[ehe.von] &= ~HEARTS; }
    for (const c of (state.geschoben && state.geschoben[me]) || []) sure(c, (me + 1) % n);
    if (state.muss !== null && state.muss !== me) for (const o of ctx.others) if (o !== state.muss) may[o] &= ~(1 << CODE['CQ.0']);
    if (!g) return;
    const groupMask = (k) => { let m = 0; for (let c = 0; c < 32; c++) if (grp[T.at[c]] === k) m |= 1 << c; return m; };
    const { log } = state;
    for (let k = 0; k < log.length; k++) {
      const lg = grp[T.at[CODE[log[k - k % n].card]]];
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
  const sound = (o) => !(ctx.wed.includes(o) && count(cur[o] & HEARTS) !== 1) && !(o === ctx.owes && !(cur[o] & ctx.suit)) && !(o === ctx.ran && cur[o] & ctx.aceBit && count(cur[o] & ctx.suit) < runNeeds - 1);
  const fitOf = (o) => (ctx.bids[o] ? bidFit(ctx.bids[o], ctx.early[o], cur[o] | was[o]) : 0);
  const nth = (h, n) => { while (n--) h &= h - 1; return h & -h; };
  /** Tauscht zufällig verdeckte Karten zwischen zwei Sitzen. Was zu den Ansagen passt, bleibt eher. */
  function shuffleDeal(steps, rng) {
    const { others } = ctx;
    if (others.length < 2) return;
    for (let k = 0; k < steps; k++) {
      const r = rng.int(others.length);
      const a = others[r];
      const b = others[(r + 1) % others.length];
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
    for (let s = 0; s < 4; s++) { cur[s] = maskOf(state.hands[s] || []); fit[s] = s < state.hands.length ? fitOf(s) : 0; }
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
        const n = wise ? gauge(x.seat) : weighAll(x.seat); const like = wise ? taste : marks; const heat = wise ? wise.read : BELIEF.heat;
        if (n > 1) {
          let high = -1e9;
          for (let k = 0; k < n; k++) if (like[k] > high) high = like[k];
          let all = 0; let own = 0;
          for (let k = 0; k < n; k++) { const v = Math.exp((like[k] - high) / heat); all += v; if (options[k] === i) own = v; }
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
  const now = clock;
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
    if (tn === 0 || kind === 'ramsch' || nix || list.length < 2) return list;
    const holder = (leader + best) % N;
    const a = rel[me * 4 + holder];
    if (a === 0) return list;
    const free = deck & ~gone & ~hand[me];
    let foes = 0; let mates = 0;
    for (let k = 1; k < N - tn; k++) { const b = rel[me * 4 + ((me + k) % N)]; if (b === 1) mates++; else foes++; }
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
      const taking = tn === N - 1 ? thrift(list.filter(wins), true, (x, y) => x >= y) : list.filter(wins);
      if (tn === N - 1 && taking.length && pot >= 14) return taking;
      const under = thrift(list.filter((o) => !wins(o)), false, (x, y) => x <= y);
      const small = under.filter((o) => !full(o) && !court(o));
      const cheap = small.length ? small : under.filter((o) => !full(o));
      return taking.concat(cheap.length ? cheap : under);
    }
    return list;
  }

  /** Bettel: In wie vielen Verteilungen bleibt der Spieler ohne Stich? Bei Gleichstand entscheidet die Faustregel. */
  function exploreBettel(me, worlds, until) {
    load(pool[worlds[0]]); assignRules();
    const n = weighAll(me);
    const list = Array.from({ length: n }, (_, k) => ({ i: options[k], hint: n > 1 ? marks[k] : 0, sum: 0, w: 0, wins: 0, gain: 0 }));
    for (let k = 0; k < worlds.length; k++) {
      const w = heavy[worlds[k]];
      for (const o of list) {
        load(pool[worlds[k]]);
        play(me, o.i);
        let clean = tricksD === 0;
        if (!over && clean) { clean = staysClean(4000); if (effort <= 0) { load(pool[worlds[k]]); assignRules(); play(me, o.i); finishGame(); clean = tricksD === 0; } }
        const g = clean === (me === seat) ? nix : -nix;
        o.sum += g * w; o.gain += g * w; o.w += w; if (g > 0) o.wins += w;
      }
      if ((k & 1) === 1 && now() > until) break;
    }
    const score = (o) => o.sum / o.w + nix * 0.012 * o.hint;
    return list.sort((a, b) => score(b) - score(a));
  }

  /** Spielt jede erlaubte Karte in allen Verteilungen aus. Rückgabe: Liste, beste zuerst. */
  function explore(me, worlds, until, exactFrom) {
    if (nix) return exploreBettel(me, worlds, until);
    unit = pairs ? rate.ruf : 5;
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
    const left = size * N - nr * N - tn;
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
  /* Profi: ein gemeinsamer Suchbaum über alle Verteilungen             */
  /* ---------------------------------------------------------------- */
  /*
   * Stufe 3 lässt nach der eigenen Karte alle nach Faustregeln weiterspielen. Hier wächst dazu ein Baum: Jeder Knoten ist ein
   * Verlauf, den alle am Tisch sehen könnten, und gilt für alle Verteilungen zugleich. So lernt die Suche auch, wie die anderen
   * am besten antworten und was ich danach spiele, ohne dass jemand fremde Karten kennt. Die Faustregeln geben die Richtung
   * vor (Vorwissen), was sich in den Durchläufen bewährt, bekommt mehr Besuche.
   */
  const NODES = 1 << 15; let kid = null; let seen; let won; let mass; let grown = 1;
  const path = new Int32Array(40); const mover = new Uint8Array(40); const wish = new Float64Array(32); const pay = new Float64Array(4);
  function plant() {
    if (!kid) { kid = new Int32Array(NODES * 32); seen = new Int32Array(NODES); won = new Float64Array(NODES); mass = new Float64Array(NODES * 4); }
    kid.fill(0, 0, grown * 32); seen.fill(0, 0, grown); won.fill(0, 0, grown); mass.fill(0, 0, grown * 4); grown = 1;
  }
  function tree(me, worlds, until, P) {
    unit = pairs ? rate.ruf : 5; load(pool[worlds[0]]); assignRules(); const n = weighAll(me); const free = deck & ~gone & ~hand[me]; let onTable = 0; for (let j = 0; j < tn; j++) onTable |= 1 << trick[j];
    const all = []; const at = new Int8Array(32).fill(-1); const open_ = new Uint8Array(32);
    for (let k = 0; k < n; k++) {
      const i = options[k]; const o = all.at(-1);
      if (o && grp[o.i] === grp[i] && eye[o.i] === eye[i] && (above[i] & ~above[o.i] & (free | onTable)) === 0) { at[o.i] = -1; o.i = i; o.hint = marks[k]; at[i] = all.length - 1; continue; }   // von gleichwertigen Karten nur die niedrigste
      at[i] = all.length; all.push({ i, hint: n > 1 ? marks[k] : 0, sum: 0, w: 0, wins: 0, gain: 0, bias: 0 });
    }
    const calm = new Set(P.all ? all : sensible(me, all)); let high = -1e9; for (const o of all) high = Math.max(high, o.hint);
    for (const o of all) {
      open_[o.i] = 1; const habit = tn > 0 || kind === 'ramsch' ? 0 : grp[o.i] === TRUMP ? firm * (side[me] === 1 ? BELIEF.draw : -BELIEF.keep) : side[me] === -1 && grp[o.i] === called && !searched ? firm * BELIEF.search : 0;
      o.bias = unit * (BELIEF.prior * (o.hint - high) + habit * P.habit - (calm.has(o) ? 0 : BELIEF.calm));
    }
    plant(); let rounds = 0;
    for (;; rounds++) {
      if (P.fix ? rounds >= P.fix : (rounds & 15) === 15 && now() > until) break; const w = worlds[rounds % worlds.length]; load(pool[w]); laufende = laufendeOf[w]; assignRules();
      let node = 0; let depth = 0; let fresh = false; let first = -1;
      while (!over && !fresh) {
        const p = (leader + tn) % N; const k = wise ? gauge(p) : weighAll(p); const like = wise ? taste : marks; const heat = wise ? P.warm : P.heat; let pick_ = 0;
        if (k > 1) {
          let top_ = -1e9; for (let i = 0; i < k; i++) if (like[i] > top_) top_ = like[i]; let sum = 0; let visits = 0;
          for (let i = 0; i < k; i++) { const t = options[i]; const c = kid[node * 32 + t]; wish[i] = node || open_[t] ? Math.exp((like[i] - top_) / heat) : 0; sum += wish[i]; if (c) visits += seen[c]; }
          const root = Math.sqrt(visits + 1); let score = -1e9; const mean = mass[node * 4 + p] / Math.max(1, seen[node]) - P.fresh * unit;   // Neues gilt erst einmal als etwas schlechter als der Schnitt
          for (let i = 0; i < k; i++) {
            if (!node && !open_[options[i]]) continue; const c = kid[node * 32 + options[i]]; const m = c ? seen[c] : 0; const q = m ? won[c] / m : mean;
            const v = q + (node ? 0 : all[at[options[i]]].bias) + P.c * unit * (0.9 * wish[i] / sum + 0.1 / k) * root / (1 + m); if (v > score) { score = v; pick_ = i; }
          }
        }
        const t = options[pick_]; const place = node * 32 + t; let c = kid[place];
        if (!c) { if (grown >= NODES - 1) { if (!depth) first = t; play(p, t); break; } c = kid[place] = grown++; fresh = true; }
        path[depth] = c; mover[depth++] = p; if (first < 0) first = t; node = c; play(p, t);
      }
      finishGame(); let g;
      if (kind === 'ramsch') { for (let p = 0; p < N; p++) pay[p] = payoff(p) - eyesOf[p] * 0.02; g = payoff(me); } else { const v = valueD(eyesD, tricksD); g = side[me] * v; for (let p = 0; p < N; p++) pay[p] = side[p] * (v + (eyesD - 60) * BELIEF.eye * unit); }
      for (let d = -1; d < depth; d++) { const c = d < 0 ? 0 : path[d]; seen[c]++; for (let p = 0; p < N; p++) mass[c * 4 + p] += pay[p]; if (d >= 0) won[c] += pay[mover[d]]; }
      const o = all[at[first]]; o.sum += pay[me]; o.gain += g; o.w++; if (g > 0) o.wins++;
    }
    globalThis.PROBE?.(all.length, rounds);
    return all.filter((o) => o.w > 0).sort((a, b) => b.w - a.w || b.hint - a.hint);
  }
  const PRO = { tree: true, c: 1, heat: 5, fresh: 0.2, habit: 1, race: false, learned: false, luck: 0.7, read: 1.3, warm: 1.5 };

  /* ---------------------------------------------------------------- */
  /* Ansagen                                                            */
  /* ---------------------------------------------------------------- */
  /** Bleibt der Spieler in der gerade aufgebauten Welt ohne Stich? Was sich nicht schnell ausrechnen lässt, wird nach Faustregeln gespielt. */
  function cleanOrPlayed(steps) {
    if (staysClean(steps)) { if (effort > 0) return true; } else return false;
    finishGame();
    return tricksD === 0;
  }
  /** Mittlere Punkte und Siegchance für ein Spiel, das ich ansage. deals: Anfangshände in fester Reihenfolge. */
  function forecast(deals, me, id, state) {
    const plus = id.endsWith('+');
    const [type, s] = (plus ? id.slice(0, -1) : id).split(':');
    const bettel = type.endsWith('bettel');
    // Ein Tout wird wie das einfache Spiel gespielt und nur anders gezählt.
    contract({ type, suit: s || (bettel && state.opt.bettel === 'mit' ? 'H' : null), tout: false, seat: me }, state.size === 6, state.muss !== null && type === 'ruf', state.hands.length, extras(state));
    let sum = 0; let wins = 0; let all = 0; let n = 0;
    for (const d of deals) {
      if (bettel && n >= 50) break;
      begin(d, state.first, -1); assignRules(); n++;
      if (bettel) { const ok = cleanOrPlayed(1500); if (ok) wins++; sum += ok ? nix : -nix; continue; }
      countRuns(); finishGame();
      if (tricksD === size) all++;
      const v = valueD(eyesD, tricksD);
      sum += plus ? (tricksD === size ? 2 : -2) * (rate.solo + laufende * rate.extra) : v;
      if (plus ? tricksD === size : v > 0) wins++;
    }
    // Die Rechnung kennt alle Karten. Am Tisch gelingt ein Bettel öfter, ein offener etwas seltener (nachgemessen).
    const chance_ = type === 'bettel' ? 0.2 + 0.8 * wins / n : type === 'obettel' ? 0.9 * wins / n : wins / n;
    if (bettel) sum = n * nix * (2 * chance_ - 1);
    // Um den Stock geht es zu viert nur im Rufspiel, zu dritt immer.
    const stock = state.stock && (type === 'ruf' || N === 3) ? state.stock * 5 / (state.opt.tarif || NORMAL).solo * (2 * chance_ - 1) : 0;
    return { id, mean: sum / n * (type === 'ruf' ? 1 : N - 1) + stock, wins: chance_, all: all / n };
  }

  /** Dieselbe Rangfolge wie in game.js. */
  const HEIGHT = { ruf: 1, bettel: 1.5, fgeier: 1.7, geier: 2, fwenz: 2.5, wenz: 3, solo: 4, obettel: 4.5, 'fgeier+': 4.8, 'geier+': 5, 'fwenz+': 5.5, 'wenz+': 6, 'solo+': 7 };
  const height = (id) => HEIGHT[id.replace(/:./, '')];
  /** So viel Risiko trägt ein Bettel höchstens, damit sich das Rechnen lohnt. */
  const DARE = 9;
  /** Spiele, die ein Sitz nach den Regeln nennen dürfte, ohne Tout, und wie hoch es mindestens sein muss. */
  function games(state, me) {
    const h = maskOf(state.hands[me]);
    const { opt } = state;
    const four = state.hands.length === 4;
    const kinds = ['wenz', 'solo', opt.geier && 'geier', opt.farbgeier && 'fgeier', opt.farbwenz && 'fwenz', ...(opt.bettel === 'ohne' || opt.bettel === 'mit' ? ['bettel', opt.bettelopen && 'obettel'] : [])].filter(Boolean);
    const rungs = [...(four ? ['ruf'] : []), ...kinds, ...kinds.filter((k) => !k.endsWith('bettel')).map((k) => `${k}+`)].map((k) => HEIGHT[k]).sort((a, b) => a - b);
    const spoken = state.bids.filter((b) => b && b !== 'weiter' && b !== 'hochzeit').length;
    const least = state.muss !== null ? 0 : rungs[Math.min(spoken, rungs.length - 1)];
    const out = [];
    if (four) for (const s of [0, 1, 3]) { const x = h >>> s * 8 & PLAIN; if (x && x < 128) out.push(`ruf:${SUITS[s]}`); }
    const calls = state.muss !== null && out.length > 0;
    if (!calls) for (const k of ['fgeier', 'geier', 'fwenz', 'wenz', 'solo']) if (kinds.includes(k)) out.push(...(k === 'geier' || k === 'wenz' ? [k] : ['C', 'S', 'H', 'D'].map((s) => `${k}:${s}`)));
    if (!calls && kinds.includes('bettel')) {
      contract({ type: 'bettel', suit: opt.bettel === 'mit' ? 'H' : null, seat: me }, state.size === 6, false, state.hands.length);
      if (bettelRisk(h, T) <= DARE) out.push(...kinds.filter((k) => k.endsWith('bettel')));
    }
    return { list: out, least };
  }

  /**
   * tries, keep: gezogene und behaltene Verteilungen · ms: Zeitgrenze · deals: Verteilungen beim Ansagen ·
   * exact: ab so vielen offenen Karten genau rechnen · ruf, alone, bettel: so viele Punkte muss ein Spiel erwarten lassen ·
   * stoss: nötige Siegchance für Stoß und Re, wary: Zuschlag im Einzelspiel · firm: wie stark die Gewohnheiten beim Ausspielen zählen ·
   * worlds, plies: Verteilungen und Tiefe zu zweit · trade: Verteilungen beim Tauschen und Schieben
   */
  let firm = 1;
  const SKILL = {
    1: { ms: 40, deals: 12, ruf: 0.1, alone: 4, bettel: 4, worlds: 1, plies: 2, trade: 6 },
    2: { ms: 120, tries: 10, keep: 10, exact: 8, deals: 30, ruf: 0.1, alone: 2.5, bettel: 2, stoss: 0.8, wary: 0.15, firm: 2, worlds: 6, plies: 4, trade: 20 },
    3: { ms: 300, tries: 900, keep: 260, exact: 16, deals: 260, ruf: 0, alone: 0.5, bettel: 1, stoss: 0.62, firm: 0.7, worlds: 40, plies: 8, trade: 60 },
  };

  /** Bewertet alle Spiele, die der Sitz nennen darf, das beste zuerst. */
  function bestGame(state, sample, me, skill, rng) {
    const { list, least } = games(state, me);
    prepare(state, me);
    const deals = []; const race = skill.race; const until = race ? now() + skill.ms * 0.35 : Infinity;
    startDeal(state);
    for (let k = 0; k < (race ? (skill.fix ? 400 : 1500) : skill.deals); k++) {
      if (k % 40 === 39) startDeal(sample());
      shuffleDeal(k % 40 ? 12 : 40, rng);
      deals.push(Int32Array.from(cur)); if (k > 100 && (k & 31) === 0 && now() > until) break;
    }
    let open_ = list;
    // Viele Spielarten: erst grob schätzen, dann nur die besten genauer
    if (race ? list.length > 3 : list.length > 9 && deals.length > 60) { const some = deals.slice(0, race ? 80 : 40); const first = list.map((id) => forecast(some, me, id, state)); open_ = first.sort((a, b) => b.mean - a.mean).slice(0, race ? 3 : 5).map((f) => f.id); }
    const rated = []; const end = race ? now() + skill.ms * 0.55 : Infinity;
    for (const id of open_) {
      const all = race && rated.length ? deals.slice(0, Math.max(100, Math.floor(deals.length * Math.min(1, Math.max(0.1, (end - now()) / (skill.ms * 0.55)))))) : deals;
      const f = forecast(all, me, id, state);
      if (state.muss !== null || height(id) >= least) rated.push(f);
      if (state.muss === null && !id.startsWith('ruf') && !id.endsWith('bettel') && f.all > 0.8 && height(`${id}+`) >= least) rated.push(forecast(all, me, `${id}+`, state));
    }
    return rated.sort((a, b) => b.mean - a.mean);
  }
  const wanted = (f, skill) => f.mean > (f.id.startsWith('ruf') ? skill.ruf * rate.ruf : f.id.endsWith('bettel') ? skill.bettel : skill.alone);

  /** Legen: ab vier Trümpfen in der ersten Hälfte, oder drei mit einem der beiden höchsten. */
  function worthLaying(first) {
    const trumps = first.filter((c) => c[0] === 'H' || c[1] === 'Q' || c[1] === 'J').length;
    return trumps >= 4 || (trumps === 3 && first.some((c) => c[1] === 'Q' && (c[0] === 'C' || c[0] === 'S')));
  }

  /* ---------------------------------------------------------------- */
  /* Hochzeit und Schieberamsch: Karten tauschen                        */
  /* ---------------------------------------------------------------- */
  /** Probiert aus, welche Karte ich dem Anbieter zurückgebe. Hat er mir den Trumpf noch nicht gegeben, bekomme ich ihn vorher. Beste zuerst. */
  function trade(state, sample, me, times) {
    const give = state.hands[me].filter((c) => !(HEARTS & 1 << CODE[c])).map((card) => ({ card, sum: 0 }));
    const { von } = state.ehe;
    for (let k = 0; k < times; k++) {
      const s = k ? sample() : state;
      const before = Int32Array.from({ length: 4 }, (_, i) => maskOf(s.hands[i] || []));
      if (s.ehe.an === null) { const t = 1 << CODE[s.ehe.trumpf]; before[von] &= ~t; before[me] |= t; }
      contract({ type: 'hochzeit', suit: null, tout: false, seat: me, mate: von }, s.size === 6, false, 4, extras(s));
      for (const g of give) {
        const bit = 1 << CODE[g.card];
        const d = Int32Array.from(before); d[me] &= ~bit; d[von] |= bit;
        begin(d, s.first, -1); assignRules(); countRuns(); finishGame();
        g.sum += valueD(eyesD, tricksD) + (eyesD - 60) * BELIEF.eye;
      }
    }
    for (const g of give) g.mean = g.sum / times;
    return give.sort((a, b) => b.mean - a.mean);
  }
  /** Welche zwei Karten schiebe ich vor dem Ramsch weiter? Die anderen geben in der Rechnung ihre höchsten ab. */
  function pushAway(state, sample, me, times) {
    const mine = state.hands[me];
    const chosen = state.wahl[me];
    const pairs_ = [];
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) if (chosen.every((c) => c === mine[i] || c === mine[j])) pairs_.push({ cards: [mine[i], mine[j]], sum: 0 });
    const n = state.hands.length;
    const heavy_ = (c) => (HEARTS & 1 << CODE[c] ? 4 + EYES[CODE[c] & 7] : 0) + EYES[CODE[c] & 7] + (CODE[c] & 7) / 4;
    for (let k = 0; k < times; k++) {
      const s = k ? sample() : state;
      const out = s.hands.map((h, i) => (i === me ? null : maskOf(h.slice().sort((a, b) => heavy_(b) - heavy_(a)).slice(0, 2))));
      const base = s.hands.map(maskOf);
      contract({ type: 'ramsch', suit: null, tout: false, seat: null }, s.size === 6, false, n, extras(s));
      for (const p of pairs_) {
        out[me] = maskOf(p.cards);
        const d = new Int32Array(4);
        for (let i = 0; i < n; i++) d[i] = base[i] & ~out[i] | out[(i + n - 1) % n];
        begin(d, s.first, -1); assignRules(); finishGame();
        p.sum += payoff(me) - eyesOf[me] * 0.03;
      }
    }
    return pairs_.reduce((a, b) => (b.sum > a.sum ? b : a)).cards;
  }

  /* ---------------------------------------------------------------- */
  /* Zu zweit: offene und verdeckte Karten auf dem Tisch                */
  /* ---------------------------------------------------------------- */
  /** So groß muss der erwartete Vorsprung für einen Stoß sein. */
  const DOUBLE = 18;
  const upper = [new Int8Array(8), new Int8Array(8)];   // offen liegende Karten als Bitnummer, -1 leer
  const lower = [new Int8Array(8), new Int8Array(8)];   // darunter
  let hero = 0;
  let speaker_ = 0;
  const worth = new Float64Array(32);                     // was eine Karte auf dem Tisch ungefähr noch einbringt, in Augen
  /** Am Ende zählt vor allem, wer gewonnen hat, dann Schneider. lead: Augen von hero minus Augen des anderen */
  function verdict(lead) {
    const d = 60 + (hero === speaker_ ? lead : -lead) / 2;
    const v = d >= need ? 40 + (d > need + 29 ? 12 : 0) : -40 - (d < need - 30 ? 12 : 0);
    return lead + (hero === speaker_ ? v : -v);
  }
  const queue = Array.from({ length: 42 }, () => new Int8Array(8));
  /**
   * Vorausrechnung mit offenen Karten (Alpha-Beta). s ist dran, led: ausgespielte Karte oder -1, lead: Vorsprung von
   * hero an Augen, rest: dasselbe für alles, was noch liegt, geschätzt
   */
  function clash(s, led, left, lead, rest, alpha, beta) {
    const mine = upper[s];
    let any = false; let must = false;
    for (let i = 0; i < 8; i++) if (mine[i] >= 0) { any = true; if (led >= 0 && grp[mine[i]] === grp[led]) must = true; }
    if (!any) return verdict(lead);
    if (left <= 0 && led < 0) return lead + rest;
    // Aussichtsreiches zuerst: billig gewinnen, sonst billig verlieren
    const line = queue[Math.max(0, left)]; let n = 0;
    for (let i = 0; i < 8; i++) {
      const c = mine[i];
      if (c < 0 || (must && grp[c] !== grp[led])) continue;
      if (led >= 0 && beats(c, led)) { for (let k = n; k > 0; k--) line[k] = line[k - 1]; line[0] = i; n++; } else line[n++] = i;
    }
    const max = s === hero;
    const sign = max ? 1 : -1;
    let value = max ? -1e9 : 1e9;
    for (let k = 0; k < n; k++) {
      const i = line[k];
      const c = mine[i];
      mine[i] = -1;
      let v;
      if (led < 0) v = clash(1 - s, c, left - 1, lead, rest - sign * worth[c], alpha, beta);
      else {
        const w = beats(c, led) ? s : 1 - s;
        const flipped = turnUp();
        v = clash(w, -1, left - 1, lead + (w === hero ? 1 : -1) * (eye[c] + eye[led]), rest - sign * worth[c], alpha, beta);
        turnDown(flipped);
      }
      mine[i] = c;
      if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return value;
  }
  /** Nach dem Stich werden verdeckte Karten umgedreht. Rückgabe: welche, als Bits */
  function turnUp() {
    let bits = 0;
    for (let s = 0; s < 2; s++) for (let i = 0; i < 8; i++) if (upper[s][i] < 0 && lower[s][i] >= 0) { upper[s][i] = lower[s][i]; lower[s][i] = -1; bits |= 1 << s * 8 + i; }
    return bits;
  }
  function turnDown(bits) { for (let k = 0; k < 16; k++) if (bits >> k & 1) { lower[k >> 3][k & 7] = upper[k >> 3][k & 7]; upper[k >> 3][k & 7] = -1; } }

  /** Bewertet meine erlaubten Karten in einer gedachten Verteilung und schreibt die Ergebnisse in list dazu. */
  function duelRound(state, me, list, plies) {
    const lead = state.eyes[me] - state.eyes[1 - me];
    for (let s = 0; s < 2; s++) state.tisch[s].forEach((x, i) => { upper[s][i] = x.o ? T.at[CODE[x.o]] : -1; lower[s][i] = x.u ? T.at[CODE[x.u]] : -1; });
    const led = state.trick.length ? T.at[CODE[state.trick[0].card]] : -1;
    let rest = 0;
    for (let c = 0; c < 32; c++) worth[c] = grp[c] === TRUMP ? 3 + 0.25 * count(under(c)) : eye[c] === 11 ? 6 : eye[c] === 10 ? 1.5 : -0.3;
    for (let s = 0; s < 2; s++) for (let i = 0; i < 8; i++) for (const c of [upper[s][i], lower[s][i]]) if (c >= 0) rest += (s === hero ? 1 : -1) * worth[c];
    for (const o of list) {
      const i = upper[me].indexOf(o.i);
      upper[me][i] = -1;
      let v;
      if (led < 0) v = clash(1 - me, o.i, plies - 1, lead, rest - worth[o.i], -1e9, 1e9);
      else {
        const w = beats(o.i, led) ? me : 1 - me;
        const flipped = turnUp();
        v = clash(w, -1, plies - 1, lead + (w === me ? 1 : -1) * (eye[o.i] + eye[led]), rest - worth[o.i], -1e9, 1e9);
        turnDown(flipped);
      }
      upper[me][i] = o.i;
      o.sum += v;
    }
  }
  function duel(state, sample, me, legal, skill, until) {
    contract(state.game, false, sixty(state), 4, extras(state));
    hero = me; speaker_ = state.game.seat;
    const list = legal.filter((a) => a.card).map((a) => ({ id: a.id, i: T.at[CODE[a.card]], sum: 0 }));
    const hidden = state.tisch.some((l) => l.some((x) => x.u));
    const left = state.hands[0].length + state.hands[1].length;
    const worlds = hidden ? skill.worlds : 1;
    const deep = skill.plies > 6;
    const plies = left <= (deep ? 14 : 8) ? 40 : deep && left <= 24 ? skill.plies + 2 : skill.plies;
    let n = 0;
    while (n < worlds) { duelRound(n ? sample() : state, me, list, plies); n++; if (n >= 4 && now() > until) break; }
    // Was sofort im Stich liegt, zählt etwas mehr: Die Rechnung glaubt zu wissen, was verdeckt ist.
    const led = state.trick.length ? T.at[CODE[state.trick[0].card]] : -1;
    for (const o of list) o.mean = o.sum / n + (led < 0 ? 0 : 0.3 * (beats(o.i, led) ? 1 : -1) * (eye[o.i] + eye[led]));
    return list.sort((a, b) => b.mean - a.mean);
  }
  /**
   * Trumpfwahl nach vier Karten: wie viele Augen Vorsprung eine Karte bringt, je Spielart aus Testspielen gelernt.
   * heads: Köpfe, die immer Trumpf sind, J und Q von Kreuz bis Karo · trump, plain: 7, 8, 9, Bube, Dame, König, Zehn, Ass
   */
  const FIRST = {
    solo: { base: 7, heads: 'JQ', J: [6, 5.5, 4.5, 3.5], Q: [9.5, 9, 8, 7], trump: [0.5, 1, 2, 0, 0, 2.5, 4, 5.5], plain: [-10, -10, -10, 0, 0, -9.5, -1, 4.5] },
    fwenz: { base: 6, heads: 'J', J: [7, 6.5, 6, 5.5], trump: [1, 2, 3, 0, 3, 3.5, 6, 9], plain: [-7.5, -7.5, -7, 0, -7, -6, 2, 6.5] },
    fgeier: { base: 6, heads: 'Q', Q: [7, 6.5, 6, 5.5], trump: [1, 2, 3, 3, 0, 3.5, 6, 9], plain: [-7.5, -7.5, -7, -7, 0, -6, 2, 7] },
    wenz: { base: 2.5, heads: 'J', J: [4, 3.5, 3, 2.5], trump: [], plain: [-4, -4, -4, 0, -4.5, -3, 6.5, 10.5] },
    geier: { base: 2.5, heads: 'Q', Q: [4, 3.5, 3, 2.5], trump: [], plain: [-4, -4, -4, -4.5, 0, -3, 6.5, 10.5] },
  };
  function firstGuess(cards, id) {
    const [type, s] = id.split(':');
    const w = FIRST[type];
    let v = w.base;
    for (const c of cards) { const r = RANKS.indexOf(c[1]); const k = SUITS.indexOf(c[0]); v += w.heads.includes(c[1]) ? w[c[1]][k] : c[0] === s ? w.trump[r] : w.plain[r]; }
    return v;
  }

  return {
    top: 4,
    choose({ view, legal, seat: me, level: asked, rng, sample, ms = 400, options: rules }) {
      const level = Math.min(3, asked); const pro = asked > 3 ? { ...PRO, ...rules?.probe?.[asked] } : null; const skill = pro ? { ...SKILL[3], ms, ...pro } : SKILL[level] || SKILL[2]; firm = skill.firm || 1;
      wise = pro?.learned && GELERNT.length ? { luck: pro.luck, read: pro.read } : null; frozen = false; if (pro?.fix) { const one = sample(); freeze(rng, [me, legal.map((a) => a.id), one.hands[me], one.log, one.bids, one.stoss]); }
      if (pro) seed_ = (rng() * 2 ** 32) | 0;
      const until = now() + skill.ms;
      const can = (id) => legal.some((a) => a.id === id);

      const state = sample();
      if (view.phase === 'blind') return rng() < 0.12 / level ? 'blind' : 'ansehen';
      if (view.phase === 'legen') return worthLaying(state.hands[me].slice(0, state.size / 2)) ? 'legen' : 'nicht';
      if (view.phase === 'hochzeit') {
        if (!can('nehmen')) return 'nein';
        // Wer selbst ein Rufspiel angesagt hat, vergleicht beides.
        const own = state.bids[me] && state.bids[me].startsWith('ruf') ? (bestGame(state, sample, me, skill, rng).find((f) => f.id === state.bids[me]) || { mean: 0 }).mean : 0;
        return trade(state, sample, me, skill.trade)[0].mean > Math.max(own, skill.ruf * rate.ruf) ? 'nehmen' : 'nein';
      }
      if (view.phase === 'tausch') return `tausch:${trade(state, sample, me, skill.trade)[0].card}`;
      if (view.phase === 'schieben') return can('geben') ? 'geben' : `waehl:${pushAway(state, sample, me, skill.trade).find((c) => !state.wahl[me].includes(c))}`;

      if (view.phase === 'ansage') {
        if (state.tisch) {
          const mine = state.tisch[me].filter((x) => x.auf).map((x) => x.o);
          const fuzz = level === 1 ? 24 : 3;
          const best_ = legal.flatMap((a) => (a.id.startsWith('art:') ? [...SUITS].map((s) => ({ id: `${a.id.slice(4)}:${s}`, via: a.id })) : a.id === 'zurueck' ? [] : [{ id: a.id, via: a.id }]))
            .map((x) => ({ ...x, v: firstGuess(mine, x.id) + rng() * fuzz })).reduce((a, b) => (b.v > a.v ? b : a));
          return best_.via;
        }
        const rated = bestGame(state, sample, me, skill, rng);
        const good = rated.find((f) => wanted(f, skill));
        if (can('weiter')) return good ? 'spielen' : can('hochzeit') ? 'hochzeit' : 'weiter';
        if (!rated.length) return can('zurueck') ? 'zurueck' : legal[0].id;
        /** Der Knopf, der zu diesem Spiel führt: direkt, über den Tout-Schalter oder über die Farbwahl. */
        const way = (id) => {
          if (can(id)) return id;
          if (id.endsWith('+') !== state.tout) return can('tout') ? 'tout' : null;
          const art = `art:${id.split(':')[0]}`;
          return can(art) ? art : null;
        };
        for (const f of [...(good ? [good] : []), ...rated]) { const id = way(f.id); if (id) return id; }
        return can('zurueck') ? 'zurueck' : legal[0].id;
      }

      const cards = legal.filter((a) => a.card);
      const chosen = (i) => cards.find((a) => T.at[CODE[a.card]] === i).id;
      const call = legal.find((a) => ['stoss', 're', 'sub', 'hirsch'].includes(a.id));
      if (state.tisch) {
        if (level === 1 && rng() < 0.25) return rng.pick(cards).id;
        const found = duel(state, sample, me, legal, skill, until);
        if (call && skill.stoss && found[0].mean > (level === 3 ? DOUBLE : 1.5 * DOUBLE) * (call.id === 'stoss' ? 1 : 1.3)) return call.id;
        return found[0].id;
      }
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
      const found = pro?.tree && !nix && state.size * state.hands.length - state.log.length > skill.exact ? tree(me, worlds, until, pro) : explore(me, worlds, until, skill.exact);
      if (pro?.tape && found.length > 1) { const g = state.game; const code_ = (l) => l.map((c) => sign(CODE[c])).join(''); const start_ = state.hands.map((h, s) => code_(h.concat(state.log.filter((x) => x.seat === s).map((x) => x.card)))); record(`${[me, g.type, g.suit || '', g.tout ? 1 : 0, g.seat, g.mate ?? '', state.first, state.stoss ?? ''].join()};${start_.join('')};${code_(state.log.map((x) => x.card))};${found.map((o) => `${sign(T.back[o.i])}${Math.round(100 * o.sum / o.w)}:${Math.round(o.w)}`).join()}`); }
      if (call && found[0].wins / found[0].w >= skill.stoss + (nix ? 0.15 : pairs ? 0 : skill.wary || 0) + (call.id === 'sub' ? 0.1 : call.id === 'hirsch' ? 0.15 : 0) && found[0].gain > 0) return call.id;
      return chosen(found[0].i);
    },
    /** Nur für tests/schafkopf*.test.js und zum Messen: prüft, dass der Rechenkern wie game.js spielt und abrechnet. */
    _lab: { contract, begin, countRuns, payoff, play, legalOf, maskOf, staysClean, bettelRisk, forecast, bit: (card) => T.at[CODE[card]], next: () => (leader + tn) % N, setSize: (n) => { size = n; }, table: () => T },
  };
};
