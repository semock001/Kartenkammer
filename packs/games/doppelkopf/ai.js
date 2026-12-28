/*
 * KI für Doppelkopf.
 *
 * Aufbau
 *  1. Rechenkern auf Zahlen: 24 Blätter (0 bis 23), Stückzahlen je Hand, Parteien,
 *     öffentliches Wissen. Ein ganzes Spiel zu Ende zu spielen dauert Mikrosekunden.
 *  2. Faustregeln (judge): bewerten jede Karte so, wie ein geübter Spieler denkt.
 *     Hält der Stich? Gehört er dem Partner? Was kostet mich die Karte?
 *     Jeder Spieler weiß dabei nur, was er am echten Tisch auch wüsste.
 *  3. Vorausrechnung: viele mögliche Verteilungen, jede Karte wird mit den
 *     Faustregeln zu Ende gespielt und nach den echten Abrechnungsregeln bewertet.
 *  4. Partnersuche: Verteilungen, in denen die Mitspieler unverständlich gespielt
 *     hätten, zählen weniger.
 *
 *  5. Hausregeln: Armut, Genscher und Schwarze Sau ändern, wer mit wem spielt. Der
 *     Rechenkern führt dafür je Sitz Buch und rechnet nach jedem Wechsel neu zusammen.
 *     Für jede neue Frage (nehmen, zurückgeben, Klärungsstich, Partner, Solo) werden die
 *     Antworten auf denselben Verteilungen durchgespielt und verglichen.
 *
 *  6. Nullsolo: Dieselbe Vorausrechnung, aber mit eigenen Faustregeln (judgeNull), denn
 *     dort will niemand Augen, sondern der Alleinspieler keinen Stich.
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
  /* Karten als Zahlen                                                  */
  /* ---------------------------------------------------------------- */
  const SUITS = 'CSHD';
  const MODES = ['Q', 'J', 'C', 'S', 'H', 'D', 'N'];
  /** Alle Soli, die nach den Hausregeln zur Wahl stehen: K Könige, M Damen und Buben, O dazu die Könige, X Nullsolo. */
  const modesOf = (opt, sow = false) => [...MODES, ...(opt.koenigssolo ? ['K'] : []), ...(['db', 'dbk'].includes(opt.mischsolo) ? ['M'] : []), ...(opt.mischsolo === 'dbk' ? ['O'] : []), ...(opt.nullsolo && !sow ? ['X'] : [])];
  /** Trumpfarten aus Bildern: Rang → Stärke des Karo-Trumpfs */
  const COURTS = { Q: { Q: 60 }, J: { J: 60 }, K: { K: 60 }, M: { Q: 70, J: 60 }, O: { K: 74, Q: 70, J: 60 } };
  const RANKS = '9JQKTA';
  const CODE = {};
  for (let t = 0; t < 24; t++) for (const c of [0, 1]) CODE[`${SUITS[t / 6 | 0]}${RANKS[t % 6]}.${c}`] = t;
  const code = (id) => CODE[id];
  const EYE = Uint8Array.from({ length: 24 }, (_, t) => [0, 2, 3, 4, 10, 11][t % 6]);
  const CJ = 1;
  const CQ = 2;
  const SQ = 8;
  const HT = 16;
  const D9 = 18;
  const DK = 21;
  const DT = 22;
  const DA = 23;
  const TRUMP = 4;
  /** Wahrscheinlichkeit, dass eine von drei Händen keine von n Karten hat. */
  const NONE = Float64Array.from({ length: 49 }, (_, n) => (2 / 3) ** n);

  const tables = new Map();
  /** Gruppe (0 bis 3 Fehlfarbe, 4 Trumpf) und Stärke je Blatt für eine Trumpfart. supers: Blatt der Superschweinchen oder -1, hypers: gibt es Hyperschweinchen? */
  function table(mode, dullen, pigs, supers, hypers = false) {
    const key = `${mode}${dullen}${pigs}${supers}${hypers}`;
    if (tables.has(key)) return tables.get(key);
    const grp = new Uint8Array(24);
    const pow = new Uint8Array(24);
    for (let t = 0; t < 24; t++) {
      const s = t / 6 | 0;
      const r = RANKS[t % 6];
      const fehl = t % 6;
      let p = -1;
      if (COURTS[mode]) { if (COURTS[mode][r]) p = COURTS[mode][r] + 3 - s; } else if (mode !== 'N' && mode !== 'X') {
        if (t === DK && hypers && mode === 'D') p = 100;
        else if (t === supers && mode === 'D') p = 95;
        else if (t === HT && dullen) p = 80;
        else if (t === DA && pigs && mode === 'D') p = 90;
        else if (r === 'Q') p = 70 + 3 - s;
        else if (r === 'J') p = 60 + 3 - s;
        else if (SUITS[s] === mode) p = 50 + fehl;
      }
      grp[t] = p >= 0 ? TRUMP : s;
      pow[t] = p >= 0 ? p : fehl;
    }
    const list = (g) => Uint8Array.from(Array.from({ length: 24 }, (_, t) => t).filter((t) => grp[t] === g).sort((a, b) => pow[b] - pow[a]));
    const made = { mode, dullen, pigs, supers, hypers, grp, pow, lists: [0, 1, 2, 3, 4].map(list), special: mode === 'D', nil: mode === 'X' };
    tables.set(key, made);
    return made;
  }

  /* ---------------------------------------------------------------- */
  /* Laufende Welt (ein Satz Felder, wird immer wieder überschrieben)   */
  /* ---------------------------------------------------------------- */
  let grp; let pow; let lists; let foxes = false; let second = false;
  let nil = false;                  // Nullsolo
  const cnt = new Uint8Array(24);     // Stückzahl im Spiel
  let size = 12;
  const has = new Uint8Array(96);   // Stückzahl je Sitz und Blatt
  const inGroup = new Uint8Array(20); // Karten je Sitz und Gruppe
  const party = new Int8Array(4);   // 1 Re, -1 Kontra, 0 offen (Hochzeit)
  const pub = new Int8Array(4);     // öffentlich bekannte Partei
  const rel = new Int8Array(16);    // was Sitz p über Sitz q weiß: 1 Partner, -1 Gegner, 0 unbekannt
  const queens = new Uint8Array(4); // Kreuz-Damen zu Beginn
  const shown = new Uint8Array(4);  // davon gespielt
  const gone = new Uint8Array(24);  // schon gespielt
  const none = new Uint8Array(20);  // öffentlich blank
  const runs = new Uint8Array(5);   // wie oft eine Gruppe ausgespielt wurde
  const trick = new Uint8Array(4);
  // tn: Karten im Stich, leader: Ausspieler, best: Platz der höchsten Karte, pot: Augen im Stich,
  // nr: fertige Stiche, solo: Alleinspieler, pending: Hochzeit ohne Partner, normal: Normalspiel
  const lean = new Float64Array(4); // öffentliche Vermutung über die Partei, -1 bis 1
  /*
   * Buch je Sitz. Gebraucht, solange die Parteien offen sind (Hochzeit, Schwarze Sau) oder noch
   * wechseln können (Genscher). tally() rechnet daraus die Zahlen der Parteien aus.
   */
  const own = new Uint8Array(4);    // Augen
  const took = new Uint8Array(4);   // Stiche
  const free = new Uint8Array(4);   // Sonderpunkte, die immer zählen (Doppelkopf)
  const prey = new Uint8Array(16);  // Gefangenes: [Fänger * 4 + Besitzer], zählt nur gegen die andere Partei
  let undecided = false; let ledger = false;
  // Hausregeln, von build() gesetzt. clear: Klärungsstich (0 jeder, 1 Trumpf, 2 Fehl)
  let firstLast = false; let dfang = false; let kfang = false; let foxEnd = false; let twice = false; let coward = false; let must = false;
  let clear = 0; let poor = -1; let sauGame = false; let sowMode = null; let modes = [];
  let force = 0;                    // Partei, die der erste Stich zu einer Ansage zwang
  let bare = false;                 // im Farbsolo sind die Herz-Zehnen kein Trumpf
  let superT = -1;                  // Blatt der Superschweinchen, falls die Regel gilt
  let hyper = false;                // danach werden zwei Karo-Könige zu Hyperschweinchen
  let latePig = false;              // erst das zweite Karo-Ass wird zum Schweinchen
  let worth = 2; let old = 1; let clearBy = 3; let hearty = false; // Re und Kontra, gegen die Alten, Frist der Hochzeit, Herzstich
  let tn = 0; let leader = 0; let best = 0; let pot = 0; let nr = 0;
  let eyesRe = 0; let eyesKo = 0; let tricksRe = 0; let tricksKo = 0; let bonus = 0;
  let solo = -1; let pending = -1; let normal = true; let karlchen = true;

  const nBytes = 205;
  /** Merkt sich die laufende Welt. */
  function save(slot) {
    const b = slot.b;
    b.set(has, 0); b.set(inGroup, 96); b.set(queens, 116); b.set(shown, 120); b.set(gone, 124); b.set(none, 148); b.set(runs, 168); b.set(trick, 173); b.set(own, 177); b.set(took, 181); b.set(free, 185); b.set(prey, 189);
    slot.i.set(party, 0); slot.i.set(pub, 4); slot.i.set(rel, 8);
    const v = slot.v;
    v[0] = tn; v[1] = leader; v[2] = best; v[3] = pot; v[4] = nr; v[5] = eyesRe; v[6] = eyesKo; v[7] = tricksRe; v[8] = tricksKo; v[9] = bonus; v[10] = solo; v[11] = pending; v[12] = normal ? 1 : 0; v[13] = lean[0]; v[14] = lean[1]; v[15] = lean[2]; v[16] = lean[3]; v[17] = undecided ? 1 : 0; v[18] = ledger ? 1 : 0;
    slot.table = current;
    return slot;
  }
  const slotOf = () => ({ b: new Uint8Array(nBytes), i: new Int8Array(24), v: new Float64Array(19), table: null });
  let current = null;
  function use(made) { current = made; grp = made.grp; pow = made.pow; lists = made.lists; foxes = made.special; nil = made.nil; }
  function load(slot) {
    const b = slot.b;
    for (let i = 0; i < 96; i++) has[i] = b[i];
    for (let i = 0; i < 20; i++) { inGroup[i] = b[96 + i]; none[i] = b[148 + i]; }
    for (let i = 0; i < 4; i++) { queens[i] = b[116 + i]; shown[i] = b[120 + i]; trick[i] = b[173 + i]; party[i] = slot.i[i]; pub[i] = slot.i[4 + i]; }
    for (let i = 0; i < 24; i++) gone[i] = b[124 + i];
    for (let i = 0; i < 5; i++) runs[i] = b[168 + i];
    for (let i = 0; i < 16; i++) rel[i] = slot.i[8 + i];
    const v = slot.v;
    tn = v[0]; leader = v[1]; best = v[2]; pot = v[3]; nr = v[4]; eyesRe = v[5]; eyesKo = v[6]; tricksRe = v[7]; tricksKo = v[8]; bonus = v[9]; solo = v[10]; pending = v[11]; normal = v[12] === 1; lean[0] = v[13]; lean[1] = v[14]; lean[2] = v[15]; lean[3] = v[16];
    undecided = v[17] === 1; ledger = v[18] === 1; force = 0;
    use(slot.table);
    if (ledger) { for (let i = 0; i < 4; i++) { own[i] = b[177 + i]; took[i] = b[181 + i]; free[i] = b[185 + i]; } for (let i = 0; i < 16; i++) prey[i] = b[189 + i]; }
    if (sauGame) setBrains(undecided ? '' : current.mode, solo);
  }

  const beats = (a, b) => (grp[a] === grp[b] ? pow[a] > pow[b] || (second && a === HT && b === HT && grp[a] === TRUMP && current.dullen && !(firstLast && nr === size - 1)) : grp[a] === TRUMP);

  /** Folgerungen aus öffentlichem Wissen und was jeder für sich weiß. */
  function learn() {
    if (normal) {
      let re = 0; let ko = 0; let alone = -1;
      for (let s = 0; s < 4; s++) {
        if (shown[s] === 2) alone = s;
        if (shown[s]) pub[s] = 1;
        else if (!pub[s] && none[s * 5 + TRUMP]) pub[s] = -1;
        if (pub[s] === 1) re++; else if (pub[s] === -1) ko++;
      }
      if (alone >= 0) for (let s = 0; s < 4; s++) pub[s] = s === alone ? 1 : -1;
      else if (re === 2) { for (let s = 0; s < 4; s++) if (!pub[s]) pub[s] = -1; } else if (ko === 3) for (let s = 0; s < 4; s++) if (!pub[s]) pub[s] = 1;
    }
    for (let p = 0; p < 4; p++) {
      let found = -1;
      if (normal && party[p] === 1) for (let q = 0; q < 4; q++) if (q !== p && pub[q] === 1) found = q;
      for (let q = 0; q < 4; q++) {
        let r = 0;
        if (q === p || pending === p) r = 1; // vor der Klärung gehört jeder Stich der Hochzeit
        else if (!party[p]) r = 0;
        else if (pub[q]) r = party[p] * pub[q];
        else if (queens[p] === 2 || found >= 0) r = -1;
        rel[p * 4 + q] = r;
      }
    }
  }

  /** Was der Tisch aus einer Karte über die Partei von p vermutet. */
  const HINT = { smear: 0.45, over: 0.35, leadTrump: 0.12, leadFehl: -0.12, low: -0.1 };
  function suspect(p, t) {
    let d = 0;
    if (tn === 0) d = grp[t] === TRUMP ? HINT.leadTrump : EYE[t] < 11 ? HINT.leadFehl : 0;
    else {
      const side = pub[(leader + best) & 3];
      if (!side) return;
      if (beats(t, trick[best])) d = -side * HINT.over;
      else if (EYE[t] >= 10) d = side * HINT.smear;
      else if (tn === 3) d = side * HINT.low;
    }
    const x = lean[p] + d;
    lean[p] = x > 0.9 ? 0.9 : x < -0.9 ? -0.9 : x;
  }

  function play(p, t) {
    if (normal && !pub[p]) suspect(p, t);
    const g = grp[t];
    has[p * 24 + t]--; inGroup[p * 5 + g]--; gone[t]++;
    let news = false;
    if (tn === 0) { leader = p; best = 0; trick[0] = t; pot = EYE[t]; runs[g]++; } else {
      const lg = grp[trick[0]];
      if (g !== lg && !none[p * 5 + lg]) { none[p * 5 + lg] = 1; if (lg === TRUMP) news = true; }
      trick[tn] = t; pot += EYE[t];
      if (beats(t, trick[best])) best = tn;
    }
    tn++;
    if (t === DA && superT >= 0) armSupers();
    if (hyper && t === superT && current.supers >= 0 && !current.hypers) armHypers();
    if (p === poor && inGroup[p * 5 + TRUMP] === 0) none[p * 5 + TRUMP] = 1; // Wie viele Trümpfe die Armut zurückbekam, weiß jeder
    if (t === CQ && normal) { shown[p]++; news = true; }
    if (news && normal) learn();
    if (tn === 4) finish();
  }

  function finish() {
    const w = (leader + best) & 3;
    nr++;
    const fox = foxes && pow[DA] < 60; // Schweinchen sind keine Füchse mehr
    if (ledger) {
      own[w] += pot; took[w]++;
      if (pot >= 40) free[w]++;
      if (hearty && grp[trick[0]] === 2 && grp[trick[1]] === 2 && grp[trick[2]] === 2 && grp[trick[3]] === 2) free[w]++;
      for (let i = 0; i < 4; i++) if (i !== best && ((fox && trick[i] === DA) || (dfang && trick[i] === HT && grp[HT] === TRUMP))) prey[w * 4 + ((leader + i) & 3)]++;
    }
    if (undecided) {
      if (pending >= 0) {
        const fits = w !== pending && (clear === 0 || (clear === 1) === (grp[trick[0]] === TRUMP));
        if (fits || nr === clearBy) {
          for (let s = 0; s < 4; s++) { party[s] = s === pending || (fits && s === w) ? 1 : -1; pub[s] = party[s]; }
          if (!fits) solo = pending;
          pending = -1; undecided = false;
          tally(); learn();
        }
      } else if (gone[SQ] === 2) sowTurns(w);
    } else {
      if (party[w] === 1) { eyesRe += pot; tricksRe++; } else { eyesKo += pot; tricksKo++; }
      if (solo < 0) {
        if (pot >= 40) bonus += party[w];
        if (hearty && grp[trick[0]] === 2 && grp[trick[1]] === 2 && grp[trick[2]] === 2 && grp[trick[3]] === 2) bonus += party[w];
        if (fox || dfang) for (let i = 0; i < 4; i++) if (((fox && trick[i] === DA) || (dfang && trick[i] === HT)) && party[(leader + i) & 3] !== party[w]) bonus += party[w];
        if (nr === size) {
          if (karlchen && trick[best] === CJ) bonus += party[w];
          if (foxEnd && fox && trick[best] === DA) bonus += party[w];
          if (kfang) for (let i = 0; i < 4; i++) if (trick[i] === CJ && party[(leader + i) & 3] !== party[w]) bonus += party[w];
        }
      }
    }
    if (must && nr === 1 && pot >= 30) force = party[w];
    // Hausregel: Der erste Fuchs ist gespielt, der zweite in derselben Hand wird zum Schweinchen
    if (latePig && fox && !current.pigs) for (let i = 0; i < 4; i++) if (trick[i] === DA && has[((leader + i) & 3) * 24 + DA] === 1) { use(table('D', current.dullen, true, -1)); if (superT >= 0) armSupers(); break; }
    leader = w; tn = 0; pot = 0; best = 0;
  }

  /** Rechnet aus dem Buch je Sitz die Zahlen der Parteien aus. */
  function tally() {
    eyesRe = 0; eyesKo = 0; tricksRe = 0; tricksKo = 0; bonus = 0;
    for (let s = 0; s < 4; s++) if (party[s] === 1) { eyesRe += own[s]; tricksRe += took[s]; } else { eyesKo += own[s]; tricksKo += took[s]; }
    if (solo >= 0) return;
    for (let s = 0; s < 4; s++) {
      bonus += free[s] * party[s];
      for (let q = 0; q < 4; q++) if (party[q] !== party[s]) bonus += prey[s * 4 + q] * party[s];
    }
  }

  /** Genscher: seat bleibt bei seiner Partei und holt sich mate dazu. */
  function change(seat, mate, side) {
    normal = false; solo = -1;
    for (let s = 0; s < 4; s++) party[s] = pub[s] = s === seat || s === mate ? side : -side;
    tally(); learn();
  }

  /** Schwarze Sau: w hat die zweite Pik-Dame und spielt den Rest allein, mit neuer Trumpfart. */
  function sowTurns(w) {
    solo = w; undecided = false;
    for (let s = 0; s < 4; s++) party[s] = pub[s] = s === w ? 1 : -1;
    tally();
    if (nr < size) retrump(sowMode || bestMode(w));
    learn();
  }
  /** Mit dem ersten Schweinchen werden beide Karo-Neunen auf einer Hand zu Superschweinchen, mit denen beide Karo-Könige zu Hyperschweinchen. */
  function armSupers() {
    if (!current.pigs || !current.special || current.supers >= 0) return;
    for (let s = 0; s < 4; s++) if (has[s * 24 + superT] === 2) { use(table('D', current.dullen, true, superT)); return; }
  }
  function armHypers() {
    for (let s = 0; s < 4; s++) if (has[s * 24 + DK] === 2) { use(table('D', current.dullen, true, superT, true)); return; }
  }
  const dry = new Uint8Array(20);
  function retrump(mode) {
    const color = SUITS.indexOf(mode);
    dry.set(none);
    use(table(mode, current.dullen && !bare, current.pigs, current.supers, current.hypers));
    setBrains(mode, solo);
    inGroup.fill(0); none.fill(0); runs.fill(0);
    for (let s = 0; s < 4; s++) {
      for (let t = 0; t < 24; t++) inGroup[s * 5 + grp[t]] += has[s * 24 + t];
      // Was von „kann nicht bedienen“ unter der neuen Trumpfart noch stimmt
      const k = s * 5;
      if (mode === 'Q' || mode === 'J' || mode === 'M') none[k + TRUMP] = dry[k + TRUMP];
      else if (color >= 0) {
        for (let g = 0; g < 3; g++) if (g !== color) none[k + g] = dry[k + g];
        if (color < 3) none[k + 3] = dry[k + TRUMP];
        none[k + TRUMP] = dry[k + TRUMP] && (color === 3 || dry[k + color]) ? 1 : 0;
      }
    }
  }
  /** Schnelle Wahl der Trumpfart nach den Restkarten: Trümpfe zählen nach ihrer Höhe, Fehl nur, wenn es steht. */
  function bestMode(w) {
    let top = -1; let pick = 'D';
    for (const mode of modes) {
      const made = table(mode, current.dullen && !bare, current.pigs, current.supers, current.hypers);
      let v = 0;
      for (let g = 0; g < 5; g++) {
        const l = made.lists[g];
        let up = 0; // fremde Karten derselben Gruppe, die höher sind
        for (let i = 0; i < l.length; i++) {
          const t = l[i];
          const n = has[w * 24 + t];
          if (n) v += n * (g === TRUMP ? 0.35 + 0.65 * Math.exp(-0.5 * up) : mode === 'N' ? (up === 0 ? 1 : up === 1 ? 0.3 : 0) : up === 0 ? 0.8 : up === 1 ? 0.35 : 0.05);
          up += cnt[t] - gone[t] - n;
        }
      }
      if (v > top) { top = v; pick = mode; }
    }
    return pick;
  }

  /* ---------------------------------------------------------------- */
  /* Faustregeln                                                        */
  /* ---------------------------------------------------------------- */
  /**
   * Gewichte der Faustregeln in Augen, durch Selbstspiel eingestellt.
   * later: erwartete Augen je Mitspieler · will/unknown/partnerTakes: wie wahrscheinlich
   * andere stechen · trump*, ace*, blank: was eine Karte später noch wert ist ·
   * fox*, catchFox, doko, charlie: Sonderpunkte · lead*: Ausspielen · showQueen: sich als
   * Re zeigen · bride: Partner einer Hochzeit werden · trust: Vertrauen in die Partnervermutung
   */
  const NAMES = ['later', 'will', 'unknown', 'partnerTakes', 'trumpCost', 'trumpFade', 'trumpFlat', 'aceCost', 'blank', 'foxHome', 'foxLost', 'doko', 'leadTrumpRe', 'leadTrumpKo', 'leadFehl', 'leadAgain', 'leadPartnerBlank', 'leadGegnerBlank', 'showQueen', 'bride', 'highLead', 'trust', 'catchFox', 'charlie', 'leadLong'];
  const weights = (list) => {
    const W = {};
    NAMES.forEach((name, i) => { W[name] = list[i]; });
    return prepare(W);
  };
  /** Wert hoher Trümpfe: fällt mit der Zahl der noch höheren fremden Trümpfe. */
  const prepare = (W) => { W.fade = Float64Array.from({ length: 49 }, (_, i) => Math.exp(-W.trumpFade * i)); return W; };
  const TUNED = weights([1.7, 0.92, 0.53, 0.98, 33.98, 0.52, 2, 0.38, 4.96, 8.34, 15.76, 4.49, 0.04, -7.24, 0.56, -4.69, 9.02, 3.06, 10.71, 25, 3.67, 0.5, 5.5, 3, 0]);
  const SOLO = {
    color: { alone: weights([1.7, 1, 0.53, 0.79, 43.38, 0.52, 2, 0.38, 5.59, 8.34, 15.76, 4.49, 0.04, -3.45, 1, -4.69, 9.02, -0.44, 11.57, 3.6, 3.6, 0.5, 6, 1, -1.22]), team: weights([1.37, 0.92, 0.53, 1, 28.38, 0.83, 1.24, -0.37, 2.63, 8.34, 15.76, 4.49, -0.35, -9.94, -8.92, 0.8, 32.18, 0.33, 11.57, 3.6, 1.52, 0.5, 6, 1, 6.31]) },
    court: { alone: weights([1.81, 0.54, 0.53, 1, 18.84, 0.51, -1.6, 6.07, 0.61, 8.34, 15.76, 4.49, 2.88, -3.45, 2.36, -4.07, -0.14, 2.18, 11.57, 3.6, 4.59, 0.5, 6, 1, -2.02]), team: weights([-0.7, 0.92, 0.53, 0.5, 12.66, 0.43, -2.58, 1.89, 4.96, 8.34, 15.76, 4.49, 1.55, -4.28, -1.96, -1.28, 21.77, 14.12, 11.57, 3.6, 0.92, 0.5, 6, 1, -0.87]) },
    none: { alone: weights([-1.18, 0.92, 0.53, 0.93, 54.19, 1, -2.16, 0.38, 9.26, 8.34, 15.76, 4.49, 0.18, -3.45, -6.18, 4.12, 9.68, 1.84, 11.57, 3.6, -1.4, 0.5, 6, 1, -0.06]), team: weights([5.25, 0.67, 0.53, 0.84, 25.48, 0.24, 2.36, 15.85, 0.9, 8.34, 15.76, 4.49, 1.35, -6, -0.37, 4.19, -3.38, 1.24, 11.57, 3.6, 1.19, 0.5, 6, 1, 0]) },
  };
  const brain = [TUNED, TUNED, TUNED, TUNED];
  /** Faustregeln je Sitz: im Solo andere als im Normalspiel. mode '' heißt Normalspiel. */
  function setBrains(mode, seat) {
    const set = !mode ? null : SOLO[mode === 'N' || mode === 'X' ? 'none' : COURTS[mode] ? 'court' : 'color'];
    for (let s = 0; s < 4; s++) brain[s] = !set ? TUNED : s === seat ? set.alone : set.team;
  }
  /** Schwarze Sau, in Augen: den Stich mit der zweiten Pik-Dame bekommen oder verschenken. */
  const SOW = { take: 30, give: 12 };

  const higher = new Uint8Array(24); // höhere Karten derselben Gruppe, die p nicht sieht
  const open = new Uint8Array(5);    // fremde, noch nicht gespielte Karten je Gruppe
  function count(p, g) {
    let c = 0;
    const l = lists[g];
    for (let i = 0; i < l.length; i++) {
      const t = l[i];
      higher[t] = c;
      c += cnt[t] - gone[t] - has[p * 24 + t];
    }
    open[g] = c;
  }

  /** Chance, dass Sitz q (noch nicht gespielt) die Karte t übernimmt. lg = ausgespielte Gruppe. */
  function overtake(q, t, lg, will) {
    const dry = none[q * 5 + TRUMP] || open[TRUMP] === 0;
    if (lg === TRUMP) return dry ? 0 : (1 - NONE[higher[t]]) * will;
    const free = none[q * 5 + lg] ? 1 : NONE[open[lg]];
    if (grp[t] === TRUMP) return dry ? 0 : free * (1 - NONE[higher[t]]) * will;
    return (1 - free) * (1 - NONE[higher[t]]) + (dry ? 0 : free * 0.9);
  }

  /** Bewertet Blatt t für Sitz p in Augen. */
  function judge(p, t, W) {
    const g = grp[t];
    const e = EYE[t];
    const lg = tn === 0 ? g : grp[trick[0]];
    const rest = 3 - tn;
    const wins = tn === 0 || beats(t, trick[best]);
    const sum = pot + e + rest * W.later;
    let ours; // Chance, dass der Stich an meine Partei geht
    if (wins) {
      ours = 1;
      for (let i = 1; i <= rest; i++) {
        const q = (p + i) & 3;
        const a = rel[p * 4 + q];
        if (a === 1) continue;
        ours *= 1 - overtake(q, t, lg, W.will) * (a === 0 ? Math.max(0, W.unknown * (1 - W.trust * party[p] * lean[q])) : 1);
      }
    } else {
      const holder = (leader + best) & 3;
      const a = rel[p * 4 + holder];
      let mine = a === 1 ? 1 : a === -1 ? 0 : 0.4 + 0.45 * W.trust * party[p] * lean[holder];
      for (let i = 1; i <= rest; i++) {
        const q = (p + i) & 3;
        const b = rel[p * 4 + q];
        const o = overtake(q, trick[best], lg, W.will);
        if (b === -1) mine *= 1 - o;
        else if (b === 1) mine += (1 - mine) * o * W.partnerTakes;
        else mine += (0.45 - mine) * o * 0.6;
      }
      ours = mine;
    }
    let v = sum * (2 * ours - 1);
    if (foxes && t === DA && pow[t] < 60) v += ours * W.foxHome - (1 - ours) * W.foxLost;
    if (foxes && wins && tn > 0) for (let i = 0; i < tn; i++) if (trick[i] === DA && rel[p * 4 + ((leader + i) & 3)] !== 1) v += W.catchFox * ours;
    if (dfang && wins && tn > 0) for (let i = 0; i < tn; i++) if (trick[i] === HT && rel[p * 4 + ((leader + i) & 3)] !== 1) v += W.catchFox * ours;
    if (t === CJ && (karlchen || kfang) && nr >= size - 3) v -= W.charlie;
    if (undecided && pending < 0 && gone[SQ] + (t === SQ ? 1 : 0) === 2) v += wins ? (1 - ours) * SOW.give - ours * SOW.take : SOW.give;
    if (pot + e + rest * 4 >= 40) v += (2 * ours - 1) * W.doko * (rest === 0 ? 1 : 0.4);
    if (pending >= 0 && p !== pending && wins && (clear === 0 || (clear === 1) === (lg === TRUMP))) v += W.bride * ours;

    // Was die Karte später noch wert wäre
    if (nr < size - 1) {
      if (g === TRUMP) v -= W.trumpFlat + W.trumpCost * W.fade[higher[t]];
      else {
        if (higher[t] === 0 && open[g] > 0) v -= W.aceCost * (1 - NONE[open[g]]);
        if (inGroup[p * 5 + g] === 1 && inGroup[p * 5 + TRUMP] > 0) v += W.blank;
      }
    }
    if (tn === 0) {
      if (g === TRUMP) {
        v += party[p] === 1 ? W.leadTrumpRe : W.leadTrumpKo;
        v += W.leadLong * (inGroup[p * 5 + TRUMP] - open[TRUMP] / 3);
        if (t === CQ && normal && !shown[p]) v += W.showQueen;
        if (higher[t] === 0) v += W.highLead;
      } else {
        if (higher[t] > 0) v += W.leadFehl;
        v += runs[g] * W.leadAgain;
        for (let i = 1; i < 4; i++) {
          const q = (p + i) & 3;
          if (!none[q * 5 + g] || none[q * 5 + TRUMP]) continue;
          const a = rel[p * 4 + q];
          v += a === 1 ? W.leadPartnerBlank : a === -1 ? W.leadGegnerBlank : 0;
        }
      }
    }
    return v;
  }

  /**
   * Nullsolo: Der Alleinspieler duckt sich unter jeden Stich und wirft Gefährliches ab, die drei
   * anderen lassen ihm den Stich, so oft es geht, und werden sonst ihre hohen Karten los.
   */
  function judgeNull(p, t) {
    const g = grp[t];
    const h = pow[t];
    const mine = p === solo;
    if (tn === 0) {
      const loose = higher[t];                                 // so viele Karten können sie noch übernehmen
      if (mine) return (loose ? 20 + Math.min(loose, 6) : -40) - h * 2 - inGroup[p * 5 + g];
      const his = none[solo * 5 + g] ? 0 : 1;                  // hat der Alleinspieler die Farbe vielleicht noch?
      return his * 20 - h * 6 + (loose ? 6 : -10) + open[g];
    }
    const lg = grp[trick[0]];
    const wins = beats(t, trick[best]);
    const holder = (leader + best) & 3;
    const after = 3 - tn;
    if (mine) {
      if (g !== lg) return 40 + higher[t] * -3 + h * 4 - inGroup[p * 5 + g];   // abwerfen: hohe Karten aus kurzen Farben
      return wins ? (after ? -10 - h * 2 : -30 + h) : 30 + h;    // drunter bleiben, aber so hoch wie möglich
    }
    const soloNext = ((solo - p) & 3) <= after;                // kommt der Alleinspieler noch dran?
    if (g !== lg) return holder === solo ? h * 3 : h * 2;       // hohe Karten weg
    if (holder === solo) return wins ? -40 + h : 20 + h;        // er hat den Stich: bloß nicht übernehmen
    return soloNext ? -h * 4 - (wins ? 6 : 0) : h * 2;          // vor ihm niedrig, nach ihm hoch loswerden
  }

  const options = new Uint8Array(24);
  const marks = new Float64Array(24);
  /** Bewertet alle erlaubten Blätter von p; Rückgabe = Anzahl. */
  function weighAll(p, W) {
    let n = 0;
    const lg = tn === 0 ? -1 : grp[trick[0]];
    const must = lg >= 0 && inGroup[p * 5 + lg] > 0;
    count(p, TRUMP);
    if (must) { if (lg !== TRUMP) count(p, lg); } else for (let g = 0; g < 4; g++) if (tn === 0 || g === lg || inGroup[p * 5 + g]) count(p, g);
    for (let g = must ? lg : 0; g <= (must ? lg : 4); g++) {
      if (!inGroup[p * 5 + g]) continue;
      const l = lists[g];
      for (let i = 0; i < l.length; i++) if (has[p * 24 + l[i]]) options[n++] = l[i];
    }
    if (n > 1) for (let i = 0; i < n; i++) marks[i] = nil ? judgeNull(p, options[i]) : judge(p, options[i], W);
    return n;
  }
  let wise = null;                 // Stufe 4 spielt nach der gelernten Spielweise durch: { luck } sagt, wie sehr der Zufall mitredet
  let seed_ = 1; const roll = () => { seed_ = (Math.imul(seed_, 1664525) + 1013904223) | 0; return (seed_ >>> 0) / 4294967296; };
  function pick(p) {
    if (wise) {
      const n = gauge(p); if (n < 2) return options[0]; let top = taste[0]; let b = 0; for (let i = 1; i < n; i++) if (taste[i] > top) { top = taste[i]; b = i; }
      if (!wise.luck) return options[b]; let sum = 0; for (let i = 0; i < n; i++) sum += taste[i] = Math.exp((taste[i] - top) / wise.luck); let x = roll() * sum; for (let i = 0; i < n; i++) { x -= taste[i]; if (x < 0) return options[i]; } return options[b];
    }
    const n = weighAll(p, brain[p]);
    let b = 0;
    for (let i = 1; i < n; i++) if (marks[i] > marks[b]) b = i;
    return options[b];
  }
  function finishGame() {
    const cards = size * 4;
    while (nr * 4 + tn < cards && !(nil && tricksRe)) { const p = (leader + tn) & 3; play(p, pick(p)); }
  }

  /* ---------------------------------------------------------------- */
  /* Gelernte Spielweise (Stufe 4)                                      */
  /* ---------------------------------------------------------------- */
  /*
   * Die Faustregeln oben sagen, was eine Karte in Augen wert ist. Was die Suche in vielen Tausend Lagen besser gefunden hat, steht als
   * Zuschlag in einer Tabelle: je Blickwinkel (wem gehört der Stich, wer kommt noch, wie lang ist die Farbe …) eine Zeile, die Summe
   * entscheidet. So spielen in den gedachten Partien alle, und so prüft Stufe 4, ob eine Verteilung zu dem passt, was gelegt wurde.
   */
  const GELERNT = [0.013763, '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'];
  const NT = 7; let TOP = 0; const room = (n) => { const o = TOP; TOP += n; return o; };
  const L1 = room(24 * 3 * 4 * 3); const L2 = room(2 * 6 * 6 * 5 * 3); const L3 = room(3 * 3 * 4 * 6 * 2); const L4 = room(2 * 3 * 6 * 2 * 3); const L5 = room(6 * 2 * 6 * 3 * 2); const L6 = room(5 * 24 * 2); const L7 = room(5 * 6 * 4 * 3);
  const F1 = room(3 * 2 * 5 * 6 * 4 * 2); const F2 = room(24 * 2 * 3 * 5); const F3 = room(2 * 6 * 5 * 4 * 3 * 2); const F4 = room(6 * 3 * 5 * 4 * 2); const F5 = room(24 * 3 * 4 * 2 * 3); const F6 = room(6 * 2 * 3 * 5 * 6); const F7 = room(5 * 6 * 3 * 3);
  const V1 = room(3 * 3 * 5 * 6 * 4); const V2 = room(3 * 4 * 6 * 6 * 2); const V3 = room(24 * 3 * 3 * 5); const V4 = room(3 * 6 * 5 * 4 * 3); const V5 = room(3 * 4 * 6 * 3 * 4); const V6 = room(24 * 3 * 4 * 3); const V7 = room(5 * 6 * 3 * 3);
  const HINTS = room(3 * 3);        // wie viel die Faustregel zählt: Ausspiel, bedienen, frei, je nach Spielart
  const TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP);
  const rows = new Int32Array(24 * NT); const level_ = new Float64Array(24); const taste = new Float64Array(24); const UP = [0, 1, 2, 3, 3, 4, 4, 4, 4]; const up6 = (n) => (n > 8 ? 5 : UP[n]);
  const TC = [0, 1, 2, 3, 3, 4, 4]; const tc6 = (n) => (n > 6 ? 5 : TC[n]);
  let style = 0; let sort_ = 0;     // Spielart (normal, allein, gegen den Alleinspieler) und Lage (ausspielen, bedienen, frei)
  /** Bewertet alle erlaubten Blätter wie weighAll(), dazu mit der Tabelle: taste ist die Neigung zu jeder Karte. Sieht nur, was p sieht. */
  function gauge(p) {
    const n = weighAll(p, brain[p]); if (n < 2) { taste[0] = 0; return n; } if (nil) { for (let i = 0; i < n; i++) taste[i] = marks[i] / 5; return n; }
    let top = marks[0]; for (let i = 1; i < n; i++) if (marks[i] > top) top = marks[i];
    style = solo < 0 || normal ? 0 : p === solo ? 1 : 2; const role = party[p] === 1 ? 0 : party[p] === -1 ? 1 : 2; const phase = nr < 2 ? 0 : nr < size - 7 ? 1 : nr < size - 3 ? 2 : 3; const b5 = p * 5; const tc = tc6(inGroup[b5 + TRUMP]); const rest = 3 - tn;
    let foes = 0; let blind = 0; let mateOut = 0; for (let i = 1; i <= 3; i++) { const r = rel[p * 4 + ((p + i) & 3)]; if (i <= rest) { if (r === -1) foes++; else if (r === 0) blind++; } if (r === 1) mateOut++; }
    const after = !rest ? 0 : !foes && !blind ? 1 : !foes ? 2 : foes === rest ? 4 : 3; const kn = mateOut || style ? 1 : 0;
    for (let i = 0; i < n; i++) { const d = top - marks[i]; let r = 0; for (let j = 0; j < n; j++) if (marks[j] > marks[i]) r++; level_[i] = (r > 4 ? 4 : r) * 6 + (d <= 0 ? 0 : d < 1.5 ? 1 : d < 4 ? 2 : d < 8 ? 3 : d < 15 ? 4 : 5); }
    if (tn === 0) {
      sort_ = 0; const left = open[TRUMP] > 12 ? 4 : open[TRUMP] > 7 ? 3 : open[TRUMP] > 3 ? 2 : open[TRUMP] ? 1 : 0;
      for (let i = 0; i < n; i++) {
        const t = options[i]; const g = grp[t]; const tr = g === TRUMP ? 1 : 0; const ec = t % 6; const hb = up6(higher[t]); const own = inGroup[b5 + g]; const l6 = own > 5 ? 5 : own; const o = open[g]; const o5 = tr ? left : o > 4 ? 4 : o; const len = own > 3 ? 3 : own - 1; const run = runs[g] > 2 ? 2 : runs[g]; let mv = 0; let fv = 0;
        if (!tr) for (let k = 1; k < 4; k++) { const q = (p + k) & 3; if (none[q * 5 + g] && !none[q * 5 + TRUMP]) { const r = rel[p * 4 + q]; if (r === 1) mv = 1; else if (r === -1) fv = 2; else if (!fv) fv = 1; } }
        const k = i * NT; rows[k] = L1 + ((t * 3 + role) * 4 + phase) * 3 + style; rows[k + 1] = L2 + (((tr * 6 + hb) * 6 + l6) * 5 + o5) * 3 + style; rows[k + 2] = L3 + (((run * 3 + (hb > 2 ? 2 : hb)) * 4 + len) * 6 + tc) * 2 + tr; rows[k + 3] = L4 + (((mv * 3 + fv) * 6 + ec) * 2 + tr) * 3 + role;
        rows[k + 4] = L5 + (((tc * 2 + tr) * 6 + hb) * 3 + role) * 2 + kn; rows[k + 5] = L6 + (left * 24 + t) * 2 + kn; rows[k + 6] = L7 + (level_[i] * 4 + phase) * 3 + style;
      }
    } else {
      const lg = grp[trick[0]]; const hold = rel[p * 4 + ((leader + best) & 3)] + 1; const pt = pot < 7 ? 0 : pot < 14 ? 1 : pot < 21 ? 2 : 3; const trLed = lg === TRUMP ? 1 : 0; const pos = tn - 1;
      if (inGroup[b5 + lg]) {
        sort_ = 1; let lw = -1; let hw = -1; let ll = -1; let hl = -1; for (let i = 0; i < n; i++) { const t = options[i]; if (beats(t, trick[best])) { if (hw < 0) hw = i; lw = i; } else { if (hl < 0) hl = i; ll = i; } } const bt = grp[trick[best]] === lg ? up6(higher[trick[best]]) : 5;   // options kommen von oben nach unten
        for (let i = 0; i < n; i++) {
          const t = options[i]; const w = beats(t, trick[best]) ? 1 : 0; const ec = t % 6; const hb = up6(higher[t]); const kind = w ? (i === lw ? 0 : i === hw ? 2 : 1) : i === ll ? 3 : i === hl ? 5 : 4; const k = i * NT;
          rows[k] = F1 + ((((hold * 2 + w) * 5 + after) * 6 + ec) * 4 + pt) * 2 + trLed; rows[k + 1] = F2 + ((t * 2 + w) * 3 + hold) * 5 + after; rows[k + 2] = F3 + ((((w * 6 + hb) * 5 + after) * 4 + pt) * 3 + hold) * 2 + trLed; rows[k + 3] = F4 + (((kind * 3 + hold) * 5 + after) * 4 + pt) * 2 + trLed;
          rows[k + 4] = F5 + (((t * 3 + role) * 4 + phase) * 2 + w) * 3 + style; rows[k + 5] = F6 + (((bt * 2 + w) * 3 + hold) * 5 + after) * 6 + ec; rows[k + 6] = F7 + (level_[i] * 3 + pos) * 3 + style;
        }
      } else {
        sort_ = 2;
        for (let i = 0; i < n; i++) {
          const t = options[i]; const g = grp[t]; const type = g !== TRUMP ? 2 : beats(t, trick[best]) ? 0 : 1; const ec = t % 6; const hb = up6(higher[t]); const own = inGroup[b5 + g]; const len = own > 3 ? 3 : own - 1; const k = i * NT; const o = open[g] > 5 ? 3 : open[g] > 2 ? 2 : open[g] ? 1 : 0;
          rows[k] = V1 + (((type * 3 + hold) * 5 + after) * 6 + ec) * 4 + pt; rows[k + 1] = V2 + (((type * 4 + len) * 6 + ec) * 6 + tc) * 2 + kn; rows[k + 2] = V3 + ((t * 3 + type) * 3 + hold) * 5 + after; rows[k + 3] = V4 + (((type * 6 + hb) * 5 + after) * 4 + pt) * 3 + hold;
          rows[k + 4] = V5 + (((type * 4 + o) * 6 + tc) * 3 + pos) * 4 + phase; rows[k + 5] = V6 + ((t * 3 + role) * 4 + phase) * 3 + style; rows[k + 6] = V7 + (level_[i] * 3 + pos) * 3 + style;
        }
      }
    }
    const a = 0.12 + TAB[HINTS + sort_ * 3 + style]; for (let i = 0, k = 0; i < n; i++) { let v = a * (marks[i] - top); for (let j = 0; j < NT; j++) v += TAB[rows[k++]]; taste[i] = v; }
    return n;
  }

  /* ---------------------------------------------------------------- */
  /* Abrechnung (gleiche Regeln wie game.js, aus Sicht von Re)          */
  /* ---------------------------------------------------------------- */
  const LIMIT = [0, 90, 60, 30, 0];
  function made(own, their, eyes, oppEyes, tricks, oppTricks, need) {
    if (own === 4) return oppTricks === 0;
    if (own > 0) return oppEyes < LIMIT[own];
    if (their === 4) return tricks > 0;
    if (their > 0) return eyes >= LIMIT[their];
    return eyes >= need;
  }
  /** reCall/koCall: -1 keine Ansage, 0 Re/Kontra, 1 bis 4 Absage. */
  function points(eRe, eKo, tRe, tKo, extra, alone, reCall, koCall) {
    if (nil) {
      let x = 3;
      for (const call of [reCall, koCall]) if (call >= 0) x = twice ? x * 2 : x + worth;
      return tRe ? -x : x;
    }
    const only = koCall >= 0 && reCall < 0;
    const re = made(reCall, koCall, eRe, eKo, tRe, tKo, only ? 120 : 121);
    const ko = !re && made(koCall, reCall, eKo, eRe, tKo, tRe, only ? 121 : 120);
    let w = re ? 1 : ko ? -1 : 0;
    let v = 0;
    const under = (e, t) => (t === 0 ? 4 : e < 30 ? 3 : e < 60 ? 2 : e < 90 ? 1 : 0);
    const uKo = under(eKo, tKo);
    const uRe = under(eRe, tRe);
    // Feigheit: mehr als zwei Stufen über der eigenen Ansage gewonnen heißt verloren
    if (coward && !alone && w && (w > 0 ? uKo - reCall : uRe - koCall) > 2) w = -w;
    let overRe = 0; let overKo = 0;
    for (let l = 1; l <= koCall; l++) if (eRe >= 150 - 30 * l) overRe++;
    for (let l = 1; l <= reCall; l++) if (eKo >= 150 - 30 * l) overKo++;
    if (w) {
      v = 1 + uKo + uRe + overRe + overKo;
      if (reCall >= 0) v += (twice ? 0 : worth) + reCall;
      if (koCall >= 0) v += (twice ? 0 : worth) + koCall;
      if (w < 0 && !alone) v += old;
      if (twice) { if (reCall >= 0) v *= 2; if (koCall >= 0) v *= 2; }
      v *= w;
    } else v = uKo - uRe + overRe - overKo;
    return alone ? v : v + extra;
  }

  /* ---------------------------------------------------------------- */
  /* Vom Spielzustand zur Zahlenwelt                                    */
  /* ---------------------------------------------------------------- */
  const LEVEL = { 90: 1, 60: 2, 30: 3, 0: 4 };
  /**
   * heat, trust: wie streng Züge der anderen auf ihr Blatt schließen lassen · claim,
   * doubt: wie ernst eine Ansage zu nehmen ist (Spielraum in Augen, Rest an Zweifel) ·
   * eye: Wert eines Auges in Punkten · prior: Gewicht der Faustregel bei knappen Fragen ·
   * fox: Mindestgewinn, bevor ein Fuchs in den Stich der Gegner darf
   */
  const BELIEF = { heat: 5, trust: 1, claim: 12, doubt: 0.1, eye: 0.012, prior: 0.01, fox: 0.5 };
  /** Augen, die eine Ansage verspricht. */
  const PROMISE = [121, 151, 181, 211, 240];

  const CLEAR = { fremd: 0, trumpf: 1, fehl: 2 };
  /**
   * Baut aus einer Stichprobe die Welt am Rundenanfang auf und spielt den bisherigen
   * Verlauf nach. Rückgabe: wie gut die Züge der anderen zu dieser Verteilung passen
   * (Logarithmus der Wahrscheinlichkeit), oder 0 ohne Bewertung.
   * as: so tun, als würde dieses Spiel gespielt, z. B. { type: 'solo', solo: 'Q', seat: 1 }.
   * Damit rechnet die KI vor der Entscheidung aus, was dabei herauskäme.
   */
  function build(state, me, judgeOthers, as) {
    const real = as || state.game || { type: 'normal' };
    const swap = real.type === 'genscher' ? real : null;
    const g = swap ? swap.from : real;
    const mode = g.type === 'solo' ? g.solo : 'D';
    const { log, opt } = state;
    size = state.size;
    second = opt.zweiteDulle; firstLast = opt.letztedulle;
    karlchen = opt.karlchen; kfang = opt.karlchenfang; foxEnd = opt.fuchsend; dfang = opt.dullenfang;
    twice = opt.verdoppeln; coward = opt.feigheit; must = opt.pflichtansage;
    clear = CLEAR[g.by] || 0;
    worth = opt.callWorth ?? 2; old = opt.noOld ? 0 : 1; clearBy = opt.clearBy || 3; hearty = !!opt.herzdurchlauf; bare = !!opt.bareSolo;
    sauGame = g.type === 'sau'; sowMode = sauGame ? g.solo : null;
    poor = g.type === 'armut' ? g.seat : -1;
    modes = sauGame ? modesOf(opt, true) : MODES;
    for (let t = 0; t < 24; t++) cnt[t] = size === 10 && t % 6 === 0 ? 0 : 2;
    has.fill(0); inGroup.fill(0); queens.fill(0); shown.fill(0); gone.fill(0); none.fill(0); runs.fill(0); lean.fill(0); pub.fill(0); rel.fill(0);
    own.fill(0); took.fill(0); free.fill(0); prey.fill(0);
    for (let s = 0; s < 4; s++) for (const c of state.hands[s]) has[s * 24 + code(c)]++;
    for (const x of log) has[x.seat * 24 + code(x.card)]++;
    let pigs = false;
    latePig = false;
    if (opt.schweinchen && mode === 'D' && opt.pigMode === 'zweites') latePig = true;
    else if (opt.schweinchen && mode === 'D' && opt.pigMode === 'ansage') {
      // Wer noch nicht gespielt hat, sagt sie bestimmt noch an
      for (let s = 0; s < 4; s++) if (has[s * 24 + DA] === 2) pigs = state.pigs !== null || !log.some((x) => x.seat === s);
    } else if (opt.schweinchen && mode === 'D') {
      const early = log.find((x) => x.card[0] === 'D' && x.card[1] === 'A');
      for (let s = 0; s < 4; s++) if (has[s * 24 + DA] === 2) pigs = state.pigs !== null || !early;
    }
    superT = opt.superschweinchen && (pigs || latePig) ? (opt.neunen ? D9 : DT) : -1;
    hyper = superT >= 0 && !!opt.hyperschweinchen;
    use(table(mode, opt.dullen && !(bare && g.type === 'solo'), pigs, -1));
    for (let s = 0; s < 4; s++) {
      for (let t = 0; t < 24; t++) inGroup[s * 5 + grp[t]] += has[s * 24 + t];
      queens[s] = has[s * 24 + CQ];
    }
    tn = 0; best = 0; pot = 0; nr = 0; eyesRe = 0; eyesKo = 0; tricksRe = 0; tricksKo = 0; bonus = 0; force = 0;
    leader = as && as.lead !== undefined ? as.lead : state.lead; solo = -1; pending = -1; normal = g.type === 'normal';
    undecided = g.type === 'hochzeit' || sauGame;
    ledger = undecided || opt.genscher;
    for (let s = 0; s < 4; s++) {
      if (normal) { party[s] = queens[s] ? 1 : -1; if (queens[s] === 2) solo = s; } else if (g.type === 'solo') { party[s] = pub[s] = s === g.seat ? 1 : -1; solo = g.seat; } else if (g.type === 'armut') party[s] = pub[s] = s === g.seat || s === g.partner ? 1 : -1;
      else if (sauGame) party[s] = 0;
      else { party[s] = pub[s] = s === g.seat ? 1 : 0; pending = g.seat; }
    }
    if (poor >= 0 && inGroup[poor * 5 + TRUMP] === 0) none[poor * 5 + TRUMP] = 1;
    setBrains(g.type === 'solo' ? mode : '', g.seat);
    learn();
    let fit = 0;
    for (let i = 0; i <= log.length; i++) {
      for (let s = 0; s < 4; s++) if (state.saidAt[s] === i && normal) { pub[s] = state.said[s] === 're' ? 1 : -1; learn(); }
      if (i === log.length) break;
      if (swap && swap.at === i) change(swap.seat, swap.mate, swap.side === 're' ? 1 : -1);
      const p = log[i].seat;
      const t = code(log[i].card);
      if (judgeOthers && p !== me) {
        const n = wise ? gauge(p) : weighAll(p, brain[p]); const like = wise ? taste : marks; const heat = wise ? wise.read : BELIEF.heat;
        if (n > 1) {
          let top = -1e9;
          for (let k = 0; k < n; k++) if (like[k] > top) top = like[k];
          let all = 0; let own_ = 0;
          for (let k = 0; k < n; k++) { const x = Math.exp((like[k] - top) / heat); all += x; if (options[k] === t) own_ = x; }
          fit += Math.log(0.9 * own_ / all + 0.1 / n);
        }
      }
      play(p, t);
    }
    force = 0; // Was schon angesagt ist, steht im Zustand
    return fit * BELIEF.trust;
  }

  const pool = Array.from({ length: 1200 }, slotOf);
  const heavy = new Float64Array(1200);

  /** Zieht mögliche Verteilungen und gewichtet sie danach, wie gut sie zum Verlauf passen. */
  function imagine(sample, me, tries, keep, rng, until) {
    const states = [];
    const fits = [];
    let top = -1e9;
    for (let i = 0; i < tries; i++) {
      const state = sample();
      let fit = build(state, me, tries > keep, null);
      save(pool[i]);
      if (tries > keep) {
        // Wer ansagt, glaubt daran: Verteilungen, in denen die Ansage scheitern würde, zählen weniger.
        let re = -1; let ko = -1;
        for (let s = 0; s < 4; s++) {
          if (s === me || !state.said[s] || state.last[s] === null) continue;
          if (state.must && state.must.seat === s && state.must.level === state.last[s]) continue; // gezwungen, das sagt nichts über das Blatt
          if (state.said[s] === 're') re = Math.max(re, state.last[s]); else ko = Math.max(ko, state.last[s]);
        }
        if (re >= 0 || ko >= 0) {
          finishGame();
          if (re >= 0) fit += Math.log(BELIEF.doubt + 1 / (1 + Math.exp((PROMISE[re] - eyesRe) / BELIEF.claim)));
          if (ko >= 0) fit += Math.log(BELIEF.doubt + 1 / (1 + Math.exp((PROMISE[ko] - eyesKo) / BELIEF.claim)));
        }
      }
      states.push(i); fits.push(fit);
      if (fit > top) top = fit;
      if (i >= 20 && clock() > until) break;
    }
    if (tries <= keep) { heavy.fill(1, 0, states.length); return states; }
    // Ziehen mit Gewicht, gleichmäßig gestaffelt; Mehrfachtreffer werden zu einem höheren Gewicht
    let all = 0;
    for (let i = 0; i < fits.length; i++) all += fits[i] = Math.exp(fits[i] - top);
    const out = [];
    let x = rng() * all / keep; let c = 0;
    for (let i = 0; i < fits.length; i++) {
      c += fits[i];
      let n = 0;
      while (x < c) { n++; x += all / keep; }
      if (n) { heavy[i] = n; out.push(i); }
    }
    return kit.shuffle(out, rng);
  }

  /* ---------------------------------------------------------------- */
  /* Endspiel: die letzten Karten genau ausrechnen                      */
  /* ---------------------------------------------------------------- */
  let endRe = -1; let endKo = -1;
  /** Ab so vielen offenen Karten (alle Hände zusammen) wird genau gerechnet. */
  const EXACT = 14;
  /** Bester Ausgang für Re, wenn alle vier die Karten kennen (Alpha-Beta). */
  function solve(alpha, beta) {
    if (nil && (tricksRe || nr === size)) return points(0, 0, tricksRe, 0, 0, true, endRe, endKo);
    if (nr === size) return points(eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo >= 0, endRe, endKo) + (eyesRe - 120) * BELIEF.eye;
    const p = (leader + tn) & 3;
    const max = party[p] === 1;
    const lg = tn === 0 ? -1 : grp[trick[0]];
    const must = lg >= 0 && inGroup[p * 5 + lg] > 0;
    let value = max ? -1e9 : 1e9;
    for (let g = must ? lg : 4; g >= (must ? lg : 0); g--) {
      const k = p * 5 + g;
      if (!inGroup[k]) continue;
      const l = lists[g];
      for (let i = 0; i < l.length; i++) {
        const t = l[i];
        const h = p * 24 + t;
        if (!has[h]) continue;
        const wasLeader = leader; const wasBest = best; const wasPot = pot; const wasTn = tn;
        const a = trick[0]; const b = trick[1]; const c = trick[2]; const d = trick[3];
        const x1 = eyesRe; const x2 = eyesKo; const x3 = tricksRe; const x4 = tricksKo; const x5 = bonus;
        has[h]--; inGroup[k]--;
        if (tn === 0) { best = 0; pot = EYE[t]; trick[0] = t; } else { trick[tn] = t; pot += EYE[t]; if (beats(t, trick[best])) best = tn; }
        tn++;
        const wasTable = current;
        if (t === DA && superT >= 0) armSupers();
        if (tn === 4) finish();
        const v = solve(alpha, beta);
        if (current !== wasTable) use(wasTable);
        if (wasTn === 3) { nr--; eyesRe = x1; eyesKo = x2; tricksRe = x3; tricksKo = x4; bonus = x5; trick[0] = a; trick[1] = b; trick[2] = c; trick[3] = d; }
        leader = wasLeader; best = wasBest; pot = wasPot; tn = wasTn;
        has[h]++; inGroup[k]++;
        if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
        if (alpha >= beta) return value;
      }
    }
    return value;
  }

  /** Hausregel Pflichtansage: Der erste Stich hebt die Ansage dieser Partei um eine Stufe. */
  const raise = (call, forced) => (forced ? Math.min(4, call + 1) : call);
  const callOf = (calls, side) => (calls[side] ? calls[side].level : -1);
  /** Punkte der laufenden (fertig gespielten) Welt für mich. */
  function mine(me, reCall, koCall) {
    const v = points(eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo >= 0, raise(reCall, force > 0), raise(koCall, force < 0));
    return party[me] * v * (solo === me ? 3 : 1);
  }

  /**
   * Steht schon fest, wem der Stich gehört, gelten Grundsätze, die keine Stichprobe umwirft:
   * Einen fetten Stich der Gegner nimmt man mit der billigsten Karte, die reicht. Einem Gegner
   * schenkt man keine Vollen, dem Partner gibt man sie. Und von zwei Karten, die dasselbe
   * bewirken, behält man die bessere. Liefert die Blätter, die in Frage kommen.
   * share: Chance, dass der Führende im Stich mein Partner ist (zählt, solange es offen ist).
   */
  function sensible(me, list, share) {
    if (nil || tn === 0 || undecided || list.length < 2) return list;
    const last = tn === 3;
    let holder = rel[me * 4 + ((leader + best) & 3)];
    // Unbekannt, aber eher Gegner: wie einen Gegner behandeln
    if (holder === 0 && last && (share < 0.5 || (share < 0.75 && pot >= 14 && list.some((o) => beats(o.t, trick[best]))))) holder = -1;
    let foes = 0;
    for (let i = 1; i <= 3 - tn; i++) if (rel[me * 4 + ((me + i) & 3)] === -1) foes++;
    const wins = (o) => beats(o.t, trick[best]);
    const full = (o) => EYE[o.t] >= 10;
    const court = (o) => grp[o.t] === TRUMP && pow[o.t] >= 70; // Damen, Dullen, Schweinchen
    const fox = (o) => foxes && o.t === DA && pow[DA] < 60;
    /** Streicht b, wenn eine schwächere Karte derselben Gruppe bei den Augen mindestens so gut passt. */
    const thrift = (taking, fits) => {
      list = list.filter((b) => wins(b) !== taking || (b.t === CQ && normal && !pub[me]) || !list.some((a) => wins(a) === taking && grp[a.t] === grp[b.t] && pow[a.t] < pow[b.t] && fits(EYE[a.t], EYE[b.t])));
    };
    if (last) thrift(true, (a, b) => a >= b);

    if (holder === -1 && foes === 3 - tn) {
      const taking = last ? list.filter(wins) : [];
      let own = false; // Fuchs der eigenen Seite im Stich
      if (foxes) for (let i = 0; i < tn; i++) if (trick[i] === DA && rel[me * 4 + ((leader + i) & 3)] === 1) own = true;
      if (taking.length) {
        const low = Math.min(...taking.map((o) => pow[o.t]));
        const cheap = taking.some((o) => !court(o)) ? taking.filter((o) => !court(o)) : taking.filter((o) => pow[o.t] === low);
        const dear = grp[cheap[0].t] === TRUMP && pow[cheap[0].t] >= 80; // nur mit der Dulle zu haben
        if (own || pot >= (dear ? 14 : 12)) return cheap;
        list = list.filter((o) => !wins(o) || cheap.includes(o));
      }
      thrift(false, (a, b) => a <= b);
      // Keine Volle, solange etwas Kleines geht; beim Bedienen von Trumpf zählen dazu auch Herz- und Karo-Dame
      const small = list.filter((o) => !wins(o) && !full(o) && (!court(o) || pow[o.t] < 72));
      list = list.filter((o) => wins(o) || !full(o) || !small.some((a) => !court(a) || grp[a.t] === grp[o.t]));
      // Den Fuchs erst recht nicht, außer es bliebe nur die Dulle
      if (list.some((o) => !fox(o) && (grp[o.t] !== TRUMP || pow[o.t] < 80))) list = list.filter((o) => !fox(o) || wins(o));
    } else if (holder === 1 && last) {
      if (list.some(fox)) return list.filter(fox);
      // Den Partner nur überstechen, wenn damit eine Volle nach Hause kommt
      const under = list.filter((o) => !wins(o) || (full(o) && !court(o)));
      if (under.length) list = under;
      thrift(false, (a, b) => a >= b);
      if (list.some((o) => EYE[o.t] === 10 && !court(o))) list = list.filter((o) => full(o) && !court(o));
    }
    return list;
  }

  /** Spielt jede erlaubte Karte in allen Verteilungen aus. */
  function explore(me, worlds, calls, until, most = 0) {
    const re = callOf(calls, 're');
    const ko = callOf(calls, 'kontra');
    load(pool[worlds[0]]);
    const n = weighAll(me, brain[me]);
    let list = Array.from(options.subarray(0, n), (t, i) => ({ t, sum: 0, w: 0, hint: n > 1 ? marks[i] : 0, ends: [] }));
    // Ein Fuchs im Stich der Gegner muss sich deutlich lohnen, nicht nur im Mittel der Stichproben
    const risky = foxes && tn > 0 && rel[me * 4 + ((leader + best) & 3)] === -1 && !beats(DA, trick[best]);
    const open_ = size * 4 - nr * 4 - tn;
    const exact = open_ <= Math.max(EXACT, most) && !undecided;
    const holder = (leader + best) & 3;
    let mates = 0; let all = 0;
    for (const i of worlds) { all += heavy[i]; if (pool[i].i[holder] === party[me]) mates += heavy[i]; }
    const calm = sensible(me, list, mates / all);
    if (open_ > 12) list = calm; // in den letzten drei Stichen darf die genaue Rechnung widersprechen
    endRe = re; endKo = ko;
    if (exact && open_ > 12) worlds = worlds.slice(0, 250);
    const cut = Math.max(12, worlds.length / 4 | 0);
    for (let i = 0; i < worlds.length; i++) {
      const slot = pool[worlds[i]];
      const w = heavy[worlds[i]];
      for (const o of list) {
        load(slot);
        play(me, o.t);
        if (exact) {
          ledger = false; // solve() nimmt Züge zurück, das Buch je Sitz bliebe dabei stehen
          o.sum += party[me] * solve(-1e9, 1e9) * (solo === me ? 3 : 1) * w; o.w += w;
          continue;
        }
        finishGame();
        const v = mine(me, re, ko) + (nil ? 0 : party[me] * (eyesRe - 120) * BELIEF.eye);
        o.sum += v * w; o.w += w;
        o.ends.push([w, eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo, party[me], force]);
      }
      // Nach einem Teil der Welten nur noch die aussichtsreichen Karten weiterverfolgen
      if (list.length > 3 && (i + 1) % cut === 0) {
        list.sort((a, b) => b.sum / b.w - a.sum / a.w);
        const lead = list[0].sum / list[0].w;
        list = list.filter((o, k) => k < 3 || lead - o.sum / o.w < 0.5 * cut / (i + 1) * 2);
      }
      if ((i & 7) === 7 && clock() > until) break;
    }
    // Bei fast gleichem Ergebnis entscheidet die Faustregel, nicht der Zufall der Stichprobe
    const score = (o) => o.sum / o.w + BELIEF.prior * o.hint - (risky && o.t === DA ? BELIEF.fox : 0);
    list.sort((a, b) => score(b) - score(a));
    // Gegen die Grundsätze nur mit deutlichem Vorteil
    const plain = list.findIndex((o) => calm.includes(o));
    if (plain > 0 && score(list[0]) - score(list[plain]) < 0.5) list.unshift(...list.splice(plain, 1));
    return list;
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
  const NODES = 1 << 15; let kid = null; let seen; let won; let forRe; let grown = 1;
  const path = new Int32Array(64); const mover = new Uint8Array(64); const wish = new Float64Array(24);
  function plant() {
    if (!kid) { kid = new Int32Array(NODES * 24); seen = new Int32Array(NODES); won = new Float64Array(NODES); forRe = new Float64Array(NODES); }
    kid.fill(0, 0, grown * 24); seen.fill(0, 0, grown); won.fill(0, 0, grown); forRe.fill(0, 0, grown); grown = 1;
  }
  function tree(me, worlds, calls, until, P) {
    const re = callOf(calls, 're'); const ko = callOf(calls, 'kontra'); load(pool[worlds[0]]);
    const n = weighAll(me, brain[me]); const all = Array.from(options.subarray(0, n), (t, i) => ({ t, sum: 0, w: 0, hint: n > 1 ? marks[i] : 0, ends: [], bias: 0 }));
    const holder = (leader + best) & 3; let mates = 0; let mass = 0; for (const i of worlds) { mass += heavy[i]; if (pool[i].i[holder] === party[me]) mates += heavy[i]; }
    const risky = foxes && tn > 0 && rel[me * 4 + holder] === -1 && !beats(DA, trick[best]);
    const calm = P.all ? all : sensible(me, all, mates / mass); if (calm.length < 2) { const slot = pool[worlds[0]]; for (const i of worlds.slice(0, 120)) { load(pool[i]); play(me, calm[0].t); finishGame(); note(calm[0], me, re, ko, heavy[i]); } load(slot); return calm; }
    const at = new Int8Array(24).fill(-1); all.forEach((o, i) => { at[o.t] = i; }); const open_ = new Uint8Array(24); let high = -1e9; for (const o of calm) high = Math.max(high, o.hint);
    for (const o of calm) { open_[o.t] = 1; o.bias = BELIEF.prior * (o.hint - high) - (risky && o.t === DA ? BELIEF.fox : 0); }
    plant(); let rounds = 0;
    for (;; rounds++) {
      if (P.fix ? rounds >= P.fix : (rounds & 15) === 15 && now() > until) break; const w = worlds[rounds % worlds.length]; load(pool[w]);
      let node = 0; let depth = 0; let fresh = false; let first = -1;
      while (nr < size && !fresh && depth < 60 && !(nil && tricksRe)) {
        const p = (leader + tn) & 3; const k = wise ? gauge(p) : weighAll(p, brain[p]); const like = wise ? taste : marks; const heat = wise ? P.warm : P.heat; let pick_ = 0;
        if (k > 1) {
          let top_ = -1e9; for (let i = 0; i < k; i++) if (like[i] > top_) top_ = like[i]; let sum = 0; let visits = 0;
          for (let i = 0; i < k; i++) { const t = options[i]; const c = kid[node * 24 + t]; wish[i] = node || open_[t] ? Math.exp((like[i] - top_) / heat) : 0; sum += wish[i]; if (c) visits += seen[c]; }
          const root = Math.sqrt(visits + 1); let score = -1e9; const mean = party[p] * forRe[node] / Math.max(1, seen[node]) - P.fresh;   // Neues gilt erst einmal als etwas schlechter als der Schnitt
          for (let i = 0; i < k; i++) {
            if (!node && !open_[options[i]]) continue; const c = kid[node * 24 + options[i]]; const m = c ? seen[c] : 0; const q = m ? won[c] / m : mean;
            const v = q + (node ? 0 : all[at[options[i]]].bias) + P.c * (0.9 * wish[i] / sum + 0.1 / k) * root / (1 + m); if (v > score) { score = v; pick_ = i; }
          }
        }
        const t = options[pick_]; const place = node * 24 + t; let c = kid[place];
        if (!c) { if (grown >= NODES - 1) { play(p, t); if (!depth) first = t; break; } c = kid[place] = grown++; fresh = true; }
        path[depth] = c; mover[depth++] = p; if (first < 0) first = t; node = c; play(p, t);
      }
      // Die letzten Stiche lassen sich ausrechnen, statt sie nach Faustregeln zu spielen
      let exact = null; if (P.tail && !nil && !undecided) { const stop = size * 4 - P.tail; while (nr * 4 + tn < stop) { const p = (leader + tn) & 3; play(p, pick(p)); } if (!undecided && !force && nr < size) { const kept = ledger; ledger = false; endRe = re; endKo = ko; exact = solve(-1e9, 1e9); ledger = kept; } }
      finishGame();
      const v = exact ?? points(eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo >= 0, raise(re, force > 0), raise(ko, force < 0)) + (nil ? 0 : (eyesRe - 120) * BELIEF.eye);
      seen[0]++; forRe[0] += v; for (let d = 0; d < depth; d++) { const c = path[d]; seen[c]++; forRe[c] += v; won[c] += party[mover[d]] * v; }
      note(all[at[first]], me, re, ko, 1);
    }
    const list = all.filter((o) => o.w > 0); list.sort((a, b) => b.w - a.w || b.hint - a.hint); globalThis.PROBE?.(size * 4 - nr * 4 - tn, rounds);
    return list;
  }
  /** Schreibt das Ende einer gedachten Partie zu der Karte, mit der sie anfing. */
  function note(o, me, re, ko, w) { o.sum += (mine(me, re, ko) + (nil ? 0 : party[me] * (eyesRe - 120) * BELIEF.eye)) * w; o.w += w; o.ends.push([w, eyesRe, eyesKo, tricksRe, tricksKo, bonus, solo, party[me], force]); }
  const now = clock;
  const nr_ = (state) => state.log.length;
  const PRO = { tree: true, c: 3, heat: 5, fresh: 0.5, tail: 0, race: true, learned: true, luck: 0.7, read: 1.3, warm: 1.5 };

  /** Was brächte die nächste Ansage im Mittel, wenn ich danach so weiterspiele? */
  function callGain(ends, me, calls, action) {
    const re = callOf(calls, 're');
    const ko = callOf(calls, 'kontra');
    const next = action === 're' || action === 'kontra' ? 0 : LEVEL[action];
    let sum = 0; let all = 0;
    for (const [w, eRe, eKo, tRe, tKo, extra, alone, side, forced] of ends) {
      const f = side * (alone === me ? 3 : 1);
      const before = points(eRe, eKo, tRe, tKo, extra, alone >= 0, raise(re, forced > 0), raise(ko, forced < 0));
      const after = points(eRe, eKo, tRe, tKo, extra, alone >= 0, raise(side > 0 ? next : re, forced > 0), raise(side > 0 ? ko : next, forced < 0));
      sum += w * f * (after - before); all += w;
    }
    return sum / all;
  }

  /**
   * Gegen eine Absage der anderen Seite sagt man nur an, wenn schon etwas dafür spricht:
   * die Hälfte der nötigen Augen liegt bei mir und bekannten Partnern, oder das Restblatt
   * hat drei der höchsten Trümpfe.
   */
  function backed(state, me, action) {
    const theirs = action === 're' ? state.calls.kontra : action === 'kontra' ? state.calls.re : null;
    if (!theirs || theirs.level < 1) return true;
    load(pool[0]);
    let eyes = 0; let high = 0;
    for (let s = 0; s < 4; s++) if (rel[me * 4 + s] === 1) eyes += state.eyes[s];
    for (let t = 0; t < 24; t++) if (grp[t] === TRUMP && pow[t] >= 72) high += has[me * 24 + t];
    if (theirs.level === 4) return eyes > 0;
    return eyes >= LIMIT[theirs.level] / 2 || (theirs.level === 1 && high >= 3);
  }

  /** Mittlere Punkte für ein Spiel, das noch nicht begonnen hat (as wie bei build, null = Normalspiel). */
  function forecast(states, me, as) {
    let sum = 0; let wins = 0;
    for (const state of states) {
      build(state, me, false, as);
      finishGame();
      sum += mine(me, -1, -1);
      if (nil ? !tricksRe : eyesRe > 120) wins++;
    }
    return { mean: sum / states.length, wins: wins / states.length };
  }

  const SKILL = {
    1: { ms: 60 },
    2: { tries: 9, keep: 9, ms: 110, bid: 24, call: 0.9, solo: 3 },
    3: { tries: 1200, keep: 600, ms: 330, bid: 150, call: 0.3, solo: 0.5 },
  };

  /* ---------------------------------------------------------------- */
  /* Vorbehalte                                                         */
  /* ---------------------------------------------------------------- */
  /**
   * Pflichtsolo: Ab welchem Vorteil gegenüber dem Normalspiel lohnt es sich, wenn noch n
   * Gelegenheiten kommen? Gemessen an vielen Blättern (bestes Solo minus Normalspiel);
   * bei n = 0 würde man beim nächsten Mal ohne Wahl vorgeführt.
   */
  const DUTY = [-6.1, -5.1, -4.5, -4, -3.5, -3.2, -2.9, -2.6, -2.4, -2.2, -2, -1.8, -1.6, -1.5, -1.4, -1.2, -1.1, -1, -0.9, -0.8];
  /** Was eine Armut im Mittel bringt, wenn man sie anbietet (nimmt niemand, wird neu gegeben). */
  const POOR = 1.2;

  function bid({ can, legal, seat, level, sample, skill, rules, pro = null }) {
    const plain = ['hochzeit', 'armut', 'gesund'].find(can);
    const menu = legal.some((a) => a.id.startsWith('solo:')); // die Trumpfart steht zur Wahl
    const simple = can('schmeissen') ? 'schmeissen' : can('hochzeit:fremd') ? 'hochzeit:fremd' : plain;
    if (level === 1 && !menu && !(rules && rules.pflichtsolo)) return simple;
    const one = sample();
    // Mehr Möglichkeiten, also weniger Verteilungen je Möglichkeit: Die Bedenkzeit bleibt gleich.
    const all = modesOf(one.opt);
    const choices = 1 + all.length + (one.opt.klaerung && can('hochzeit') ? 2 : 0);
    const states = [one, ...Array.from({ length: Math.round((skill.bid || 12) * 8 / choices) - 1 }, () => sample())];
    const due = !!one.pflicht && !one.pflicht.done[seat];
    if (level === 1 && !menu && !due) return simple; // Stufe 1 rechnet nur für ihr Pflichtsolo
    const lead = due || one.opt.soloLead ? seat : one.lead; // im Pflichtsolo spielt man selbst aus, nach Hausregel immer
    if (can('hochzeit:fremd')) return `hochzeit:${bestClear(states, seat).by}`;
    let top = null; let some = all; let more = states;
    if (pro?.race) {
      // Erst alle Soli grob, dann nur die zwei besten an viel mehr Verteilungen
      const rough = states.slice(0, 60); some = all.map((m) => ({ m, mean: forecast(rough, seat, { type: 'solo', solo: m, seat, lead }).mean })).sort((a, b) => b.mean - a.mean).slice(0, 2).map((x) => x.m);
      const until = clock() + pro.ms * 0.5; while (states.length < 700 && ((states.length & 15) || clock() < until)) states.push(sample()); more = states;
    }
    for (const m of some) {
      const f = forecast(more, seat, { type: 'solo', solo: m, seat, lead });
      // Nullsolo: Gute Gegner legen es öfter herein, als die Faustregeln glauben (gemessen an 370 Spielen gegen Stufe 3).
      if (m === 'X' && f.wins < 0.98) { f.wins = 0.3 + 0.4 * f.wins; f.mean = (2 * f.wins - 1) * 9; }
      if (!top || f.mean > top.mean) top = { ...f, m };
    }
    if (menu) return `solo:${top.m}`;

    const sow = one.opt.schwarzesau === 'immer' || (one.sau > 0 && !one.bock);
    const healthy = () => forecast(states, seat, sow ? { type: 'sau', seat: null, solo: null } : null);
    let base = can('hochzeit') ? (one.opt.klaerung ? bestClear(states, seat).mean : forecast(states, seat, { type: 'hochzeit', seat }).mean) : healthy().mean;
    let answer = can('hochzeit') ? 'hochzeit' : 'gesund';
    if (can('armut') && base < POOR) { base = POOR; answer = 'armut'; }
    if (due) {
      const later = one.pflicht.left - 1 - one.pflicht.done.filter((d) => !d).length;
      if (top.mean - base > DUTY[Math.max(0, Math.min(DUTY.length - 1, later))]) return 'solo';
      if (level === 1) return simple;
    } else if (top.wins >= 0.6 && top.mean > base + skill.solo) return 'solo';
    if (can('schmeissen') && base < -0.1) return 'schmeissen';
    if (level === 3 && answer === 'hochzeit' && !sow) {
      // Stilles Solo nur mit einem Blatt, das auch allein klar gewinnt
      const quiet = healthy();
      if (quiet.wins >= 0.75 && quiet.mean > base + 2) return 'gesund';
    }
    return answer;
  }
  /** Hochzeit: Welcher Klärungsstich bringt im Mittel am meisten? */
  function bestClear(states, seat) {
    return ['fremd', 'trumpf', 'fehl'].map((by) => ({ by, mean: forecast(states, seat, { type: 'hochzeit', seat, by }).mean })).reduce((a, b) => (b.mean > a.mean + 0.05 ? b : a));
  }

  /* ---------------------------------------------------------------- */
  /* Armut                                                              */
  /* ---------------------------------------------------------------- */
  /** Was Ablehnen im Mittel bringt, je nachdem wie viele danach noch gefragt werden. */
  const REFUSE = [0, -0.6, -0.8];
  const isFehl = (t) => grp[t] !== TRUMP;
  /** Was ein Restblatt nach dem Zurückgeben wert ist: blanke Farben gut, einzelne Zehnen und Könige schlecht. */
  function shape(codes) {
    const n = [0, 0, 0, 0];
    let v = 0;
    for (const t of codes) {
      if (!isFehl(t)) { v += 3 + (pow[t] - 50) / 10; continue; }
      n[grp[t]]++;
      v += t % 6 === 5 ? 3 : t % 6 === 4 ? -2.5 : -1.5;
    }
    for (let g = 0; g < 4; g++) if (!n[g] && lists[g].length) v += 4;
    return v;
  }
  /** Die besten Möglichkeiten, drei Karten abzugeben. fixed: schon gewählte Karten, die dabei sein müssen. */
  function discards(hand, fixed, n, plain = false) {
    const out = [];
    // plain: Nach Hausregel gehen Trümpfe nur zurück, wenn es keine drei Fehlkarten gibt
    const only = plain && hand.filter((c) => isFehl(code(c))).length >= 3;
    const rest = hand.filter((c) => !fixed.includes(c) && !(only && !isFehl(code(c))));
    const go = (from, chosen) => {
      if (chosen.length === 3) { out.push({ cards: chosen, v: shape(hand.filter((c) => !chosen.includes(c)).map(code)) }); return; }
      for (let i = from; i < rest.length; i++) if (i === from || code(rest[i]) !== code(rest[i - 1])) go(i + 1, chosen.concat(rest[i])); // gleiche Blätter nur einmal
    };
    rest.sort((a, b) => code(a) - code(b));
    go(0, fixed.slice());
    return out.sort((a, b) => b.v - a.v).slice(0, n);
  }
  /** Zustand nach dem Tausch: Sitz me hat hand und gibt back an die Armut zurück. */
  const traded = (state, me, hand, rest, back) => ({ ...state, hands: state.hands.map((h, s) => (s === me ? hand.filter((c) => !back.includes(c)) : s === state.armut.seat ? rest.concat(back) : h)) });

  function poverty({ can, legal, view, seat, level, sample, skill }) {
    const picked = legal.filter((a) => a.selected).map((a) => a.card);
    const first = sample();
    use(table('D', first.opt.dullen, false, -1));

    if (view.phase === 'armut-legen') {
      if (can('hinlegen')) return 'hinlegen';
      // Auffüllen mit der Karte, die am wenigsten nützt: kurze Farbe, keine Asse
      const left = first.hands[seat].filter((c) => isFehl(code(c)) && !picked.includes(c));
      const cost = (c) => left.filter((x) => x[0] === c[0]).length * 10 + EYE[code(c)] + (c[1] === 'A' ? 30 : 0);
      return `wahl:${left.sort((a, b) => cost(a) - cost(b))[0]}`;
    }

    const as = { type: 'armut', seat: first.armut.seat, partner: seat };
    if (view.phase === 'armut-fragen') {
      const own_ = first.hands[seat].map(code).filter((t) => !isFehl(t));
      if (level === 1) return own_.length >= 7 && own_.filter((t) => pow[t] >= 70).length >= 3 ? 'nehmen' : 'ablehnen';
      let sum = 0;
      const until = clock() + skill.ms * 0.8;
      let n = 0;
      while (n < skill.bid && (n < 12 || clock() < until)) {
        const state = n ? sample() : first;
        const { cards } = state.armut;
        const hand = state.hands[seat].concat(cards);
        use(table('D', first.opt.dullen, false, -1));
        const back = discards(hand, [], 1, first.opt.poorPlain)[0].cards;
        build(traded(state, seat, hand, state.hands[as.seat].filter((c) => !cards.includes(c)), back), seat, false, as);
        finishGame();
        sum += mine(seat, -1, -1); n++;
      }
      // Wer ablehnt, spielt womöglich gleich gegen den Nächsten, der sie nimmt. Beim Letzten wird neu gegeben.
      const after = (as.seat + 3 - seat) % 4; // so viele werden nach mir noch gefragt
      return sum / n > REFUSE[after] ? 'nehmen' : 'ablehnen';
    }

    // Drei Karten zurückgeben
    if (can('zurueckgeben')) return 'zurueckgeben';
    const hand = first.hands[seat];
    let list = discards(hand, picked, level === 1 ? 1 : level === 2 ? 4 : 10, first.opt.poorPlain);
    if (level > 1 && list.length > 1) {
      const states = [first];
      while (states.length < (level === 2 ? 12 : 60)) states.push(sample());
      for (const o of list) o.v = forecast(states.map((s) => traded(s, seat, s.hands[seat], s.hands[as.seat], o.cards)), seat, as).mean;
      list = list.sort((a, b) => b.v - a.v);
    }
    return `wahl:${list[0].cards.find((c) => !picked.includes(c))}`;
  }

  /* ---------------------------------------------------------------- */
  /* Schwarze Sau und Genscher                                          */
  /* ---------------------------------------------------------------- */
  /** Welches Solo passt am besten zu den Restkarten? */
  function sowSolo({ seat, level, sample }) {
    const states = Array.from({ length: [0, 8, 24, 100][level] }, () => sample());
    let top = null;
    for (const solo of modesOf(states[0].opt, true)) {
      const { mean } = forecast(states, seat, { ...states[0].game, solo });
      if (!top || mean > top.mean) top = { solo, mean };
    }
    return `solo:${top.solo}`;
  }

  /** Genscher: Punkte je neuem Partner, auf denselben Welten wie die Kartenwahl. Absagen verfallen dabei. */
  function swapValues(me, worlds, calls) {
    const re = Math.min(0, callOf(calls, 're'));
    const ko = Math.min(0, callOf(calls, 'kontra'));
    return [1, 2, 3].map((d) => {
      const mate = (me + d) & 3;
      let sum = 0; let all = 0;
      for (const i of worlds) {
        load(pool[i]);
        change(me, mate, party[me]);
        play(me, DK);
        finishGame();
        sum += heavy[i] * (mine(me, re, ko) + party[me] * (eyesRe - 120) * BELIEF.eye); all += heavy[i];
      }
      return { mate, mean: sum / all };
    }).reduce((a, b) => (b.mean > a.mean ? b : a));
  }

  function choose({ view, legal, seat, level: asked, rng, options: rules, sample, game: rulebook, ms = 400 }) {
    const level = Math.min(3, asked); const pro = asked > 3 ? { ...PRO, ...rules?.probe?.[asked] } : null; const skill = pro ? { ...SKILL[3], ms, tries: 900, keep: 450, ...pro } : SKILL[level] || SKILL[2];
    wise = pro?.learned && GELERNT.length ? { luck: pro.luck, read: pro.read } : null; frozen = false; if (pro?.fix) { const one = sample(); freeze(rng, [seat, legal.map((a) => a.id), one.hands[seat], one.log, one.said, one.calls]); }
    if (pro) seed_ = (rng() * 2 ** 32) | 0;
    const until = clock() + skill.ms;
    const can = (id) => legal.some((a) => a.id === id);

    if (view.phase === 'vorbehalt') return bid({ can, legal, seat, level, sample, skill, rules, pro: pro && { ...pro, ms } });
    if (view.phase.startsWith('armut')) return poverty({ can, legal, view, seat, level, sample, skill });
    if (view.phase === 'sau') return sowSolo({ seat, level, sample });

    if (can('schweinchen') && (level > 1 || rng() < 0.7)) return 'schweinchen';
    const cards = legal.filter((a) => a.card);
    const call = legal.find((a) => a.id.startsWith('sagen:'));
    const chosen = (t) => cards.find((a) => code(a.card) === t).id;
    const state = sample();
    const asking = can('zurueck'); // Genscher ist angesagt, es fehlt nur noch der neue Partner

    if (level === 1) {
      if (asking || can('genscher')) {
        // Einfache Regel: Wer schon viele Augen hat, ist ein guter Partner
        const rich = [1, 2, 3].map((d) => (seat + d) % 4).reduce((a, b) => (state.eyes[b] > state.eyes[a] ? b : a));
        if (asking) return `partner:${rich}`;
        if (state.eyes[rich] >= 40 && rng() < 0.5) return 'genscher';
      }
      if (rng() < 0.2) return rng.pick(cards).id;
      build(state, seat, false, null);
      const n = weighAll(seat, brain[seat]);
      if (n === 1) return cards[0].id;
      let b = 0; let top = -1e9;
      for (let i = 0; i < n; i++) { const v = marks[i] + (rng() + rng() - 1) * 14; if (v > top) { top = v; b = i; } }
      return chosen(options[b]);
    }

    const worlds = imagine(sample, seat, skill.tries, skill.keep, rng, until - skill.ms * 0.6);
    const log_ = pro?.tape ? () => { const g = state.game || {}; const code_ = (l) => l.map((c) => sign(code(c))).join(''); const start_ = [0, 1, 2, 3].map((s) => code_(state.hands[s].concat(state.log.filter((x) => x.seat === s).map((x) => x.card)))); return `${[seat, g.type, g.solo || '', g.seat ?? '', state.lead, g.by || ''].join()};${start_.join('')};${code_(state.log.map((x) => x.card))};${state.said.map((x, s) => (x ? x[0] + state.saidAt[s] : '-')).join()}`; } : null;
    if (asking) return `partner:${swapValues(seat, worlds.slice(0, 200), state.calls).mate}`;
    const found = pro?.tree && !(size * 4 - nr_(state) <= (pro.exact ?? EXACT)) ? tree(seat, worlds, state.calls, clock() + Math.max(20, until - clock()), pro) : explore(seat, worlds, state.calls, until, pro?.exact);
    if (log_ && found.length > 1) record(`${log_()};${found.map((o) => `${sign(o.t)}${Math.round(100 * o.sum / o.w)}:${Math.round(o.w)}`).join()}`);
    if (can('genscher')) {
      const swap = swapValues(seat, worlds.slice(0, 100), state.calls);
      if (swap.mean > found[0].sum / found[0].w + (level === 3 ? 0.3 : 0.8)) return 'genscher';
    }
    if (call && found[0].ends.length) {
      const what = call.id.slice(6);
      let gain = callGain(found[0].ends, seat, state.calls, what);
      if (!backed(state, seat, what)) gain = Math.min(gain, 0);
      const last = state.hands[seat].length <= rulebook.deadline(state, LEVEL[what] || 0);
      if (gain > (last ? skill.call : skill.call + 0.9)) return call.id;
    }
    return chosen(found[0].t);
  }

  return {
    top: 4,
    choose(input) {
      if (input.view.seats.length !== 5) return choose(input);
      // Zu fünft setzt der Geber aus, innen sitzen vier (siehe game.js)
      const { sits } = input.sample();
      return choose({ ...input, seat: sits.indexOf(input.seat), sample: () => input.sample().inner });
    },
    /** Nur für tests/doppelkopf.test.js: prüft, dass der Rechenkern wie game.js abrechnet. */
    _lab: { build, mine, forecast },
  };
};
